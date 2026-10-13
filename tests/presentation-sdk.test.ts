import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { DeviceClient } from "@anyvia/client";
import { PresentationClient } from "@anyvia/client/presentation";
import { validPresentationContract } from "@anyvia/contracts/browser";
import { r6Gateway, owner } from "./helpers/r6-gateway.js";

it("presentation SDK decodes real Gateway preferences, references, jobs, permits and bounded audio", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end('data: {"code":0,"data":"AAE="}\n\ndata: {"code":20000000,"message":"ok"}\n\n');
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const gateway = await r6Gateway();
  try {
    const paired = await gateway.pair("presentation-sdk", undefined, { form_factor: "mobile", occasion: "work", auth_class: "strong", presentation_cap: "full" }), client = new DeviceClient({ baseUrl: gateway.url }); client.bind(paired);
    const api = new PresentationClient(client);
    expect((await api.bootstrap()).tts.desired_enabled).toBe(false);
    const created = await gateway.request("/v2/owner/presentation/profiles", owner, "POST", { adapter: "doubao-v3-sse", endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v3/tts/unidirectional/sse`, auth_mode: "api-key", voice: "fixture", model: "fixture", allow_loopback: true });
    const profile = await created.json() as { id: string };
    expect((await gateway.request(`/v2/owner/presentation/profiles/${profile.id}/secret`, owner, "POST", { secret: "synthetic-owned-key" })).status).toBe(200);
    expect((await gateway.request("/v2/owner/presentation/grants", owner, "POST", { profile_id: profile.id, device_id: paired.id, generation: gateway.gateway.authorization.description(paired.id).generation, classes: ["assistant_reply"], max_calls: 4, max_bytes: 100000 })).status).toBe(200);
    const initial = await api.preferences();
    expect((await gateway.request("/v2/owner/presentation/preferences", owner, "POST", { device_id: paired.id, expected_revision: initial.revision, profile_id: profile.id })).status).toBe(200);
    const prefs = await api.preferences(); expect(await api.patchPreferences({ expected_revision: prefs.revision, desired_tts: true })).toBe(prefs.revision + 1);
    const reply = await client.assistantTurn({ conversation_id: randomUUID(), turn_id: randomUUID(), text: "有哪些未读事项" });
    expect(reply.status).toBe("completed"); expect(await api.references()).toHaveLength(1);
    const job = await api.preview("sdk-preview-once", 1);
    await expect.poll(async () => (await api.job(job.id)).state).toBe("ready");
    expect((await api.jobs()).some(row => row.id === job.id)).toBe(true);
    expect((await api.audio(job.id)).type).toBe("audio/wav");
    const permit = await api.start(job.id, 1); expect(permit.may_play).toBe(true);
    expect((await api.start(job.id, 1)).may_play).toBe(false);
    expect((await api.renew(job.id, permit.fence_id!)).fence_id).toBe(permit.fence_id);
    await api.playback(job.id, "playing"); await api.playback(job.id, "done");
    await expect(api.start(job.id, 1)).rejects.toThrow("播放已结束");
  } finally { await gateway.close(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

it("public presentation SDK rejects owner paths, broken permits and oversized or stale media", async () => {
  expect(validPresentationContract("start", { may_play: true, fence_id: "invalid", expires_at: 100, playback: "start_committed" })).toBe(false);
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:4000", fetch: async () => new Response(new Uint8Array(8), { headers: { "content-type": "audio/wav" } }) });
  client.bind({ id: "sdk-media", token: "synthetic" });
  await expect(client.media("/v2/owner/presentation/avatars", { type: "audio/wav", maxBytes: 4 })).rejects.toThrow("Invalid media request");
  await expect(client.media(`/v2/presentation/audio/${"a".repeat(32)}`, { type: "audio/wav", maxBytes: 4 })).rejects.toThrow("budget");
  let release!: (response: Response) => void;
  const stale = new DeviceClient({ baseUrl: "http://127.0.0.1:4000", fetch: () => new Promise(resolve => { release = resolve; }) });
  stale.bind({ id: "sdk-stale", token: "synthetic" });
  const promise = stale.media(`/v2/presentation/audio/${"b".repeat(32)}`, { type: "audio/wav", maxBytes: 32 });
  stale.invalidate(); release(new Response(new Uint8Array(8), { headers: { "content-type": "audio/wav" } }));
  await expect(promise).rejects.toThrow("Obsolete media");
});

it("avatar SDK rejects pixel budget inflation and pre-decode dimensions or checksum drift", async () => {
  const avatar = "a".repeat(32), asset = { path: "poster.png", sha256: "0".repeat(64), w: 1, h: 1 };
  let payload: unknown = { schema: "sprite-v1", id: avatar, version: 1, tier: "mcu", poster: asset.path, canvas: { w: 1, h: 1 }, assets: [{ ...asset, w: 512 }], states: { idle: { asset: asset.path, fallback: "image" } }, anchors: { eyes: [.5, .5], mouth: [.5, .7] }, license: "synthetic" };
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:4100", fetch: async () => payload instanceof Uint8Array ? new Response(new Uint8Array(payload), { headers: { "Content-Type": "image/png" } }) : Response.json(payload) }); client.bind({ id: "media", token: "synthetic" });
  const api = new PresentationClient(client); await expect(api.manifest(avatar)).rejects.toThrow("asset budget");
  payload = new Uint8Array(33); const view = new DataView((payload as Uint8Array).buffer); view.setUint32(0, 0x89504e47); view.setUint32(4, 0x0d0a1a0a); view.setUint32(8, 13); view.setUint32(12, 0x49484452); view.setUint32(16, 65535); view.setUint32(20, 1);
  await expect(api.image(avatar, asset)).rejects.toThrow("dimensions"); view.setUint32(16, 1);
  await expect(api.image(avatar, asset)).rejects.toThrow("checksum");
});
