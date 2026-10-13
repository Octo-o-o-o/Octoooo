import type { PresentationContext } from "../ports/context.js";
import type { AvatarRepository } from "../../avatar/ports/repository.js";
import type { PresentationMedia } from "../ports/media.js";
import type { EnergyEnvelope } from "../domain/records.js";
import type { DeviceActor, ProfileRow, PrefsRow, GrantRow, JobRow, RefRow } from "../domain/records.js";
export type { DeviceActor, AgentSpeech } from "../domain/records.js";
import type { PresentationRepository } from "../ports/repository.js";
import { AvatarService } from "../../avatar/application/service.js";
import { ApplicationError } from "../../shared/error.js";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { sourceIdentityKey } from "../../sources/domain/identity.js";
import type { SourceObservation, SourceStatus } from "@anyvia/contracts/resources";
import { reduceAttention, type AttentionState } from "../domain/attention.js";
import {
  ADAPTERS,
  DOUBAO_SAMPLE_RATE_PLACEMENT,
  FENCE_MAX_MS,
  FENCE_MS,
  HITL_PHRASE,
  JOB_FRESH_MS,
  PRESENTATION_CONTRACT,
  PREVIEW_PHRASE,
  PREVIEW_PHRASE_ID,
  PRODUCTS,
  REAL_PROVIDER,
  REF_TTL_MS,
  SUMMARY_SPOKEN,
  SYSTEM_CHANNELS,
  originAutoMaterial,
  originClass,
  type ContentClass,
  type SpeechActivityDep,
  type SpeechOrigin,
  type SpeechSourceDep,
  type SpeechUsageDep,
} from "../domain/contract.js";
import { decide, isQuiet, type QuietRule } from "../domain/policy.js";
import { utf8Bound } from "../domain/utf8.js";
import { only } from "../domain/input.js";

function id32(): string {
  return randomBytes(16).toString("hex");
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

function quietOf(raw: string | null): QuietRule | null {
  if (raw === null || raw === "") return null;
  const value = JSON.parse(raw) as QuietRule;
  return value;
}

export class PresentationService {
  private readonly avatars: AvatarService;
  private readonly inflight = new Map<string, AbortController>();
  private readonly sent = new Set<string>();
  private pumping: Promise<void> | null = null;
  private stopping = false;

  constructor(private readonly repository: PresentationRepository, avatarRepository: AvatarRepository, private readonly media: PresentationMedia, private readonly deps: PresentationContext) {
    this.avatars = new AvatarService(avatarRepository, {
      now: () => deps.now(), inspect: bytes => this.media.inspect(bytes),
      device: id => this.currentDevice(id), preferences: id => this.prefs(id),
      select: (deviceId, avatarId) => { this.repository.selectAvatar(avatarId, deviceId); },
    });
  }

  recover(): void {
    const now = this.deps.now();
    this.repository.recoverSubmitting(now);
    const stale = this.repository.queuedBefore(now - JOB_FRESH_MS) as JobRow[];
    for (const job of stale) this.release(job, "expired");
    this.repository.clearReferences();
    this.sweep();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    for (const controller of this.inflight.values()) controller.abort();
    await this.avatars.stop();
    await this.pumping;
  }

  profiles(): unknown[] { return this.repository.profiles(); }
  preferencesRevision(id: string): number { return this.prefs(id).revision; }
  playbackGeneration(device: string, id: string): number { return this.ownedJob(device, id).client_generation; }
  jobView(device: DeviceActor, id: string): Record<string, unknown> { return this.publicJob(this.authorizedJob(device, id)); }
  publishedAvatar(id: string): Record<string, unknown> { return this.avatars.publishedManifest(id); }

  products(): typeof PRODUCTS {
    return PRODUCTS;
  }

  saveProfile(input: Record<string, unknown>): { id: string; revision: number; real_service: typeof REAL_PROVIDER } {
    only(input, ["adapter", "endpoint", "auth_mode", "voice", "model", "allow_lan", "allow_loopback"]);
    const adapter = input.adapter;
    if (adapter !== "doubao-v3-sse" && adapter !== "openai-speech-binary-v1") throw new ApplicationError("adapter 无效", "invalid");
    const auth = input.auth_mode;
    if (adapter === "doubao-v3-sse" && auth !== "api-key") throw new ApplicationError("豆包首轮只接受 X-Api-Key", "invalid");
    if (adapter === "openai-speech-binary-v1" && auth !== "bearer" && auth !== "none") throw new ApplicationError("兼容接口鉴权无效", "invalid");
    if (typeof input.endpoint !== "string" || typeof input.voice !== "string" || typeof input.model !== "string") throw new ApplicationError("profile 字段无效", "invalid");
    const allowLan = input.allow_lan === true;
    const allowLoopback = input.allow_loopback === true;
    this.media.validateEndpoint({ adapter, endpoint: input.endpoint, allowLan, allowLoopback });
    const id = id32();
    this.repository.createProfile(id, adapter, input.endpoint, auth, input.voice, input.model, allowLan ? 1 : 0, allowLoopback ? 1 : 0);
    return { id, revision: 1, real_service: REAL_PROVIDER };
  }

  putSecret(profileId: string, secret: string): { stored: true } {
    if (typeof secret !== "string" || secret.length < 1 || secret.length > 4096) throw new ApplicationError("凭据无效", "invalid");
    const profile = this.profile(profileId);
    const name = profile.credential_ref ?? `secret-${profile.id}`;
    this.media.secrets.put(name, Buffer.from(secret, "utf8"));
    this.repository.setCredential(name, profile.id);
    return { stored: true };
  }

  updateProfile(id: string, input: Record<string, unknown>): { id: string; revision: number } {
    only(input, ["endpoint", "auth_mode", "voice", "model", "allow_lan", "allow_loopback"]);
    const current = this.profile(id);
    const endpoint = typeof input.endpoint === "string" ? input.endpoint : current.endpoint;
    const voice = typeof input.voice === "string" ? input.voice : current.voice;
    const model = typeof input.model === "string" ? input.model : current.model;
    const auth = input.auth_mode === "api-key" || input.auth_mode === "bearer" || input.auth_mode === "none" ? input.auth_mode : current.auth_mode;
    if (current.adapter === "doubao-v3-sse" && auth !== "api-key") throw new ApplicationError("豆包首轮只接受 X-Api-Key", "invalid");
    if (current.adapter === "openai-speech-binary-v1" && auth !== "bearer" && auth !== "none") throw new ApplicationError("兼容接口鉴权无效", "invalid");
    const allowLan = input.allow_lan === undefined ? current.allow_lan === 1 : input.allow_lan === true;
    const allowLoopback = input.allow_loopback === undefined ? current.allow_loopback === 1 : input.allow_loopback === true;
    this.media.validateEndpoint({ adapter: current.adapter, endpoint, allowLan, allowLoopback });
    this.repository.updateProfile(endpoint, auth, voice, model, allowLan ? 1 : 0, allowLoopback ? 1 : 0, id);
    return { id, revision: this.profile(id).revision };
  }

  revokeProfile(id: string): { revoked: true } {
    this.profile(id);
    this.repository.revokeProfile(id);
    return { revoked: true };
  }

  ownerPreferences(input: Record<string, unknown>): { revision: number } {
    only(input, ["device_id", "expected_revision", "desired_tts", "desired_avatar", "manual_obeys_quiet", "quiet", "profile_id"]);
    if (typeof input.device_id !== "string") throw new ApplicationError("设备无效", "invalid");
    const device = this.currentDevice(input.device_id);
    const { device_id: _device, ...rest } = input;
    void _device;
    return this.patchPreferences(device, rest, true);
  }

  grant(input: Record<string, unknown>): { granted: true } { return this.repository.transaction(() => this.setGrant(input)); }
  private setGrant(input: Record<string, unknown>): { granted: true } {
    only(input, ["profile_id", "device_id", "classes", "max_calls", "max_bytes", "generation"]);
    if (typeof input.profile_id !== "string" || typeof input.device_id !== "string" || !Array.isArray(input.classes)) throw new ApplicationError("授权字段无效", "invalid");
    this.profile(input.profile_id);
    const classes = input.classes.filter((item): item is ContentClass => typeof item === "string" && ["assistant_reply", "action_result", "agent_result", "attention", "preview"].includes(item));
    if (classes.length !== input.classes.length) throw new ApplicationError("外发类别无效", "invalid");
    const maxCalls = Number(input.max_calls);
    const maxBytes = Number(input.max_bytes);
    const generation = Number(input.generation);
    if (!Number.isInteger(maxCalls) || maxCalls < 1 || !Number.isInteger(maxBytes) || maxBytes < 1 || !Number.isInteger(generation)) throw new ApplicationError("预算无效", "invalid");
    const device = this.currentDevice(input.device_id);
    if (generation !== device.generation) throw new ApplicationError("授权已变化", "conflict");
    this.prefs(input.device_id);
    this.repository.selectProfile(input.profile_id, input.device_id);
    this.repository.upsertGrant({
      profile_id: input.profile_id,
      device_id: input.device_id,
      generation,
      classes: JSON.stringify(classes),
      max_calls: maxCalls,
      max_bytes: maxBytes,
    });
    this.repository.bindGrant(device.bindingId, input.profile_id, device.id);
    return { granted: true };
  }

  setHitl(input: Record<string, unknown>): { enabled: boolean; device_id: string | null } {
    only(input, ["enabled", "device_id"]);
    if (typeof input.enabled !== "boolean") throw new ApplicationError("HITL 开关无效", "invalid");
    const deviceId = input.enabled ? input.device_id : null;
    if (input.enabled && typeof deviceId !== "string") throw new ApplicationError("需要一个通知设备", "invalid");
    this.repository.transaction(() => {
      this.repository.clearHitlPreferences();
      if (typeof deviceId === "string") {
        this.prefs(deviceId);
        this.repository.enableHitlPreference(this.deps.now(), deviceId);
      }
      this.repository.setHitlSettings(input.enabled ? 1 : 0, deviceId);
    });
    return { enabled: input.enabled, device_id: typeof deviceId === "string" ? deviceId : null };
  }

  bootstrap(device: DeviceActor): Record<string, unknown> {
    const prefs = this.prefs(device.id);
    const standing = this.policyFor(device, prefs, "auto", "assistant_reply");
    const avatar = this.avatarState(device, prefs);
    return {
      contract: PRESENTATION_CONTRACT,
      stt: "unchanged",
      preferences_writable: this.preferencesWritable(device),
      tts: standing,
      avatar,
      generation: device.generation,
      provider: { doubao_sample_rate: DOUBAO_SAMPLE_RATE_PLACEMENT, real_service: REAL_PROVIDER },
      cubism: false,
      ai_studio: false,
    };
  }

  patchPreferences(device: DeviceActor, input: Record<string, unknown>, owner = false): { revision: number } { return this.repository.transaction(() => this.updatePreferences(device, input, owner)); }
  private updatePreferences(device: DeviceActor, input: Record<string, unknown>, owner: boolean): { revision: number } {
    if (!owner && !this.preferencesWritable(device)) throw new ApplicationError("弱端不能改呈现设置", "forbidden");
    only(input, ["expected_revision", "desired_tts", "desired_avatar", "manual_obeys_quiet", "quiet", ...(owner ? ["profile_id"] as const : [])]);
    const prefs = this.prefs(device.id);
    if (input.expected_revision !== prefs.revision) throw new ApplicationError("偏好已变化", "conflict");
    const desiredTts = input.desired_tts === undefined ? prefs.desired_tts : input.desired_tts === true ? 1 : 0;
    const desiredAvatar = input.desired_avatar === undefined ? prefs.desired_avatar : input.desired_avatar === true ? 1 : 0;
    const obey = input.manual_obeys_quiet === undefined ? prefs.manual_obeys_quiet : input.manual_obeys_quiet === false ? 0 : 1;
    let quiet = prefs.quiet_json;
    if (input.quiet !== undefined) {
      if (input.quiet === null) quiet = null;
      else {
        const rule = input.quiet as QuietRule;
        isQuiet(this.deps.now(), rule);
        quiet = JSON.stringify(rule);
      }
    }
    if (owner && typeof input.profile_id === "string") this.profile(input.profile_id);
    const revision = prefs.revision + 1;
    this.repository.updatePreferences(revision, desiredTts, desiredAvatar, obey, quiet, this.deps.now(), device.id);
    if (owner && typeof input.profile_id === "string") {
      this.repository.selectProfile(input.profile_id, device.id);
    }
    return { revision };
  }

  noteAssistant(input: {
    device: DeviceActor;
    channel: string;
    voice: boolean;
    conversation: string;
    turn: string;
    resultKind: "reply" | "action_result";
    revision: number;
    speech: string;
    text: string;
    bound: boolean;
    confirmationId?: string;
    confirmationPhase?: "pending" | "settled";
    activityIds?: string[];
    activities?: SpeechActivityDep[];
    sources?: SpeechSourceDep[];
    usages?: SpeechUsageDep[];
    confirmationExpiresAt?: number;
  }): string | null {
    return this.repository.transaction(() => this.recordAssistant(input));
  }
  private recordAssistant(input: {
    device: DeviceActor;
    channel: string;
    voice: boolean;
    conversation: string;
    turn: string;
    resultKind: "reply" | "action_result";
    revision: number;
    speech: string;
    text: string;
    bound: boolean;
    confirmationId?: string;
    confirmationPhase?: "pending" | "settled";
    activityIds?: string[];
    activities?: SpeechActivityDep[];
    sources?: SpeechSourceDep[];
    usages?: SpeechUsageDep[];
    confirmationExpiresAt?: number;
  }): string | null {
    const cloud = !SYSTEM_CHANNELS.has(input.channel);
    const spoken = this.projectSpoken(input.device.presentation, input.speech, input.text);
    if (spoken === null) return null;
    const activityIds = input.activities?.map((item) => item.id) ?? input.activityIds;
    const origin: SpeechOrigin = {
      kind: "assistant_reply",
      conversation: input.conversation,
      turn: input.turn,
      result_kind: input.resultKind,
      revision: input.revision,
      bound: input.bound,
      ...(input.confirmationId === undefined ? {} : { confirmation_id: input.confirmationId }),
      ...(input.confirmationPhase === undefined ? {} : { confirmation_phase: input.confirmationPhase }),
      ...(activityIds === undefined || activityIds.length === 0 ? {} : { activity_ids: activityIds }),
      ...(input.activities === undefined || input.activities.length === 0 ? {} : { activities: input.activities }),
      ...(input.sources === undefined || input.sources.length === 0 ? {} : { sources: input.sources }),
      ...(input.usages === undefined || input.usages.length === 0 ? {} : { usages: input.usages }),
      ...(input.confirmationExpiresAt === undefined ? {} : { confirmation_expires_at: input.confirmationExpiresAt }),
    };
    const opaque = this.putRef({
      deviceId: input.device.id,
      origin,
      projection: input.device.presentation,
      spoken,
      revision: input.revision,
      autoEligible: cloud && input.voice && input.channel === "device",
      cloud,
    });
    if (cloud && input.voice && input.channel === "device") {
      this.publishSpeech(input.device.id, {
        type: "presentation.speech",
        intent: "auto",
        generation: input.device.generation,
        opaque_ref: opaque,
        origin: {
          kind: "assistant_reply",
          conversation: input.conversation,
          turn: input.turn,
          result_kind: input.resultKind,
        },
      });
    }
    return opaque;
  }

  onObservation(event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }): void {
    this.repository.transaction(() => this.acceptObservation(event));
  }
  private acceptObservation(event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }): void {
    const key = sourceIdentityKey(event.observation, event.observation.native_id);
    const current = this.repository.attention(key) as
      | { status: string; availability: string; episode_id: string | null }
      | undefined;
    const previous: AttentionState | null = current === undefined ? null : {
      status: current.status,
      availability: current.availability,
      episodeId: current.episode_id,
    };
    const episodeId = randomUUID();
    const step = reduceAttention(previous, {
      status: event.observation.status,
      availability: event.observation.availability,
      changed: event.changed,
    }, episodeId);
    this.repository.upsertAttention(key, step.state.status, step.state.availability, step.state.episodeId, this.deps.now());
    if (!step.opened || step.state.episodeId === null) return;
    const settings = this.repository.hitlSettings() as { hitl_enabled: number; hitl_device_id: string | null };
    if (settings.hitl_enabled !== 1 || settings.hitl_device_id === null) return;
    if (this.deps.deviceReady?.(settings.hitl_device_id) === false) return;
    if (this.deps.sourceAllowed?.(settings.hitl_device_id, key) === false) return;
    const prefs = this.optionalPrefs(settings.hitl_device_id);
    if (prefs === null || prefs.desired_tts !== 1 || prefs.hitl !== 1 || prefs.profile_id === null) return;
    const device = this.deps.device(settings.hitl_device_id);
    if (!device || !this.policyFor(device, prefs, "hitl", "attention").effective_enabled) return;
    const origin: SpeechOrigin = { kind: "attention", source_identity_key: key, episode_id: step.state.episodeId };
    const ref = this.putRef({
      deviceId: settings.hitl_device_id,
      origin,
      projection: "summary",
      spoken: HITL_PHRASE,
      revision: 1,
      autoEligible: true,
      cloud: true,
    });
    try {
      const created = this.insertJob({
        deviceId: settings.hitl_device_id,
        nonce: null,
        fingerprint: fingerprint({ kind: "hitl", episode: step.state.episodeId }),
        intent: "hitl",
        origin,
        ref,
        spoken: HITL_PHRASE,
        projection: "summary",
        revision: 1,
        clientGeneration: 0,
        auto: true,
        prefs,
        generation: device.generation,
      });
      if (created.state === "queued") {
        this.publishSpeech(settings.hitl_device_id, {
          type: "presentation.speech",
          intent: "hitl",
          generation: device.generation,
          job_id: created.id,
          client_generation: created.client_generation,
          origin: { kind: "attention", episode_id: step.state.episodeId, source_identity_key: key },
        });
      }
    } catch {
      // 语音意图失败不能回滚已经接受的来源观测。
    }
  }

  async createFromRef(device: DeviceActor, input: Record<string, unknown>, intent: "auto" | "manual" | "preview"): Promise<JobRow> {
    this.sweep();
    const prefs = this.prefs(device.id);
    const profileId = prefs.profile_id;
    if (profileId === null) throw new ApplicationError("未配置语音服务", "conflict");
    const profile = this.profile(profileId);
    let spoken = PREVIEW_PHRASE;
    let origin: SpeechOrigin = { kind: "preview", phrase_id: PREVIEW_PHRASE_ID };
    let revision = 0;
    let auto = false;
    let projection = device.presentation;
    if (intent !== "preview") {
      const ref = this.ref(String(input.opaque_ref ?? ""), device.id);
      origin = JSON.parse(ref.origin_json) as SpeechOrigin;
      this.checkOrigin(device, origin, ref.authorization_key, ref.projection);
      if (ref.cloud_allowed !== 1) throw new ApplicationError("系统渠道不再云合成", "conflict");
      if (intent === "auto" && ref.auto_eligible !== 1) throw new ApplicationError("该结果不会自动朗读", "conflict");
      if (intent === "auto" && ref.content_revision !== JSON.parse(ref.origin_json).revision && origin.kind === "assistant_reply") {
        throw new ApplicationError("内容已变化", "conflict");
      }
      spoken = ref.spoken_text;
      revision = ref.content_revision;
      projection = ref.projection === "summary" || ref.projection === "full" || ref.projection === "silent" ? ref.projection : device.presentation;
      auto = intent === "auto";
    }
    const contentClass = originClass(origin);
    const decision = this.policyFor(device, prefs, intent === "preview" ? "preview" : intent === "auto" ? "auto" : "manual", contentClass);
    if (!decision.effective_enabled) throw new ApplicationError(decision.reason, "conflict");
    const nonce = typeof input.nonce === "string" ? input.nonce : null;
    if (nonce !== null && !/^[A-Za-z0-9_-]{8,80}$/.test(nonce)) throw new ApplicationError("nonce 无效", "invalid");
    const clientGeneration = Number(input.client_generation ?? 0);
    if (!Number.isInteger(clientGeneration) || clientGeneration < 0) throw new ApplicationError("client_generation 无效", "invalid");
    const bodyFingerprint = fingerprint({ intent, origin, nonce, clientGeneration, profile: profile.id, profileRevision: profile.revision });
    const created = this.repository.transaction(() => this.insertJob({
      deviceId: device.id,
      nonce,
      fingerprint: bodyFingerprint,
      intent,
      origin,
      ref: "",
      spoken,
      projection,
      revision,
      clientGeneration,
      auto,
      prefs,
      generation: device.generation,
    }));
    void this.pump().catch(() => undefined);
    return created;
  }

  pump(): Promise<void> {
    if (this.pumping) return this.pumping;
    this.pumping = this.drain().finally(() => { this.pumping = null; });
    return this.pumping;
  }

  private async drain(): Promise<void> {
    while (!this.stopping) {
      const row = this.repository.nextQueued() as { id: string } | undefined;
      if (!row) return;
      await this.submit(row.id);
    }
  }

  start(device: DeviceActor, jobId: string, clientGeneration: number): Record<string, unknown> {
    const job = this.authorizedJob(device, jobId);
    if (job.client_generation !== clientGeneration) throw new ApplicationError("播放代际不一致", "conflict");
    if (job.binding_generation !== device.generation) throw new ApplicationError("授权已变化", "conflict");
    if (job.playback === "cancelled" || job.playback === "done" || job.playback === "expired") throw new ApplicationError("播放已结束", "conflict");
    if (job.state !== "ready") throw new ApplicationError("音频尚未就绪", "conflict");
    const now = this.deps.now();
    return this.repository.transaction(() => {
      const current = this.ownedJob(device.id, jobId);
      if (current.start_consumed === 1) {
        return { fence_id: current.fence_id, expires_at: current.fence_expires_at, may_play: false, playback: current.playback };
      }
      const fence = id32();
      this.repository.commitPlaybackStart(fence, now + FENCE_MS, now, jobId);
      return { fence_id: fence, expires_at: now + FENCE_MS, issued_at: now, may_play: true, playback: "start_committed" };
    });
  }

  renew(device: DeviceActor, jobId: string, fenceId: string): { fence_id: string; expires_at: number; issued_at: number } {
    const job = this.authorizedJob(device, jobId);
    const now = this.deps.now();
    if (job.fence_id !== fenceId || job.fence_expires_at === null || job.fence_expires_at <= now) throw new ApplicationError("播放许可已失效", "conflict");
    if (job.created_at + FENCE_MAX_MS < now + FENCE_MS) throw new ApplicationError("播放许可已达上限", "conflict");
    if (job.playback !== "start_committed" && job.playback !== "playing") throw new ApplicationError("播放已结束", "conflict");
    const expires = now + FENCE_MS;
    this.repository.renewFence(expires, now, jobId, fenceId);
    return { fence_id: fenceId, expires_at: expires, issued_at: now };
  }

  cancel(deviceId: string, jobId: string): { state: string; playback: string } {
    const job = this.ownedJob(deviceId, jobId);
    this.inflight.get(jobId)?.abort();
    const now = this.deps.now();
    if (job.state === "queued") this.release(job, "cancelled");
    else this.repository.cancelPlayback(now, jobId);
    const next = this.ownedJob(deviceId, jobId);
    return { state: next.state, playback: next.playback };
  }

  reportPlayback(deviceId: string, jobId: string, state: string): { playback: string } {
    if (!["playing", "done", "playback_unknown", "cancelled"].includes(state)) throw new ApplicationError("播放状态无效", "invalid");
    const job = this.ownedJob(deviceId, jobId);
    if (job.start_consumed !== 1) throw new ApplicationError("尚未取得播放许可", "conflict");
    if (["done", "cancelled", "expired", "playback_unknown"].includes(job.playback)) {
      if (state !== job.playback) throw new ApplicationError("播放已结束", "conflict");
      return { playback: job.playback };
    }
    if (state === "playing" && (job.fence_expires_at ?? 0) <= this.deps.now()) throw new ApplicationError("播放许可已失效", "conflict");
    this.repository.setPlayback(state, this.deps.now(), jobId);
    return { playback: state };
  }

  audioBytes(deviceId: string, jobId: string): Buffer {
    const job = this.authorizedJob(this.currentDevice(deviceId), jobId);
    if (job.state !== "ready" || job.audio_rel === null) throw new ApplicationError("音频不存在", "not_found");
    if (job.created_at + REF_TTL_MS < this.deps.now()) throw new ApplicationError("音频已过期", "gone");
    const file = this.repository.audio(jobId) as { bytes: Buffer } | undefined;
    if (file === undefined) throw new ApplicationError("音频不存在", "not_found");
    return file.bytes;
  }

  envelope(deviceId: string, jobId: string): Record<string, unknown> {
    const job = this.authorizedJob(this.currentDevice(deviceId), jobId);
    if (job.envelope_json === null) throw new ApplicationError("包络不存在", "not_found");
    return JSON.parse(job.envelope_json) as Record<string, unknown>;
  }

  async importAvatar(bytes: Buffer): Promise<{ id: string; version: number; staged: true; variants: string[] }> { return this.avatars.import(bytes); }
  publishAvatar(id: string): { id: string; version: number } { return this.avatars.publish(id); }
  grantAvatar(avatarId: string, deviceId: string): { granted: true; version: number; variant: string } { return this.avatars.grant(avatarId, deviceId); }
  manifest(deviceId: string, avatarId: string): Record<string, unknown> { return this.avatars.manifest(deviceId, avatarId); }
  avatarFile(deviceId: string, avatarId: string, name: string): Buffer { return this.avatars.file(deviceId, avatarId, name); }

  private publishSpeech(deviceId: string, event: Record<string, unknown>): void {
    const before = this.deps.device(deviceId);
    if (!before) return;
    const authority = this.authority(before);
    this.repository.afterCommit(() => {
      const current = this.deps.device(deviceId);
      if (this.stopping || !current?.active || !current.parentActive || current.presentation === "silent" || this.authority(current) !== authority || event.generation !== current.generation) return;
      this.deps.onSpeech?.(deviceId, event);
    });
  }

  private async submit(id: string): Promise<void> {
    const claimed = this.repository.transaction(() => this.claim(id));
    if (!claimed) return;
    const job = this.job(id);
    if (job === null) return;
    const controller = new AbortController();
    this.inflight.set(id, controller);
    try {
      const prepared = this.media.prepare(job, this.profile(job.profile_id));
      this.sent.add(id);
      const response = await this.media.exchange(prepared, controller.signal);
      if (controller.signal.aborted) {
        this.mark(id, "cancelled", "cancelled");
        return;
      }
      if (response.status !== 200) {
        this.mark(id, response.status === 429 || response.status >= 500 ? "upstream_unknown" : "failed", response.status === 429 || response.status >= 500 ? "upstream_unknown" : "provider_rejected");
        return;
      }
      this.authorizedJob(this.currentDevice(job.device_id), id);
      const audio = this.media.decode(this.profile(job.profile_id), response);
      this.storeAudio(id, audio.wav, audio.envelope, audio.sampleRate, audio.sampleRateSource);
    } catch (error) {
      if (controller.signal.aborted) this.mark(id, "cancelled", "cancelled");
      else this.mark(id, this.sent.has(id) ? "upstream_unknown" : "failed", error instanceof ApplicationError ? "provider_rejected" : "upstream_unknown");
    } finally {
      this.inflight.delete(id);
      this.sent.delete(id);
    }
  }

  private claim(id: string): boolean {
    const job = this.job(id);
    if (job === null || job.state !== "queued") return false;
    if (this.deps.now() - job.created_at > JOB_FRESH_MS) {
      this.release(job, "expired");
      return false;
    }
    try { this.authorizedJob(this.currentDevice(job.device_id), id); }
    catch { this.release(job, "cancelled"); return false; }
    const changed = this.repository.claimSubmission(this.deps.now(), id);
    if (changed.changes !== 1) return false;
    this.repository.consumeBudget(Buffer.byteLength(job.spoken_text), Buffer.byteLength(job.spoken_text), job.profile_id, job.device_id);
    return true;
  }

  private storeAudio(id: string, wav: Buffer, envelope: EnergyEnvelope, sampleRate: number, sampleRateSource: string): void { this.repository.transaction(() => this.persistAudio(id, wav, envelope, sampleRate, sampleRateSource)); }
  private persistAudio(id: string, wav: Buffer, envelope: EnergyEnvelope, sampleRate: number, sampleRateSource: string): void {
    const used = this.repository.audioStorageBytes() as { n: number };
    if (used.n + wav.length > 32 * 1024 * 1024) {
      this.mark(id, "failed", "resource_cap");
      return;
    }
    const now = this.deps.now();
    this.repository.insertAudio(id, wav);
    this.repository.readyAudio(`audio/${id}.wav`, wav.length, JSON.stringify(envelope), sampleRate, sampleRateSource, wav.length, now, id);
  }

  private mark(id: string, state: string, code: string): void {
    this.repository.markSubmitting(state, code, this.deps.now(), id);
  }

  private insertJob(input: {
    deviceId: string; nonce: string | null; fingerprint: string; intent: string; origin: SpeechOrigin; ref: string;
    spoken: string; projection: string; revision: number; clientGeneration: number; auto: boolean; prefs: PrefsRow; generation: number;
  }): JobRow {
    const profile = this.profile(input.prefs.profile_id ?? "");
    const spoken = utf8Bound(input.spoken).text;
    const contentHash = createHash("sha256").update(spoken).digest("hex");
    if (input.nonce !== null) {
      const prior = this.repository.jobByNonce(input.deviceId, input.nonce) as JobRow | undefined;
      if (prior) {
        if (prior.body_fingerprint !== input.fingerprint) throw new ApplicationError("nonce 冲突", "conflict");
        return this.authorizedJob(this.currentDevice(input.deviceId), prior.id);
      }
    }
    const material = input.auto ? originAutoMaterial(input.origin) : null;
    const autoKey = material === null ? null : createHmac("sha256", this.media.secrets.get("install-key")).update(material).digest("hex");
    if (autoKey !== null) {
      const prior = this.repository.jobByAutoKey(autoKey) as JobRow | undefined;
      if (prior) {
        if (prior.device_id !== input.deviceId) throw new ApplicationError("自动意图已存在", "conflict");
        return this.authorizedJob(this.currentDevice(input.deviceId), prior.id);
      }
    }
    const grant = this.repository.grantGeneration(profile.id, input.deviceId) as { generation: number } | undefined;
    if (grant === undefined) throw new ApplicationError("profile_use_denied", "conflict");
    if (input.generation !== 0 && input.generation !== grant.generation) throw new ApplicationError("授权已变化", "conflict");
    const generation = grant.generation;
    const reserved = this.repository.reserveBudget(Buffer.byteLength(spoken), profile.id, input.deviceId, Buffer.byteLength(spoken));
    if (reserved.changes !== 1) throw new ApplicationError("budget_exhausted", "conflict");
    const id = id32();
    const now = this.deps.now();
    this.repository.insertJob(id, input.deviceId, input.nonce, input.fingerprint, autoKey, input.intent, JSON.stringify(input.origin), profile.id, profile.revision, input.prefs.revision, input.revision, generation, input.clientGeneration, input.projection, spoken, contentHash, now, now);
    this.repository.bindJobAuthority(this.authority(this.currentDevice(input.deviceId)), id);
    const created = this.job(id);
    if (created === null) throw new ApplicationError("作业不存在", "not_found");
    return created;
  }

  private release(job: JobRow, state: string): void { this.repository.transaction(() => this.releaseQueued(job, state)); }
  private releaseQueued(job: JobRow, state: string): void {
    this.repository.releaseBudget(Buffer.byteLength(job.spoken_text), job.profile_id, job.device_id);
    this.repository.releaseQueued(state, state, this.deps.now(), job.id);
  }

  private policyFor(device: DeviceActor, prefs: PrefsRow, trigger: "auto" | "manual" | "preview" | "hitl", content: ContentClass, reserved = false) {
    const profile = prefs.profile_id === null ? null : this.optionalProfile(prefs.profile_id);
    const grant = profile === null ? undefined : this.repository.grant(profile.id, device.id) as GrantRow | undefined;
    const classes = grant === undefined ? [] : JSON.parse(grant.classes) as string[];
    const egress = content === "preview" ? grant !== undefined : classes.includes(content);
    const quiet = isQuiet(this.deps.now(), quietOf(prefs.quiet_json));
    return decide({
      configured: profile !== null && (profile.credential_ref !== null || profile.auth_mode === "none"),
      desired: trigger === "hitl" ? prefs.desired_tts === 1 && prefs.hitl === 1 : prefs.desired_tts === 1,
      active: device.active,
      parentActive: device.parentActive,
      presentation: device.presentation,
      profileUse: grant !== undefined && grant.generation === device.generation && grant.binding_id === device.bindingId,
      egress,
      budget: grant !== undefined && (reserved || (grant.used_calls + grant.reserved_calls < grant.max_calls && grant.used_bytes + grant.reserved_bytes < grant.max_bytes)),
      quiet,
      manualObeysQuiet: prefs.manual_obeys_quiet === 1,
      trigger,
      platform: true,
    });
  }

  private projectSpoken(presentation: DeviceActor["presentation"], speech: string, text: string): string | null {
    if (presentation === "silent") return null;
    if (presentation === "summary") return SUMMARY_SPOKEN;
    const chosen = speech.trim() !== "" ? speech : text;
    if (chosen.trim() === "") return null;
    return utf8Bound(chosen).text;
  }

  private putRef(input: { deviceId: string; origin: SpeechOrigin; projection: string; spoken: string; revision: number; autoEligible: boolean; cloud: boolean }): string {
    const opaque = id32();
    this.repository.insertReference(opaque, input.deviceId, JSON.stringify(input.origin), input.projection, input.spoken, createHash("sha256").update(input.spoken).digest("hex"), input.revision, input.autoEligible ? 1 : 0, input.cloud ? 1 : 0, this.deps.now() + REF_TTL_MS);
    this.repository.bindReferenceAuthority(this.authority(this.currentDevice(input.deviceId)), opaque);
    return opaque;
  }

  references(device: DeviceActor): Array<Record<string, unknown>> {
    this.repository.expireReferences(this.deps.now());
    for (const item of this.deps.listAgent?.(device.id) ?? []) {
      if (item.state !== "completed" || item.result.trim() === "") continue;
      const spoken = this.projectSpoken(device.presentation, "", item.result);
      if (spoken === null) continue;
      const origin: SpeechOrigin = { kind: "agent_result", message_id: item.messageId, result_revision: item.revision };
      const existing = this.repository.referenceByOrigin(device.id, JSON.stringify(origin));
      if (existing === undefined) {
        this.putRef({ deviceId: device.id, origin, projection: device.presentation, spoken, revision: item.revision, autoEligible: false, cloud: true });
      }
    }
    const rows = this.repository.references(device.id) as Array<{ opaque_ref: string; origin_json: string; expires_at: number }>;
    return rows.filter((row) => {
      const ref = this.ref(row.opaque_ref, device.id);
      try { this.checkOrigin(device, JSON.parse(ref.origin_json) as SpeechOrigin, ref.authorization_key, ref.projection); return true; }
      catch { return false; }
    }).map((row) => ({ opaque_ref: row.opaque_ref, origin: JSON.parse(row.origin_json) as SpeechOrigin, expires_at: row.expires_at }));
  }

  private prefs(deviceId: string): PrefsRow {
    const existing = this.optionalPrefs(deviceId);
    const device = this.currentDevice(deviceId);
    if (existing && existing.binding_id === device.bindingId) return existing;
    if (existing) this.repository.deletePreferences(deviceId);
    this.repository.createPreferences(deviceId, this.deps.now());
    this.repository.bindPreferences(device.bindingId, deviceId);
    const created = this.optionalPrefs(deviceId);
    if (created === null) throw new ApplicationError("偏好不存在", "internal");
    return created;
  }

  private optionalPrefs(deviceId: string): PrefsRow | null {
    return this.repository.preferences(deviceId) as PrefsRow | undefined ?? null;
  }

  private preferencesWritable(device: DeviceActor): boolean {
    return device.authClass !== "weak" && device.formFactor !== "iot" && device.formFactor !== "wearable";
  }

  publicPrefs(device: DeviceActor): Record<string, unknown> {
    const prefs = this.prefs(device.id);
    const decision = this.policyFor(device, prefs, "auto", "assistant_reply");
    return { revision: prefs.revision, preferences_writable: this.preferencesWritable(device), ...decision, desired_avatar: prefs.desired_avatar === 1, avatar: this.avatarState(device, prefs) };
  }

  private avatarState(device: DeviceActor, prefs: PrefsRow): Record<string, unknown> {
    const grant = prefs.avatar_id === null ? undefined : this.avatars.state(prefs.avatar_id, device.id, device.bindingId);
    return {
      configured: prefs.avatar_id !== null,
      id: prefs.avatar_id,
      version: grant?.version ?? 0,
      variant: grant?.variant ?? "",
      desired_enabled: prefs.desired_avatar === 1,
      effective_enabled: prefs.desired_avatar === 1 && prefs.avatar_id !== null && grant !== undefined && grant.version > 0 && device.presentation !== "silent",
      reason: prefs.avatar_id === null ? "not_configured" : prefs.desired_avatar === 1 ? "ready" : "disabled",
    };
  }

  private profile(id: string): ProfileRow {
    const row = this.optionalProfile(id);
    if (row === null) throw new ApplicationError("profile 不存在", "not_found");
    if (row.revoked === 1) throw new ApplicationError("profile 已撤销", "conflict");
    if (!ADAPTERS.includes(row.adapter)) throw new ApplicationError("adapter 无效", "invalid");
    return row;
  }

  private optionalProfile(id: string): ProfileRow | null {
    return this.repository.profile(id) as ProfileRow | undefined ?? null;
  }

  private ref(opaque: string, deviceId: string): RefRow {
    const row = this.repository.liveReference(opaque, deviceId, this.deps.now()) as RefRow | undefined;
    if (row === undefined) throw new ApplicationError("引用不存在", "not_found");
    return row;
  }

  private job(id: string): JobRow | null {
    return this.repository.job(id) as JobRow | undefined ?? null;
  }

  private currentDevice(id: string): DeviceActor {
    const device = this.deps.device(id);
    if (!device) throw new ApplicationError("设备授权已失效", "forbidden");
    return device;
  }

  private authority(device: DeviceActor): string {
    return fingerprint([device.bindingId, device.generation, device.authorizationKey ?? "", device.presentation]);
  }

  private checkOrigin(device: DeviceActor, origin: SpeechOrigin, authority: string, projection: string): void {
    if (!device.active || !device.parentActive || authority !== this.authority(device) || device.presentation === "silent" || (projection === "full" && device.presentation !== "full")) throw new ApplicationError("授权或投影已变化", "conflict");
    if (origin.kind === "assistant_reply") {
      if (origin.bound !== true && origin.bound !== false) throw new ApplicationError("缺少原对象绑定", "forbidden");
      if (origin.confirmation_id !== undefined) {
        const live = this.deps.confirmationState?.(device.id, origin.conversation, origin.confirmation_id) ?? null;
        if (this.deps.confirmationState !== undefined) {
          if (live === null) throw new ApplicationError("确认已失效", "conflict");
          if (origin.confirmation_phase === "pending" && (live.phase !== "pending" || live.superseded || live.expiresAt <= this.deps.now())) throw new ApplicationError("确认已失效", "conflict");
          if (origin.confirmation_phase === "settled" && live.phase !== "settled") throw new ApplicationError("确认已失效", "conflict");
        } else if (origin.confirmation_phase === "pending" && origin.confirmation_expires_at !== undefined && origin.confirmation_expires_at <= this.deps.now()) {
          throw new ApplicationError("确认已过期", "conflict");
        }
      }
      if (origin.bound === true) {
        const activities = origin.activities ?? [];
        const sources = origin.sources ?? [];
        const usages = origin.usages ?? [];
        const legacyIds = activities.length === 0 ? origin.activity_ids ?? [] : [];
        if (activities.length + sources.length + usages.length + legacyIds.length === 0) throw new ApplicationError("原对象缺失", "forbidden");
        for (const activity of activities) {
          if (this.deps.activityEvidence !== undefined) {
            const current = this.deps.activityEvidence(device.id, activity.id);
            if (current === null) throw new ApplicationError("原对象不可读", "forbidden");
            if (activity.updated_at !== "" && current.updated_at !== activity.updated_at) throw new ApplicationError("原对象已变化", "conflict");
            if (activity.presentation !== "" && current.presentation !== activity.presentation) throw new ApplicationError("投影已变化", "conflict");
          } else if (this.deps.activityVisible?.(device.id, activity.id) !== true) throw new ApplicationError("原对象不可读", "forbidden");
        }
        for (const activityId of legacyIds) {
          const visible = this.deps.activityEvidence !== undefined
            ? this.deps.activityEvidence(device.id, activityId) !== null
            : this.deps.activityVisible?.(device.id, activityId) === true;
          if (!visible) throw new ApplicationError("原对象不可读", "forbidden");
        }
        for (const source of sources) {
          const current = this.deps.sourceEvidence?.(device.id, source.key) ?? null;
          if (current === null || current.observed_at !== source.observed_at || current.status !== source.status) throw new ApplicationError("原对象已变化", "conflict");
        }
        for (const usage of usages) {
          const current = this.deps.usageEvidence?.(device.id, usage.id) ?? null;
          if (current === null || current.observed_at !== usage.observed_at) throw new ApplicationError("原对象已变化", "conflict");
        }
      }
    }
    if (origin.kind === "agent_result") {
      const message = this.deps.getAgent?.(device.id, origin.message_id) ?? null;
      if (message === null || message.state !== "completed" || message.revision !== origin.result_revision) throw new ApplicationError("原对象不可读", "forbidden");
    }
    if (origin.kind === "attention") {
      const current = this.repository.attentionEpisode(origin.source_identity_key) as { episode_id: string; status: string; availability: string } | undefined;
      if (!this.deps.sourceAllowed?.(device.id, origin.source_identity_key) || current?.episode_id !== origin.episode_id || current?.status !== "needs_attention" || current.availability !== "healthy") throw new ApplicationError("提醒已失效", "conflict");
    }
  }

  private authorizedJob(device: DeviceActor, id: string): JobRow {
    const job = this.ownedJob(device.id, id);
    const origin = JSON.parse(job.origin_json) as SpeechOrigin;
    this.checkOrigin(device, origin, job.authorization_key, job.projection);
    const prefs = this.prefs(device.id);
    if (job.created_at + REF_TTL_MS <= this.deps.now() || prefs.revision !== job.prefs_revision || prefs.profile_id !== job.profile_id || this.profile(job.profile_id).revision !== job.profile_revision) throw new ApplicationError("作业已失效", "conflict");
    const decision = this.policyFor(device, prefs, job.intent as "auto" | "manual" | "preview" | "hitl", originClass(origin), true);
    if (!decision.effective_enabled) throw new ApplicationError(decision.reason, "conflict");
    return job;
  }

  sweep(): void {
    const now = this.deps.now();
    this.repository.expirePlayback(now, now);
    const stale = this.repository.queuedThrough(now - JOB_FRESH_MS) as JobRow[];
    for (const job of stale) this.release(job, "expired");
    this.repository.expireReferencesInclusive(now);
    this.repository.expireAudio(now - REF_TTL_MS);
    this.repository.redactJobs(now - REF_TTL_MS);
  }

  private ownedJob(deviceId: string, id: string): JobRow {
    const row = this.job(id);
    if (row === null || row.device_id !== deviceId) throw new ApplicationError("作业不存在", "not_found");
    return row;
  }

  openJobs(device: DeviceActor): Array<Record<string, unknown>> {
    const rows = this.repository.openJobs(device.id) as JobRow[];
    const visible: Array<Record<string, unknown>> = [];
    for (const job of rows) {
      try {
        this.authorizedJob(device, job.id);
        visible.push({ ...this.publicJob(job), client_generation: job.client_generation, origin: JSON.parse(job.origin_json) as SpeechOrigin });
      } catch {
        // 已失效的作业不出现在发现列表里。
      }
    }
    return visible;
  }

  publicJob(job: JobRow): Record<string, unknown> {
    return {
      id: job.id,
      state: job.state,
      playback: job.playback,
      intent: job.intent,
      cost: { calls: job.cost_calls, bytes: job.cost_bytes, amount: job.cost_calls > 0 ? "unknown" : null },
      error: job.error_code,
      sample_rate_source: job.sample_rate_source,
      real_service: REAL_PROVIDER,
    };
  }
}
