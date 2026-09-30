import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { VoiceService } from "../apps/gateway/src/modules/voice/application/service.js";
import type { VoicePorts } from "../apps/gateway/src/modules/voice/ports/context.js";
import { r6Gateway } from "./helpers/r6-gateway.js";

it("voice stop aborts transcription and awaits owned work without publishing a late result", async () => {
  const gateway = await r6Gateway();
  try {
    const paired = await gateway.pair("voice-lifecycle");
    const device = gateway.gateway.store.getDevice(paired.id)!;
    let release!: (value: { text: string; engine: "primary"; primaryError: null }) => void;
    let signal: AbortSignal | undefined;
    const frames: unknown[] = [], write = vi.fn(() => { throw Error("unexpected reply write"); });
    const ports: VoicePorts<string> = {
      ready: () => true, configured: () => true,
      transcribe: (_, options) => { signal = options.signal; return new Promise(resolve => { release = resolve; }); },
      device: () => device, fingerprint: () => "stable", active: () => true, hasAssistantQuery: () => true,
      activity: () => null, visible: () => false, requireActivity: () => { throw Error("unexpected activity"); },
      recordReply: write, assistant: async () => { throw Error("unexpected assistant"); },
      send: (_, message) => frames.push(message), socketDevice: () => device.id, log: () => {}, error: error => { throw error; }, clientError: () => null,
    };
    const voice = new VoiceService(ports), audio_id = randomUUID();
    voice.handleAudioBegin(device, { type: "audio.begin", audio_id, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 1000, submit: false });
    const pcm = Buffer.alloc(12800); for (let offset = 0; offset < pcm.length; offset += 2) pcm.writeInt16LE(offset % 4 ? 8000 : -8000, offset);
    voice.handleAudioChunk("socket", device, { type: "audio.chunk", audio_id, seq: 0, data: pcm.toString("base64") });
    voice.handleAudioEnd("socket", device, { type: "audio.end", audio_id });
    expect(signal).toBeDefined(); expect(voice.inflightCount).toBe(1);
    let stopped = false; const stop = voice.stop().then(() => { stopped = true; });
    await Promise.resolve(); expect(stopped).toBe(false); expect(signal!.aborted).toBe(true);
    release({ text: "late transcript", engine: "primary", primaryError: null }); await stop;
    expect(frames).toEqual([expect.objectContaining({ type: "audio.accepted", audio_id })]); expect(write).not.toHaveBeenCalled();
    expect(voice.sessionCount).toBe(0); expect(voice.inflightCount).toBe(0);
    expect(() => voice.handleAudioBegin(device, {})).toThrow("语音服务已停止");
    voice.start();
    voice.handleAudioBegin(device, { type: "audio.begin", audio_id: randomUUID(), codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 1000, submit: false });
    expect(voice.sessionCount).toBe(1); await voice.stop();
  } finally { await gateway.close(); }
});
