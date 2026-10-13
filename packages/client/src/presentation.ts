import { AVATAR_TIER_LIMITS } from "@anyvia/contracts/resources";
import { ClientFailure, type DeviceClient } from "./client.js";
import type { PresentationBootstrap, PresentationPreferences, SpeechJob, OpenSpeechJob, SpeechReference, PlaybackPermit, PlaybackRenewal, SpriteManifest } from "@anyvia/contracts/resources";
const id = (value: string): string => { if (!/^[a-f0-9]{32}$/.test(value)) throw new ClientFailure("Invalid presentation identifier", 400); return value; };
export class PresentationClient {
  constructor(readonly device: DeviceClient) {}
  private request<T>(path: string, options: RequestInit = {}): Promise<T> { return this.device.request(path, { ...options, signal: options.signal ?? AbortSignal.timeout(8000) }); }
  bootstrap(signal?: AbortSignal): Promise<PresentationBootstrap> { return this.request("/v2/presentation/bootstrap", { ...(signal ? { signal } : {}) }); }
  preferences(): Promise<PresentationPreferences> { return this.request("/v2/presentation/preferences"); }
  async patchPreferences(body: { expected_revision: number; desired_tts?: boolean; desired_avatar?: boolean; manual_obeys_quiet?: boolean; quiet?: { timezone: string; days: number[]; start: string; end: string } | null }): Promise<number> {
    const value = await this.request<{ revision: number }>("/v2/presentation/preferences", { method: "PATCH", body: JSON.stringify(body) });
    if (!Number.isSafeInteger(value?.revision) || value.revision <= body.expected_revision) throw new ClientFailure("Invalid preferences receipt", 502);
    return value.revision;
  }
  async references(): Promise<SpeechReference[]> { return (await this.request<{ references: SpeechReference[] }>("/v2/presentation/references")).references; }
  async jobs(): Promise<OpenSpeechJob[]> { return (await this.request<{ jobs: OpenSpeechJob[] }>("/v2/presentation/speech-jobs")).jobs; }
  job(job: string, signal?: AbortSignal): Promise<SpeechJob> { return this.request(`/v2/presentation/speech-jobs/${id(job)}`, { ...(signal ? { signal } : {}) }); }
  preview(nonce: string, clientGeneration: number, signal?: AbortSignal): Promise<SpeechJob> {
    return this.request("/v2/presentation/previews", { method: "POST", ...(signal ? { signal } : {}), body: JSON.stringify({ phrase_id: "preview", nonce, client_generation: clientGeneration }) });
  }
  create(reference: string, nonce: string, clientGeneration: number, intent: "auto" | "manual", signal?: AbortSignal): Promise<SpeechJob> {
    return this.request("/v2/presentation/speech-jobs", { method: "POST", ...(signal ? { signal } : {}), body: JSON.stringify({ opaque_ref: id(reference), nonce, client_generation: clientGeneration, intent }) });
  }
  start(job: string, clientGeneration: number): Promise<PlaybackPermit> { return this.request(`/v2/presentation/speech-jobs/${id(job)}/start`, { method: "POST", body: JSON.stringify({ client_generation: clientGeneration }) }); }
  renew(job: string, fence: string): Promise<PlaybackRenewal> { return this.request(`/v2/presentation/speech-jobs/${id(job)}/renew`, { method: "POST", body: JSON.stringify({ fence_id: id(fence) }) }); }
  async cancel(job: string): Promise<void> { const value = await this.request<{ state: string; playback: string }>(`/v2/presentation/speech-jobs/${id(job)}/cancel`, { method: "POST", body: "{}" });
    if (!value || !["queued", "submitting", "ready", "upstream_unknown", "failed", "cancelled", "expired"].includes(value.state) || !["not_started", "start_committed", "playing", "done", "cancelled", "expired", "playback_unknown"].includes(value.playback)) throw new ClientFailure("Invalid cancellation receipt", 502);
  }
  async playback(job: string, state: "playing" | "done" | "cancelled" | "playback_unknown"): Promise<void> { const value = await this.request<{ playback: string }>(`/v2/presentation/speech-jobs/${id(job)}/playback`, { method: "POST", body: JSON.stringify({ state }) });
    if (!value || value.playback !== state) throw new ClientFailure("Invalid playback receipt", 502);
  }
  audio(job: string, signal?: AbortSignal): Promise<Blob> { return this.device.media(`/v2/presentation/audio/${id(job)}`, { type: "audio/wav", maxBytes: 4194304 + 44, ...(signal ? { signal } : {}) }); }
  async manifest(avatar: string, signal?: AbortSignal): Promise<SpriteManifest> {
    const manifest = await this.request<SpriteManifest>(`/v2/presentation/avatars/${id(avatar)}/manifest`, { ...(signal ? { signal } : {}) });
    const limit = AVATAR_TIER_LIMITS[manifest.tier], paths = new Set<string>(); let pixels = 0;
    for (const asset of manifest.assets) {
      if (paths.has(asset.path) || asset.w > limit.edge || asset.h > limit.edge || !/\.(png|rgb565)$/.test(asset.path)) throw new ClientFailure("Invalid avatar asset budget", 502);
      paths.add(asset.path); if (asset.path.endsWith(".png")) pixels += asset.w * asset.h;
    }
    if (manifest.id !== avatar || pixels > limit.pixels || manifest.canvas.w > limit.edge || manifest.canvas.h > limit.edge || !manifest.poster.endsWith(".png") || !paths.has(manifest.poster) || Object.values(manifest.states).some(state => !paths.has(state.asset))) throw new ClientFailure("Invalid avatar manifest budget", 502);
    return manifest;
  }
  asset(avatar: string, path: string, signal?: AbortSignal): Promise<Blob> {
    if (!/^[A-Za-z0-9._-]{1,64}\.(png|webp)$/.test(path)) throw new ClientFailure("Invalid avatar asset", 400);
    return this.device.media(`/v2/presentation/avatars/${id(avatar)}/assets/${path}`, { type: path.endsWith(".webp") ? "image/webp" : "image/png", maxBytes: 16777216, ...(signal ? { signal } : {}) });
  }
  async image(avatar: string, asset: SpriteManifest["assets"][number], signal?: AbortSignal): Promise<Blob> {
    if (!asset.path.endsWith(".png")) throw new ClientFailure("Unsupported avatar image", 502);
    const blob = await this.asset(avatar, asset.path, signal), bytes = await blob.arrayBuffer(), view = new DataView(bytes);
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (view.byteLength < 33 || !signature.every((value, index) => view.getUint8(index) === value) || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 || view.getUint32(16) !== asset.w || view.getUint32(20) !== asset.h || asset.w < 1 || asset.h < 1 || asset.w > 2048 || asset.h > 2048) throw new ClientFailure("Invalid avatar image dimensions", 502);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
    if (hash !== asset.sha256) throw new ClientFailure("Invalid avatar image checksum", 502);
    return blob;
  }
  async envelope(job: string): Promise<{ hop_ms: number; values: number[] }> {
    const value = await this.request<{ hop_ms: number; values: number[] }>(`/v2/presentation/envelopes/${id(job)}`);
    if (!value || !Number.isSafeInteger(value.hop_ms) || value.hop_ms < 1 || !Array.isArray(value.values) || value.values.length > 6000 || !value.values.every(item => typeof item === "number" && Number.isFinite(item) && item >= 0 && item <= 1)) throw new ClientFailure("Invalid energy envelope", 502);
    return value;
  }
}
