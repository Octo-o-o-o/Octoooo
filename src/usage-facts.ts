import type { QueryAuthorization } from "./authorization.js";
import { createHash } from "node:crypto";
import { ClientError } from "./client-error.js";
import type { Store, QuotaWindowRow } from "./store.js";
import type { SourceHealth } from "./source-observations.js";

export type UsageMetric = "used_percent" | "used_tokens" | "spent_amount" | "balance_amount";
export const USAGE_METRICS: readonly UsageMetric[] = ["used_percent", "used_tokens", "spent_amount", "balance_amount"];
const METRIC_SET: ReadonlySet<UsageMetric> = new Set(USAGE_METRICS);
const AMOUNT_METRICS: ReadonlySet<UsageMetric> = new Set(["spent_amount", "balance_amount"]);
const CURRENCY_PATTERN = /^[A-Z]{3}$/u;

export interface UsageFact {
  provider: string; account: string; window: string; metric: UsageMetric;
  observer: string; observed_at: string; received_at: string;
  value: number | null; resets_at: string | null; window_minutes: number | null;
  currency: string | null;
}
export interface UsageView extends UsageFact { conflict: boolean; observers: string[]; stale: boolean }
const priority: Record<string, number> = { "provider-api": 100, "codexbar-cli": 50, "aindle-snapshot": 25, fixture: 0 };
export function usageKey(fact: Pick<UsageFact, "provider" | "account" | "window" | "metric" | "currency">): string {
  const base = [fact.provider, fact.account, fact.window, fact.metric];
  return createHash("sha256").update(JSON.stringify(fact.currency === null ? base : [...base, fact.currency])).digest("hex");
}
function validMetricFields(metric: UsageMetric, value: number | null, currency: string | null): boolean {
  const currencyOk = AMOUNT_METRICS.has(metric)
    ? typeof currency === "string" && CURRENCY_PATTERN.test(currency)
    : currency === null;
  if (!currencyOk) return false;
  if (value === null) return true;
  if (!Number.isFinite(value) || value < 0) return false;
  return metric !== "used_tokens" || Number.isSafeInteger(value);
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
    if (!Object.hasOwn(priority, fact.observer) || !METRIC_SET.has(fact.metric) ||
        [fact.provider, fact.account, fact.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
        !Number.isFinite(Date.parse(fact.observed_at)) || !Number.isFinite(Date.parse(fact.received_at)) ||
        !validMetricFields(fact.metric, fact.value, fact.currency)) throw new ClientError("用量事实无效");
    const normalized = { ...fact, observed_at: new Date(fact.observed_at).toISOString(), received_at: new Date(fact.received_at).toISOString() };
    if (Date.parse(normalized.observed_at) > Date.parse(normalized.received_at) + 60000) throw new ClientError("用量观测时间来自未来");
    const previous = this.store.database.prepare("SELECT data_json FROM usage_observations WHERE key=? AND observer=? AND observed_at=?")
      .get(usageKey(fact), fact.observer, normalized.observed_at) as { data_json: string } | undefined;
    if (previous) {
      const old = JSON.parse(previous.data_json) as UsageFact;
      if (old.value !== fact.value || old.resets_at !== fact.resets_at || old.window_minutes !== fact.window_minutes ||
          (old.currency ?? null) !== fact.currency) {
        throw new ClientError("同一用量观测冲突", 409);
      }
    }
    this.store.database.prepare(`INSERT INTO usage_observations VALUES (?,?,?,?)
      ON CONFLICT(key,observer) DO UPDATE SET observed_at=excluded.observed_at,data_json=excluded.data_json
      WHERE excluded.observed_at > usage_observations.observed_at`).run(usageKey(fact), fact.observer, normalized.observed_at, JSON.stringify(normalized));
  }
  importLegacy(rows: QuotaWindowRow[]): void {
    this.store.runInTransaction(() => { for (const row of rows) this.ingest({ provider: row.provider, account: row.account,
      window: row.window_key, metric: "used_percent", observer: "codexbar-cli", observed_at: row.sampled_at,
      received_at: row.received_at, value: row.used_percent, resets_at: row.resets_at, window_minutes: row.window_minutes,
      currency: null }); });
  }
  forDevice(deviceId: string, authorization: QueryAuthorization, now = Date.now()): Array<{ id: string; value: UsageView }> {
    if (!authorization.active(deviceId)) return [];
    const device = this.store.getDevice(deviceId)!;
    const restricted = device.presentation_cap !== "full" || device.auth_class !== "strong" || device.occasion !== "work" ||
      device.form_factor === "wearable" || authorization.description(deviceId).parent_id !== null;
    return this.list(now).flatMap((value) => {
      const id = usageKey(value);
      if (!authorization.quotaAllowed(deviceId, id)) return [];
      return [{ id, value: restricted ? { ...value, account: createHash("sha256").update(`${value.provider}:${value.account}`).digest("hex") } : value }];
    });
  }
  list(now = Date.now()): UsageView[] {
    const rows = this.store.database.prepare("SELECT key,data_json FROM usage_observations ORDER BY key,observer").all() as Array<{ key: string; data_json: string }>;
    const groups = new Map<string, UsageFact[]>();
    for (const row of rows) {
      const parsed = JSON.parse(row.data_json) as UsageFact;
      const list = groups.get(row.key) ?? [];
      list.push({ ...parsed, currency: parsed.currency ?? null });
      groups.set(row.key, list);
    }
    const fresh = (fact: UsageFact): boolean => now >= Date.parse(fact.observed_at) &&
      now - Date.parse(fact.observed_at) <= 300000 &&
      !(fact.resets_at !== null && Date.parse(fact.observed_at) < Date.parse(fact.resets_at) && now >= Date.parse(fact.resets_at));
    return [...groups.values()].map((facts) => {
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
  }
}

export function aindleUsageInput(input: unknown, now = new Date().toISOString()): UsageFact {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("用量输入无效");
  const row = input as Record<string, unknown>;
  const required = ["provider", "account", "window", "metric", "observed_at", "value", "resets_at", "window_minutes"];
  const optional = ["currency"];
  if (Object.keys(row).some((key) => ![...required, ...optional].includes(key)) ||
    required.some((key) => !Object.hasOwn(row, key)) ||
    [row.provider, row.account, row.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
    !METRIC_SET.has(row.metric as UsageMetric) || typeof row.observed_at !== "string" || !Number.isFinite(Date.parse(row.observed_at)) ||
    !(row.resets_at === null || (typeof row.resets_at === "string" && Number.isFinite(Date.parse(row.resets_at)))) ||
    !(row.window_minutes === null || (typeof row.window_minutes === "number" && Number.isSafeInteger(row.window_minutes) && row.window_minutes > 0))) throw new ClientError("用量输入字段无效");
  const metric = row.metric as UsageMetric;
  const currency = row.currency === undefined ? null : row.currency;
  const value = row.value as number | null;
  if (!validMetricFields(metric, value, currency as string | null)) throw new ClientError("用量输入字段无效");
  return { provider: row.provider as string, account: row.account as string, window: row.window as string,
    metric, observer: "aindle-snapshot", observed_at: row.observed_at, received_at: now,
    value, resets_at: row.resets_at as string | null, window_minutes: row.window_minutes as number | null,
    currency: currency as string | null };
}
