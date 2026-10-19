import { randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { Device } from "../../identity/domain/device.js";
import type { VoicePorts } from "../ports/context.js";
import { SttError, type SttEngine } from "../domain/transcription.js";
import { assertOnlyKeys, requireText, requireInteger, requireUuid, optionalUuid } from "../domain/input.js";
import { AUDIO_SESSION_TTL_MS, AUDIO_IDLE_TIMEOUT_MS, AUDIO_MAX_TOTAL_BYTES, AUDIO_MAX_CHUNK_DATA_CHARS, AUDIO_MAX_TEXT_LENGTH, AUDIO_MIN_DURATION_MS, AUDIO_MAX_DURATION_MS, AUDIO_DURATION_SLACK_MS, AUDIO_MAX_CONCURRENT_STT, pcmIsSilent, type AudioSession } from "../domain/audio.js";
interface SttInflight<Connection> {
  audioId: string; controller: AbortController; socket: Connection; session: AudioSession;
  conversationId?: string; turnId?: string;
}
export class VoiceService<Connection> {
  private readonly audioSessions = new Map<string, AudioSession>();
  private readonly sttInflight = new Map<string, SttInflight<Connection>>();
  private readonly work = new Set<Promise<void>>();
  private stopped = false;
  readonly sttStats: { last_success_at: string | null; last_failure_at: string | null; last_failure_code: string | null } = {
    last_success_at: null, last_failure_at: null, last_failure_code: null,
  };
  constructor(private readonly ports: VoicePorts<Connection>) {}
  start(): void {
    if (this.work.size) throw new Error("Previous voice work has not stopped");
    this.stopped = false;
  }
  get sessionCount(): number { return this.audioSessions.size; }
  get inflightCount(): number { return this.sttInflight.size; }
  session(id: string): Readonly<AudioSession> | undefined { return this.audioSessions.get(id); }
  transcribeOnly(id: string): void { const session = this.audioSessions.get(id); if (session) session.transcribeOnly = true; }
  sweep(): void {
    const now = Date.now();
    for (const [id, session] of this.audioSessions) if (now - session.createdAtMs > AUDIO_SESSION_TTL_MS || now - session.lastActivityMs > AUDIO_IDLE_TIMEOUT_MS) this.audioSessions.delete(id);
  }
  invalidate(): void {
    for (const [id, session] of this.audioSessions) if (!this.audioSessionAuthorized(session)) this.audioSessions.delete(id);
  }
  async stop(): Promise<void> {
    this.stopped = true; this.audioSessions.clear();
    for (const inflight of this.sttInflight.values()) inflight.controller.abort();
    this.sttInflight.clear(); await Promise.allSettled([...this.work]);
  }
  cancelConversation(socket: Connection, device: Device, conversationId: string, turnId?: string): void {
    const matches = (item: { conversationId?: string; turnId?: string }) => item.conversationId === conversationId && (turnId === undefined || item.turnId === turnId);
    for (const [id, session] of this.audioSessions) if (session.deviceId === device.id && matches(session)) {
      this.audioSessions.delete(id); this.ports.send(socket, { type: "audio.result", audio_id: id, status: "cancelled", code: "cancelled" });
    }
    const inflight = this.sttInflight.get(device.id);
    if (inflight && matches(inflight)) {
      this.sttInflight.delete(device.id); inflight.controller.abort();
      this.ports.send(socket, { type: "audio.result", audio_id: inflight.audioId, status: "cancelled", code: "cancelled" });
    }
  }
handleAudioCancel(socket: Connection, device: Device, message: Record<string, unknown>): void {
    assertOnlyKeys(message, ["type", "audio_id"]);
    const audioId = requireUuid(message.audio_id, "audio_id");
    let existed = false;
    const session = this.audioSessions.get(audioId);
    if (session !== undefined && session.deviceId === device.id) {
      this.audioSessions.delete(audioId);
      existed = true;
    }
    const inflight = this.sttInflight.get(device.id);
    if (inflight !== undefined && inflight.audioId === audioId) {
      this.sttInflight.delete(device.id);
      inflight.controller.abort();
      existed = true;
    }
    this.ports.send(socket, { type: "audio.result", audio_id: audioId, status: "cancelled", code: existed ? "cancelled" : "not_found" });
  }

private supersedeInflight(deviceId: string): void {
    const inflight = this.sttInflight.get(deviceId);
    if (inflight === undefined) return;
    this.sttInflight.delete(deviceId);
    inflight.controller.abort();
    if (inflight.turnId !== undefined) {
      this.ports.send(inflight.socket, { type: "audio.result", audio_id: inflight.audioId, status: "cancelled", code: "superseded" });
    }
  }

handleAudioBegin(device: Device, message: Record<string, unknown>): void {
    if (this.stopped) throw new ApplicationError("语音服务已停止", "unavailable");
    assertOnlyKeys(message, [
      "type",
      "audio_id",
      "activity_id",
      "codec",
      "sample_rate",
      "channels",
      "duration_ms",
      "request_id",
      "submit",
      "conversation_id",
      "turn_id",
    ]);
    const audioId = requireUuid(message.audio_id, "audio_id");
    const activityId = optionalUuid(message.activity_id, "activity_id");
    const requestId = optionalUuid(message.request_id, "request_id");
    const conversationId = optionalUuid(message.conversation_id, "conversation_id");
    const turnId = optionalUuid(message.turn_id, "turn_id");
    if (message.submit !== undefined && typeof message.submit !== "boolean") {
      throw new ApplicationError("submit 必须是布尔值");
    }
    const assistantMode = conversationId !== undefined || turnId !== undefined;
    if (assistantMode && (conversationId === undefined || turnId === undefined)) {
      throw new ApplicationError("conversation_id 与 turn_id 必须同时提供");
    }
    if (assistantMode && (message.submit === true || activityId !== undefined || requestId !== undefined)) {
      throw new ApplicationError("助手语音不能携带 submit:true、activity_id 或 request_id");
    }
    if (assistantMode && !this.ports.hasAssistantQuery(device)) throw new ApplicationError("设备缺少助手查询授权", "forbidden");
    const submit = assistantMode ? false : message.submit ?? true;
    if (requireText(message.codec, "codec", 32) !== "pcm-s16le") {
      throw new ApplicationError("codec 必须是 pcm-s16le");
    }
    const sampleRate = requireInteger(message.sample_rate, "sample_rate", 8_000, 48_000);
    const channels = requireInteger(message.channels, "channels", 1, 2);
    const durationMs = requireInteger(message.duration_ms, "duration_ms", 1, AUDIO_MAX_DURATION_MS);
    if (activityId !== undefined) {
      this.ports.requireActivity(device, activityId);
    }
    const occupied = this.audioSessions.get(audioId);
    if (occupied !== undefined && occupied.deviceId !== device.id) throw new ApplicationError("音频会话标识已占用", "conflict");
    // 每台设备同时只允许一个进行中的语音会话：新的 begin 丢弃旧会话
    for (const [existingId, existing] of this.audioSessions) {
      if (existing.deviceId === device.id) {
        this.audioSessions.delete(existingId);
      }
    }
    this.supersedeInflight(device.id);
    const now = Date.now();
    this.audioSessions.set(audioId, {
      deviceId: device.id,
      tokenHash: device.token_hash,
      authorizationFingerprint: this.ports.fingerprint(device.id),
      ...(activityId === undefined ? {} : { activityId }),
      ...(requestId === undefined ? {} : { requestId }),
      ...(conversationId !== undefined && turnId !== undefined ? { conversationId, turnId } : {}),
      submit,
      sampleRate,
      channels,
      durationMs,
      chunks: [],
      nextSeq: 0,
      totalBytes: 0,
      createdAtMs: now,
      lastActivityMs: now,
    });
  }

private audioSessionAuthorized(session: AudioSession): boolean {
    const current = this.ports.device(session.deviceId);
    if (current === null || current.revoked_at !== null || current.token_hash !== session.tokenHash ||
        !this.ports.active(current.id) ||
        this.ports.fingerprint(current.id) !== session.authorizationFingerprint) return false;
    const assistant = session.conversationId !== undefined && session.turnId !== undefined;
    if (assistant) {
      if (!this.ports.hasAssistantQuery(current)) return false;
    } else if (!current.scopes.includes("reply:create")) {
      return false;
    }
    if (session.activityId === undefined) return true;
    const activity = this.ports.activity(session.activityId);
    return activity !== null && this.ports.visible(current.id, activity);
  }

private activeAudioSession(audioId: string, deviceId: string): AudioSession | null {
    const session = this.audioSessions.get(audioId);
    if (session === undefined || session.deviceId !== deviceId) return null;
    const now = Date.now();
    if (now - session.createdAtMs > AUDIO_SESSION_TTL_MS || now - session.lastActivityMs > AUDIO_IDLE_TIMEOUT_MS ||
        !this.audioSessionAuthorized(session)) {
      this.audioSessions.delete(audioId);
      return null;
    }
    return session;
  }

private failAudio(socket: Connection, audioId: string, error: string, code?: string): void {
    if (this.audioSessions.get(audioId)?.deviceId === this.ports.socketDevice(socket)) this.audioSessions.delete(audioId);
    this.ports.send(socket, {
      type: "audio.result",
      audio_id: audioId,
      status: "failed",
      error,
      ...(code === undefined ? {} : { code }),
    });
  }

handleAudioChunk(
    socket: Connection,
    device: Device,
    message: Record<string, unknown>,
  ): void {
    assertOnlyKeys(message, ["type", "audio_id", "seq", "data"]);
    const audioId = requireUuid(message.audio_id, "audio_id");
    const session = this.activeAudioSession(audioId, device.id);
    if (session === null) {
      this.failAudio(socket, audioId, "音频会话不存在或已过期", "session_missing");
      return;
    }
    const seq = message.seq;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0) {
      this.failAudio(socket, audioId, "seq 必须是非负整数", "invalid_chunk");
      return;
    }
    if (seq !== session.nextSeq) {
      this.failAudio(socket, audioId, "音频分片序号不连续", "sequence_gap");
      return;
    }
    const data = message.data;
    if (
      typeof data !== "string" ||
      data.length === 0 ||
      data.length > AUDIO_MAX_CHUNK_DATA_CHARS ||
      data.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
    ) {
      this.failAudio(socket, audioId, "data 必须是不超过 32768 字符的 base64", "invalid_chunk");
      return;
    }
    const decoded = Buffer.from(data, "base64");
    if (session.totalBytes + decoded.length > AUDIO_MAX_TOTAL_BYTES) {
      this.failAudio(socket, audioId, "音频总大小超过 6 MiB", "too_large");
      return;
    }
    session.chunks.push(decoded);
    session.nextSeq += 1;
    session.totalBytes += decoded.length;
    session.lastActivityMs = Date.now();
  }

handleAudioEnd(
    socket: Connection,
    device: Device,
    message: Record<string, unknown>,
  ): void {
    assertOnlyKeys(message, ["type", "audio_id"]);
    const audioId = requireUuid(message.audio_id, "audio_id");
    const session = this.activeAudioSession(audioId, device.id);
    if (session === null) {
      this.failAudio(socket, audioId, "音频会话不存在或已过期", "session_missing");
      return;
    }
    this.audioSessions.delete(audioId);
    if (session.chunks.length === 0) {
      this.failAudio(socket, audioId, "无音频数据", "no_audio");
      return;
    }
    const pcm = Buffer.concat(session.chunks);
    session.chunks.length = 0;
    this.ports.send(socket, {
      type: "audio.accepted",
      audio_id: audioId,
      bytes: pcm.length,
      ...(session.turnId === undefined ? {} : { conversation_id: session.conversationId, turn_id: session.turnId }),
    });
    const task = this.finishAudio(socket, device, session, audioId, pcm).catch((error: unknown) => {
      this.ports.error(error);
    });
    this.work.add(task); void task.finally(() => this.work.delete(task));
  }

private async finishAudio(
    socket: Connection,
    device: Device,
    session: AudioSession,
    audioId: string,
    pcm: Buffer,
  ): Promise<void> {
    if (!this.audioSessionAuthorized(session)) return;
    const bytesPerMs = (session.sampleRate * session.channels * 2) / 1000;
    const durationMs = Math.round(pcm.length / bytesPerMs);
    const mode = session.turnId !== undefined ? "assistant" : session.submit ? "submit" : "draft";
    let sttEngine: SttEngine | null = null;
    let sttPrimaryCode: string | null = null;
    const log = (status: string, code?: string, sttMs?: number): void => this.ports.log({
      event: "voice.audio", channel: "device", device_id: device.id, audio_id: audioId, mode, bytes: pcm.length, duration_ms: durationMs, status,
      ...(code === undefined ? {} : { code }), ...(sttMs === undefined ? {} : { stt_ms: sttMs }),
      ...(sttEngine === null ? {} : { stt_engine: sttEngine }), ...(sttPrimaryCode === null ? {} : { stt_primary_code: sttPrimaryCode }),
    });
    const fail = (error: string, code: string, sttMs?: number): void => {
      this.failAudio(socket, audioId, error, code);
      log("failed", code, sttMs);
    };
    if (!this.ports.configured()) {
      // 未配置 STT：音频直接丢弃，不写任何存储
      this.ports.send(socket, { type: "audio.result", audio_id: audioId, status: "unconfigured" });
      log("unconfigured");
      return;
    }
    if (pcm.length % (session.channels * 2) !== 0) return fail("PCM 字节数与声道/位深不匹配", "invalid_audio");
    if (durationMs < AUDIO_MIN_DURATION_MS) return fail("录音过短，请按住说完整一句话", "too_short");
    if (durationMs > Math.min(session.durationMs, AUDIO_MAX_DURATION_MS) + AUDIO_DURATION_SLACK_MS) {
      return fail("录音超过声明的最长时长", "too_long");
    }
    if (pcmIsSilent(pcm)) return fail("没有听到声音，请靠近麦克风再说一次", "silent");
    if (this.sttInflight.size >= AUDIO_MAX_CONCURRENT_STT) return fail("识别服务繁忙，请稍后重试", "stt_busy");
    const inflight: SttInflight<Connection> = {
      audioId, controller: new AbortController(), socket, session,
      ...(session.turnId === undefined ? {} : { conversationId: session.conversationId, turnId: session.turnId }),
    };
    this.sttInflight.set(device.id, inflight);
    const sttStarted = Date.now();
    let text: string;
    try {
      const transcript = await this.ports.transcribe(pcm, {
        sampleRate: session.sampleRate,
        channels: session.channels,
        signal: inflight.controller.signal,
      });
      text = transcript.text;
      sttEngine = transcript.engine;
      if (transcript.primaryError !== null) {
        // 已由兜底命令识别成功，主命令的失败仍记内部错误，便于发现云端不可用
        sttPrimaryCode = transcript.primaryError.code;
        this.ports.error(transcript.primaryError);
      }
    } catch (error) {
      const current = this.sttInflight.get(device.id) === inflight;
      if (current) this.sttInflight.delete(device.id);
      const code = error instanceof SttError ? error.code : "stt_failed";
      if (error instanceof SttError) {
        sttEngine = error.engine;
        sttPrimaryCode = error.primaryCode;
      }
      if (!current || code === "stt_cancelled") {
        log("cancelled", "cancelled");
        return;
      }
      this.sttStats.last_failure_at = new Date().toISOString();
      this.sttStats.last_failure_code = code;
      if (code !== "empty_transcript") this.ports.error(error);
      if (!this.audioSessionAuthorized(session)) return;
      const message = code === "stt_timeout" ? "语音识别超时" : code === "empty_transcript" ? "没有识别出清晰的语音，请靠近再说一次" : "语音识别失败";
      return fail(message, code, Date.now() - sttStarted);
    }
    const sttMs = Date.now() - sttStarted;
    if (this.sttInflight.get(device.id) !== inflight) {
      log("cancelled", "cancelled", sttMs);
      return;
    }
    this.sttInflight.delete(device.id);
    this.sttStats.last_success_at = new Date().toISOString();
    const current = this.ports.device(device.id);
    if (!this.ports.ready() || this.stopped || current === null || current.token_hash !== device.token_hash ||
        !this.ports.active(device.id) ||
        !this.audioSessionAuthorized(session)) return;
    if (session.activityId !== undefined) this.ports.requireActivity(current, session.activityId);
    if (text.length > AUDIO_MAX_TEXT_LENGTH) {
      return fail("识别结果超过 4000 字符", "transcript_too_long", sttMs);
    }
    if (session.conversationId !== undefined && session.turnId !== undefined) {
      this.ports.send(socket, {
        type: "audio.result",
        audio_id: audioId,
        status: "recognized",
        text,
        conversation_id: session.conversationId,
        turn_id: session.turnId,
      });
      log("recognized", undefined, sttMs);
      if (!session.transcribeOnly) await this.ports.assistant(socket, current, { conversationId: session.conversationId, turnId: session.turnId, text })
        .catch((error: unknown) => this.ports.error(error));
      return;
    }
    if (!session.submit) {
      // 草稿模式：识别文本只回给设备形成可编辑草稿，不写 test-inbox；
      // 发送由用户确认后走 reply.submit 同一边界
      this.ports.send(socket, {
        type: "audio.result",
        audio_id: audioId,
        status: "recognized",
        text,
        ...(session.requestId === undefined ? {} : { request_id: session.requestId }),
      });
      log("recognized", undefined, sttMs);
      return;
    }
    let result: ReturnType<VoicePorts<Connection>["recordReply"]>;
    try {
      const correlationId =
        session.activityId === undefined
          ? randomUUID()
          : this.ports.requireActivity(current, session.activityId).correlation_id;
      result = this.ports.recordReply({
        correlationId,
        deviceId: device.id,
        text,
        ...(session.activityId === undefined ? {} : { activityId: session.activityId }),
        ...(session.requestId === undefined ? {} : { requestId: session.requestId }),
      });
    } catch (error) {
      const client = this.ports.clientError(error);
      return fail(client?.message ?? "回发写入失败", "reply_rejected", sttMs);
    }
    log("recognized", undefined, sttMs);
    this.ports.send(socket, {
      type: "audio.result",
      audio_id: audioId,
      status: "recognized",
      text,
      request_id: result.reply.request_id,
    });
    this.ports.send(socket, {
      type: "reply.accepted",
      request_id: result.reply.request_id,
      reply: result.reply,
      event: result.event,
      destination: "test-inbox",
    });
  }
}
