import { validAudioResult } from "@anyvia/contracts/browser";
import type { AudioResult } from "@anyvia/contracts/resources";
import { ClientFailure, createRequestId, type DeviceClient } from "./client.js";

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
const caps = ["device_profile", "presentation_tiers", "consumption_v1", "paged_sync_v1"];
/** One short-lived, bounded project-draft transcription. Never submits a task, plays audio,
 * consumes sync pages, reconnects, or retries. Uses the existing device-ingress allowlist. */
export class OnDemandAudio {
  private active: (() => void) | null = null;
  constructor(private readonly device: DeviceClient, private readonly socket: (url: string) => WebSocket = url => new WebSocket(url)) {}
  cancel(): void { this.active?.(); }
  async transcribe(pcm: Uint8Array, options: { sampleRate: number; channels?: number; signal?: AbortSignal }): Promise<string> {
    const channels = options.channels ?? 1, duration = pcm.byteLength / (options.sampleRate * channels * 2) * 1000;
    if (this.active) return Promise.reject(new ClientFailure("Another recording is active", 409));
    if (!Number.isInteger(options.sampleRate) || options.sampleRate < 8000 || options.sampleRate > 48000 || ![1, 2].includes(channels)
      || pcm.byteLength % (channels * 2) || pcm.byteLength > 6 * 1024 * 1024 || duration < 300 || duration > 180000) return Promise.reject(new ClientFailure("PCM must be 0.3–180 seconds and at most 6 MiB", 400));
    if (options.signal?.aborted) return Promise.reject(new ClientFailure("Transcription cancelled", 0));
    const initial = this.device.authMessage("1.1.0", caps) as { device_id: string };
    const url = new URL(this.device.socketUrl()); url.searchParams.set("paged_sync", "1"); url.searchParams.set("consumption", "1");
    const socket = this.socket(url.href), audioId = createRequestId(), conversation = createRequestId(), turn = createRequestId();
    return new Promise<string>((resolve, reject) => {
      let done = false, authenticated = false, began = false, hello = false, offset = 0, seq = 0;
      let pumpTimer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(deadline); clearTimeout(pumpTimer); detach(); options.signal?.removeEventListener("abort", cancel);
        socket.removeEventListener("message", receive);
        // Keep the error listener until close: aborting a CONNECTING socket may emit an error.
        this.active = null; socket.close();
      };
      const finish = (error: Error | null, text?: string) => { if (done) return; done = true; cleanup(); if (error) reject(error); else resolve(text!); };
      const send = (value: unknown) => socket.send(JSON.stringify(value));
      const cancel = () => {
        if (done) return;
        try { if (began && socket.readyState === 1) send({ type: "audio.cancel", audio_id: audioId }); } catch { /* No retry, and no claim of remote cancellation. */ }
        finish(new ClientFailure("Transcription cancelled or timed out; not retried", 0));
      };
      const broken = () => finish(new ClientFailure("Audio connection lost; draft not confirmed", 0));
      const closed = () => { broken(); socket.removeEventListener("error", broken); socket.removeEventListener("close", closed); };
      const pump = () => {
        if (done) return;
        try {
          if (JSON.stringify(this.device.authMessage("1.1.0", caps)) !== JSON.stringify(initial)) throw new ClientFailure("Audio identity changed", 403);
          while (offset < pcm.byteLength && socket.bufferedAmount < 96_000) {
            const chunk = pcm.subarray(offset, offset + 24000); let binary = "";
            for (const byte of chunk) binary += String.fromCharCode(byte);
            send({ type: "audio.chunk", audio_id: audioId, seq: seq++, data: btoa(binary) }); offset += chunk.length;
          }
          if (offset < pcm.byteLength) pumpTimer = setTimeout(pump, 10);
          else send({ type: "audio.end", audio_id: audioId });
        } catch (error) { finish(error instanceof Error ? error : new Error("Audio upload failed")); }
      };
      const receive = (event: MessageEvent) => {
        if (done) return;
        try {
          if (JSON.stringify(this.device.authMessage("1.1.0", caps)) !== JSON.stringify(initial)) throw new ClientFailure("Audio identity changed", 403);
          const value: unknown = JSON.parse(String(event.data));
          if (!object(value)) throw new ClientFailure("Invalid audio frame", 502);
          if (value.type === "hello") {
            if (hello || value.protocol_version !== "1.1.0" || !strings(value.authentication) || !value.authentication.includes("auth")
              || !strings(value.capabilities) || !value.capabilities.includes("paged_sync_v1") || value.capabilities.some(cap => !caps.includes(cap))) throw new ClientFailure("Bounded audio negotiation unsupported", 502);
            hello = true; send(this.device.authMessage("1.1.0", value.capabilities));
          } else if (value.type === "auth.ok") {
            if (!hello || authenticated || !object(value.device) || value.device.id !== initial.device_id || !strings(value.device.scopes) || !value.device.scopes.includes("activity:view")
              || !strings(value.capabilities) || !value.capabilities.includes("paged_sync_v1") || typeof value.sync_session !== "string") throw new ClientFailure("Invalid audio authentication", 403);
            authenticated = true; began = true;
            send({ type: "agent-input.audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: options.sampleRate, channels, duration_ms: Math.ceil(duration), conversation_id: conversation, turn_id: turn });
            pump();
          } else if (value.type === "audio.result") {
            if (!authenticated || !validAudioResult(value)) throw new ClientFailure("Invalid transcription result", 502);
            const result = value as unknown as AudioResult;
            if (result.audio_id !== audioId || (result.conversation_id !== undefined && result.conversation_id !== conversation)
              || (result.turn_id !== undefined && result.turn_id !== turn)
              || (result.status === "recognized" && (result.conversation_id !== conversation || result.turn_id !== turn))) throw new ClientFailure("Transcription identity mismatch", 502);
            if (result.status === "recognized" && result.text?.trim()) finish(null, result.text);
            else finish(new ClientFailure(result.status === "unconfigured" ? "STT is not configured" : "Transcription unavailable; task not submitted", 0));
          } else if (value.type === "error") {
            // Settle before invalidation; otherwise our cancellation listener masks the actual failure.
            // Never log upstream diagnostics or loosen the device ingress allowlist.
            const authFailure = ["auth_failed", "device_revoked", "authorization_changed"].includes(String(value.code));
            finish(new ClientFailure(authFailure ? "Audio authorization changed; reconnect this device" : "Audio rejected; refresh the project grant before retrying", authFailure ? 403 : 400));
            if (authFailure) this.device.authorizationFailed(403); else this.device.invalidate();
          }
        } catch (error) { finish(error instanceof Error ? error : new Error("Invalid audio frame")); }
      };
      const deadline = setTimeout(cancel, 120000), detach = this.device.onInvalidation(cancel);
      this.active = cancel; options.signal?.addEventListener("abort", cancel, { once: true });
      socket.addEventListener("message", receive); socket.addEventListener("error", broken); socket.addEventListener("close", closed);
      if (options.signal?.aborted) cancel();
    });
  }
}
