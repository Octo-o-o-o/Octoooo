import { constants, createHash, createPrivateKey, randomUUID, sign } from "node:crypto";
import { connect } from "node:http2";
import type { Store } from "./store.js";
import type { QueryAuthorization } from "./authorization.js";
import type { Activity } from "./types.js";
import { ClientError } from "./client-error.js";
import { readPrivateFileSync } from "./private-fs.js";

export type PushProvider = "apns" | "fcm" | "harmony";
export interface NativePushConfig {
  apns?: { keyFile: string; keyId: string; teamId: string; topic: string; sandbox: boolean };
  fcm?: { keyFile: string; projectId: string };
  harmony?: { keyFile: string; projectId: string; category: string; testMessage: boolean };
}
export interface PushNotice { notification_id: string; type: "octoooo.refresh"; title: "Octoooo"; body: "有更新，打开应用查看" }
export interface PushRegistration { device_id: string; fingerprint: string; provider: PushProvider; token: string; revision: string }
export type PushSender = (registration: PushRegistration, notice: PushNotice, authorized: () => boolean, signal: AbortSignal) => Promise<"accepted" | "skipped">;
const providerNames: PushProvider[] = ["apns", "fcm", "harmony"];
function field(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value || value !== value.trim()) throw new Error(`推送配置缺少 ${key}`);
  return value;
}
export function nativePushConfig(env: NodeJS.ProcessEnv): NativePushConfig {
  const config: NativePushConfig = {};
  if (env.OCTO_APNS_ENABLED === "true") config.apns = { keyFile: field(env, "OCTO_APNS_KEY_FILE"), keyId: field(env, "OCTO_APNS_KEY_ID"), teamId: field(env, "OCTO_APNS_TEAM_ID"), topic: field(env, "OCTO_APNS_TOPIC"), sandbox: env.OCTO_APNS_SANDBOX !== "false" };
  if (env.OCTO_FCM_ENABLED === "true") config.fcm = { keyFile: field(env, "OCTO_FCM_KEY_FILE"), projectId: field(env, "OCTO_FCM_PROJECT_ID") };
  if (env.OCTO_HARMONY_PUSH_ENABLED === "true") config.harmony = { keyFile: field(env, "OCTO_HARMONY_PUSH_KEY_FILE"), projectId: field(env, "OCTO_HARMONY_PUSH_PROJECT_ID"), category: field(env, "OCTO_HARMONY_PUSH_CATEGORY"), testMessage: env.OCTO_HARMONY_PUSH_TEST !== "false" };
  for (const value of [config.fcm?.projectId, config.harmony?.projectId, config.apns?.keyId, config.apns?.teamId, config.apns?.topic, config.harmony?.category]) {
    if (value !== undefined && !/^[A-Za-z0-9._-]{1,200}$/.test(value)) throw new Error("推送标识配置无效");
  }
  return config;
}
function jwt(header: Record<string, string>, payload: Record<string, string | number>, pem: string): string {
  const input = [header, payload].map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
  const key = createPrivateKey(pem);
  const signature = sign("sha256", Buffer.from(input), header.alg === "ES256" ? { key, dsaEncoding: "ieee-p1363" } : header.alg === "PS256" ? { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 } : key);
  return input + "." + signature.toString("base64url");
}
function privateJson(path: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(readPrivateFileSync(path)); } catch { throw new Error("推送服务账号文件不可用"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("推送服务账号文件无效");
  return value as Record<string, unknown>;
}
function textField(value: Record<string, unknown>, key: string): string {
  if (typeof value[key] !== "string" || !value[key]) throw new Error("推送服务账号字段不完整");
  return value[key];
}
export function providerPushSender(config: NativePushConfig, fetcher: typeof fetch = fetch): PushSender {
  const apnsKey = config.apns ? readPrivateFileSync(config.apns.keyFile) : undefined;
  const fcmKey = config.fcm ? privateJson(config.fcm.keyFile) : undefined;
  const harmonyKey = config.harmony ? privateJson(config.harmony.keyFile) : undefined;
  if (config.fcm && fcmKey?.project_id !== config.fcm.projectId) throw new Error("FCM 服务账号项目不匹配");
  if (config.harmony && harmonyKey?.project_id !== config.harmony.projectId) throw new Error("Harmony 推送服务账号项目不匹配");
  let fcmAccess: { token: string; until: number } | undefined;
  return async (registration, notice, authorized, signal) => {
    const now = Math.floor(Date.now() / 1000);
    if (!authorized() || signal.aborted) return "skipped";
    if (registration.provider === "apns" && config.apns && apnsKey) {
      const cfg = config.apns;
      const bearer = jwt({ alg: "ES256", kid: cfg.keyId }, { iss: cfg.teamId, iat: now }, apnsKey);
      if (!authorized() || signal.aborted) return "skipped";
      return await new Promise<"accepted">((resolve, reject) => {
        const session = connect(cfg.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com");
        let settled = false;
        const finish = (error?: Error) => { if (settled) return; settled = true; signal.removeEventListener("abort", abort); session.destroy(); if (error) reject(error); else resolve("accepted"); };
        const abort = () => finish(new Error("推送已取消"));
        signal.addEventListener("abort", abort, { once: true });
        session.setTimeout(10000, () => finish(new Error("推送超时")));
        session.on("error", () => finish(new Error("APNs 连接失败")));
        session.once("connect", () => {
          if (!authorized() || signal.aborted) { finish(new Error("推送授权已变化")); return; }
          const stream = session.request({ ":method": "POST", ":path": `/3/device/${registration.token}`, authorization: `bearer ${bearer}`, "apns-topic": cfg.topic, "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": String(now + 60), "apns-collapse-id": notice.notification_id });
          stream.on("error", () => finish(new Error("APNs 请求失败")));
          stream.once("response", headers => { if (headers[":status"] === 200) finish(); else finish(new Error("APNs 未接受通知")); });
          stream.end(JSON.stringify({ aps: { alert: { title: notice.title, body: notice.body }, sound: "default" }, type: notice.type, notification_id: notice.notification_id }));
        });
      });
    }
    let url: string; let bearer: string; let body: unknown; const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (registration.provider === "fcm" && config.fcm && fcmKey) {
      if (!fcmAccess || fcmAccess.until <= now + 60) {
        const assertion = jwt({ alg: "RS256", typ: "JWT" }, { iss: textField(fcmKey, "client_email"), scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }, textField(fcmKey, "private_key"));
        const result = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", redirect: "error", signal, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
        const token = await result.json() as Record<string, unknown>;
        if (!result.ok || typeof token.access_token !== "string" || typeof token.expires_in !== "number" || !Number.isFinite(token.expires_in) || token.expires_in <= 0) throw new Error("FCM 鉴权失败");
        fcmAccess = { token: token.access_token, until: now + Math.min(token.expires_in, 3600) };
      }
      bearer = fcmAccess.token;
      url = `https://fcm.googleapis.com/v1/projects/${config.fcm.projectId}/messages:send`;
      body = { message: { token: registration.token, notification: { title: notice.title, body: notice.body }, data: { type: notice.type, notification_id: notice.notification_id }, android: { priority: "high", ttl: "60s", collapse_key: notice.notification_id, notification: { tag: notice.notification_id, channel_id: "octoooo_updates" } } } };
    } else if (registration.provider === "harmony" && config.harmony && harmonyKey) {
      bearer = jwt({ alg: "PS256", typ: "JWT", kid: textField(harmonyKey, "key_id") }, { iss: textField(harmonyKey, "sub_account"), aud: "https://oauth-login.cloud.huawei.com/oauth2/v3/token", iat: now, exp: now + 3600 }, textField(harmonyKey, "private_key"));
      url = `https://push-api.cloud.huawei.com/v3/${config.harmony.projectId}/messages:send`;
      headers["push-type"] = "0";
      body = { payload: { notification: { category: config.harmony.category, title: notice.title, body: notice.body, foregroundShow: false, notifyId: parseInt(notice.notification_id.slice(0, 7), 16), clickAction: { actionType: 0, data: { type: notice.type, notification_id: notice.notification_id } } } }, target: { token: [registration.token] }, pushOptions: { testMessage: config.harmony.testMessage, ttl: 60 } };
    } else throw new Error("推送提供商未配置");
    if (!authorized() || signal.aborted) return "skipped";
    const response = await fetcher(url, { method: "POST", redirect: "error", signal, headers: { ...headers, Authorization: `Bearer ${bearer}` }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error("推送提供商未接受通知");
    if (registration.provider === "harmony" && (await response.json() as { code?: unknown }).code !== "80000000") throw new Error("Harmony 未接受通知");
    return "accepted";
  };
}

export class NativePush {
  private stopped = false;
  private readonly jobs = new Set<Promise<void>>();
  private readonly controllers = new Set<AbortController>();
  constructor(private readonly store: Store, private readonly authorization: QueryAuthorization,
    private readonly enabled: PushProvider[], private readonly sender: PushSender,
    private readonly mayNotify: (deviceId: string, activity: Activity) => boolean) {
    store.database.exec(`CREATE TABLE IF NOT EXISTS native_push_registrations (device_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, provider TEXT NOT NULL, token TEXT NOT NULL, revision TEXT NOT NULL, UNIQUE(provider,token));
      CREATE TABLE IF NOT EXISTS native_push_attempts (notification_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, provider TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL);
      UPDATE native_push_attempts SET state='unknown' WHERE state='sending';`);
  }
  status(deviceId: string): { configured: PushProvider[]; registered: boolean; provider: PushProvider | null; last: string | null } {
    const row = this.registration(deviceId);
    const last = this.store.database.prepare("SELECT state FROM native_push_attempts WHERE device_id=? ORDER BY updated_at DESC LIMIT 1").get(deviceId) as { state: string } | undefined;
    return { configured: this.enabled, registered: row !== undefined, provider: row?.provider ?? null, last: last?.state ?? null };
  }
  register(deviceId: string, input: unknown): void {
    const row = input as Record<string, unknown> | null;
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 2 || !Object.hasOwn(row, "provider") || !Object.hasOwn(row, "token") || !providerNames.includes(row.provider as PushProvider) || typeof row.token !== "string" || !/^[A-Za-z0-9_:~.+=/-]{16,4096}$/.test(row.token) || (row.provider === "apns" && !/^[a-fA-F0-9]{32,512}$/.test(row.token))) throw new ClientError("推送注册无效");
    const device = this.store.getDevice(deviceId);
    if (!device || !this.authorization.active(deviceId) || !["mobile", "tablet"].includes(device.form_factor) || this.authorization.description(deviceId).parent_id !== null) throw new ClientError("此设备只使用伴机通知镜像", 403);
    if (!this.enabled.includes(row.provider as PushProvider)) throw new ClientError("该推送提供商未配置", 503);
    const fingerprint = this.authorization.fingerprint(deviceId);
    this.store.runInTransaction(() => {
      this.store.database.prepare("DELETE FROM native_push_registrations WHERE provider=? AND token=?").run(row.provider as string, row.token as string);
      this.store.database.prepare("INSERT INTO native_push_registrations VALUES (?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET fingerprint=excluded.fingerprint,provider=excluded.provider,token=excluded.token,revision=excluded.revision").run(deviceId, fingerprint, row.provider as string, row.token as string, randomUUID());
    });
  }
  remove(deviceId: string): void { this.store.database.prepare("DELETE FROM native_push_registrations WHERE device_id=?").run(deviceId); }
  private registration(deviceId: string): PushRegistration | undefined {
    const row = this.store.database.prepare("SELECT * FROM native_push_registrations WHERE device_id=?").get(deviceId) as PushRegistration | undefined;
    return row && this.enabled.includes(row.provider) && this.authorization.active(deviceId) && row.fingerprint === this.authorization.fingerprint(deviceId) ? row : undefined;
  }
  publish(activity: Activity, eventId: string): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const rows = this.store.database.prepare("SELECT device_id FROM native_push_registrations").all() as Array<{ device_id: string }>;
    const job = Promise.all(rows.map(async ({ device_id }) => {
      const row = this.registration(device_id);
      const allowed = () => { const current = this.store.getActivity(activity.id); return !this.stopped && this.registration(device_id)?.revision === row?.revision && current !== null && current.status === "unread" && this.mayNotify(device_id, current); };
      if (!row || !allowed()) return;
      const id = createHash("sha256").update(JSON.stringify([eventId, device_id, row.fingerprint])).digest("hex");
      const created = this.store.database.prepare("INSERT OR IGNORE INTO native_push_attempts VALUES (?,?,?,'sending',?)").run(id, device_id, row.provider, new Date().toISOString());
      if (!created.changes) return;
      const controller = new AbortController(); this.controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 15000);
      let state: string;
      try { state = await this.sender(row, { notification_id: id, type: "octoooo.refresh", title: "Octoooo", body: "有更新，打开应用查看" }, allowed, controller.signal); }
      catch { state = controller.signal.aborted ? "unknown" : "failed"; }
      finally { clearTimeout(timer); this.controllers.delete(controller); }
      this.store.database.prepare("UPDATE native_push_attempts SET state=?,updated_at=? WHERE notification_id=?").run(state, new Date().toISOString(), id);
    })).then(() => {});
    this.jobs.add(job); void job.finally(() => this.jobs.delete(job)).catch(() => {}); return job;
  }
  async stop(): Promise<void> { this.stopped = true; for (const controller of this.controllers) controller.abort(); await Promise.allSettled([...this.jobs]); }
}
