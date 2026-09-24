import type { QueryAuthorization } from "./authorization.js";
import { createHash } from "node:crypto";
import { ClientError } from "./client-error.js";
import type { Store, QuotaWindowRow } from "./store.js";
import type { SourceHealth } from "./source-observations.js";

export type UsageMetric = "used_percent" | "token_count";
export interface UsageFact {
  provider: string; account: string; window: string; metric: UsageMetric;
  observer: string; observed_at: string; received_at: string;
  value: number | null; resets_at: string | null; window_minutes: number | null;
  account_label?: string;
}
export interface UsageView extends UsageFact { conflict: boolean; observers: string[]; stale: boolean; account_label?: string }
const priority: Record<string, number> = { "provider-api": 100, "codexbar-cli": 50, "session-scan": 40, "aindle-snapshot": 25, fixture: 0 };
const METRICS = new Set<UsageMetric>(["used_percent", "token_count"]);
/** 订阅产品只投影 CodexBar 百分比；本机 token 不是付费口径。 */
const SUBSCRIPTION_USAGE_PROVIDERS = new Set(["kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin"]);
export function subscriptionUsageProvider(provider: string): boolean {
  return SUBSCRIPTION_USAGE_PROVIDERS.has(provider.toLowerCase());
}

export function formatUsageValue(metric: string, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "未知";
  if (metric === "token_count") {
    const n = Math.round(value);
    if (n >= 10_000) {
      const wan = n / 10_000;
      const text = wan >= 100 ? String(Math.round(wan)) : wan.toFixed(1).replace(/\.0$/u, "");
      return `${text} 万 token`;
    }
    return `${n} token`;
  }
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `已用 ${rounded}%`;
}

export function usageWindowLabel(window: string, windowMinutes?: number | null): string {
  void windowMinutes;
  if (window === "token:24h") return "24 小时";
  if (window === "token:7d") return "7 天";
  return window;
}
export function usageKey(fact: Pick<UsageFact, "provider" | "account" | "window" | "metric">): string {
  return createHash("sha256").update(JSON.stringify([fact.provider, fact.account, fact.window, fact.metric])).digest("hex");
}
/** 弱屏哈希、Apple 隐藏邮箱和带数字的随机账号都不是用户起的名字。 */
function opaqueAccountText(value: string): boolean {
  const trimmed = value.trim();
  const at = trimmed.indexOf("@");
  const local = at >= 0 ? trimmed.slice(0, at) : trimmed;
  const domain = at >= 0 ? trimmed.slice(at + 1).toLowerCase() : "";
  if (domain === "privaterelay.appleid.com" || domain.startsWith("privaterelay.appleid.com")) return true;
  if (/^[0-9a-f]{64}$/iu.test(local)) return true;
  if (/^user_[0-9A-Za-z]{8,}$/u.test(local)) return true;
  return /^[0-9][a-z0-9]{7,}$/iu.test(local);
}
export function displayAccountLabel(account: string, provider = "", quotaLabel = ""): string {
  const trimmed = account.trim();
  if (trimmed.includes("@") && !opaqueAccountText(trimmed)) {
    return trimmed.slice(0, trimmed.indexOf("@")) || "";
  }
  if (
    trimmed &&
    trimmed !== "default" &&
    !opaqueAccountText(trimmed) &&
    !(provider && trimmed.toLowerCase() === provider.toLowerCase())
  ) {
    return trimmed;
  }
  const suffix = quotaLabel.split(" · ").slice(1).join(" · ").trim();
  if (suffix && suffix.toLowerCase() !== provider.toLowerCase() && suffix !== "default") return suffix;
  return "";
}
export function latestByProviderStamp<T>(
  rows: readonly T[],
  providerOf: (row: T) => string,
  stampOf: (row: T) => string,
): T[] {
  const latest = new Map<string, string>();
  for (const row of rows) {
    const provider = providerOf(row);
    const stamp = stampOf(row);
    const previous = latest.get(provider);
    if (previous === undefined || stamp > previous) latest.set(provider, stamp);
  }
  return rows.filter((row) => stampOf(row) === latest.get(providerOf(row)));
}
export class UsageFacts {
  constructor(private readonly store: Store) {
    store.database.exec(`CREATE TABLE IF NOT EXISTS usage_observations (
      key TEXT NOT NULL, observer TEXT NOT NULL, observed_at TEXT NOT NULL, data_json TEXT NOT NULL,
      PRIMARY KEY(key,observer));
      CREATE TABLE IF NOT EXISTS usage_health (
        observer TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at TEXT NOT NULL);
    `);
  }
  health(observer: string, status: SourceHealth): void {
    if (!Object.hasOwn(priority, observer)) throw new ClientError("用量来源不受支持");
    this.store.database.prepare("INSERT INTO usage_health VALUES (?,?,?) ON CONFLICT(observer) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at")
      .run(observer, status, new Date().toISOString());
  }
  healthStatus(): Array<{ observer: string; status: SourceHealth; updated_at: string }> {
    return this.store.database.prepare("SELECT * FROM usage_health ORDER BY observer").all() as Array<{ observer: string; status: SourceHealth; updated_at: string }>;
  }
  ingest(fact: UsageFact): void {
    if (fact.metric === "token_count" && subscriptionUsageProvider(fact.provider)) return;
    if (!Object.hasOwn(priority, fact.observer) || !METRICS.has(fact.metric) ||
        [fact.provider, fact.account, fact.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
        !Number.isFinite(Date.parse(fact.observed_at)) || !Number.isFinite(Date.parse(fact.received_at)) ||
        !(fact.value === null || (Number.isFinite(fact.value) && fact.value >= 0))) throw new ClientError("用量事实无效");
    const normalized = { ...fact, observed_at: new Date(fact.observed_at).toISOString(), received_at: new Date(fact.received_at).toISOString() };
    if (Date.parse(normalized.observed_at) > Date.parse(normalized.received_at) + 60000) throw new ClientError("用量观测时间来自未来");
    const previous = this.store.database.prepare("SELECT data_json FROM usage_observations WHERE key=? AND observer=? AND observed_at=?")
      .get(usageKey(fact), fact.observer, normalized.observed_at) as { data_json: string } | undefined;
    if (previous) {
      const old = JSON.parse(previous.data_json) as UsageFact;
      if (old.value !== fact.value || old.resets_at !== fact.resets_at || old.window_minutes !== fact.window_minutes) {
        throw new ClientError("同一用量观测冲突", 409);
      }
    }
    this.store.database.prepare(`INSERT INTO usage_observations VALUES (?,?,?,?)
      ON CONFLICT(key,observer) DO UPDATE SET observed_at=excluded.observed_at,data_json=excluded.data_json
      WHERE excluded.observed_at > usage_observations.observed_at`).run(usageKey(fact), fact.observer, normalized.observed_at, JSON.stringify(normalized));
  }
  importLegacy(rows: QuotaWindowRow[]): void {
    this.store.runInTransaction(() => { for (const row of rows) {
      const account_label = displayAccountLabel(row.account, row.provider, row.label);
      this.ingest({ provider: row.provider, account: row.account,
      window: row.window_key, metric: "used_percent", observer: "codexbar-cli", observed_at: row.sampled_at,
      received_at: row.received_at, value: row.used_percent, resets_at: row.resets_at, window_minutes: row.window_minutes,
      ...(account_label ? { account_label } : {}) });
    } });
  }
  forgetExcept(rows: QuotaWindowRow[]): void {
    if (rows.length === 0) return;
    const providers = new Set(rows.map((row) => row.provider));
    const keep = new Set(rows.map((row) => usageKey({
      provider: row.provider, account: row.account, window: row.window_key, metric: "used_percent",
    })));
    const existing = this.store.database.prepare("SELECT DISTINCT key, data_json FROM usage_observations").all() as Array<{
      key: string; data_json: string;
    }>;
    const del = this.store.database.prepare("DELETE FROM usage_observations WHERE key=?");
    for (const row of existing) {
      const fact = JSON.parse(row.data_json) as UsageFact;
      if (fact.metric === "token_count") continue;
      if (providers.has(fact.provider) && !keep.has(row.key)) del.run(row.key);
    }
  }
  forgetSubscriptionTokens(): void {
    const existing = this.store.database.prepare("SELECT DISTINCT key, data_json FROM usage_observations").all() as Array<{
      key: string; data_json: string;
    }>;
    const del = this.store.database.prepare("DELETE FROM usage_observations WHERE key=?");
    for (const row of existing) {
      const fact = JSON.parse(row.data_json) as UsageFact;
      if (fact.metric === "token_count" && subscriptionUsageProvider(fact.provider)) del.run(row.key);
    }
  }
  compactToLatestSample(): void {
    this.store.runInTransaction(() => {
      const windows = latestByProviderStamp(
        this.store.listQuotaWindows(),
        (row) => `${row.provider}\0${row.account}`,
        (row) => row.sampled_at,
      );
      const keepWindows = new Set(windows.map((row) => `${row.provider}\0${row.account}\0${row.window_key}`));
      const delWindow = this.store.database.prepare(
        "DELETE FROM quota_windows WHERE provider=? AND account=? AND window_key=?",
      );
      for (const row of this.store.listQuotaWindows()) {
        if (!keepWindows.has(`${row.provider}\0${row.account}\0${row.window_key}`)) {
          delWindow.run(row.provider, row.account, row.window_key);
        }
      }
      const keepKeys = new Set(this.list().map((view) => usageKey(view)));
      const keys = this.store.database.prepare("SELECT DISTINCT key FROM usage_observations").all() as Array<{ key: string }>;
      const delObs = this.store.database.prepare("DELETE FROM usage_observations WHERE key=?");
      for (const row of keys) {
        if (!keepKeys.has(row.key)) delObs.run(row.key);
      }
    });
  }
  forDevice(deviceId: string, authorization: QueryAuthorization, now = Date.now()): Array<{ id: string; value: UsageView }> {
    if (!authorization.active(deviceId)) return [];
    const device = this.store.getDevice(deviceId)!;
    const restricted = device.presentation_cap !== "full" || device.auth_class !== "strong" || device.occasion !== "work" ||
      device.form_factor === "wearable" || authorization.description(deviceId).parent_id !== null;
    const quotaLabels = new Map(
      this.store.listQuotaWindows().map((row) => [`${row.provider}\0${row.account}`, row.label] as const),
    );
    return this.list(now).flatMap((value) => {
      const id = usageKey(value);
      if (!authorization.quotaAllowed(deviceId, id)) return [];
      const quotaLabel = quotaLabels.get(`${value.provider}\0${value.account}`) ?? "";
      const derived = displayAccountLabel(value.account, value.provider, quotaLabel);
      const stored = value.account_label && !opaqueAccountText(value.account_label) && !opaqueAccountText(value.account)
        ? value.account_label : "";
      const account_label = derived || stored;
      const payload: UsageView = restricted
        ? { ...value, account: createHash("sha256").update(`${value.provider}:${value.account}`).digest("hex") }
        : { ...value };
      if (account_label) payload.account_label = account_label;
      else delete payload.account_label;
      return [{ id, value: payload }];
    });
  }
  list(now = Date.now()): UsageView[] {
    const rows = this.store.database.prepare("SELECT key,data_json FROM usage_observations ORDER BY key,observer").all() as Array<{ key: string; data_json: string }>;
    const groups = new Map<string, UsageFact[]>();
    for (const row of rows) { const list = groups.get(row.key) ?? []; list.push(JSON.parse(row.data_json) as UsageFact); groups.set(row.key, list); }
    const fresh = (fact: UsageFact): boolean => now >= Date.parse(fact.observed_at) &&
      now - Date.parse(fact.observed_at) <= 300000 &&
      !(fact.resets_at !== null && Date.parse(fact.observed_at) < Date.parse(fact.resets_at) && now >= Date.parse(fact.resets_at));
    const merged = [...groups.values()].map((facts) => {
      facts.sort((a, b) => {
        const aFresh = fresh(a);
        const bFresh = fresh(b);
        return Number(bFresh) - Number(aFresh) || (priority[b.observer]! - priority[a.observer]!) || b.observed_at.localeCompare(a.observed_at) || a.observer.localeCompare(b.observer);
      });
      const selected = facts[0]!;
      return { ...selected, stale: !fresh(selected),
        conflict: facts.some((fact) => fact.observed_at === selected.observed_at && fact.value !== selected.value),
        observers: facts.map((fact) => fact.observer).sort() };
    });
    return latestByProviderStamp(merged, (view) => `${view.provider}\0${view.account}\0${view.metric}`, (view) => view.observed_at)
      .filter((view) => view.metric !== "token_count" || !subscriptionUsageProvider(view.provider));
  }
}

export function aindleUsageInput(input: unknown, now = new Date().toISOString()): UsageFact {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("用量输入无效");
  const row = input as Record<string, unknown>;
  const fields = ["provider", "account", "window", "metric", "observed_at", "value", "resets_at", "window_minutes"];
  if (Object.keys(row).length !== fields.length || Object.keys(row).some((key) => !fields.includes(key)) ||
    [row.provider, row.account, row.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
    row.metric !== "used_percent" || typeof row.observed_at !== "string" || !Number.isFinite(Date.parse(row.observed_at)) ||
    !(row.value === null || (typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 0)) ||
    !(row.resets_at === null || (typeof row.resets_at === "string" && Number.isFinite(Date.parse(row.resets_at)))) ||
    !(row.window_minutes === null || (typeof row.window_minutes === "number" && Number.isSafeInteger(row.window_minutes) && row.window_minutes > 0))) throw new ClientError("用量输入字段无效");
  return { provider: row.provider as string, account: row.account as string, window: row.window as string,
    metric: "used_percent", observer: "aindle-snapshot", observed_at: row.observed_at, received_at: now,
    value: row.value as number | null, resets_at: row.resets_at as string | null, window_minutes: row.window_minutes as number | null };
}
