import { existsSync, mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { r6Gateway, owner } from "./helpers/r6-gateway.js";

type Fixture = Awaited<ReturnType<typeof r6Gateway>>;
type Phone = Awaited<ReturnType<Fixture["pair"]>>;
const fixtures: Fixture[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });
async function begin(phone: Phone, audioId = randomUUID()) {
  phone.socket.send(JSON.stringify({ type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 100, submit: false }));
  phone.socket.send(JSON.stringify({ type: "audio.chunk", audio_id: audioId, seq: 0, data: "AAAAAA==" }));
  phone.socket.send(JSON.stringify({ type: "ping" })); await phone.inbox.next("pong");
  return audioId;
}
describe("audio is bound to the begin identity", () => {
  it.each(["rebind", "rotate", "grant"] as const)("%s rejects the previous audio and permits a new one", async (change) => {
    const f = await r6Gateway(); fixtures.push(f); let phone = await f.pair("audio-phone");
    const oldAudio = await begin(phone);
    if (change === "rebind") {
      expect((await f.request(`/v1/devices/${phone.id}/revoke`, owner, "POST")).status).toBe(200);
      phone = await f.pair(phone.id);
    } else if (change === "rotate") {
      const response = await f.request(`/v1/devices/${phone.id}/rotate`, owner, "POST");
      expect(response.status).toBe(200);
      const { token } = await response.json() as { token: string };
      phone = await f.reconnect(phone.id, token);
    } else {
      expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
        source_ids: [], activity_ids: [], source_keys: [], include_history: false,
      })).status).toBe(200);
      phone = await f.reconnect(phone.id, phone.token);
    }
    phone.socket.send(JSON.stringify({ type: "audio.chunk", audio_id: oldAudio, seq: 1, data: "AAAAAA==" }));
    expect(await phone.inbox.next("audio.result")).toMatchObject({ status: "failed" });
    phone.socket.send(JSON.stringify({ type: "audio.end", audio_id: oldAudio }));
    expect(await phone.inbox.next("audio.result")).toMatchObject({ status: "failed" });
    expect(phone.inbox.messages.some((item) => item.type === "audio.accepted")).toBe(false);
    const current = await begin(phone);
    phone.socket.send(JSON.stringify({ type: "audio.end", audio_id: current }));
    expect(await phone.inbox.next("audio.accepted")).toMatchObject({ bytes: 4 });
    expect(await phone.inbox.next("audio.result")).toMatchObject({ status: "unconfigured" });
    expect((await (await f.request("/v1/test-inbox", owner)).json()) as object).toMatchObject({ replies: [] });
  });
  it.each(["rebind", "grant"] as const)("%s during STT cannot publish the previous identity's result", async (change) => {
    const directory = mkdtempSync(join(tmpdir(), "r6-stt-binding-"));
    const started = join(directory, "started"); const release = join(directory, "release"); const done = join(directory, "done");
    const script = join(directory, "stt.cjs");
    writeFileSync(script, `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(started)}, '1');
      const timeout = setTimeout(() => process.exit(2), 5000);
      const poll = setInterval(() => { if (!fs.existsSync(${JSON.stringify(release)})) return;
        clearInterval(poll); clearTimeout(timeout); console.log('SYNTHETIC_OLD_IDENTITY');
        fs.writeFileSync(${JSON.stringify(done)}, '1'); }, 10);`);
    const f = await r6Gateway({ command: `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} {wav}`, timeoutMs: 6000 });
    try {
      const phone = await f.pair("audio-inflight"); const audioId = randomUUID();
      // 识别前网关会拒绝过短/静音音频，竞态用例需要真正进入 STT 子进程
      const tone = Buffer.alloc(16_000);
      for (let index = 0; index < 8_000; index += 1) tone.writeInt16LE(Math.round(8_000 * Math.sin((index / 16_000) * 2 * Math.PI * 440)), index * 2);
      phone.socket.send(JSON.stringify({ type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 1000, submit: true }));
      phone.socket.send(JSON.stringify({ type: "audio.chunk", audio_id: audioId, seq: 0, data: tone.toString("base64") }));
      phone.socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));
      await phone.inbox.next("audio.accepted");
      await expect.poll(() => existsSync(started)).toBe(true);
      if (change === "rebind") {
        expect((await f.request(`/v1/devices/${phone.id}/revoke`, owner, "POST")).status).toBe(200);
        await f.pair(phone.id);
      } else {
        expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
          source_ids: [], activity_ids: [], source_keys: [], include_history: false,
        })).status).toBe(200);
        await f.reconnect(phone.id, phone.token);
      }
      writeFileSync(release, "1");
      await expect.poll(() => existsSync(done)).toBe(true);
      // Allow the child process close handler and the asynchronous transcription continuation to finish.
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(await (await f.request("/v1/test-inbox", owner)).json()).toMatchObject({ replies: [] });
      expect(phone.inbox.messages.some((item) => item.type === "reply.accepted" || item.status === "recognized")).toBe(false);
    } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
  });
  it("another device cannot replace or delete an existing audio session", async () => {
    const f = await r6Gateway(); fixtures.push(f); const a = await f.pair("audio-a"); const b = await f.pair("audio-b");
    const id = await begin(a);
    await begin(b, id);
    expect(await b.inbox.next("error")).toMatchObject({ error: "音频会话标识已占用" });
    expect(await b.inbox.next("audio.result")).toMatchObject({ status: "failed" });
    a.socket.send(JSON.stringify({ type: "audio.end", audio_id: id }));
    expect(await a.inbox.next("audio.accepted")).toMatchObject({ bytes: 4 });
  });
  it("a child read-only binding never obtains audio write scopes from its parent", async () => {
    const f = await r6Gateway(); fixtures.push(f); const parent = await f.pair("audio-parent");
    const child = await f.pair("audio-child", ["activity:view", "quota:view"]);
    expect((await f.request(`/v1/owner/devices/${child.id}/parent`, owner, "PUT", { parent_id: parent.id })).status).toBe(200);
    const linked = await f.reconnect(child.id, child.token);
    linked.socket.send(JSON.stringify({ type: "audio.begin", audio_id: randomUUID(), codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 100 }));
    expect((await linked.inbox.next("error")).error).toContain("scope");
    expect((await f.request(`/v1/devices/${parent.id}/revoke`, owner, "POST")).status).toBe(200);
    expect((await linked.inbox.next("error")).code).toBe("device_revoked");
  });
});
