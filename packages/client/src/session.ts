import { createRequestId } from "./request-id.js";
import { validAudioResult, validPresentationContract } from "@anyvia/contracts/browser";
import type { AudioResult, PresentationSpeech } from "@anyvia/contracts/resources";
import { ClientFailure, type DeviceClient, type DeviceIdentity } from "./client.js";

export interface DeviceConnection {
  state: "connecting" | "pairing" | "ready" | "offline" | "revoked";
  message: string;
  code?: string;
  expiresAt?: string;
  scopes: string[];
}
export interface DeviceSessionOptions {
  client: DeviceClient;
  id: string;
  label: string;
  identity: DeviceIdentity | null;
  saveIdentity(identity: DeviceIdentity | null): void;
  changed(connection: DeviceConnection): void;
  synchronized(): void;
  socket?: (url: string) => WebSocket;
}
const capabilities = ["device_profile", "presentation_tiers", "consumption_v1", "paged_sync_v1"];
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every((item) => typeof item === "string"); }

/** Owns a single connection generation. Disconnect immediately clears the projected cache. */
export class DeviceSession {
  private readonly speechListeners = new Set<(message: PresentationSpeech) => void>();
  onPresentation(listener: (message: PresentationSpeech) => void): () => void { this.speechListeners.add(listener); return () => { this.speechListeners.delete(listener); }; }
  private socket: WebSocket | null = null;
  private audio: { id: string; socket: WebSocket; finish(error: Error | null, text?: string): void } | null = null;
  /** A single bounded draft transcription. Never submits a reply or retries uncertain audio. */
  transcribe(pcm: Uint8Array, options: { sampleRate: number; channels?: number; signal?: AbortSignal }): Promise<string> {
    const socket = this.socket, channels = options.channels ?? 1;
    if (!socket || socket.readyState !== 1 || this.connection.state !== "ready" || this.stopped) return Promise.reject(new ClientFailure("设备尚未连接", 0));
    if (!this.connection.scopes.includes("reply:create")) return Promise.reject(new ClientFailure("设备尚未获得语音输入权限", 403));
    if (this.audio) return Promise.reject(new ClientFailure("正在处理另一段录音", 409));
    const duration = pcm.byteLength / (options.sampleRate * channels * 2) * 1000;
    if (!Number.isInteger(options.sampleRate) || options.sampleRate < 8000 || options.sampleRate > 48000 || ![1, 2].includes(channels) || pcm.byteLength % (channels * 2) || pcm.byteLength > 6 * 1024 * 1024 || duration < 300 || duration > 180000) return Promise.reject(new ClientFailure("录音必须为 0.3–180 秒且不超过 6 MiB 的有界 PCM", 400));
    if (options.signal?.aborted) return Promise.reject(new ClientFailure("录音已取消", 0));
    const id = createRequestId();
    return new Promise<string>((resolve, reject) => {
      const cancel = () => {
        try { if (this.socket === socket && socket.readyState === 1) socket.send(JSON.stringify({ type: "audio.cancel", audio_id: id })); } catch { /* The disconnected transport cannot confirm cancellation. */ }
        pending.finish(new ClientFailure("录音已取消或识别超时；未自动重试", 0));
      };
      const pending = { id, socket, finish: (error: Error | null, text?: string) => {
        if (this.audio !== pending) return;
        this.audio = null; clearTimeout(timer); options.signal?.removeEventListener("abort", cancel);
        if (error) reject(error); else resolve(text!);
      } };
      this.audio = pending; const timer = setTimeout(cancel, 120000); options.signal?.addEventListener("abort", cancel, { once: true });
      try {
        socket.send(JSON.stringify({ type: "audio.begin", audio_id: id, codec: "pcm-s16le", sample_rate: options.sampleRate, channels, duration_ms: Math.ceil(duration), submit: false }));
        for (let offset = 0, seq = 0; offset < pcm.length; offset += 24000, seq++) {
          const bytes = pcm.subarray(offset, offset + 24000); let binary = "";
          for (const byte of bytes) binary += String.fromCharCode(byte);
          socket.send(JSON.stringify({ type: "audio.chunk", audio_id: id, seq, data: btoa(binary) }));
        }
        socket.send(JSON.stringify({ type: "audio.end", audio_id: id }));
      } catch { cancel(); }
    });
  }
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private stopped = true;
  private terminal = false;
  private pagedSyncOffered = false;
  private detachAuthorizationFailure: (() => void) | undefined;
  private attempts = 0;
  private connection: DeviceConnection = { state: "offline", message: "尚未连接", scopes: [] };
  private identity: DeviceIdentity | null;
  constructor(private readonly options: DeviceSessionOptions) { this.identity = options.identity; options.client.bind(this.identity); }
  start(): void {
    if (!this.stopped) return;
    this.stopped = false; this.terminal = false;
    this.detachAuthorizationFailure = this.options.client.onAuthorizationFailure(() => {
      if (this.stopped) return;
      this.set({ state: "revoked", message: "设备授权已变化，正在重新核验", scopes: [] });
      this.socket?.close();
    });
    this.connect();
  }
  stop(): void {
    this.audio?.finish(new ClientFailure("连接已关闭，录音结果未确认", 0));
    this.stopped = true; this.detachAuthorizationFailure?.(); this.detachAuthorizationFailure = undefined; clearTimeout(this.retry); clearInterval(this.ping);
    const socket = this.socket; this.socket = null; socket?.close();
    this.options.client.invalidate(); this.set({ state: "offline", message: "连接已断开", scopes: [] });
  }
  private set(connection: DeviceConnection): void { if (connection.state !== "ready") this.audio?.finish(new ClientFailure("连接或授权已变化，录音结果未确认", 0)); this.connection = connection; this.options.changed(connection); }
  private connect(): void {
    if (this.stopped) return;
    const url = new URL(this.options.client.socketUrl()); url.searchParams.set("consumption", "1"); url.searchParams.set("paged_sync", "1");
    this.pagedSyncOffered = false;
    const socket = (this.options.socket ?? ((value) => new WebSocket(value)))(url.href);
    this.socket = socket; this.set({ state: "connecting", message: "连接中", scopes: [] });
    const current = (): boolean => !this.stopped && this.socket === socket;
    socket.addEventListener("open", () => { if (current()) this.ping = setInterval(() => { if (socket.readyState === 1) socket.send(JSON.stringify({ type: "ping" })); }, 25_000); });
    socket.addEventListener("message", (event) => {
      if (!current()) return;
      try { this.message(JSON.parse(String(event.data)), socket); }
      catch { this.options.client.invalidate(); this.set({ state: "offline", message: "消息格式无效，请重新连接", scopes: [] }); socket.close(); }
    });
    socket.addEventListener("error", () => socket.close());
    socket.addEventListener("close", () => {
      if (!current()) return;
      clearInterval(this.ping); this.options.client.invalidate();
      if (this.connection.state !== "revoked") this.set({ state: "offline", message: "已断开，正在重连", scopes: [] });
      if (this.terminal) return;
      this.retry = setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.attempts++, 10_000));
    });
  }
  private message(value: unknown, socket: WebSocket): void {
    if (!record(value) || typeof value.type !== "string") throw new Error("Invalid frame");
    if (value.type === "presentation.speech") {
      if (!validPresentationContract("speech", value)) throw new Error("Invalid presentation speech");
      if (this.connection.state === "ready") for (const listener of this.speechListeners) listener(value as unknown as PresentationSpeech);
    } else if (value.type === "audio.result") {
      if (!validAudioResult(value)) throw new Error("Invalid audio result");
      const result = value as unknown as AudioResult, pending = this.audio;
      if (!pending || pending.socket !== socket || result.audio_id !== pending.id || this.connection.state !== "ready") return;
      if (result.status === "recognized") pending.finish(null, result.text!);
      else pending.finish(new ClientFailure(result.error ?? (result.status === "unconfigured" ? "Gateway 尚未配置语音识别" : result.status === "cancelled" ? "录音已取消" : "语音识别失败"), 0));
    } else if (value.type === "hello") {
      const authentication = value.authentication;
      if (!strings(authentication) || !["pair.request", "auth"].every((name) => authentication.includes(name))) throw new Error("Unsupported authentication");
      const version = value.protocol_version;
      if (version !== "1.1.0" && version !== "1.0.0") throw new Error("Unsupported protocol");
      if (version === "1.1.0" && (!strings(value.capabilities) || value.capabilities.some((cap) => !capabilities.includes(cap)) || value.activity_schema !== version || value.event_schema !== version)) throw new Error("Unsupported capabilities");
      if (version === "1.0.0" && ((value.capabilities !== undefined && (!strings(value.capabilities) || value.capabilities.length > 0)) || (value.activity_schema !== undefined && value.activity_schema !== version) || (value.event_schema !== undefined && value.event_schema !== version))) throw new Error("Invalid legacy negotiation");
      const caps = version === "1.1.0" ? value.capabilities as string[] : [];
      this.pagedSyncOffered = caps.includes("paged_sync_v1");
      socket.send(JSON.stringify(this.identity ? this.options.client.authMessage(version, caps) : this.options.client.pairingMessage(this.options.id, this.options.label, version, caps)));
    } else if (value.type === "pairing.required") {
      if (typeof value.code !== "string" || !/^\d{6}$/.test(value.code) || typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))) throw new Error("Invalid pairing");
      this.set({ state: "pairing", message: "请在 Owner Console 批准此设备", code: value.code, expiresAt: value.expires_at, scopes: [] });
    } else if (value.type === "pairing.approved") {
      if (typeof value.token !== "string" || !value.token) throw new Error("Invalid token");
      this.identity = { id: this.options.id, token: value.token }; this.options.client.bind(this.identity); this.options.saveIdentity(this.identity);
      // Reconnect renegotiates with the now persisted identity, without downgrading the announced protocol.
      socket.close();
    } else if (value.type === "auth.ok") {
      if (!this.identity || !record(value.device) || value.device.id !== this.options.id || !strings(value.device.scopes)) throw new Error("Invalid binding");
      if (this.pagedSyncOffered) {
        if (!strings(value.capabilities) || !value.capabilities.includes("paged_sync_v1") || typeof value.sync_session !== "string" || !/^[a-f0-9-]{36}$/.test(value.sync_session)) throw new Error("Invalid paged sync confirmation");
        this.options.client.enablePagedSync(value.sync_session);
      } else this.options.client.enablePagedSync(null);
      this.attempts = 0; this.set({ state: "ready", message: "已连接", scopes: value.device.scopes }); this.synchronize(socket);
    } else if (value.type === "error") {
      if (value.code === "sync_requires_upgrade") this.terminal = true;
      this.options.client.invalidate();
      if (["auth_failed", "device_revoked"].includes(String(value.code))) { this.identity = null; this.options.client.bind(null); this.options.saveIdentity(null); }
      this.set({ state: "revoked", message: typeof value.error === "string" ? value.error : "授权已变化，请重新连接", scopes: [] }); socket.close();
    } else if (this.connection.state === "ready" && ["sync", "activity.created", "activity.updated", "activity.delivery.updated", "quota.sync", "quota.updated"].includes(value.type)) this.synchronize(socket);
  }
  /** Refresh observations that have no push frame, using the current authorized connection. */
  refresh(): Promise<void> {
    const socket = this.socket;
    if (!socket || this.stopped || this.connection.state !== "ready") return Promise.resolve();
    return this.synchronize(socket);
  }
  private synchronize(socket: WebSocket): Promise<void> {
    return this.options.client.sync().then(() => {
      if (!this.stopped && this.socket === socket && this.connection.state === "ready") this.options.synchronized();
    }).catch((error: unknown) => {
      if (this.stopped || this.socket !== socket) return;
      this.set({ state: "revoked", message: error instanceof Error ? error.message : "同步失败，请重新连接", scopes: [] }); socket.close();
    });
  }
}
