import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectSpritePack, storeZip, spriteVariants } from "../src/avatars/inspect-pack.js";
import { decodePng, encodePng } from "../src/avatars/inspect-pack.mjs";
import { AVATAR_STORAGE_CAP, assertDecoderSandbox, inspectIsolated, isolationWorkerOptions, lastDecoderRssBytes } from "../src/avatars/isolate.js";
import { reduceAttention } from "../src/speech/attention.js";
import { addressClass, pinEndpoint, pinnedRequest, validateRegistration } from "../src/speech/endpoint.js";
import { decide, isQuiet } from "../src/speech/policy.js";
import { presentationOwnerAllowed } from "../src/speech/routes.js";
import { PresentationService, type DeviceActor, type PresentationDeps } from "../src/speech/service.js";
import { DoubaoSseDecoder } from "../src/speech/sse.js";
import { utf8Bound } from "../src/speech/utf8.js";
import { pcmToWav, readWav } from "../src/speech/wav.js";
import { PRODUCTS } from "../src/speech/contract.js";
// @ts-expect-error web/presentation.js is browser JavaScript without a declaration file
import { readStoredZip, storeZip as webStoreZip } from "../web/presentation.js";
import { Store } from "../src/store.js";
import { quarantineRestoredWork } from "../apps/gateway/src/adapters/sqlite/restore.js";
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

function service(transportCalls: Array<{ headers: Record<string, string> }> = [], overrides: Partial<PresentationDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-speech-"));
  dirs.push(dir);
  const store = new Store(":memory:");
  stores.push(store);
  let now = Date.parse("2026-09-23T03:00:00.000Z");
  const presentation = new PresentationService(store.database, {
    now: () => now,
    mediaRoot: dir,
    device: (id) => actor({ id }),
    transport: async (request) => {
      transportCalls.push({ headers: request.headers });
      return { status: 200, contentType: "text/event-stream", body: sse() };
    },
    ...overrides,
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
  it("reports preference authority without granting weak surfaces write access", () => {
    const { presentation } = service();
    for (const device of [actor({ authClass: "weak" }), actor({ formFactor: "iot" }), actor({ formFactor: "wearable" })]) {
      expect(presentation.bootstrap(device).preferences_writable).toBe(false);
      expect(() => presentation.patchPreferences(device, { expected_revision: 1, desired_avatar: true })).toThrow("弱端不能改呈现设置");
    }
    expect(presentation.bootstrap(actor()).preferences_writable).toBe(true);
    expect(presentation.patchPreferences(actor(), { expected_revision: 1, desired_avatar: true })).toEqual({ revision: 2 });
    expect(presentation.patchPreferences(actor({ authClass: "weak" }), { expected_revision: 2, desired_avatar: false }, true)).toEqual({ revision: 3 });
  });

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
    const friday = { timezone: "Asia/Shanghai", days: [5], start: "22:00", end: "07:00" };
    expect(isQuiet(Date.parse("2026-09-25T22:30:00.000Z"), friday)).toBe(true);
    expect(isQuiet(Date.parse("2026-09-26T15:00:00.000Z"), friday)).toBe(false);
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
    extra.writeUInt32LE(extra.length - 8, 4);
    expect(readWav(extra).sampleRate).toBe(24000);
    expect(readWav(extra).pcm.length).toBe(4);
  });

  it("connects a hostname only to its pinned address with Node family selection enabled by default", async () => {
    const server = createServer((request, response) => {
      expect(request.headers.host).toMatch(/^speech\.example:/);
      response.end("pinned-response");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address() as AddressInfo;
      const response = await pinnedRequest({
        protocol: "http:", hostname: "speech.example", port: address.port,
        path: "/v1/audio/speech", address: "127.0.0.1", family: 4,
      }, { method: "POST", headers: {}, body: Buffer.from("{}"), timeoutMs: 1000, maxBytes: 1000 });
      expect(response.status).toBe(200);
      expect(response.body.toString()).toBe("pinned-response");
    } finally { server.close(); }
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

  it("emits one HITL cue even when the clock advances during job insertion", async () => {
    let clock = Date.parse("2026-09-23T03:00:00.000Z");
    const cues: Array<Record<string, unknown>> = [];
    const { presentation } = service([], { now: () => clock++, onSpeech: (_id, cue) => cues.push(cue) });
    await ready(presentation);
    presentation.setHitl({ enabled: true, device_id: actor().id });
    const stamp = new Date(clock).toISOString();
    const observation = { ...codexThreadObservation(
      { source_id: "codex", instance_id: "host-install-1", host_id: "mac-1" },
      { thread: { id: "hitl-clock", status: { type: "active", activeFlags: [] } } }, stamp,
    ), received_at: stamp };
    presentation.onObservation({ changed: true, observation: { ...observation, status: "running" }, previous: null });
    presentation.onObservation({ changed: true, observation: { ...observation, status: "needs_attention" }, previous: "running" });
    presentation.onObservation({ changed: true, observation: { ...observation, status: "needs_attention" }, previous: "needs_attention" });
    expect(cues).toHaveLength(1);
    expect(cues[0]?.intent).toBe("hitl");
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
  it("rejects a revoked activity even when the binding is unchanged", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anyvia-speech-"));
    dirs.push(dir);
    const store = new Store(":memory:");
    stores.push(store);
    const presentation = new PresentationService(store.database, {
      now: () => Date.parse("2026-09-23T03:00:00.000Z"),
      mediaRoot: dir,
      device: (id) => id === "device-1" ? actor() : null,
      activityVisible: () => false,
      getAgent: () => null,
      transport: async () => { throw new Error("should not call provider"); },
    });
    await ready(presentation, actor());
    const noted = presentation.noteAssistant({
      device: actor(), channel: "device", voice: true, conversation: "c", turn: "t", resultKind: "reply",
      revision: 1, speech: "事项还在", text: "事项还在", bound: true, activityIds: ["activity-1"],
    });
    await expect(presentation.createFromRef(actor(), { opaque_ref: noted, nonce: "nonce-revoke-01", client_generation: 1 }, "manual")).rejects.toThrow(/原对象不可读/);
  });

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
      revision: 1, bound: false, speech: "你好", text: "屏幕上的长回复",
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
    await presentation.pump();
    const jobId = JSON.parse(first.body.toString()).id as string;
    const audio = await presentation.handle({ method: "GET", path: `/v2/presentation/audio/${jobId}`, actor: { kind: "device", device }, json: null, raw: null });
    expect(audio.status).toBe(200);
    expect(audio.headers["cache-control"]).toBe("no-store");
    const started = presentation.start(device, jobId, 1);
    const lost = presentation.start(device, jobId, 1);
    expect(started.may_play).toBe(true);
    expect(Number(started.expires_at) - Number(started.issued_at)).toBe(5000);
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
      device: (id) => actor({ id, presentation: id === "summary-1" ? "summary" : "full" }),
      transport: async (request) => {
        calls.push({ body: request.body });
        return { status: 200, contentType: "text/event-stream", body: sse() };
      },
    });
    const device = actor({ id: "summary-1", presentation: "summary" });
    await ready(presentation, device);
    const noted = presentation.noteAssistant({
      device, channel: "siri", voice: false, conversation: "c1", turn: "t1", resultKind: "reply",
      revision: 1, bound: false, speech: "私密回复", text: "更私密的正文",
    });
    await expect(presentation.createFromRef(device, { opaque_ref: noted, nonce: "nonce-siri-0001", client_generation: 1 }, "auto")).rejects.toThrow(/系统渠道/);
    const full = actor({ id: "full-1" });
    presentation.grant({ profile_id: (store.database.prepare("SELECT id FROM presentation_profiles").get() as { id: string }).id, device_id: full.id, classes: ["assistant_reply"], max_calls: 2, max_bytes: 1000000, generation: 1 });
    presentation.patchPreferences(full, { expected_revision: 1, desired_tts: true });
    const ref = presentation.noteAssistant({
      device: full, channel: "device", voice: true, conversation: "c2", turn: "t2", resultKind: "reply", revision: 1, bound: false, speech: "", text: "只在 full 端出现的句子",
    });
    await presentation.createFromRef(full, { opaque_ref: ref, nonce: "nonce-full-0001", client_generation: 1 }, "manual");
    expect(calls.at(-1)?.body.toString()).toContain("只在 full 端出现的句子");
    const summaryRef = presentation.noteAssistant({
      device, channel: "device", voice: true, conversation: "c3", turn: "t3", resultKind: "reply", revision: 1, bound: false, speech: "私密回复", text: "更私密的正文",
    });
    await presentation.createFromRef(device, { opaque_ref: summaryRef, nonce: "nonce-sum-00001", client_generation: 1 }, "manual");
    await presentation.pump();
    expect(calls.at(-1)?.body.toString()).toContain("有更新");
    expect(calls.at(-1)?.body.toString()).not.toContain("私密回复");
    expect(readFileSync(join(dir, "state.sqlite")).includes("test-key-not-real")).toBe(false);
  });

  it("rejects oversized PNG dimensions before inflating pixel data", () => {
    const png = encodePng({ w: 4096, h: 1, channels: 4, color: 6, pixels: Buffer.alloc(4096 * 4) });
    expect(() => decodePng(png)).toThrow("图片尺寸超出档位");
  });

  it("fits all animation frames within every generated variant's total pixel budget", () => {
    const png = encodePng({ w: 256, h: 256, channels: 4, color: 6, pixels: Buffer.alloc(256 * 256 * 4, 255) });
    const manifest = { schema: "sprite-v1", id: "b".repeat(32), version: 1, tier: "phone", poster: "poster.png",
      states: { idle: "poster.png", mouth_open: "mouth.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" };
    const variants = spriteVariants(storeZip([
      { name: "avatar.json", data: Buffer.from(JSON.stringify(manifest)) },
      { name: "poster.png", data: png }, { name: "mouth.png", data: png },
    ]));
    expect(variants.map((variant) => variant.tier)).toEqual(["mcu", "linuxfb", "phone"]);
    const mcu = variants[0]!;
    expect(mcu.manifest.assets).toHaveLength(3);
    const raw = mcu.files.find((file) => file.name === mcu.manifest.poster_rgb565)!;
    expect(raw.data.toString("ascii", 0, 4)).toBe("R565");
    expect(raw.data.length).toBe(8 + raw.data.readUInt16LE(4) * raw.data.readUInt16LE(6) * 2);
    expect(raw.data.length).toBeLessThanOrEqual(8 + 96 * 96 * 2);
    expect(mcu.manifest.assets.reduce((sum, asset) => sum + asset.w * asset.h, 0)).toBeLessThanOrEqual(256 * 256);
    expect(mcu.manifest.states.mouth_open?.asset).toBe("mouth.png");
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
    expect(PRODUCTS.find((item) => item.id === "iphone-ipad")?.audio).toBe("wired");
    expect(() => inspectSpritePack(storeZip([
      { name: "avatar.json", data: Buffer.from(JSON.stringify({ ...manifest, poster: "poster.webp" })) },
      { name: "poster.webp", data: Buffer.from("RIFFxxxxWEBP") },
    ]))).toThrow(/不允许|WebP/);
    expect(presentationOwnerAllowed("GET", "/v2/presentation/bootstrap")).toBe(false);
  });

  it("decodes through the killable sandbox and refuses a third concurrent pack", async () => {
    expect(Number(process.versions.node.split(".")[0])).toBeGreaterThanOrEqual(22);
    expect(AVATAR_STORAGE_CAP).toBe(32 * 1024 * 1024);
    await assertDecoderSandbox();
    const pack = storeZip([
      { name: "avatar.json", data: Buffer.from(JSON.stringify({ schema: "sprite-v1", id: "c".repeat(32), version: 1, tier: "phone", poster: "poster.png", states: { idle: "poster.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" })) },
      { name: "poster.png", data: PNG },
    ]);
    const settled = await Promise.allSettled([inspectIsolated(pack), inspectIsolated(pack), inspectIsolated(pack)]);
    const rejected = settled.filter((item) => item.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ message: "解码繁忙，请稍后重试", status: 429 });
    expect(settled.filter((item) => item.status === "fulfilled").length).toBe(2);
    expect(lastDecoderRssBytes).toBeGreaterThan(0);
    expect(lastDecoderRssBytes).toBeLessThan(512 * 1024 * 1024);
    if (!existsSync("/usr/bin/bwrap")) {
      expect(["darwin", "linux", "win32"]).toContain(process.platform);
    }
  });

  it("keeps the granted avatar when a later import hits the real storage cap", async () => {
    const { presentation, store } = service();
    const device = actor();
    const pack = storeZip([
      { name: "avatar.json", data: Buffer.from(JSON.stringify({ schema: "sprite-v1", id: "a".repeat(32), version: 1, tier: "phone", poster: "poster.png", states: { idle: "poster.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" })) },
      { name: "poster.png", data: PNG },
    ]);
    const first = await presentation.importAvatar(pack);
    presentation.publishAvatar(first.id);
    const granted = presentation.grantAvatar(first.id, device.id);
    presentation.patchPreferences(device, { expected_revision: 1, desired_avatar: true });
    expect(presentation.manifest(device.id, first.id).version).toBe(granted.version);
    store.database.prepare("INSERT INTO presentation_avatar_release_files(avatar_id, version, variant, name, bytes) VALUES (?, ?, ?, ?, ?)").run("f".repeat(32), 1, "phone", "pad.bin", Buffer.alloc(AVATAR_STORAGE_CAP));
    await expect(presentation.importAvatar(pack)).rejects.toMatchObject({ status: 413 });
    expect(presentation.manifest(device.id, first.id).version).toBe(granted.version);
    store.database.prepare("DELETE FROM presentation_avatar_release_files WHERE name=?").run("pad.bin");
    const second = await presentation.importAvatar(pack);
    expect(second.version).toBeGreaterThan(granted.version);
    presentation.publishAvatar(second.id);
    expect(presentation.manifest(device.id, first.id).version).toBe(granted.version);
    presentation.patchPreferences(device, { expected_revision: 2, desired_avatar: false });
    expect(() => presentation.manifest(device.id, first.id)).toThrow(/形象不存在/);
  });
});

describe("review regressions: authority, leases and async submission", () => {
  async function job(presentation: PresentationService, device = actor()) {
    const ref = presentation.noteAssistant({ device, channel: "device", voice: true, conversation: "review", turn: "turn", resultKind: "reply", revision: 1, bound: false, speech: "你好", text: "" });
    const created = await presentation.createFromRef(device, { opaque_ref: ref, nonce: "review-nonce-1", client_generation: 7 }, "auto");
    await presentation.pump();
    return { id: created.id, ref };
  }

  it("returns before an unresolved provider completes", async () => {
    let complete!: (value: { status: number; contentType: string; body: Buffer }) => void;
    const pending = new Promise<{ status: number; contentType: string; body: Buffer }>((resolve) => { complete = resolve; });
    const { presentation } = service([], { transport: () => pending });
    await ready(presentation);
    const response = await presentation.handle({ method: "POST", path: "/v2/presentation/previews", actor: { kind: "device", device: actor() }, json: { phrase_id: "preview", nonce: "async-nonce-1" }, raw: null });
    expect(response.status).toBe(202);
    expect(JSON.parse(response.body.toString()).state).toBe("queued");
    complete({ status: 200, contentType: "text/event-stream", body: sse() });
    await presentation.pump();
  });

  it("quarantines restored media without replay or claiming playback completion", async () => {
    const calls: Array<{ headers: Record<string, string> }> = [];
    const { presentation, store } = service(calls);
    await ready(presentation);
    const created = await job(presentation);
    const started = presentation.start(actor(), created.id, 7);
    const previousCalls = calls.length;
    store.runInTransaction(() => quarantineRestoredWork(store.database));
    presentation.recover(); await presentation.pump();
    expect(calls).toHaveLength(previousCalls);
    expect(store.database.prepare("SELECT state,playback,error_code FROM presentation_jobs WHERE id=?").get(created.id))
      .toEqual({ state: "upstream_unknown", playback: "playback_unknown", error_code: "backup_restore_requires_reconciliation" });
    expect(() => presentation.audio(actor().id, created.id)).toThrow();
    expect(() => presentation.renew(actor(), created.id, String(started.fence_id))).toThrow();
    expect(() => presentation.start(actor(), created.id, 7)).toThrow();
    expect(store.database.prepare("SELECT count(*) AS n FROM presentation_grants").get()).toEqual({ n: 0 });
  });

  it("blocks download, start and renewal after preferences change", async () => {
    const { presentation } = service();
    await ready(presentation);
    const created = await job(presentation);
    const started = presentation.start(actor(), created.id, 7);
    presentation.patchPreferences(actor(), { expected_revision: 2, desired_tts: false });
    expect(() => presentation.audio(actor().id, created.id)).toThrow();
    expect(() => presentation.start(actor(), created.id, 7)).toThrow();
    expect(() => presentation.renew(actor(), created.id, String(started.fence_id))).toThrow();
  });

  it("marks an expired playback lease without a receipt as unknown, never done", async () => {
    const { presentation, store, setNow } = service();
    await ready(presentation);
    const created = await job(presentation);
    const started = presentation.start(actor(), created.id, 7);
    setNow(Number(started.expires_at) + 1);
    presentation.sweep();
    expect(store.database.prepare("SELECT playback FROM presentation_jobs WHERE id=?").get(created.id)).toEqual({ playback: "playback_unknown" });
    expect(() => presentation.renew(actor(), created.id, String(started.fence_id))).toThrow();
    expect(() => presentation.reportPlayback(actor().id, created.id, "done")).toThrow("播放已结束");
  });

  it("does not accumulate fence time or renew a cancelled playback", async () => {
    const { presentation, setNow } = service();
    await ready(presentation);
    const created = await job(presentation);
    const started = presentation.start(actor(), created.id, 7);
    for (let count = 0; count < 20; count++) expect(presentation.renew(actor(), created.id, String(started.fence_id)).expires_at).toBe(started.expires_at);
    setNow(Number(started.expires_at));
    expect(() => presentation.renew(actor(), created.id, String(started.fence_id))).toThrow();
    presentation.cancel(actor().id, created.id);
    expect(() => presentation.start(actor(), created.id, 7)).toThrow();
    expect(() => presentation.reportPlayback(actor().id, created.id, "playing")).toThrow();
  });

  it("invalidates old refs and audio on a binding change even with the same generation", async () => {
    let device = actor();
    const { presentation } = service([], { device: () => device });
    await ready(presentation);
    const created = await job(presentation);
    device = actor({ bindingId: "new-binding" });
    expect(presentation.bootstrap(device).tts).toMatchObject({ desired_enabled: false });
    expect(() => presentation.audio(device.id, created.id)).toThrow();
    await expect(presentation.createFromRef(device, { opaque_ref: created.ref }, "manual")).rejects.toThrow();
  });

  it("invalidates a full ref after projection or parent authorization changes", async () => {
    let device = actor();
    const { presentation } = service([], { device: () => device });
    await ready(presentation);
    const created = await job(presentation);
    device = actor({ presentation: "summary" });
    await expect(presentation.createFromRef(device, { opaque_ref: created.ref }, "manual")).rejects.toThrow();
    device = actor({ authorizationKey: "parent-changed" });
    expect(() => presentation.start(device, created.id, 7)).toThrow();
  });

  it("rechecks Agent result access after issuing a reference", async () => {
    let visible = true;
    const row = { messageId: "message-1", state: "completed", result: "完成", revision: 1 };
    const { presentation } = service([], {
      listAgent: () => [row],
      getAgent: () => visible ? row : null,
    });
    const profile = await ready(presentation);
    presentation.grant({ profile_id: profile.id, device_id: actor().id, classes: ["agent_result"], max_calls: 4, max_bytes: 100, generation: 1 });
    const refs = await presentation.handle({ method: "GET", path: "/v2/presentation/references", actor: { kind: "device", device: actor() }, json: null, raw: null });
    visible = false;
    await expect(presentation.createFromRef(actor(), { opaque_ref: JSON.parse(refs.body.toString()).references[0].opaque_ref }, "manual")).rejects.toThrow(/不可读/);
  });

  it("charges outbound UTF-8 bytes and rotates profile revision for every secret change", async () => {
    const { presentation, store } = service();
    const profile = await ready(presentation);
    presentation.grant({ profile_id: profile.id, device_id: actor().id, classes: ["assistant_reply"], max_calls: 4, max_bytes: 6, generation: 1 });
    const created = await job(presentation);
    expect(store.database.prepare("SELECT used_bytes, reserved_bytes FROM presentation_grants").get()).toMatchObject({ used_bytes: 6, reserved_bytes: 0 });
    await expect(presentation.createFromRef(actor(), { opaque_ref: created.ref, nonce: "another-nonce" }, "manual")).rejects.toThrow(/budget/);
    presentation.putSecret(profile.id, "another-fake-key");
    expect(() => presentation.audio(actor().id, created.id)).toThrow();
  });

  it("expires plaintext and blobs, keeps automatic intent tombstones, and drops refs on restart", async () => {
    const { presentation, store, setNow } = service();
    await ready(presentation);
    const created = await job(presentation);
    setNow(Date.parse("2026-09-23T03:11:00.000Z"));
    presentation.sweep();
    expect(store.database.prepare("SELECT COUNT(*) count FROM presentation_audio").get()).toEqual({ count: 0 });
    expect(store.database.prepare("SELECT spoken_text FROM presentation_jobs WHERE id=?").get(created.id)).toEqual({ spoken_text: "" });
    expect(store.database.prepare("SELECT auto_key FROM presentation_jobs WHERE id=?").get(created.id)).toHaveProperty("auto_key", expect.any(String));
    presentation.recover();
    expect(store.database.prepare("SELECT COUNT(*) count FROM presentation_refs").get()).toEqual({ count: 0 });
  });

  it("rejects a public plaintext endpoint", () => {
    expect(() => validateRegistration({ adapter: "openai-speech-binary-v1", endpoint: "http://8.8.8.8/v1/audio/speech", allowLan: false, allowLoopback: false })).toThrow(/HTTPS/);
  });
});

describe("sprite export roundtrip", () => {
  it("restores avatar.json and png bytes from an uncompressed zip", () => {
    const manifest = new TextEncoder().encode(JSON.stringify({ schema: "sprite-v1", anchors: { mouth: [0.5, 0.8] } }));
    const png = new Uint8Array([1, 2, 3, 4]);
    const packed = webStoreZip([
      { name: "avatar.json", data: manifest },
      { name: "poster.png", data: png },
    ]);
    const files = readStoredZip(packed) as Array<{ name: string; data: Uint8Array }>;
    expect(files.map((file) => file.name)).toEqual(["avatar.json", "poster.png"]);
    expect(JSON.parse(new TextDecoder().decode(files[0]?.data ?? new Uint8Array())).anchors.mouth[1]).toBe(0.8);
    expect(Array.from(files[1]?.data ?? [])).toEqual([1, 2, 3, 4]);
  });
});

describe("review regression: queued reservation expiry", () => {
  it("releases the reserved bytes before removing expired text", async () => {
    const { presentation, store, setNow } = service();
    await ready(presentation);
    const ref = presentation.noteAssistant({ device: actor(), channel: "device", voice: true, conversation: "queue", turn: "turn", resultKind: "reply", revision: 1, bound: false, speech: "你好", text: "" });
    await presentation.stop();
    await presentation.createFromRef(actor(), { opaque_ref: ref, nonce: "queued-expire-nonce" }, "manual");
    expect(store.database.prepare("SELECT reserved_calls, reserved_bytes FROM presentation_grants").get()).toEqual({ reserved_calls: 1, reserved_bytes: 6 });
    setNow(Date.parse("2026-09-23T03:11:00.000Z"));
    presentation.sweep();
    expect(store.database.prepare("SELECT reserved_calls, reserved_bytes FROM presentation_grants").get()).toEqual({ reserved_calls: 0, reserved_bytes: 0 });
  });
});

it("media references publish only after the shared outer transaction commits and recheck authorization", () => {
  const published: Array<{ transaction: boolean }> = [];
  let device = actor();
  const { presentation, store } = service([], { device: () => device, onSpeech: () => published.push({ transaction: store.database.inTransaction }) });
  const note = () => presentation.noteAssistant({ device, channel: "device", voice: true, conversation: "test-conversation", turn: "test-turn", resultKind: "reply", revision: 1, speech: "test", text: "test", bound: false });
  expect(() => store.runInTransaction(() => { note(); expect(published).toEqual([]); throw new Error("outer failure"); })).toThrow("outer failure");
  expect(store.database.prepare("SELECT COUNT(*) AS n FROM presentation_refs").get()).toEqual({ n: 0 }); expect(published).toEqual([]);
  store.runInTransaction(() => { note(); expect(published).toEqual([]); });
  expect(published).toEqual([{ transaction: false }]);
  store.runInTransaction(() => { note(); device = actor({ generation: 2 }); });
  expect(published).toHaveLength(1);
});
it("presentation grants roll back profile selection when the actual SQLite grant write fails", () => {
  const { presentation, store } = service();
  const profile = presentation.saveProfile({ adapter: "openai-speech-binary-v1", endpoint: "https://speech.example/v1/audio/speech", auth_mode: "bearer", voice: "voice", model: "model" });
  presentation.bootstrap(actor());
  store.database.exec("CREATE TRIGGER reject_presentation_grant BEFORE INSERT ON presentation_grants BEGIN SELECT RAISE(ABORT,'synthetic grant failure'); END");
  expect(() => presentation.grant({ profile_id: profile.id, device_id: actor().id, classes: ["preview"], max_calls: 2, max_bytes: 2000, generation: 1 })).toThrow("synthetic grant failure");
  expect(store.database.prepare("SELECT profile_id FROM presentation_prefs WHERE device_id=?").get(actor().id)).toEqual({ profile_id: null });
});
