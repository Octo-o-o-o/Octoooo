import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectSpritePack, storeZip } from "../src/avatars/inspect-pack.js";
import { isolationWorkerOptions } from "../src/avatars/isolate.js";
import { reduceAttention } from "../src/speech/attention.js";
import { addressClass, pinEndpoint, pinnedRequest, validateRegistration } from "../src/speech/endpoint.js";
import { decide, isQuiet } from "../src/speech/policy.js";
import { presentationOwnerAllowed } from "../src/speech/routes.js";
import { PresentationService, type DeviceActor } from "../src/speech/service.js";
import { DoubaoSseDecoder } from "../src/speech/sse.js";
import { utf8Bound } from "../src/speech/utf8.js";
import { pcmToWav, readWav } from "../src/speech/wav.js";
import { PRODUCTS } from "../src/speech/contract.js";
import { Store } from "../src/store.js";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { SourceObservations } from "../src/source-observations.js";
import { QueryAuthorization } from "../src/authorization.js";
import type { RoutingService } from "../src/routing.js";

const dirs: string[] = [];
const stores: Store[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const actor = (patch: Partial<DeviceActor> = {}): DeviceActor => ({
  id: "device-1",
  presentation: "full",
  active: true,
  parentActive: true,
  generation: 1,
  bindingId: "binding-1",
  authClass: "strong",
  formFactor: "mobile",
  ...patch,
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function sse(): Buffer {
  return Buffer.from('data: {"code":0,"data":"AAE="}\n\ndata: {"code":20000000,"message":"ok"}\n\n');
}

function service(transportCalls: Array<{ headers: Record<string, string> }> = []) {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-speech-"));
  dirs.push(dir);
  const store = new Store(":memory:");
  stores.push(store);
  let now = Date.parse("2026-09-23T03:00:00.000Z");
  const presentation = new PresentationService(store.database, {
    now: () => now,
    mediaRoot: dir,
    transport: async (request) => {
      transportCalls.push({ headers: request.headers });
      return { status: 200, contentType: "text/event-stream", body: sse() };
    },
  });
  return {
    presentation,
    store,
    setNow(value: number) { now = value; },
  };
}

async function ready(presentation: PresentationService, device = actor()) {
  const profile = presentation.saveProfile({
    adapter: "doubao-v3-sse",
    endpoint: "https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse",
    auth_mode: "api-key",
    voice: "zh_female_vv_uranus_bigtts",
    model: "seed-tts-2.0",
    allow_lan: false,
    allow_loopback: false,
  });
  presentation.putSecret(profile.id, "test-key-not-real");
  presentation.grant({ profile_id: profile.id, device_id: device.id, classes: ["assistant_reply", "attention"], max_calls: 4, max_bytes: 1000000, generation: device.generation });
  presentation.patchPreferences(device, { expected_revision: 1, desired_tts: true });
  return profile;
}

describe("speech bounds and policy", () => {
  it("keeps explicit speech and fallback within 300 UTF-8 bytes", () => {
    const han = "项".repeat(200);
    const emoji = "😀".repeat(100);
    const mixed = `A${"é".repeat(200)}👨‍👩‍👧‍👦`;
    for (const value of [han, emoji, mixed]) {
      const bounded = utf8Bound(value);
      expect(Buffer.byteLength(bounded.text)).toBeLessThanOrEqual(300);
      expect(bounded.truncated).toBe(true);
      expect(bounded.text.endsWith("…")).toBe(true);
    }
    expect(utf8Bound("短句").truncated).toBe(false);
  });

  it("keeps preview available while automatic speech stays off", () => {
    const base = {
      configured: true, desired: false, active: true, parentActive: true, presentation: "full" as const,
      profileUse: true, egress: true, budget: true, quiet: false, manualObeysQuiet: true, platform: true,
    };
    expect(decide({ ...base, trigger: "auto" }).effective_enabled).toBe(false);
    expect(decide({ ...base, trigger: "preview" }).effective_enabled).toBe(true);
    expect(decide({ ...base, trigger: "preview" }).desired_enabled).toBe(false);
    expect(decide({ ...base, desired: true, trigger: "auto", egress: false }).reason).toBe("egress_denied");
  });

  it("understands quiet hours across midnight", () => {
    const rule = { timezone: "Asia/Shanghai", days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "07:00" };
    expect(isQuiet(Date.parse("2026-09-23T15:30:00.000Z"), rule)).toBe(true);
    expect(isQuiet(Date.parse("2026-09-23T02:00:00.000Z"), rule)).toBe(false);
    expect(() => isQuiet(Date.parse("2026-11-01T05:30:00.000Z"), { ...rule, timezone: "America/New_York" })).not.toThrow();
  });
});

describe("provider parsing and egress", () => {
  it("rejects a broken SSE stream and accepts split UTF-8", () => {
    const bad = new DoubaoSseDecoder();
    expect(bad.push(Buffer.from("data: {no}\n\n"))).toBe(false);
    const good = new DoubaoSseDecoder();
    const payload = Buffer.from('data: {"code":0,"message":"中文","data":"AAE="}\n\ndata: {"code":20000000}\n\n');
    expect(good.push(payload.subarray(0, 12))).toBe(true);
    expect(good.push(payload.subarray(12))).toBe(true);
    const pcm = good.finish();
    expect(pcm?.length).toBe(2);
    const crlf = new DoubaoSseDecoder();
    expect(crlf.push(Buffer.from('data: {"code":0,"data":"AAE="}\r\n\r\ndata: {"code":20000000}\r\n\r\n'))).toBe(true);
    expect(crlf.finish()?.length).toBe(2);
  });

  it("reads WAV without assuming a 44 byte header", () => {
    const wav = pcmToWav(Buffer.from([0, 0, 1, 0]), 24000);
    const extra = Buffer.concat([wav.subarray(0, 12), Buffer.from("fact"), Buffer.from([4, 0, 0, 0, 1, 0, 0, 0]), wav.subarray(12)]);
    expect(readWav(extra).sampleRate).toBe(24000);
    expect(readWav(extra).pcm.length).toBe(4);
  });

  it("rejects metadata and rebinding, and does not follow redirects", async () => {
    expect(addressClass("169.254.169.254")).toBe("denied");
    expect(() => validateRegistration({
      adapter: "openai-speech-binary-v1",
      endpoint: "http://metadata.google.internal/v1/audio/speech",
      allowLan: true,
      allowLoopback: true,
    })).toThrow(/元数据/);
    await expect(pinEndpoint({
      adapter: "openai-speech-binary-v1",
      endpoint: "https://speech.example/v1/audio/speech",
      allowLan: false,
      allowLoopback: false,
    }, async () => [{ address: "127.0.0.1", family: 4 }])).rejects.toThrow(/内网|环回/);
    const server = createServer((_request, response) => {
      response.writeHead(302, { location: "http://169.254.169.254/" });
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    await expect(pinnedRequest({
      protocol: "http:", hostname: "127.0.0.1", port: address.port, path: "/v1/audio/speech", address: "127.0.0.1", family: 4,
    }, { method: "POST", headers: {}, body: Buffer.from("{}"), timeoutMs: 1000, maxBytes: 1000 })).rejects.toThrow(/重定向/);
    server.close();
  });
});

describe("attention cycles", () => {
  it("baselines cold attention and opens only a healthy transition", () => {
    const cold = reduceAttention(null, { status: "needs_attention", availability: "healthy", changed: true }, "ep-1");
    expect(cold.opened).toBe(false);
    const entered = reduceAttention({ status: "idle", availability: "healthy", episodeId: null }, { status: "needs_attention", availability: "healthy", changed: true }, "ep-2");
    expect(entered.opened).toBe(true);
    const held = reduceAttention(entered.state, { status: "needs_attention", availability: "healthy", changed: true }, "ep-3");
    expect(held.opened).toBe(false);
    const stale = reduceAttention({ status: "idle", availability: "healthy", episodeId: null }, { status: "needs_attention", availability: "stale", changed: true }, "ep-4");
    expect(stale.opened).toBe(false);
    const recovered = reduceAttention(stale.state, { status: "needs_attention", availability: "healthy", changed: true }, "ep-5");
    expect(recovered.opened).toBe(false);
    const again = reduceAttention({ status: "idle", availability: "healthy", episodeId: null }, { status: "needs_attention", availability: "healthy", changed: false }, "ep-6");
    expect(again.reason).toBe("unchanged");
  });

  it("rolls back the source observation when the speech hook fails", () => {
    const store = new Store(":memory:");
    stores.push(store);
    const source = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    source.setAcceptHook(() => { throw new Error("boom"); });
    const observation = codexThreadObservation(
      { source_id: "codex", instance_id: "host-install-1", host_id: "mac-1" },
      { thread: { id: "thread-1", status: { type: "active", activeFlags: [] } } },
      "2026-09-23T03:00:00.000Z",
    );
    expect(() => source.ingest(observation, "2026-09-23T03:00:00.000Z")).toThrow(/boom/);
    expect(source.list(undefined, Date.parse("2026-09-23T03:00:00.000Z"))).toHaveLength(0);
  });
});

describe("jobs, secrets and sprite packs", () => {
  it("saves without calling the provider, then previews once while auto stays off", async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    const { presentation } = service(calls);
    const device = actor();
    await ready(presentation, device);
    expect(calls).toHaveLength(0);
    const before = presentation.bootstrap(device);
    expect(before.tts).toMatchObject({ desired_enabled: true, effective_enabled: true });
    presentation.patchPreferences(device, { expected_revision: 2, desired_tts: false });
    const off = presentation.bootstrap(device);
    expect(off.tts).toMatchObject({ desired_enabled: false, effective_enabled: false, reason: "disabled" });
    const response = await presentation.handle({
      method: "POST", path: "/v2/presentation/previews", actor: { kind: "device", device },
      json: { phrase_id: "preview", nonce: "nonce-preview-1", client_generation: 1 }, raw: null,
    });
    expect(response.status).toBe(202);
    expect(calls).toHaveLength(1);
    expect(response.body.toString()).not.toContain("test-key-not-real");
    const dumped = presentation.bootstrap(device);
    expect(JSON.stringify(dumped)).not.toContain("test-key-not-real");
    expect(dumped.tts).toMatchObject({ desired_enabled: false });
  });

  it("separates nonce conflicts from auto intent and does not replay a lost start", async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    const { presentation, store } = service(calls);
    const device = actor();
    await ready(presentation, device);
    const noted = presentation.noteAssistant({
      device, channel: "device", voice: true, conversation: "c1", turn: "t1", resultKind: "reply",
      revision: 1, speech: "你好", text: "屏幕上的长回复",
    });
    const first = await presentation.handle({
      method: "POST", path: "/v2/presentation/speech-jobs", actor: { kind: "device", device },
      json: { opaque_ref: noted, nonce: "nonce-same-0001", client_generation: 1, intent: "auto" }, raw: null,
    });
    const replay = await presentation.handle({
      method: "POST", path: "/v2/presentation/speech-jobs", actor: { kind: "device", device },
      json: { opaque_ref: noted, nonce: "nonce-same-0001", client_generation: 1, intent: "auto" }, raw: null,
    });
    expect(first.status).toBe(202);
    expect(replay.status).toBe(202);
    expect(calls).toHaveLength(1);
    await expect(presentation.handle({
      method: "POST", path: "/v2/presentation/speech-jobs", actor: { kind: "device", device },
      json: { opaque_ref: noted, nonce: "nonce-same-0001", client_generation: 2, intent: "manual" }, raw: null,
    })).rejects.toThrow(/nonce/);
    const jobId = JSON.parse(first.body.toString()).id as string;
    const audio = await presentation.handle({ method: "GET", path: `/v2/presentation/audio/${jobId}`, actor: { kind: "device", device }, json: null, raw: null });
    expect(audio.status).toBe(200);
    expect(audio.headers["cache-control"]).toBe("no-store");
    const started = presentation.start(device, jobId, 1);
    const lost = presentation.start(device, jobId, 1);
    expect(started.may_play).toBe(true);
    expect(lost.may_play).toBe(false);
    expect(lost.fence_id).toBe(started.fence_id);
    store.database.prepare("UPDATE presentation_jobs SET state='submitting' WHERE id=?").run(jobId);
    presentation.recover();
    const recovered = store.database.prepare("SELECT state FROM presentation_jobs WHERE id=?").get(jobId) as { state: string };
    expect(recovered.state).toBe("upstream_unknown");
    expect(calls).toHaveLength(1);
  });

  it("projects summary devices before synthesis and keeps secrets out of sqlite", async () => {
    const calls: Array<{ body: Buffer }> = [];
    const dir = mkdtempSync(join(tmpdir(), "anyvia-speech-"));
    dirs.push(dir);
    const store = new Store(join(dir, "state.sqlite"));
    stores.push(store);
    const presentation = new PresentationService(store.database, {
      now: () => Date.parse("2026-09-23T03:00:00.000Z"),
      mediaRoot: join(dir, "media"),
      transport: async (request) => {
        calls.push({ body: request.body });
        return { status: 200, contentType: "text/event-stream", body: sse() };
      },
    });
    const device = actor({ id: "summary-1", presentation: "summary" });
    await ready(presentation, device);
    const noted = presentation.noteAssistant({
      device, channel: "siri", voice: false, conversation: "c1", turn: "t1", resultKind: "reply",
      revision: 1, speech: "私密回复", text: "更私密的正文",
    });
    await expect(presentation.createFromRef(device, { opaque_ref: noted, nonce: "nonce-siri-0001", client_generation: 1 }, "auto")).rejects.toThrow(/系统渠道/);
    const full = actor({ id: "full-1" });
    presentation.grant({ profile_id: (store.database.prepare("SELECT id FROM presentation_profiles").get() as { id: string }).id, device_id: full.id, classes: ["assistant_reply"], max_calls: 2, max_bytes: 1000000, generation: 1 });
    presentation.patchPreferences(full, { expected_revision: 1, desired_tts: true });
    const ref = presentation.noteAssistant({
      device: full, channel: "device", voice: true, conversation: "c2", turn: "t2", resultKind: "reply", revision: 1, speech: "", text: "只在 full 端出现的句子",
    });
    await presentation.createFromRef(full, { opaque_ref: ref, nonce: "nonce-full-0001", client_generation: 1 }, "manual");
    expect(calls.at(-1)?.body.toString()).toContain("只在 full 端出现的句子");
    const summaryRef = presentation.noteAssistant({
      device, channel: "device", voice: true, conversation: "c3", turn: "t3", resultKind: "reply", revision: 1, speech: "私密回复", text: "更私密的正文",
    });
    await presentation.createFromRef(device, { opaque_ref: summaryRef, nonce: "nonce-sum-00001", client_generation: 1 }, "manual");
    expect(calls.at(-1)?.body.toString()).toContain("有更新");
    expect(calls.at(-1)?.body.toString()).not.toContain("私密回复");
    expect(readFileSync(join(dir, "state.sqlite")).includes("test-key-not-real")).toBe(false);
  });

  it("rejects hostile sprite packs and accepts a static portrait", () => {
    const manifest = {
      schema: "sprite-v1", id: "a".repeat(32), version: 1, tier: "phone", poster: "poster.png",
      states: { idle: "poster.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned",
    };
    const good = storeZip([
      { name: "avatar.json", data: Buffer.from(JSON.stringify(manifest)) },
      { name: "poster.png", data: PNG },
    ]);
    const opened = inspectSpritePack(good);
    expect(opened.states.mouth_open?.fallback).toBe("static");
    expect(opened.canvas).toEqual({ w: 1, h: 1 });
    expect(() => inspectSpritePack(storeZip([{ name: "../evil.png", data: PNG }, { name: "avatar.json", data: Buffer.from("{}") }]))).toThrow();
    expect(() => inspectSpritePack(storeZip([{ name: "avatar.json", data: Buffer.from(JSON.stringify(manifest)) }, { name: "poster.svg", data: Buffer.from("<svg>") }]))).toThrow();
    expect(isolationWorkerOptions().env).toEqual({});
    expect(PRODUCTS.map((item) => item.id)).toEqual(expect.arrayContaining(["web", "gt3", "q10", "tab5", "harmony", "siri"]));
    expect(PRODUCTS.find((item) => item.id === "q10")?.audio).toBe("unsupported");
    expect(presentationOwnerAllowed("GET", "/v2/presentation/bootstrap")).toBe(false);
  });
});
