import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { DeviceClient } from "../packages/client/src/client.js";
import { OnDemandAudio } from "../packages/client/src/on-demand-audio.js";
import { OnDemandClient } from "../packages/client/src/on-demand.js";
import { r6Gateway, owner } from "./helpers/r6-gateway.js";
import { codexRuntime } from "./helpers/codex-runtime.js";
import { deviceSocketAllowed } from "../src/device-ingress.js";
const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
function tone(): Uint8Array {
  const bytes = Buffer.alloc(19200);
  for (let i = 0; i < bytes.length / 2; i++) bytes.writeInt16LE(Math.round(8000 * Math.sin(i / 16000 * 2 * Math.PI * 440)), i * 2);
  return bytes;
}
describe("on-demand short audio connection (synthetic PCM/STT, not a physical microphone)", () => {
  async function setup(configured: boolean, grant = true) {
    const directory = mkdtempSync(join(tmpdir(), "anyvia-demand-stt-")); cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
    const script = join(directory, "stt.cjs"); writeFileSync(script, "process.stdout.write('中文合成转写，待核对');");
    const f = await r6Gateway(configured ? { command: `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} {wav}`, timeoutMs: 10000 } : undefined); cleanup.push(f.close);
    const identity = await f.pair("on-demand-audio"); identity.socket.close();
    if (grant) {
      const native = await codexRuntime(); cleanup.push(native.close);
      const created = await f.request("/v2/agent-control/projects", owner, "POST", { name: "audio contract only", cwd: tmpdir(), endpoint: native.endpoint, exclusive_runtime: true });
      expect(created.status).toBe(201); const project = await created.json() as { id: string };
      expect((await f.request("/v2/agent-control/grants", owner, "POST", { device_id: identity.id, project_id: project.id, steer: false, expires_at: Date.now() + 60000 })).status).toBe(200);
    }
    const device = new DeviceClient({ baseUrl: f.url }); device.bind(identity);
    const sent: string[] = [], sockets: WebSocket[] = [];
    const audio = new OnDemandAudio(device, url => {
      const socket = new WebSocket(url); sockets.push(socket);
      const original = socket.send.bind(socket);
      socket.send = ((data: string) => { const value = JSON.parse(data) as { type: string }; sent.push(value.type); expect(deviceSocketAllowed(value.type)).toBe(true); original(data); }) as typeof socket.send;
      return socket as unknown as globalThis.WebSocket;
    }); cleanup.push(() => { audio.cancel(); for (const socket of sockets) socket.terminate(); });
    return { f, device, audio, sockets, sent };
  }
  it("opens only on explicit transcription, produces a draft, closes, and never creates an Agent request", async () => {
    const { f, audio, sockets, sent } = await setup(true);
    expect(sockets).toHaveLength(0);
    await expect(audio.transcribe(tone(), { sampleRate: 16000 })).resolves.toBe("中文合成转写，待核对");
    await vi.waitFor(() => expect(sockets[0]!.readyState).toBe(WebSocket.CLOSED));
    expect(sent[0]).toBe("auth"); expect(sent).toContain("agent-input.audio.begin"); expect(sent).not.toContain("audio.begin");
    expect(sent).not.toContain("ping"); expect(sent).not.toContain("reply.submit");
    expect((f.gateway.store.database.prepare("SELECT count(*) AS n FROM agent_messages").get() as { n: number }).n).toBe(0);
    expect(await (await f.request("/v1/test-inbox", owner)).json()).toMatchObject({ replies: [] });
  });
  it("unconfigured STT is explicit, closes, and is not auto-retried", async () => {
    const { audio, sockets } = await setup(false);
    await expect(audio.transcribe(tone(), { sampleRate: 16000 })).rejects.toThrow("not configured");
    await vi.waitFor(() => expect(sockets[0]!.readyState).toBe(WebSocket.CLOSED)); expect(sockets).toHaveLength(1);
  });
  it("missing project grant rejects without lowering TLS ingress permissions", async () => {
    const { audio, sockets } = await setup(true, false);
    await expect(audio.transcribe(tone(), { sampleRate: 16000 })).rejects.toThrow();
    await vi.waitFor(() => expect(sockets[0]!.readyState).toBe(WebSocket.CLOSED));
    expect(deviceSocketAllowed("audio.begin")).toBe(false); expect(sockets).toHaveLength(1);
  });
  it("revocation on audio auth propagates unauthorized to the parent instead of masquerading as cancel", async () => {
    const { f, audio, device } = await setup(true);
    const parent = new OnDemandClient(device, { binding: "audio-parent", journal: { read: async () => null, replace: async () => undefined } }); cleanup.push(() => parent.dispose());
    await parent.catalog(); expect(parent.getSnapshot().catalog?.projects).toHaveLength(1);
    expect((await f.request("/v1/devices/on-demand-audio/revoke", owner, "POST")).status).toBe(200);
    await expect(audio.transcribe(tone(), { sampleRate: 16000 })).rejects.toMatchObject({ status: 403 });
    expect(parent.getSnapshot()).toMatchObject({ phase: "unauthorized", catalog: null, items: [] });
  });
  it("invalid PCM and pre-cancelled input never open a connection", async () => {
    const { audio, sockets } = await setup(true);
    await expect(audio.transcribe(new Uint8Array(5), { sampleRate: 16000 })).rejects.toMatchObject({ status: 400 });
    await expect(audio.transcribe(tone(), { sampleRate: 16000, signal: AbortSignal.abort() })).rejects.toThrow("cancelled");
    expect(sockets).toHaveLength(0);
  });
  it("cancel and identity change close the one connection with no reconnector", async () => {
    const { audio, device, sockets } = await setup(true);
    const pending = audio.transcribe(tone(), { sampleRate: 16000 });
    const rejected = expect(pending).rejects.toThrow("cancelled"); device.bind(null); await rejected;
    await vi.waitFor(() => expect(sockets[0]!.readyState).toBe(WebSocket.CLOSED)); expect(sockets).toHaveLength(1);
  });
});
