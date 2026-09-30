import { afterEach, expect, it, vi } from "vitest";
import { DeviceClient } from "@anyvia/client";
import { DeviceSession, type DeviceConnection } from "@anyvia/client/session";
class Socket extends EventTarget {
  readyState = 1;
  sent: Array<Record<string, unknown>> = [];
  closed = false;
  send(value: string) { this.sent.push(JSON.parse(value) as Record<string, unknown>); }
  close() { if (this.closed) return; this.closed = true; this.dispatchEvent(new Event("close")); }
  message(value: unknown) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) })); }
}
const hello = { type: "hello", protocol_version: "1.1.0", authentication: ["pair.request", "auth"], capabilities: ["device_profile"], activity_schema: "1.1.0", event_schema: "1.1.0" };
function fixture(paired = true, fetcher?: typeof fetch) {
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:4321", ...(fetcher ? { fetch: fetcher } : {}) });
  const sync = vi.spyOn(client, "sync").mockResolvedValue(undefined), invalidation = vi.spyOn(client, "invalidate");
  const sockets: Socket[] = [], changes: DeviceConnection[] = [];
  const saved = vi.fn(), synchronized = vi.fn();
  const session = new DeviceSession({ client, id: "test-screen", label: "Test", identity: paired ? { id: "test-screen", token: "synthetic-device-token" } : null,
    saveIdentity: saved, synchronized, changed: (connection) => changes.push(connection), socket: () => { const socket = new Socket(); sockets.push(socket); return socket as unknown as WebSocket; } });
  session.start(); return { client, session, sync, invalidation, sockets, changes, saved, synchronized };
}
afterEach(() => { vi.useRealTimers(); });
it("rejects an unsupported hello without downgrading or transmitting credentials", () => {
  vi.useFakeTimers(); const f = fixture();
  f.sockets[0]!.message({ ...hello, capabilities: ["unknown_capability"] });
  expect(f.sockets[0]!.sent).toEqual([]); expect(f.sockets[0]!.closed).toBe(true); f.session.stop();
});
it("pins auth.ok to the paired device and refuses another identity", () => {
  vi.useFakeTimers(); const f = fixture(); f.sockets[0]!.message(hello);
  expect(f.sockets[0]!.sent[0]?.type).toBe("auth");
  f.sockets[0]!.message({ type: "auth.ok", device: { id: "another-screen", scopes: [] } });
  expect(f.sync).not.toHaveBeenCalled(); expect(f.sockets[0]!.closed).toBe(true); f.session.stop();
});
it("disconnect clears the cache and late sync cannot restore a rendered projection", async () => {
  vi.useFakeTimers(); const f = fixture(); let release!: () => void;
  f.sync.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
  f.sockets[0]!.message(hello); f.sockets[0]!.message({ type: "auth.ok", device: { id: "test-screen", scopes: ["activity:view"] } });
  f.session.stop(); release(); await Promise.resolve();
  expect(f.invalidation).toHaveBeenCalled(); expect(f.synchronized).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000); expect(f.sockets).toHaveLength(1);
});
it("revocation erases credentials before reconnect and ignores superseded socket messages", async () => {
  vi.useFakeTimers(); const f = fixture(); const first = f.sockets[0]!;
  first.message(hello); first.message({ type: "error", code: "device_revoked", error: "已撤销" });
  expect(f.saved).toHaveBeenLastCalledWith(null);
  await vi.advanceTimersByTimeAsync(1000);
  const second = f.sockets[1]!; second.message(hello);
  expect(second.sent[0]?.type).toBe("pair.request");
  first.message({ type: "pairing.approved", token: "obsolete-token" }); expect(f.saved).toHaveBeenCalledTimes(1);
  f.session.stop();
});
it("accepts legacy hello only with consistent schemas and no capabilities", () => {
  vi.useFakeTimers(); const f = fixture(false);
  f.sockets[0]!.message({ type: "hello", protocol_version: "1.0.0", authentication: ["pair.request", "auth"] });
  expect(f.sockets[0]!.sent[0]).toEqual({ type: "pair.request", device_id: "test-screen", label: "Test" }); f.session.stop();
});

it("HTTP authorization rejection hides a ready projection without waiting for WS revocation", async () => {
  vi.useFakeTimers(); const f = fixture(true, async () => new Response("Denied", { status: 403 }));
  f.sockets[0]!.message(hello); f.sockets[0]!.message({ type: "auth.ok", device: { id: "test-screen", scopes: ["activity:view"] } });
  expect(f.changes.at(-1)?.state).toBe("ready");
  await expect(f.client.catalog()).rejects.toMatchObject({ status: 403 });
  expect(f.changes.at(-1)?.state).toBe("revoked"); expect(f.sockets[0]!.closed).toBe(true);
  f.session.stop(); const count = f.changes.length;
  await expect(f.client.catalog()).rejects.toThrow(); expect(f.changes).toHaveLength(count);
});

it("audio draft upload is bounded, ordered and bound to one response identifier", async () => {
  vi.useFakeTimers(); const f = fixture(), socket = f.sockets[0]!;
  socket.message(hello); socket.message({ type: "auth.ok", device: { id: "test-screen", scopes: ["reply:create"] } });
  const promise = f.session.transcribe(new Uint8Array(32000), { sampleRate: 16000 });
  const frames = socket.sent.slice(1), begin = frames[0]!;
  expect(begin).toMatchObject({ type: "audio.begin", submit: false, duration_ms: 1000 });
  expect(frames.slice(1, 3).map(frame => frame.seq)).toEqual([0, 1]); expect(frames.at(-1)?.type).toBe("audio.end");
  socket.message({ type: "audio.result", audio_id: crypto.randomUUID(), status: "recognized", text: "unrelated" });
  socket.message({ type: "audio.result", audio_id: begin.audio_id, status: "recognized", text: "editable draft" });
  await expect(promise).resolves.toBe("editable draft");
  expect(socket.sent.some(frame => frame.type === "reply.submit")).toBe(false); f.session.stop();
});

it("audio cancellation and disconnect never resend on a new connection", async () => {
  vi.useFakeTimers(); const f = fixture(), socket = f.sockets[0]!;
  socket.message(hello); socket.message({ type: "auth.ok", device: { id: "test-screen", scopes: ["reply:create"] } });
  const controller = new AbortController(), promise = f.session.transcribe(new Uint8Array(16000), { sampleRate: 16000, signal: controller.signal });
  const cancelled = expect(promise).rejects.toThrow("取消"); controller.abort(); await cancelled;
  expect(socket.sent.at(-1)?.type).toBe("audio.cancel");
  const next = f.session.transcribe(new Uint8Array(16000), { sampleRate: 16000 });
  const disconnected = expect(next).rejects.toThrow("连接或授权已变化"); socket.close(); await disconnected;
  await vi.advanceTimersByTimeAsync(1000); f.sockets[1]!.message(hello);
  expect(f.sockets[1]!.sent.map(frame => frame.type)).toEqual(["auth"]); f.session.stop();
});

it("invalid recognized result fails closed and never supplies an undefined draft", async () => {
  vi.useFakeTimers(); const f = fixture(), socket = f.sockets[0]!;
  socket.message(hello); socket.message({ type: "auth.ok", device: { id: "test-screen", scopes: ["reply:create"] } });
  const promise = f.session.transcribe(new Uint8Array(16000), { sampleRate: 16000 }), failure = expect(promise).rejects.toThrow();
  socket.message({ type: "audio.result", audio_id: socket.sent[1]!.audio_id, status: "recognized" });
  await failure; expect(socket.closed).toBe(true); f.session.stop();
});
