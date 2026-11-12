import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceClient } from "../packages/client/src/client.js";
import { OnDemandAudio } from "../packages/client/src/on-demand-audio.js";

// Deterministic protocol-boundary fixtures, not a microphone, STT or live WebSocket test.
class Socket extends EventTarget {
  readyState = 1;
  bufferedAmount = 0;
  sent: Array<Record<string, unknown>> = [];
  send(data: string): void { this.sent.push(JSON.parse(data) as Record<string, unknown>); this.bufferedAmount += data.length; }
  close(): void { if (this.readyState === 3) return; this.readyState = 3; this.dispatchEvent(new Event("close")); }
  emit(value: unknown): void { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) })); }
}
const caps = ["device_profile", "presentation_tiers", "consumption_v1", "paged_sync_v1"];
const hello = { type: "hello", protocol_version: "1.1.0", authentication: ["auth"], capabilities: caps };
const auth = { type: "auth.ok", device: { id: "audio-fixture", scopes: ["activity:view"] }, capabilities: caps, sync_session: "synthetic-session" };
const cleanups: Array<() => void> = [];
afterEach(() => { for (const close of cleanups.splice(0).reverse()) close(); vi.useRealTimers(); });
function setup() {
  const device = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async () => { throw Error("Unexpected HTTP"); } });
  device.bind({ id: "audio-fixture", token: "synthetic-audio-fixture" });
  const sockets: Socket[] = [];
  const audio = new OnDemandAudio(device, () => { const socket = new Socket(); sockets.push(socket); return socket as unknown as WebSocket; });
  cleanups.push(() => audio.cancel());
  return { device, audio, sockets };
}
function result(socket: Socket, overrides: Record<string, unknown> = {}) {
  const begin = socket.sent.find(frame => frame.type === "agent-input.audio.begin")!;
  return { type: "audio.result", status: "recognized", audio_id: begin.audio_id, conversation_id: begin.conversation_id, turn_id: begin.turn_id, text: "合成草稿", ...overrides };
}
function handshake(socket: Socket): void { socket.emit(hello); socket.emit(auth); }

describe("on-demand audio protocol boundaries", () => {
  it.each(["hello", "auth"])("rejects duplicate %s rather than opening another turn", async kind => {
    const { audio, sockets } = setup(), pending = audio.transcribe(new Uint8Array(19200), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toThrow(); const socket = sockets[0]!;
    if (kind === "hello") { socket.emit(hello); socket.emit(hello); }
    else { handshake(socket); socket.emit(auth); }
    await rejected; expect(socket.readyState).toBe(3); expect(sockets).toHaveLength(1);
    expect(socket.sent.filter(frame => frame.type === "agent-input.audio.begin").length).toBeLessThanOrEqual(1);
  });
  it("rejects a result before authentication and never uploads the draft", async () => {
    const { audio, sockets } = setup(), pending = audio.transcribe(new Uint8Array(19200), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toThrow(); const socket = sockets[0]!;
    socket.emit({ type: "audio.result", status: "recognized", audio_id: crypto.randomUUID(), text: "unbound" });
    await rejected; expect(socket.sent).toEqual([]); expect(socket.readyState).toBe(3);
  });
  it.each(["audio_id", "conversation_id", "turn_id"])("rejects a recognized result with the wrong %s", async field => {
    const { audio, sockets } = setup(), pending = audio.transcribe(new Uint8Array(19200), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toMatchObject({ status: 502 }); const socket = sockets[0]!;
    handshake(socket); socket.emit(result(socket, { [field]: crypto.randomUUID() }));
    await rejected; expect(socket.readyState).toBe(3);
  });
  it("waits for bounded upload capacity and ignores a late result after cancellation", async () => {
    vi.useFakeTimers(); const { audio, sockets } = setup(), abort = new AbortController();
    const pending = audio.transcribe(new Uint8Array(32000), { sampleRate: 16000, signal: abort.signal });
    const rejected = expect(pending).rejects.toThrow("cancelled"); const socket = sockets[0]!;
    socket.bufferedAmount = 100000; handshake(socket);
    expect(socket.sent.some(frame => frame.type === "audio.chunk")).toBe(false);
    socket.bufferedAmount = 0; await vi.advanceTimersByTimeAsync(10);
    expect(socket.sent.filter(frame => frame.type === "audio.chunk")).toHaveLength(2);
    abort.abort(); await rejected; const sent = socket.sent.length;
    socket.emit(result(socket)); await vi.advanceTimersByTimeAsync(120000);
    expect(socket.sent).toHaveLength(sent); expect(socket.readyState).toBe(3); expect(sockets).toHaveLength(1);
  });
  it("times out stalled upload once with no reconnector or task submission", async () => {
    vi.useFakeTimers(); const { audio, sockets } = setup();
    const pending = audio.transcribe(new Uint8Array(19200), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toThrow("timed out"); const socket = sockets[0]!;
    socket.bufferedAmount = 100000; handshake(socket); await vi.advanceTimersByTimeAsync(120000); await rejected;
    expect(socket.sent.map(frame => frame.type)).toEqual(["auth", "agent-input.audio.begin", "audio.cancel"]);
    expect(socket.readyState).toBe(3); expect(sockets).toHaveLength(1);
  });
  it("identity changes during stalled upload cancel the old socket before more PCM is sent", async () => {
    vi.useFakeTimers(); const { device, audio, sockets } = setup();
    const pending = audio.transcribe(new Uint8Array(19200), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toThrow("cancelled"); const socket = sockets[0]!;
    socket.bufferedAmount = 100000; handshake(socket); device.bind({ id: "another-device", token: "another-synthetic-token" }); await rejected;
    socket.bufferedAmount = 0; await vi.advanceTimersByTimeAsync(1000);
    expect(socket.sent.some(frame => frame.type === "audio.chunk")).toBe(false); expect(socket.readyState).toBe(3);
  });
});
