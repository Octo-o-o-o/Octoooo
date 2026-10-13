import { describe, expect, it } from "vitest";
import { constants, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NativePush, nativePushConfig, providerPushSender, type PushNotice, type PushRegistration } from "../src/native-push.js";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
const config = { fcm: { keyFile: "not-read-by-injected-sender", projectId: "fixture" } };
const profile = { form_factor: "mobile", occasion: "work", auth_class: "strong", presentation_cap: "full" };
const grant = { source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: false };
describe("native notification boundary", () => {
  it("is opt-in and requires complete configuration", () => {
    expect(nativePushConfig({})).toEqual({});
    expect(() => nativePushConfig({ OCTO_FCM_ENABLED: "true" })).toThrow();
    expect(() => nativePushConfig({ OCTO_FCM_ENABLED: "true", OCTO_FCM_KEY_FILE: "/fixture", OCTO_FCM_PROJECT_ID: "../leak" })).toThrow();
  });
  it("registers only a current phone, sends a generic hint only in away mode, never reads", async () => {
    const sent: PushNotice[] = [];
    const env = await r6Gateway(undefined, { config, sender: async (_, notice, allowed) => { if (!allowed()) return "skipped"; sent.push(notice); return "accepted"; } });
    try {
      const phone = await env.pair("push-phone", ["activity:view", "quota:view"], profile);
      expect((await env.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant)).status).toBe(200);
      const input = { provider: "fcm", token: "fixture-push-token-0123456789" };
      expect((await env.request("/v2/device/push", owner, "POST", input, phone.id)).status).toBe(401);
      expect((await env.request("/v2/device/push", phone.token, "POST", { ...input, activity_id: "secret" }, phone.id)).status).toBe(400);
      expect((await env.request("/v2/device/push", phone.token, "POST", input, phone.id)).status).toBe(200);
      const watch = await env.pair("push-watch", ["activity:view"], { ...profile, form_factor: "wearable" });
      expect((await env.request("/v2/device/push", watch.token, "POST", input, watch.id)).status).toBe(403);
      for (const context of ["home", "dnd", "away"]) {
        expect((await env.request("/v1/context", owner, "POST", { context })).status).toBe(200);
        expect((await env.request("/v1/events", source, "POST", { title: "private-title", body: "private-body", sensitivity: "low" })).status).toBe(201);
      }
      expect(sent).toHaveLength(1); expect(JSON.stringify(sent)).not.toMatch(/private|activity_id|actions|path/);
      expect(env.gateway.store.listActivities(true).every(activity => activity.read_at === null)).toBe(true);
      const status = await env.request("/v2/device/push", phone.token, "GET", undefined, phone.id);
      expect(await status.json()).toMatchObject({ registered: true, provider: "fcm", last: "accepted" });
      expect((await env.request("/v2/device/push", phone.token, "DELETE", undefined, phone.id)).status).toBe(200);
      expect((await env.request("/v2/device/push", phone.token, "GET", undefined, phone.id)).status).toBe(200);
    } finally { await env.close(); }
  });
  it("late provider preparation cannot send after grant replacement", async () => {
    let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
    let release!: () => void; const paused = new Promise<void>(resolve => { release = resolve; });
    let sent = 0;
    const env = await r6Gateway(undefined, { config, sender: async (_, __, allowed) => { entered(); await paused; if (!allowed()) return "skipped"; sent++; return "accepted"; } });
    try {
      const phone = await env.pair("push-race", ["activity:view"], profile);
      await env.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant);
      await env.request("/v1/context", owner, "POST", { context: "away" });
      await env.request("/v2/device/push", phone.token, "POST", { provider: "fcm", token: "fixture-race-token-0123456789" }, phone.id);
      const pending = env.request("/v1/events", source, "POST", { title: "private", body: "private", sensitivity: "low" });
      await started;
      await env.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", { ...grant, source_ids: [] });
      release(); expect((await pending).status).toBe(201); expect(sent).toBe(0);
      const state = await (await env.request("/v2/device/push", phone.token, "GET", undefined, phone.id)).json();
      expect(state).toMatchObject({ registered: false, last: "skipped" });
    } finally { release(); await env.close(); }
  });
  it("deduplicates the same event persistently and does not replay on restart", async () => {
    const env = await r6Gateway(); let count = 0;
    try {
      const phone = await env.pair("push-dedupe", ["activity:view"], profile);
      await env.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant);
      const push = new NativePush(env.gateway.store, env.gateway.authorization, ["fcm"], async () => { count++; return "accepted"; }, () => true);
      push.register(phone.id, { provider: "fcm", token: "fixture-dedupe-token-0123456789" });
      const result = env.gateway.activities.create({ title: "fixture", body: "fixture", sourceId: "webhook", sensitivity: "low" });
      await Promise.all([push.publish(result.activity, result.event.event_id), push.publish(result.activity, result.event.event_id)]);
      await push.stop();
      const restarted = new NativePush(env.gateway.store, env.gateway.authorization, ["fcm"], async () => { count++; return "accepted"; }, () => true);
      await restarted.publish(result.activity, result.event.event_id); await restarted.stop(); expect(count).toBe(1);
    } finally { await env.close(); }
  });
  it("FCM OAuth and Harmony PS256 use fixed vendor origins and minimal payloads", async () => {
    const dir = mkdtempSync(join(tmpdir(), "octoooo-push-test-"));
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const fcmFile = join(dir, "fcm.json"), harmonyFile = join(dir, "harmony.json");
    writeFileSync(fcmFile, JSON.stringify({ project_id: "fixture", private_key: pem, client_email: "fixture@example.invalid" }), { mode: 0o600 });
    writeFileSync(harmonyFile, JSON.stringify({ project_id: "fixture", private_key: pem, key_id: "fixture-key", sub_account: "fixture-account" }), { mode: 0o600 });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    let allowed = true;
    const transport = (async (url: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(url), init: init! });
      expect(init?.redirect).toBe("error");
      return String(url).includes("oauth2.googleapis.com") ? Response.json({ access_token: "fixture-oauth", expires_in: 3600 }) : Response.json({ code: "80000000" });
    }) as typeof fetch;
    const sender = providerPushSender({ fcm: { projectId: "fixture", keyFile: fcmFile }, harmony: { projectId: "fixture", keyFile: harmonyFile, category: "MARKETING", testMessage: true } }, transport);
    const row: PushRegistration = { device_id: "fixture", fingerprint: "fixture", provider: "fcm", token: "fixture-token", revision: "fixture" };
    const notice: PushNotice = { notification_id: "a".repeat(64), type: "octoooo.refresh", title: "Anyvia", body: "有更新，打开应用查看" };
    try {
      await sender(row, notice, () => allowed, new AbortController().signal);
      await sender({ ...row, provider: "harmony" }, notice, () => allowed, new AbortController().signal);
      expect(calls.map(call => call.url)).toEqual(["https://oauth2.googleapis.com/token", "https://fcm.googleapis.com/v1/projects/fixture/messages:send", "https://push-api.cloud.huawei.com/v3/fixture/messages:send"]);
      const signed = new Headers(calls[2]!.init.headers).get("Authorization")!.slice(7).split(".");
      expect(JSON.parse(Buffer.from(signed[0]!, "base64url").toString()).alg).toBe("PS256");
      expect(verify("sha256", Buffer.from(signed.slice(0, 2).join(".")), { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(signed[2]!, "base64url"))).toBe(true);
      const h = JSON.parse(String(calls[2]!.init.body)); expect(h.payload.notification).toMatchObject({ title: "Anyvia", body: notice.body, foregroundShow: false }); expect(h.pushOptions.ttl).toBe(60);
      allowed = false; expect(await sender(row, notice, () => allowed, new AbortController().signal)).toBe("skipped"); expect(calls).toHaveLength(3);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
