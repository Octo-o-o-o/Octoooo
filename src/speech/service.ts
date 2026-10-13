import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { lookup } from "node:dns/promises";
import { ClientError } from "../client-error.js";
import { sourceIdentityKey, type SourceObservation, type SourceStatus } from "../source-observations.js";
import { inspectIsolated } from "../avatars/isolate.js";
import { reduceAttention, type AttentionState } from "./attention.js";
import {
  ADAPTERS,
  DOUBAO_RESOURCE,
  DOUBAO_SAMPLE_RATE_PLACEMENT,
  DOUBAO_VOICE,
  FENCE_MAX_MS,
  FENCE_MS,
  HITL_PHRASE,
  JOB_FRESH_MS,
  PCM_SAMPLE_RATE,
  PRESENTATION_CONTRACT,
  PREVIEW_PHRASE,
  PREVIEW_PHRASE_ID,
  PRODUCTS,
  PROVIDER_MAX_BYTES,
  PROVIDER_TIMEOUT_MS,
  REAL_PROVIDER,
  REF_TTL_MS,
  SUMMARY_SPOKEN,
  SYSTEM_CHANNELS,
  originAutoMaterial,
  originClass,
  type ContentClass,
  type SpeechAdapter,
  type SpeechOrigin,
} from "./contract.js";
import { pinEndpoint, pinnedRequest, validateRegistration, type DnsLookup } from "./endpoint.js";
import { decide, isQuiet, type QuietRule } from "./policy.js";
import { SecretStore } from "./secrets.js";
import { doubaoBody, DoubaoSseDecoder, openAiBody, validateSpeechBytes } from "./sse.js";
import { utf8Bound } from "./utf8.js";
import { energyEnvelope, pcmToWav } from "./wav.js";
import { presentationRoute } from "./routes.js";

export interface DeviceActor {
  id: string;
  presentation: "silent" | "summary" | "full";
  active: boolean;
  parentActive: boolean;
  generation: number;
  bindingId: string;
  authClass: "weak" | "strong";
  formFactor: string;
}

export interface AgentSpeech {
  messageId: string;
  state: string;
  result: string;
  revision: number;
}

export interface SpeechTransportResult {
  status: number;
  contentType: string;
  body: Buffer;
}

export interface PresentationDeps {
  now(): number;
  mediaRoot: string;
  lookup?: DnsLookup;
  transport?: (request: { headers: Record<string, string>; body: Buffer; signal: AbortSignal; endpoint: string; adapter: SpeechAdapter }) => Promise<SpeechTransportResult>;
  listAgent?: (deviceId: string) => AgentSpeech[];
  deviceReady?: (deviceId: string) => boolean;
  sourceAllowed?: (deviceId: string, sourceKey: string) => boolean;
}

export interface HandleInput {
  method: string;
  path: string;
  actor: { kind: "owner" } | { kind: "device"; device: DeviceActor };
  json: Record<string, unknown> | null;
  raw: Buffer | null;
  range?: string;
}

interface ProfileRow {
  id: string;
  revision: number;
  adapter: SpeechAdapter;
  endpoint: string;
  auth_mode: "api-key" | "bearer" | "none";
  voice: string;
  model: string;
  allow_lan: number;
  allow_loopback: number;
  credential_ref: string | null;
}

interface PrefsRow {
  device_id: string;
  revision: number;
  desired_tts: number;
  desired_avatar: number;
  profile_id: string | null;
  avatar_id: string | null;
  quiet_json: string | null;
  manual_obeys_quiet: number;
  hitl: number;
}

interface GrantRow {
  profile_id: string;
  device_id: string;
  generation: number;
  classes: string;
  max_calls: number;
  max_bytes: number;
  used_calls: number;
  reserved_calls: number;
  used_bytes: number;
}

interface JobRow {
  id: string;
  device_id: string;
  nonce: string | null;
  body_fingerprint: string;
  auto_key: string | null;
  intent: string;
  origin_json: string;
  profile_id: string;
  profile_revision: number;
  prefs_revision: number;
  content_revision: number;
  binding_generation: number;
  client_generation: number;
  projection: string;
  spoken_text: string;
  content_hash: string;
  state: string;
  playback: string;
  start_consumed: number;
  may_play_issued: number;
  fence_id: string | null;
  fence_expires_at: number | null;
  audio_rel: string | null;
  audio_bytes: number | null;
  envelope_json: string | null;
  sample_rate: number | null;
  sample_rate_source: string | null;
  cost_calls: number;
  cost_bytes: number | null;
  cost_amount: string | null;
  error_code: string | null;
  created_at: number;
  updated_at: number;
}

interface RefRow {
  opaque_ref: string;
  device_id: string;
  origin_json: string;
  projection: string;
  spoken_text: string;
  content_hash: string;
  content_revision: number;
  auto_eligible: number;
  cloud_allowed: number;
  expires_at: number;
}

const FORBIDDEN = new Set(["text", "url", "headers", "key", "authorization", "api_key", "speech", "token"]);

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

function only(record: Record<string, unknown>, keys: string[]): void {
  for (const key of Object.keys(record)) {
    if (FORBIDDEN.has(key) || !keys.includes(key)) throw new ClientError("请求字段无效");
  }
}

function quietOf(raw: string | null): QuietRule | null {
  if (raw === null || raw === "") return null;
  const value = JSON.parse(raw) as QuietRule;
  return value;
}

export class PresentationService {
  private readonly secrets: SecretStore;
  private readonly inflight = new Map<string, AbortController>();
  private readonly sent = new Set<string>();
  private pumping = false;

  constructor(private readonly db: Database.Database, private readonly deps: PresentationDeps) {
    mkdirSync(deps.mediaRoot, { recursive: true });
    this.secrets = new SecretStore(join(deps.mediaRoot, "secrets"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS presentation_profiles (
        id TEXT PRIMARY KEY, revision INTEGER NOT NULL, adapter TEXT NOT NULL, endpoint TEXT NOT NULL,
        auth_mode TEXT NOT NULL, voice TEXT NOT NULL, model TEXT NOT NULL, allow_lan INTEGER NOT NULL,
        allow_loopback INTEGER NOT NULL, credential_ref TEXT
      );
      CREATE TABLE IF NOT EXISTS presentation_grants (
        profile_id TEXT NOT NULL, device_id TEXT NOT NULL, generation INTEGER NOT NULL, classes TEXT NOT NULL,
        max_calls INTEGER NOT NULL, max_bytes INTEGER NOT NULL, used_calls INTEGER NOT NULL DEFAULT 0,
        reserved_calls INTEGER NOT NULL DEFAULT 0, used_bytes INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(profile_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS presentation_prefs (
        device_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, desired_tts INTEGER NOT NULL DEFAULT 0,
        desired_avatar INTEGER NOT NULL DEFAULT 0, profile_id TEXT, avatar_id TEXT, quiet_json TEXT,
        manual_obeys_quiet INTEGER NOT NULL DEFAULT 1, hitl INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1), hitl_enabled INTEGER NOT NULL DEFAULT 0, hitl_device_id TEXT
      );
      CREATE TABLE IF NOT EXISTS presentation_jobs (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL, nonce TEXT, body_fingerprint TEXT NOT NULL, auto_key TEXT,
        intent TEXT NOT NULL, origin_json TEXT NOT NULL, profile_id TEXT NOT NULL, profile_revision INTEGER NOT NULL,
        prefs_revision INTEGER NOT NULL, content_revision INTEGER NOT NULL, binding_generation INTEGER NOT NULL,
        client_generation INTEGER NOT NULL, projection TEXT NOT NULL, spoken_text TEXT NOT NULL, content_hash TEXT NOT NULL,
        state TEXT NOT NULL, playback TEXT NOT NULL, start_consumed INTEGER NOT NULL DEFAULT 0,
        may_play_issued INTEGER NOT NULL DEFAULT 0, fence_id TEXT, fence_expires_at INTEGER, audio_rel TEXT,
        audio_bytes INTEGER, envelope_json TEXT, sample_rate INTEGER, sample_rate_source TEXT,
        cost_calls INTEGER NOT NULL DEFAULT 0, cost_bytes INTEGER, cost_amount TEXT, error_code TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS presentation_job_nonce ON presentation_jobs(device_id, nonce);
      CREATE UNIQUE INDEX IF NOT EXISTS presentation_job_auto ON presentation_jobs(auto_key) WHERE auto_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS presentation_attention (
        source_key TEXT PRIMARY KEY, status TEXT NOT NULL, availability TEXT NOT NULL, episode_id TEXT, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_refs (
        opaque_ref TEXT PRIMARY KEY, device_id TEXT NOT NULL, origin_json TEXT NOT NULL, projection TEXT NOT NULL,
        spoken_text TEXT NOT NULL, content_hash TEXT NOT NULL, content_revision INTEGER NOT NULL,
        auto_eligible INTEGER NOT NULL, cloud_allowed INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_avatars (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, tier TEXT NOT NULL, manifest_json TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_files (
        avatar_id TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(avatar_id, name)
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_grants (
        avatar_id TEXT NOT NULL, device_id TEXT NOT NULL, PRIMARY KEY(avatar_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS presentation_audio (job_id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
    `);
    this.db.prepare("INSERT INTO presentation_settings(id, hitl_enabled, hitl_device_id) VALUES (1, 0, NULL) ON CONFLICT(id) DO NOTHING").run();
    const keyPath = "install-key";
    try {
      this.secrets.get(keyPath);
    } catch {
      this.secrets.put(keyPath, randomBytes(32));
    }
  }

  recover(): void {
    const now = this.deps.now();
    this.db.prepare("UPDATE presentation_jobs SET state='upstream_unknown', error_code='restarted', cost_amount='unknown', updated_at=? WHERE state='submitting'").run(now);
    const stale = this.db.prepare("SELECT * FROM presentation_jobs WHERE state='queued' AND created_at < ?").all(now - JOB_FRESH_MS) as JobRow[];
    for (const job of stale) this.release(job, "expired");
    this.db.prepare("DELETE FROM presentation_refs WHERE expires_at <= ?").run(now);
  }

  products(): typeof PRODUCTS {
    return PRODUCTS;
  }

  saveProfile(input: Record<string, unknown>): { id: string; revision: number; real_service: typeof REAL_PROVIDER } {
    only(input, ["adapter", "endpoint", "auth_mode", "voice", "model", "allow_lan", "allow_loopback"]);
    const adapter = input.adapter;
    if (adapter !== "doubao-v3-sse" && adapter !== "openai-speech-binary-v1") throw new ClientError("adapter 无效");
    const auth = input.auth_mode;
    if (adapter === "doubao-v3-sse" && auth !== "api-key") throw new ClientError("豆包首轮只接受 X-Api-Key");
    if (adapter === "openai-speech-binary-v1" && auth !== "bearer" && auth !== "none") throw new ClientError("兼容接口鉴权无效");
    if (typeof input.endpoint !== "string" || typeof input.voice !== "string" || typeof input.model !== "string") throw new ClientError("profile 字段无效");
    const allowLan = input.allow_lan === true;
    const allowLoopback = input.allow_loopback === true;
    validateRegistration({ adapter, endpoint: input.endpoint, allowLan, allowLoopback });
    const id = id32();
    this.db.prepare(`INSERT INTO presentation_profiles
      (id, revision, adapter, endpoint, auth_mode, voice, model, allow_lan, allow_loopback, credential_ref)
      VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, NULL)`).run(id, adapter, input.endpoint, auth, input.voice, input.model, allowLan ? 1 : 0, allowLoopback ? 1 : 0);
    return { id, revision: 1, real_service: REAL_PROVIDER };
  }

  putSecret(profileId: string, secret: string): { stored: true } {
    if (typeof secret !== "string" || secret.length < 1 || secret.length > 4096) throw new ClientError("凭据无效");
    const profile = this.profile(profileId);
    const name = profile.credential_ref ?? `secret-${profile.id}`;
    this.secrets.put(name, Buffer.from(secret, "utf8"));
    if (profile.credential_ref === null) {
      this.db.prepare("UPDATE presentation_profiles SET credential_ref=?, revision=revision+1 WHERE id=?").run(name, profile.id);
    }
    return { stored: true };
  }

  grant(input: Record<string, unknown>): { granted: true } {
    only(input, ["profile_id", "device_id", "classes", "max_calls", "max_bytes", "generation"]);
    if (typeof input.profile_id !== "string" || typeof input.device_id !== "string" || !Array.isArray(input.classes)) throw new ClientError("授权字段无效");
    this.profile(input.profile_id);
    const classes = input.classes.filter((item): item is ContentClass => typeof item === "string");
    if (classes.length !== input.classes.length) throw new ClientError("外发类别无效");
    const maxCalls = Number(input.max_calls);
    const maxBytes = Number(input.max_bytes);
    const generation = Number(input.generation);
    if (!Number.isInteger(maxCalls) || maxCalls < 1 || !Number.isInteger(maxBytes) || maxBytes < 1 || !Number.isInteger(generation)) throw new ClientError("预算无效");
    this.prefs(input.device_id);
    this.db.prepare("UPDATE presentation_prefs SET profile_id=? WHERE device_id=?").run(input.profile_id, input.device_id);
    this.db.prepare(`INSERT INTO presentation_grants
      (profile_id, device_id, generation, classes, max_calls, max_bytes, used_calls, reserved_calls, used_bytes)
      VALUES (@profile_id, @device_id, @generation, @classes, @max_calls, @max_bytes, 0, 0, 0)
      ON CONFLICT(profile_id, device_id) DO UPDATE SET
        generation=excluded.generation, classes=excluded.classes, max_calls=excluded.max_calls, max_bytes=excluded.max_bytes`).run({
      profile_id: input.profile_id,
      device_id: input.device_id,
      generation,
      classes: JSON.stringify(classes),
      max_calls: maxCalls,
      max_bytes: maxBytes,
    });
    return { granted: true };
  }

  setHitl(input: Record<string, unknown>): { enabled: boolean; device_id: string | null } {
    only(input, ["enabled", "device_id"]);
    if (typeof input.enabled !== "boolean") throw new ClientError("HITL 开关无效");
    const deviceId = input.enabled ? input.device_id : null;
    if (input.enabled && typeof deviceId !== "string") throw new ClientError("需要一个通知设备");
    this.db.transaction(() => {
      this.db.prepare("UPDATE presentation_prefs SET hitl=0").run();
      if (typeof deviceId === "string") {
        this.prefs(deviceId);
        this.db.prepare("UPDATE presentation_prefs SET hitl=1, updated_at=? WHERE device_id=?").run(this.deps.now(), deviceId);
      }
      this.db.prepare("UPDATE presentation_settings SET hitl_enabled=?, hitl_device_id=? WHERE id=1").run(input.enabled ? 1 : 0, deviceId);
    })();
    return { enabled: input.enabled, device_id: typeof deviceId === "string" ? deviceId : null };
  }

  bootstrap(device: DeviceActor): Record<string, unknown> {
    const prefs = this.prefs(device.id);
    const standing = this.policyFor(device, prefs, "auto", "assistant_reply");
    const avatar = this.avatarState(device, prefs);
    return {
      contract: PRESENTATION_CONTRACT,
      stt: "unchanged",
      tts: standing,
      avatar,
      provider: { doubao_sample_rate: DOUBAO_SAMPLE_RATE_PLACEMENT, real_service: REAL_PROVIDER },
      cubism: false,
      ai_studio: false,
    };
  }

  patchPreferences(device: DeviceActor, input: Record<string, unknown>): { revision: number } {
    if (device.authClass === "weak" || device.formFactor === "iot" || device.formFactor === "wearable") throw new ClientError("弱端不能改呈现设置", 403);
    only(input, ["expected_revision", "desired_tts", "desired_avatar", "manual_obeys_quiet", "quiet"]);
    const prefs = this.prefs(device.id);
    if (input.expected_revision !== prefs.revision) throw new ClientError("偏好已变化", 409);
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
    const revision = prefs.revision + 1;
    this.db.prepare(`UPDATE presentation_prefs SET revision=?, desired_tts=?, desired_avatar=?, manual_obeys_quiet=?, quiet_json=?, updated_at=? WHERE device_id=?`)
      .run(revision, desiredTts, desiredAvatar, obey, quiet, this.deps.now(), device.id);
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
    confirmationId?: string;
  }): string | null {
    const cloud = !SYSTEM_CHANNELS.has(input.channel);
    const spoken = this.projectSpoken(input.device.presentation, input.speech, input.text);
    if (spoken === null) return null;
    const origin: SpeechOrigin = {
      kind: "assistant_reply",
      conversation: input.conversation,
      turn: input.turn,
      result_kind: input.resultKind,
      revision: input.revision,
      ...(input.confirmationId === undefined ? {} : { confirmation_id: input.confirmationId }),
    };
    return this.putRef({
      deviceId: input.device.id,
      origin,
      projection: input.device.presentation,
      spoken,
      revision: input.revision,
      autoEligible: cloud && input.voice && input.channel === "device",
      cloud,
    });
  }

  onObservation(event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }): void {
    const key = sourceIdentityKey(event.observation, event.observation.native_id);
    const current = this.db.prepare("SELECT status, availability, episode_id FROM presentation_attention WHERE source_key=?").get(key) as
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
    this.db.prepare(`INSERT INTO presentation_attention(source_key, status, availability, episode_id, updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(source_key) DO UPDATE SET
      status=excluded.status, availability=excluded.availability, episode_id=excluded.episode_id, updated_at=excluded.updated_at`)
      .run(key, step.state.status, step.state.availability, step.state.episodeId, this.deps.now());
    if (!step.opened || step.state.episodeId === null) return;
    const settings = this.db.prepare("SELECT hitl_enabled, hitl_device_id FROM presentation_settings WHERE id=1").get() as { hitl_enabled: number; hitl_device_id: string | null };
    if (settings.hitl_enabled !== 1 || settings.hitl_device_id === null) return;
    if (this.deps.deviceReady?.(settings.hitl_device_id) === false) return;
    if (this.deps.sourceAllowed?.(settings.hitl_device_id, key) === false) return;
    const prefs = this.optionalPrefs(settings.hitl_device_id);
    if (prefs === null || prefs.desired_tts !== 1 || prefs.hitl !== 1 || prefs.profile_id === null) return;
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
      this.insertJob({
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
        generation: 0,
      });
    } catch {
      // 语音意图失败不能回滚已经接受的来源观测。
    }
  }

  async createFromRef(device: DeviceActor, input: Record<string, unknown>, intent: "auto" | "manual" | "preview"): Promise<JobRow> {
    const prefs = this.prefs(device.id);
    const profileId = prefs.profile_id;
    if (profileId === null) throw new ClientError("未配置语音服务", 409);
    const profile = this.profile(profileId);
    let spoken = PREVIEW_PHRASE;
    let origin: SpeechOrigin = { kind: "preview", phrase_id: PREVIEW_PHRASE_ID };
    let revision = 0;
    let auto = false;
    let projection = device.presentation;
    if (intent !== "preview") {
      const ref = this.ref(String(input.opaque_ref ?? ""), device.id);
      origin = JSON.parse(ref.origin_json) as SpeechOrigin;
      if (ref.cloud_allowed !== 1) throw new ClientError("系统渠道不再云合成", 409);
      if (intent === "auto" && ref.auto_eligible !== 1) throw new ClientError("该结果不会自动朗读", 409);
      if (intent === "auto" && ref.content_revision !== JSON.parse(ref.origin_json).revision && origin.kind === "assistant_reply") {
        throw new ClientError("内容已变化", 409);
      }
      spoken = ref.spoken_text;
      revision = ref.content_revision;
      projection = ref.projection === "summary" || ref.projection === "full" || ref.projection === "silent" ? ref.projection : device.presentation;
      auto = intent === "auto";
    }
    const contentClass = originClass(origin);
    const decision = this.policyFor(device, prefs, intent === "preview" ? "preview" : intent === "auto" ? "auto" : "manual", contentClass);
    if (!decision.effective_enabled) throw new ClientError(decision.reason, 409);
    const nonce = typeof input.nonce === "string" ? input.nonce : null;
    if (nonce !== null && !/^[A-Za-z0-9_-]{8,80}$/.test(nonce)) throw new ClientError("nonce 无效");
    const clientGeneration = Number(input.client_generation ?? 0);
    if (!Number.isInteger(clientGeneration) || clientGeneration < 0) throw new ClientError("client_generation 无效");
    const bodyFingerprint = fingerprint({ intent, origin, nonce, clientGeneration, profile: profile.revision });
    const created = this.db.transaction(() => this.insertJob({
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
    }))();
    await this.pump();
    return this.job(created.id) ?? created;
  }

  async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      const rows = this.db.prepare("SELECT id FROM presentation_jobs WHERE state='queued' ORDER BY created_at").all() as Array<{ id: string }>;
      for (const row of rows) await this.submit(row.id);
    } finally {
      this.pumping = false;
    }
  }

  start(device: DeviceActor, jobId: string, clientGeneration: number): Record<string, unknown> {
    const job = this.ownedJob(device.id, jobId);
    if (job.client_generation !== clientGeneration) throw new ClientError("播放代际不一致", 409);
    if (job.binding_generation !== device.generation) throw new ClientError("授权已变化", 409);
    if (job.state !== "ready") throw new ClientError("音频尚未就绪", 409);
    const now = this.deps.now();
    return this.db.transaction(() => {
      const current = this.ownedJob(device.id, jobId);
      if (current.start_consumed === 1) {
        return { fence_id: current.fence_id, expires_at: current.fence_expires_at, may_play: false, playback: current.playback };
      }
      const fence = id32();
      this.db.prepare(`UPDATE presentation_jobs SET start_consumed=1, may_play_issued=1, playback='start_committed', fence_id=?, fence_expires_at=?, updated_at=? WHERE id=? AND start_consumed=0`)
        .run(fence, now + FENCE_MS, now, jobId);
      return { fence_id: fence, expires_at: now + FENCE_MS, may_play: true, playback: "start_committed" };
    })();
  }

  renew(device: DeviceActor, jobId: string, fenceId: string): { fence_id: string; expires_at: number } {
    const job = this.ownedJob(device.id, jobId);
    const now = this.deps.now();
    if (job.fence_id !== fenceId || job.fence_expires_at === null || job.fence_expires_at < now) throw new ClientError("播放许可已失效", 409);
    if (job.created_at + FENCE_MAX_MS < now + FENCE_MS) throw new ClientError("播放许可已达上限", 409);
    const expires = job.fence_expires_at + FENCE_MS;
    this.db.prepare("UPDATE presentation_jobs SET fence_expires_at=?, updated_at=? WHERE id=? AND fence_id=?").run(expires, now, jobId, fenceId);
    return { fence_id: fenceId, expires_at: expires };
  }

  cancel(deviceId: string, jobId: string): { state: string; playback: string } {
    const job = this.ownedJob(deviceId, jobId);
    this.inflight.get(jobId)?.abort();
    const now = this.deps.now();
    if (job.state === "queued") this.release(job, "cancelled");
    else this.db.prepare("UPDATE presentation_jobs SET state=CASE WHEN state='submitting' THEN 'cancelled' ELSE state END, playback='cancelled', updated_at=? WHERE id=?").run(now, jobId);
    const next = this.ownedJob(deviceId, jobId);
    return { state: next.state, playback: next.playback };
  }

  reportPlayback(deviceId: string, jobId: string, state: string): { playback: string } {
    if (!["playing", "done", "playback_unknown", "cancelled"].includes(state)) throw new ClientError("播放状态无效");
    const job = this.ownedJob(deviceId, jobId);
    if (job.start_consumed !== 1) throw new ClientError("尚未取得播放许可", 409);
    this.db.prepare("UPDATE presentation_jobs SET playback=?, updated_at=? WHERE id=?").run(state, this.deps.now(), jobId);
    return { playback: state };
  }

  audio(deviceId: string, jobId: string, range?: string): { status: number; contentType: string; body: Buffer; headers: Record<string, string> } {
    const job = this.ownedJob(deviceId, jobId);
    if (job.state !== "ready" || job.audio_rel === null) throw new ClientError("音频不存在", 404);
    if (job.created_at + REF_TTL_MS < this.deps.now()) throw new ClientError("音频已过期", 410);
    const file = this.db.prepare("SELECT bytes FROM presentation_audio WHERE job_id=?").get(jobId) as { bytes: Buffer } | undefined;
    if (file === undefined) throw new ClientError("音频不存在", 404);
    return { contentType: "audio/wav", ...ranged(file.bytes, range) };
  }

  envelope(deviceId: string, jobId: string): Record<string, unknown> {
    const job = this.ownedJob(deviceId, jobId);
    if (job.envelope_json === null) throw new ClientError("包络不存在", 404);
    return JSON.parse(job.envelope_json) as Record<string, unknown>;
  }

  async importAvatar(bytes: Buffer): Promise<{ id: string; version: number }> {
    const opened = await inspectIsolated(bytes);
    const id = opened.manifest.id;
    const prior = this.db.prepare("SELECT version FROM presentation_avatars WHERE id=?").get(id) as { version: number } | undefined;
    const version = (prior?.version ?? 0) + 1;
    const manifest = { ...opened.manifest, version };
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO presentation_avatars(id, version, tier, manifest_json, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET version=excluded.version, tier=excluded.tier, manifest_json=excluded.manifest_json, created_at=excluded.created_at`)
        .run(id, version, manifest.tier, JSON.stringify(manifest), this.deps.now());
      this.db.prepare("DELETE FROM presentation_avatar_files WHERE avatar_id=?").run(id);
      const insert = this.db.prepare("INSERT INTO presentation_avatar_files(avatar_id, name, bytes) VALUES (?, ?, ?)");
      for (const file of opened.files) insert.run(id, file.name, file.data);
    })();
    return { id, version };
  }

  grantAvatar(avatarId: string, deviceId: string): { granted: true } {
    const row = this.db.prepare("SELECT id FROM presentation_avatars WHERE id=?").get(avatarId);
    if (row === undefined) throw new ClientError("形象不存在", 404);
    this.prefs(deviceId);
    this.db.prepare("UPDATE presentation_prefs SET avatar_id=? WHERE device_id=?").run(avatarId, deviceId);
    this.db.prepare("INSERT INTO presentation_avatar_grants(avatar_id, device_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(avatarId, deviceId);
    return { granted: true };
  }

  manifest(deviceId: string, avatarId: string): Record<string, unknown> {
    this.avatarGrant(deviceId, avatarId);
    const row = this.db.prepare("SELECT manifest_json FROM presentation_avatars WHERE id=?").get(avatarId) as { manifest_json: string };
    return JSON.parse(row.manifest_json) as Record<string, unknown>;
  }

  avatarFile(deviceId: string, avatarId: string, name: string): Buffer {
    const manifest = this.manifest(deviceId, avatarId);
    const assets = manifest.assets;
    if (!Array.isArray(assets) || !assets.some((asset) => typeof asset === "object" && asset !== null && (asset as { path?: string }).path === name)) {
      throw new ClientError("素材不存在", 404);
    }
    const file = this.db.prepare("SELECT bytes FROM presentation_avatar_files WHERE avatar_id=? AND name=?").get(avatarId, name) as { bytes: Buffer } | undefined;
    if (file === undefined) throw new ClientError("素材不存在", 404);
    return file.bytes;
  }

  async handle(input: HandleInput): Promise<{ status: number; contentType: string; body: Buffer; headers: Record<string, string> }> {
    const route = presentationRoute(input.method, input.path);
    if (route === null) throw new ClientError("接口不存在", 404);
    if (route === "owner" && input.actor.kind !== "owner") throw new ClientError("接口不存在", 404);
    if (route === "device" && input.actor.kind !== "device") throw new ClientError("接口不存在", 404);
    const json = input.json;
    if (json !== null) only(json, Object.keys(json).filter((key) => !FORBIDDEN.has(key)));
    const device = input.actor.kind === "device" ? input.actor.device : null;
    if (input.method === "GET" && input.path === "/v2/presentation/bootstrap" && device) return jsonResult(200, this.bootstrap(device));
    if (input.method === "GET" && input.path === "/v2/presentation/preferences" && device) return jsonResult(200, this.publicPrefs(device));
    if (input.method === "PATCH" && input.path === "/v2/presentation/preferences" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, this.patchPreferences(device, json));
    }
    if (input.method === "GET" && input.path === "/v2/presentation/references" && device) return jsonResult(200, { references: this.references(device) });
    if (input.method === "POST" && input.path === "/v2/presentation/previews" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      only(json, ["phrase_id", "nonce", "client_generation"]);
      if (json.phrase_id !== PREVIEW_PHRASE_ID) throw new ClientError("试听句子无效");
      const job = await this.createFromRef(device, json, "preview");
      return jsonResult(202, this.publicJob(job));
    }
    if (input.method === "POST" && input.path === "/v2/presentation/speech-jobs" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      only(json, ["opaque_ref", "nonce", "client_generation", "intent"]);
      if (json.intent !== "auto" && json.intent !== "manual") throw new ClientError("意图无效");
      const job = await this.createFromRef(device, json, json.intent);
      return jsonResult(202, this.publicJob(job));
    }
    const jobMatch = /^\/v2\/presentation\/speech-jobs\/([0-9a-f]{32})(?:\/(start|renew|cancel|playback))?$/.exec(input.path);
    if (jobMatch && device) {
      const jobId = jobMatch[1] ?? "";
      const action = jobMatch[2];
      if (input.method === "GET" && action === undefined) return jsonResult(200, this.publicJob(this.ownedJob(device.id, jobId)));
      if (input.method === "POST" && action === "start") {
        const generation = Number(json?.client_generation ?? this.ownedJob(device.id, jobId).client_generation);
        return jsonResult(200, this.start(device, jobId, generation));
      }
      if (input.method === "POST" && action === "renew") {
        if (typeof json?.fence_id !== "string") throw new ClientError("fence 无效");
        return jsonResult(200, this.renew(device, jobId, json.fence_id));
      }
      if (input.method === "POST" && action === "cancel") return jsonResult(200, this.cancel(device.id, jobId));
      if (input.method === "POST" && action === "playback") {
        if (typeof json?.state !== "string") throw new ClientError("播放状态无效");
        return jsonResult(200, this.reportPlayback(device.id, jobId, json.state));
      }
    }
    const audioMatch = /^\/v2\/presentation\/audio\/([0-9a-f]{32})$/.exec(input.path);
    if (input.method === "GET" && audioMatch && device) return this.audio(device.id, audioMatch[1] ?? "", input.range);
    const envelopeMatch = /^\/v2\/presentation\/envelopes\/([0-9a-f]{32})$/.exec(input.path);
    if (input.method === "GET" && envelopeMatch && device) return jsonResult(200, this.envelope(device.id, envelopeMatch[1] ?? ""));
    const manifestMatch = /^\/v2\/presentation\/avatars\/([0-9a-f]{32})\/manifest$/.exec(input.path);
    if (input.method === "GET" && manifestMatch && device) return jsonResult(200, this.manifest(device.id, manifestMatch[1] ?? ""));
    const assetMatch = /^\/v2\/presentation\/avatars\/([0-9a-f]{32})\/assets\/([A-Za-z0-9._-]{1,64})$/.exec(input.path);
    if (input.method === "GET" && assetMatch && device) {
      const body = this.avatarFile(device.id, assetMatch[1] ?? "", assetMatch[2] ?? "");
      const type = (assetMatch[2] ?? "").endsWith(".webp") ? "image/webp" : "image/png";
      return { status: 200, contentType: type, body, headers: { "cache-control": "no-store" } };
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/profiles") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, this.saveProfile(json));
    }
    if (input.actor.kind === "owner" && input.method === "GET" && input.path === "/v2/owner/presentation/profiles") {
      const rows = this.db.prepare("SELECT id, revision, adapter, endpoint, auth_mode, voice, model, allow_lan, allow_loopback, credential_ref IS NOT NULL AS secret FROM presentation_profiles").all();
      return jsonResult(200, { profiles: rows, real_service: REAL_PROVIDER, sample_rate_placement: DOUBAO_SAMPLE_RATE_PLACEMENT });
    }
    const secretMatch = /^\/v2\/owner\/presentation\/profiles\/([0-9a-f]{32})\/secret$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "POST" && secretMatch) {
      if (typeof json?.secret !== "string") throw new ClientError("凭据无效");
      return jsonResult(200, this.putSecret(secretMatch[1] ?? "", json.secret));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/grants") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, this.grant(json));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/hitl") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, this.setHitl(json));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/avatars") {
      if (input.raw === null) throw new ClientError("缺少形象包");
      return jsonResult(201, await this.importAvatar(input.raw));
    }
    const avatarGrant = /^\/v2\/owner\/presentation\/avatars\/([0-9a-f]{32})\/grants$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "POST" && avatarGrant) {
      if (typeof json?.device_id !== "string") throw new ClientError("设备无效");
      return jsonResult(200, this.grantAvatar(avatarGrant[1] ?? "", json.device_id));
    }
    const ownerAvatar = /^\/v2\/owner\/presentation\/avatars\/([0-9a-f]{32})$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "GET" && ownerAvatar) {
      const row = this.db.prepare("SELECT manifest_json FROM presentation_avatars WHERE id=?").get(ownerAvatar[1] ?? "") as { manifest_json: string } | undefined;
      if (row === undefined) throw new ClientError("形象不存在", 404);
      return jsonResult(200, JSON.parse(row.manifest_json) as Record<string, unknown>);
    }
    throw new ClientError("接口不存在", 404);
  }

  private async submit(id: string): Promise<void> {
    const claimed = this.db.transaction(() => this.claim(id))();
    if (!claimed) return;
    const job = this.job(id);
    if (job === null) return;
    const controller = new AbortController();
    this.inflight.set(id, controller);
    try {
      const prepared = this.prepareCall(job);
      this.sent.add(id);
      const response = await this.exchange(prepared, controller.signal);
      if (controller.signal.aborted) {
        this.mark(id, "cancelled", "cancelled");
        return;
      }
      if (response.status !== 200) {
        this.mark(id, response.status === 429 || response.status >= 500 ? "upstream_unknown" : "failed", response.status === 429 || response.status >= 500 ? "upstream_unknown" : "provider_rejected");
        return;
      }
      const audio = this.decode(job, response);
      this.storeAudio(id, audio.wav, audio.envelope, audio.sampleRate, audio.sampleRateSource);
    } catch (error) {
      if (controller.signal.aborted) this.mark(id, "cancelled", "cancelled");
      else this.mark(id, this.sent.has(id) ? "upstream_unknown" : "failed", error instanceof ClientError ? "provider_rejected" : "upstream_unknown");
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
    const changed = this.db.prepare("UPDATE presentation_jobs SET state='submitting', cost_calls=1, cost_amount='unknown', updated_at=? WHERE id=? AND state='queued'").run(this.deps.now(), id);
    if (changed.changes !== 1) return false;
    this.db.prepare("UPDATE presentation_grants SET reserved_calls=reserved_calls-1, used_calls=used_calls+1 WHERE profile_id=? AND device_id=?").run(job.profile_id, job.device_id);
    return true;
  }

  private prepareCall(job: JobRow): { endpoint: string; adapter: SpeechAdapter; headers: Record<string, string>; body: Buffer } {
    const profile = this.profile(job.profile_id);
    if (profile.credential_ref === null && profile.auth_mode !== "none") throw new ClientError("未保存凭据", 409);
    const secret = profile.credential_ref === null ? "" : this.secrets.get(profile.credential_ref).toString("utf8");
    const headers: Record<string, string> = { "content-type": "application/json" };
    let body: Buffer;
    if (profile.adapter === "doubao-v3-sse") {
      headers["x-api-key"] = secret;
      headers["x-api-resource-id"] = DOUBAO_RESOURCE;
      headers["x-api-request-id"] = job.id;
      body = doubaoBody(job.spoken_text, profile.voice || DOUBAO_VOICE);
    } else {
      if (profile.auth_mode === "bearer") headers.authorization = `Bearer ${secret}`;
      body = openAiBody(job.spoken_text, profile.model, profile.voice);
    }
    return { endpoint: profile.endpoint, adapter: profile.adapter, headers, body };
  }

  private async exchange(prepared: { endpoint: string; adapter: SpeechAdapter; headers: Record<string, string>; body: Buffer }, signal: AbortSignal): Promise<SpeechTransportResult> {
    if (this.deps.transport) return this.deps.transport({ ...prepared, signal });
    const profile = this.db.prepare("SELECT allow_lan, allow_loopback FROM presentation_profiles WHERE endpoint=?").get(prepared.endpoint) as { allow_lan: number; allow_loopback: number } | undefined;
    const pinned = await pinEndpoint({
      adapter: prepared.adapter,
      endpoint: prepared.endpoint,
      allowLan: profile?.allow_lan === 1,
      allowLoopback: profile?.allow_loopback === 1,
    }, this.deps.lookup ?? defaultLookup);
    const response = await pinnedRequest(pinned, {
      method: "POST",
      headers: prepared.headers,
      body: prepared.body,
      timeoutMs: PROVIDER_TIMEOUT_MS,
      maxBytes: PROVIDER_MAX_BYTES,
      signal,
    });
    return { status: response.status, contentType: response.headers["content-type"] ?? "", body: response.body };
  }

  private decode(job: JobRow, response: SpeechTransportResult): { wav: Buffer; envelope: ReturnType<typeof energyEnvelope>; sampleRate: number; sampleRateSource: string } {
    const profile = this.profile(job.profile_id);
    let pcm: Buffer;
    let sampleRate = PCM_SAMPLE_RATE;
    let sampleRateSource = "request_contract";
    if (profile.adapter === "doubao-v3-sse") {
      const decoder = new DoubaoSseDecoder();
      if (!decoder.push(response.body) || decoder.finish() === null) throw new ClientError(decoder.reason() || "SSE 无效");
      const done = decoder.finish();
      if (done === null) throw new ClientError("SSE 无效");
      pcm = done;
    } else {
      const validated = validateSpeechBytes(response.contentType, response.body, PCM_SAMPLE_RATE);
      pcm = validated.pcm;
      sampleRate = validated.sampleRate;
      sampleRateSource = validated.sampleRateSource;
    }
    const hash = createHash("sha256").update(pcm).digest("hex");
    return { wav: pcmToWav(pcm, sampleRate), envelope: energyEnvelope(pcm, sampleRate, hash), sampleRate, sampleRateSource };
  }

  private storeAudio(id: string, wav: Buffer, envelope: ReturnType<typeof energyEnvelope>, sampleRate: number, sampleRateSource: string): void {
    this.db.exec("CREATE TABLE IF NOT EXISTS presentation_audio (job_id TEXT PRIMARY KEY, bytes BLOB NOT NULL)");
    const now = this.deps.now();
    this.db.prepare("INSERT INTO presentation_audio(job_id, bytes) VALUES (?, ?)").run(id, wav);
    this.db.prepare(`UPDATE presentation_jobs SET state='ready', audio_rel=?, audio_bytes=?, envelope_json=?, sample_rate=?, sample_rate_source=?, cost_bytes=?, updated_at=? WHERE id=? AND state='submitting'`)
      .run(`audio/${id}.wav`, wav.length, JSON.stringify(envelope), sampleRate, sampleRateSource, wav.length, now, id);
  }

  private mark(id: string, state: string, code: string): void {
    this.db.prepare("UPDATE presentation_jobs SET state=?, error_code=?, cost_amount=CASE WHEN cost_calls>0 THEN 'unknown' ELSE cost_amount END, updated_at=? WHERE id=? AND state='submitting'")
      .run(state, code, this.deps.now(), id);
  }

  private insertJob(input: {
    deviceId: string; nonce: string | null; fingerprint: string; intent: string; origin: SpeechOrigin; ref: string;
    spoken: string; projection: string; revision: number; clientGeneration: number; auto: boolean; prefs: PrefsRow; generation: number;
  }): JobRow {
    const profile = this.profile(input.prefs.profile_id ?? "");
    const spoken = utf8Bound(input.spoken).text;
    const contentHash = createHash("sha256").update(spoken).digest("hex");
    if (input.nonce !== null) {
      const prior = this.db.prepare("SELECT * FROM presentation_jobs WHERE device_id=? AND nonce=?").get(input.deviceId, input.nonce) as JobRow | undefined;
      if (prior) {
        if (prior.body_fingerprint !== input.fingerprint) throw new ClientError("nonce 冲突", 409);
        return prior;
      }
    }
    const material = input.auto ? originAutoMaterial(input.origin) : null;
    const autoKey = material === null ? null : createHmac("sha256", this.secrets.get("install-key")).update(material).digest("hex");
    if (autoKey !== null) {
      const prior = this.db.prepare("SELECT * FROM presentation_jobs WHERE auto_key=?").get(autoKey) as JobRow | undefined;
      if (prior) {
        if (prior.device_id !== input.deviceId) throw new ClientError("自动意图已存在", 409);
        return prior;
      }
    }
    if (input.intent === "manual") {
      const reusable = this.db.prepare(`SELECT * FROM presentation_jobs WHERE device_id=? AND content_hash=? AND profile_revision=? AND projection=? AND state='ready' ORDER BY created_at DESC LIMIT 1`)
        .get(input.deviceId, contentHash, profile.revision, input.projection) as JobRow | undefined;
      if (reusable?.audio_rel) {
        const id = id32();
        const now = this.deps.now();
        this.db.prepare(`INSERT INTO presentation_jobs
          (id, device_id, nonce, body_fingerprint, auto_key, intent, origin_json, profile_id, profile_revision, prefs_revision,
           content_revision, binding_generation, client_generation, projection, spoken_text, content_hash, state, playback,
           audio_rel, audio_bytes, envelope_json, sample_rate, sample_rate_source, cost_calls, cost_amount, created_at, updated_at)
          VALUES (?, ?, ?, ?, NULL, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', 'not_started', ?, ?, ?, ?, ?, 0, NULL, ?, ?)`)
          .run(id, input.deviceId, input.nonce, input.fingerprint, JSON.stringify(input.origin), profile.id, profile.revision, input.prefs.revision,
            input.revision, input.generation === 0 ? 0 : input.generation, input.clientGeneration, input.projection, spoken, contentHash, reusable.audio_rel, reusable.audio_bytes,
            reusable.envelope_json, reusable.sample_rate, reusable.sample_rate_source, now, now);
        const audio = this.db.prepare("SELECT bytes FROM presentation_audio WHERE job_id=?").get(reusable.id) as { bytes: Buffer } | undefined;
        if (audio) {
          this.db.exec("CREATE TABLE IF NOT EXISTS presentation_audio (job_id TEXT PRIMARY KEY, bytes BLOB NOT NULL)");
          this.db.prepare("INSERT INTO presentation_audio(job_id, bytes) VALUES (?, ?)").run(id, audio.bytes);
        }
        const reused = this.job(id);
        if (reused === null) throw new ClientError("作业不存在", 404);
        return reused;
      }
    }
    const grant = this.db.prepare("SELECT generation FROM presentation_grants WHERE profile_id=? AND device_id=?").get(profile.id, input.deviceId) as { generation: number } | undefined;
    if (grant === undefined) throw new ClientError("profile_use_denied", 409);
    if (input.generation !== 0 && input.generation !== grant.generation) throw new ClientError("授权已变化", 409);
    const generation = grant.generation;
    const reserved = this.db.prepare("UPDATE presentation_grants SET reserved_calls=reserved_calls+1 WHERE profile_id=? AND device_id=? AND used_calls + reserved_calls < max_calls")
      .run(profile.id, input.deviceId);
    if (reserved.changes !== 1) throw new ClientError("budget_exhausted", 409);
    const id = id32();
    const now = this.deps.now();
    this.db.prepare(`INSERT INTO presentation_jobs
      (id, device_id, nonce, body_fingerprint, auto_key, intent, origin_json, profile_id, profile_revision, prefs_revision,
       content_revision, binding_generation, client_generation, projection, spoken_text, content_hash, state, playback,
       cost_calls, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'not_started', 0, ?, ?)`).run(
      id, input.deviceId, input.nonce, input.fingerprint, autoKey, input.intent, JSON.stringify(input.origin), profile.id, profile.revision,
      input.prefs.revision, input.revision, generation, input.clientGeneration, input.projection, spoken, contentHash, now, now,
    );
    const created = this.job(id);
    if (created === null) throw new ClientError("作业不存在", 404);
    return created;
  }

  private release(job: JobRow, state: string): void {
    this.db.prepare("UPDATE presentation_grants SET reserved_calls=MAX(reserved_calls-1, 0) WHERE profile_id=? AND device_id=?").run(job.profile_id, job.device_id);
    this.db.prepare("UPDATE presentation_jobs SET state=?, error_code=?, updated_at=? WHERE id=? AND state='queued'").run(state, state, this.deps.now(), job.id);
  }

  private policyFor(device: DeviceActor, prefs: PrefsRow, trigger: "auto" | "manual" | "preview" | "hitl", content: ContentClass) {
    const profile = prefs.profile_id === null ? null : this.optionalProfile(prefs.profile_id);
    const grant = profile === null ? undefined : this.db.prepare("SELECT * FROM presentation_grants WHERE profile_id=? AND device_id=?").get(profile.id, device.id) as GrantRow | undefined;
    const classes = grant === undefined ? [] : JSON.parse(grant.classes) as string[];
    const egress = content === "preview" ? grant !== undefined : classes.includes(content);
    const quiet = isQuiet(this.deps.now(), quietOf(prefs.quiet_json));
    return decide({
      configured: profile !== null && (profile.credential_ref !== null || profile.auth_mode === "none"),
      desired: trigger === "hitl" ? prefs.desired_tts === 1 && prefs.hitl === 1 : prefs.desired_tts === 1,
      active: device.active,
      parentActive: device.parentActive,
      presentation: device.presentation,
      profileUse: grant !== undefined && grant.generation === device.generation,
      egress,
      budget: grant === undefined ? false : grant.used_calls + grant.reserved_calls < grant.max_calls,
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
    this.db.prepare(`INSERT INTO presentation_refs
      (opaque_ref, device_id, origin_json, projection, spoken_text, content_hash, content_revision, auto_eligible, cloud_allowed, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      opaque, input.deviceId, JSON.stringify(input.origin), input.projection, input.spoken,
      createHash("sha256").update(input.spoken).digest("hex"), input.revision, input.autoEligible ? 1 : 0, input.cloud ? 1 : 0,
      this.deps.now() + REF_TTL_MS,
    );
    return opaque;
  }

  private references(device: DeviceActor): Array<Record<string, unknown>> {
    this.db.prepare("DELETE FROM presentation_refs WHERE expires_at <= ?").run(this.deps.now());
    for (const item of this.deps.listAgent?.(device.id) ?? []) {
      if (item.state !== "completed" || item.result.trim() === "") continue;
      const spoken = this.projectSpoken(device.presentation, "", item.result);
      if (spoken === null) continue;
      const origin: SpeechOrigin = { kind: "agent_result", message_id: item.messageId, result_revision: item.revision };
      const existing = this.db.prepare("SELECT opaque_ref FROM presentation_refs WHERE device_id=? AND origin_json=?").get(device.id, JSON.stringify(origin));
      if (existing === undefined) {
        this.putRef({ deviceId: device.id, origin, projection: device.presentation, spoken, revision: item.revision, autoEligible: false, cloud: true });
      }
    }
    const rows = this.db.prepare("SELECT opaque_ref, origin_json, expires_at FROM presentation_refs WHERE device_id=? ORDER BY expires_at DESC LIMIT 20").all(device.id) as Array<{ opaque_ref: string; origin_json: string; expires_at: number }>;
    return rows.map((row) => ({ opaque_ref: row.opaque_ref, origin: JSON.parse(row.origin_json) as SpeechOrigin, expires_at: row.expires_at }));
  }

  private prefs(deviceId: string): PrefsRow {
    const existing = this.optionalPrefs(deviceId);
    if (existing) return existing;
    this.db.prepare("INSERT INTO presentation_prefs(device_id, revision, desired_tts, desired_avatar, updated_at) VALUES (?, 1, 0, 0, ?)").run(deviceId, this.deps.now());
    const created = this.optionalPrefs(deviceId);
    if (created === null) throw new ClientError("偏好不存在", 500);
    return created;
  }

  private optionalPrefs(deviceId: string): PrefsRow | null {
    return this.db.prepare("SELECT * FROM presentation_prefs WHERE device_id=?").get(deviceId) as PrefsRow | undefined ?? null;
  }

  private publicPrefs(device: DeviceActor): Record<string, unknown> {
    const prefs = this.prefs(device.id);
    const decision = this.policyFor(device, prefs, "auto", "assistant_reply");
    return { revision: prefs.revision, ...decision, desired_avatar: prefs.desired_avatar === 1, avatar: this.avatarState(device, prefs) };
  }

  private avatarState(device: DeviceActor, prefs: PrefsRow): Record<string, unknown> {
    return {
      configured: prefs.avatar_id !== null,
      desired_enabled: prefs.desired_avatar === 1,
      effective_enabled: prefs.desired_avatar === 1 && prefs.avatar_id !== null && device.presentation !== "silent",
      reason: prefs.avatar_id === null ? "not_configured" : prefs.desired_avatar === 1 ? "ready" : "disabled",
    };
  }

  private profile(id: string): ProfileRow {
    const row = this.optionalProfile(id);
    if (row === null) throw new ClientError("profile 不存在", 404);
    if (!ADAPTERS.includes(row.adapter)) throw new ClientError("adapter 无效");
    return row;
  }

  private optionalProfile(id: string): ProfileRow | null {
    return this.db.prepare("SELECT * FROM presentation_profiles WHERE id=?").get(id) as ProfileRow | undefined ?? null;
  }

  private ref(opaque: string, deviceId: string): RefRow {
    const row = this.db.prepare("SELECT * FROM presentation_refs WHERE opaque_ref=? AND device_id=? AND expires_at>?").get(opaque, deviceId, this.deps.now()) as RefRow | undefined;
    if (row === undefined) throw new ClientError("引用不存在", 404);
    return row;
  }

  private job(id: string): JobRow | null {
    return this.db.prepare("SELECT * FROM presentation_jobs WHERE id=?").get(id) as JobRow | undefined ?? null;
  }

  private ownedJob(deviceId: string, id: string): JobRow {
    const row = this.job(id);
    if (row === null || row.device_id !== deviceId) throw new ClientError("作业不存在", 404);
    return row;
  }

  private avatarGrant(deviceId: string, avatarId: string): void {
    const row = this.db.prepare("SELECT 1 FROM presentation_avatar_grants WHERE avatar_id=? AND device_id=?").get(avatarId, deviceId);
    if (row === undefined) throw new ClientError("形象不存在", 404);
  }

  private publicJob(job: JobRow): Record<string, unknown> {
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

function jsonResult(status: number, body: unknown): { status: number; contentType: string; body: Buffer; headers: Record<string, string> } {
  return { status, contentType: "application/json; charset=utf-8", body: Buffer.from(JSON.stringify(body)), headers: { "cache-control": "no-store" } };
}

function ranged(body: Buffer, header?: string): { status: number; body: Buffer; headers: Record<string, string> } {
  const headers: Record<string, string> = { "cache-control": "no-store", "accept-ranges": "bytes" };
  if (header === undefined || header === "") {
    headers["content-length"] = String(body.length);
    return { status: 200, body, headers };
  }
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  const start = match === null ? -1 : Number(match[1]);
  const end = match === null || match[2] === "" ? body.length - 1 : Number(match[2]);
  if (match === null || start > end || start >= body.length || end >= body.length) {
    headers["content-range"] = `bytes */${body.length}`;
    return { status: 416, body: Buffer.alloc(0), headers };
  }
  const slice = body.subarray(start, end + 1);
  headers["content-range"] = `bytes ${start}-${end}/${body.length}`;
  headers["content-length"] = String(slice.length);
  return { status: 206, body: slice, headers };
}

async function defaultLookup(hostname: string) {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({ address: record.address, family: record.family === 6 ? 6 as const : 4 as const }));
}
