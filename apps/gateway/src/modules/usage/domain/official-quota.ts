import type { QuotaWindowRow } from "./quota.js";

const MAX_TEXT = 512;

export interface MoneyAmount {
  provider: string;
  account: string;
  label: string;
  window: string;
  title: string;
  value: number;
  windowMinutes: number | null;
}

export interface OfficialSample {
  rows: QuotaWindowRow[];
  unavailable: string[];
  amounts?: MoneyAmount[];
  /** 这些来源本轮已经确认过金额；即使没有新行，也清掉它们过期的金额窗口。 */
  refreshedProviders?: string[];
}

function clampPercent(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

function isoFromUnix(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  return new Date(seconds * 1000).toISOString();
}

function isoFromMillis(millis: number | null | undefined): string | null {
  if (typeof millis !== "number" || !Number.isFinite(millis)) return null;
  return new Date(millis).toISOString();
}

function row(input: {
  provider: string;
  account: string;
  label: string;
  key: string;
  title: string | null;
  percent: number | null;
  minutes: number | null;
  resetsAt: string | null;
  sampledAt: string;
  receivedAt: string;
  description?: string | null;
}): QuotaWindowRow | null {
  if (input.percent === null) return null;
  return {
    provider: input.provider,
    account: input.account.slice(0, MAX_TEXT),
    window_key: input.key,
    label: input.label.slice(0, MAX_TEXT),
    title: input.title,
    window_minutes: input.minutes,
    used_percent: input.percent,
    resets_at: input.resetsAt,
    reset_description: input.description ?? null,
    confidence: "official-client",
    sampled_at: input.sampledAt,
    received_at: input.receivedAt,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function codexWindow(slot: unknown): { percent: number | null; minutes: number | null; resets: string | null } {
  const window = asRecord(slot);
  const percent = typeof window?.usedPercent === "number" ? window.usedPercent
    : typeof window?.used_percent === "number" ? window.used_percent : null;
  const minutes = typeof window?.windowDurationMins === "number" ? window.windowDurationMins
    : typeof window?.window_duration_mins === "number" ? window.window_duration_mins : null;
  const resets = typeof window?.resetsAt === "number" ? window.resetsAt
    : typeof window?.resets_at === "number" ? window.resets_at : null;
  return { percent: percent === null ? null : clampPercent(percent), minutes, resets: isoFromUnix(resets) };
}

export function codexWindows(result: unknown, account: string, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(result);
  const limits = asRecord(root?.rateLimits) ?? asRecord(root?.rate_limits);
  const out: QuotaWindowRow[] = [];
  for (const key of ["primary", "secondary"] as const) {
    const parsed = codexWindow(limits?.[key]);
    const made = row({
      provider: "codex", account, label: "Codex", key, title: null, percent: parsed.percent,
      minutes: parsed.minutes, resetsAt: parsed.resets, sampledAt, receivedAt: sampledAt,
    });
    if (made) out.push(made);
  }
  return out;
}

/** Claude Code 状态栏快照。超过 freshMs 视为会话已不在，不把旧文件写成新采样。 */
export function claudeStatuslineWindows(snapshot: unknown, now: string, freshMs: number): QuotaWindowRow[] {
  const root = asRecord(snapshot);
  if (root?.schema !== "claude-statusline-usage/1" || typeof root.observed_at !== "string") return [];
  const observed = Date.parse(root.observed_at);
  if (!Number.isFinite(observed) || Date.parse(now) - observed > freshMs) return [];
  const limits = asRecord(root.rate_limits);
  const sampledAt = new Date(observed).toISOString();
  const slots: Array<[string, string, number]> = [
    ["five_hour", "primary", 300],
    ["seven_day", "secondary", 10080],
  ];
  const out: QuotaWindowRow[] = [];
  for (const [name, key, minutes] of slots) {
    const window = asRecord(limits?.[name]);
    const percent = typeof window?.used_percentage === "number" ? clampPercent(window.used_percentage) : null;
    const resets = typeof window?.resets_at === "number" ? isoFromUnix(window.resets_at) : null;
    const made = row({
      provider: "claude", account: "default", label: "Claude", key, title: null, percent, minutes,
      resetsAt: resets, sampledAt, receivedAt: now,
    });
    if (made) out.push(made);
  }
  return out;
}

function kimiPercent(detail: Record<string, unknown> | null): number | null {
  if (detail === null) return null;
  const limit = Number(detail.limit);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const used = detail.used !== undefined ? Number(detail.used)
    : detail.remaining !== undefined ? limit - Number(detail.remaining)
    : Number.NaN;
  if (!Number.isFinite(used)) return null;
  return clampPercent((used / limit) * 100);
}

function kimiMinutes(window: Record<string, unknown> | null): number | null {
  if (window === null) return null;
  const duration = Number(window.duration);
  const unit = window.timeUnit;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const factor = unit === "TIME_UNIT_MINUTE" ? 1 : unit === "TIME_UNIT_HOUR" ? 60 : unit === "TIME_UNIT_DAY" ? 1440 : unit === "TIME_UNIT_WEEK" ? 10080 : null;
  return factor === null ? null : duration * factor;
}

export function kimiWindows(payload: unknown, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(payload);
  const usage = asRecord(root?.usage);
  const usages = asRecord(root?.usages);
  const slots: Array<{ key: string; percent: number | null; minutes: number | null; resets: string | null }> = [];
  const top = kimiPercent(usage);
  if (top !== null) {
    slots.push({
      key: "primary",
      percent: top,
      minutes: asRecord(usages?.limit_7d) !== null ? 10080 : null,
      resets: typeof usage?.resetTime === "string" ? usage.resetTime : null,
    });
  }
  const limits = Array.isArray(root?.limits) ? root.limits : [];
  for (const item of limits) {
    const record = asRecord(item);
    const detail = asRecord(record?.detail);
    const percent = kimiPercent(detail);
    if (percent === null) continue;
    slots.push({
      key: "secondary",
      percent,
      minutes: kimiMinutes(asRecord(record?.window)),
      resets: typeof detail?.resetTime === "string" ? detail.resetTime : null,
    });
  }
  slots.sort((a, b) => (a.minutes ?? 1_000_000) - (b.minutes ?? 1_000_000));
  const keys = ["primary", "secondary", "tertiary"];
  return slots.slice(0, 3).flatMap((slot, index) => {
    const made = row({
      provider: "kimi", account: "default", label: "Kimi", key: keys[index] ?? "tertiary", title: null,
      percent: slot.percent, minutes: slot.minutes, resetsAt: slot.resets, sampledAt, receivedAt: sampledAt,
    });
    return made ? [made] : [];
  });
}

export function grokWindows(payload: unknown, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(payload);
  const config = asRecord(root?.config) ?? root;
  const direct = typeof config?.creditUsagePercent === "number" ? config.creditUsagePercent : null;
  const used = Number(asRecord(config?.onDemandUsed)?.val);
  const cap = Number(asRecord(config?.onDemandCap)?.val);
  const ratio = Number.isFinite(used) && Number.isFinite(cap) && cap > 0 ? (used / cap) * 100 : null;
  const percent = clampPercent(direct ?? ratio ?? Number.NaN);
  const period = asRecord(config?.currentPeriod);
  const resets = typeof period?.end === "string" ? period.end : typeof config?.billingPeriodEnd === "string" ? config.billingPeriodEnd : null;
  const made = row({
    provider: "grok", account: "default", label: "Grok Build", key: "primary", title: null,
    percent, minutes: null, resetsAt: resets, sampledAt, receivedAt: sampledAt,
  });
  return made ? [made] : [];
}

function cursorPlanPercent(plan: Record<string, unknown> | null): number | null {
  if (plan === null) return null;
  if (typeof plan.totalPercentUsed === "number") return clampPercent(plan.totalPercentUsed);
  const api = typeof plan.apiPercentUsed === "number" ? plan.apiPercentUsed : null;
  const auto = typeof plan.autoPercentUsed === "number" ? plan.autoPercentUsed : null;
  if (api !== null && auto !== null) return clampPercent((api + auto) / 2);
  if (api !== null) return clampPercent(api);
  if (auto !== null) return clampPercent(auto);
  const used = Number(plan.used);
  const limit = Number(plan.limit);
  if (Number.isFinite(used) && Number.isFinite(limit) && limit > 0) return clampPercent((used / limit) * 100);
  return null;
}

export function cursorWindows(summary: unknown, sand: unknown, account: string, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(summary);
  const individual = asRecord(root?.individualUsage);
  const plan = asRecord(individual?.plan);
  const out: QuotaWindowRow[] = [];
  const planPercent = cursorPlanPercent(plan);
  const cycleStart = typeof root?.billingCycleStart === "string" ? Date.parse(root.billingCycleStart) : Number.NaN;
  const cycleEnd = typeof root?.billingCycleEnd === "string" ? Date.parse(root.billingCycleEnd) : Number.NaN;
  const minutes = Number.isFinite(cycleStart) && Number.isFinite(cycleEnd) && cycleEnd > cycleStart
    ? Math.round((cycleEnd - cycleStart) / 60000) : null;
  const resets = typeof root?.billingCycleEnd === "string" ? root.billingCycleEnd : null;
  const primary = row({
    provider: "cursor", account, label: "Cursor", key: "primary", title: null, percent: planPercent,
    minutes, resetsAt: resets, sampledAt, receivedAt: sampledAt,
  });
  if (primary) out.push(primary);
  const api = typeof plan?.apiPercentUsed === "number" ? clampPercent(plan.apiPercentUsed) : null;
  const auto = typeof plan?.autoPercentUsed === "number" ? clampPercent(plan.autoPercentUsed) : null;
  const secondary = row({
    provider: "cursor", account, label: "Cursor", key: "secondary", title: "Cursor", percent: api,
    minutes, resetsAt: resets, sampledAt, receivedAt: sampledAt,
  });
  const tertiary = row({
    provider: "cursor", account, label: "Cursor", key: "tertiary", title: "Third Party", percent: auto,
    minutes, resetsAt: resets, sampledAt, receivedAt: sampledAt,
  });
  if (secondary) out.push(secondary);
  if (tertiary) out.push(tertiary);
  const bot = asRecord(sand);
  if (bot?.hasNonZeroIncludedLimit === true && typeof bot.usagePercent === "number") {
    const extra = row({
      provider: "cursor", account, label: "Cursor", key: "extra:cursor-grok-bot", title: "Grok Bot",
      percent: clampPercent(bot.usagePercent), minutes: 10080,
      resetsAt: typeof bot.nextResetTimestampUtc === "string" ? bot.nextResetTimestampUtc : null,
      sampledAt, receivedAt: sampledAt,
    });
    if (extra) out.push(extra);
  }
  return out;
}

const ZAI_UNIT_MINUTES: Record<number, number> = { 1: 1440, 3: 60, 5: 1, 6: 10080 };

export function zaiWindows(payload: unknown, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  const limits = Array.isArray(data?.limits) ? data.limits : [];
  const parsed = limits.flatMap((item) => {
    const raw = asRecord(item);
    if (raw === null || (raw.type !== "TOKENS_LIMIT" && raw.type !== "CREDIT_LIMIT" && raw.type !== "TIME_LIMIT")) return [];
    if (!Number.isInteger(raw.percentage)) return [];
    const usage = typeof raw.usage === "number" ? raw.usage : null;
    const remaining = typeof raw.remaining === "number" ? raw.remaining : null;
    const current = typeof raw.currentValue === "number" ? raw.currentValue : null;
    let percent = raw.percentage as number;
    if (usage !== null && usage > 0) {
      const used = remaining !== null ? Math.max(usage - remaining, current ?? usage - remaining) : current;
      if (used !== null) percent = (Math.max(0, Math.min(usage, used)) / usage) * 100;
    }
    const unit = typeof raw.unit === "number" ? ZAI_UNIT_MINUTES[raw.unit] : undefined;
    const number = typeof raw.number === "number" ? raw.number : 0;
    const minutes = unit !== undefined && number > 0 ? number * unit : null;
    const resets = typeof raw.nextResetTime === "number" ? isoFromMillis(raw.nextResetTime) : null;
    return [{ type: raw.type as string, percent: clampPercent(percent), minutes, resets }];
  });
  const plan = parsed.filter((item) => item.type !== "TIME_LIMIT");
  const keys = ["primary", "secondary", "tertiary"];
  const out: QuotaWindowRow[] = [];
  plan.slice(0, 3).forEach((item, index) => {
    const made = row({
      provider: "zai", account: "default", label: "GLM", key: keys[index] ?? "tertiary", title: null,
      percent: item.percent, minutes: item.minutes, resetsAt: item.resets, sampledAt, receivedAt: sampledAt,
    });
    if (made) out.push(made);
  });
  const mcp = parsed.find((item) => item.type === "TIME_LIMIT");
  if (mcp) {
    const made = row({
      provider: "zai", account: "default", label: "GLM", key: "extra:mcp", title: "MCP",
      percent: mcp.percent, minutes: null, resetsAt: mcp.resets, sampledAt, receivedAt: sampledAt,
    });
    if (made) out.push(made);
  }
  return out;
}

function usagePercent(window: Record<string, unknown> | null): number | null {
  if (window === null || typeof window.utilization !== "number") return null;
  return clampPercent(window.utilization);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 64);
}

/** Claude OAuth `GET /api/oauth/usage`。百分比已经是 0–100，不读 cookie，也不刷新 token。 */
export function claudeOAuthWindows(payload: unknown, sampledAt: string): QuotaWindowRow[] {
  const root = asRecord(payload);
  if (root === null) return [];
  const out: QuotaWindowRow[] = [];
  const main: Array<[string, string, number]> = [
    ["five_hour", "primary", 300],
    ["seven_day", "secondary", 10080],
  ];
  for (const [name, key, minutes] of main) {
    const window = asRecord(root[name]);
    const made = row({
      provider: "claude", account: "default", label: "Claude", key, title: null,
      percent: usagePercent(window), minutes, resetsAt: isoText(window?.resets_at),
      sampledAt, receivedAt: sampledAt,
    });
    if (made) out.push(made);
  }
  const limits = Array.isArray(root.limits) ? root.limits : [];
  const scoped = limits.flatMap((item) => {
    const entry = asRecord(item);
    if (entry?.group !== "weekly" || entry.kind !== "weekly_scoped" || typeof entry.percent !== "number") return [];
    const scope = asRecord(entry.scope);
    const model = asRecord(scope?.model);
    const name = typeof model?.display_name === "string" ? model.display_name.trim() : "";
    const id = typeof model?.id === "string" ? model.id : name;
    if (!name || slug(name) === "all-models" || slug(id).endsWith("all-models")) return [];
    return [{ name, percent: clampPercent(entry.percent), resets: isoText(entry.resets_at) }];
  });
  const extras = scoped.length > 0 ? scoped : ["seven_day_opus", "seven_day_sonnet"].flatMap((name) => {
    const window = asRecord(root[name]);
    const percent = usagePercent(window);
    if (percent === null) return [];
    const title = name === "seven_day_opus" ? "Opus" : "Sonnet";
    return [{ name: title, percent, resets: isoText(window?.resets_at) }];
  });
  extras.forEach((item, index) => {
    const made = row({
      provider: "claude", account: "default", label: "Claude",
      key: index === 0 ? "tertiary" : `extra:claude-weekly-${slug(item.name)}`,
      title: item.name, percent: item.percent, minutes: 10080, resetsAt: item.resets,
      sampledAt, receivedAt: sampledAt,
    });
    if (made) out.push(made);
  });
  return out;
}

function decimal(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

/** 官方 `GET /user/balance`。没有按天消费。 */
export function deepseekBalance(payload: unknown): { currency: string; total: number } | null {
  const infos = Array.isArray(asRecord(payload)?.balance_infos) ? asRecord(payload)?.balance_infos as unknown[] : [];
  const parsed = infos.flatMap((item) => {
    const row = asRecord(item);
    const total = decimal(row?.total_balance);
    const currency = typeof row?.currency === "string" ? row.currency : "";
    return total === null || !currency ? [] : [{ currency, total }];
  });
  return parsed.find((item) => item.currency === "CNY" && item.total > 0)
    ?? parsed.find((item) => item.total > 0)
    ?? parsed[0]
    ?? null;
}

/** 平台用量接口里的当天金额。登录失效时返回 null，不把错误当成 0 元。 */
export function deepseekTodayCost(payload: unknown, day: string): number | null {
  const root = asRecord(payload);
  if (root === null || (typeof root.code === "number" && root.code !== 0)) return null;
  const data = asRecord(root.data);
  if (data === null || (typeof data.biz_code === "number" && data.biz_code !== 0) || !Array.isArray(data.biz_data)) return null;
  const groups = data.biz_data;
  let total = 0;
  for (const group of groups) {
    const days = Array.isArray(asRecord(group)?.days) ? asRecord(group)?.days as unknown[] : [];
    for (const item of days) {
      const record = asRecord(item);
      if (record?.date !== day) continue;
      const models = Array.isArray(record.data) ? record.data : [];
      for (const model of models) {
        const usages = Array.isArray(asRecord(model)?.usage) ? asRecord(model)?.usage as unknown[] : [];
        for (const usage of usages) {
          const amount = decimal(asRecord(usage)?.amount);
          if (amount === null) continue;
          total += amount;
        }
      }
    }
  }
  return total;
}

function isoText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function antigravityWindowMinutes(spec: unknown): number | null {
  if (typeof spec !== "string") return null;
  const normalized = spec.trim().toLowerCase();
  if (normalized === "5h") return 300;
  if (normalized === "weekly" || normalized === "7d") return 10080;
  if (normalized === "daily" || normalized === "24h" || normalized === "1d") return 1440;
  const match = normalized.match(/^(\d+)\s*([mhdw])$/u);
  if (!match) return null;
  const count = Number.parseInt(match[1]!, 10);
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  const unit = match[2];
  const factor = unit === "m" ? 1 : unit === "h" ? 60 : unit === "d" ? 1440 : 10080;
  return count * factor;
}

function antigravityBucketMeta(id: string, groupName: string, minutes: number | null, index: number): { key: string; title: string | null } {
  if (id === "gemini-5h") return { key: "primary", title: "Gemini · 5 小时" };
  if (id === "gemini-weekly") return { key: "secondary", title: "Gemini · 7 天" };
  if (id === "3p-5h") return { key: "extra:antigravity-3p-5h", title: "Claude/GPT · 5 小时" };
  if (id === "3p-weekly") return { key: "extra:antigravity-3p-weekly", title: "Claude/GPT · 7 天" };
  const clean = slug(id || groupName) || `bucket-${index}`;
  const duration = minutes === 300 ? "5 小时" : minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : "";
  const prefix = /claude|gpt|third/iu.test(groupName) ? "Claude/GPT" : /gemini/iu.test(groupName) ? "Gemini" : groupName.trim();
  const title = prefix && duration ? `${prefix} · ${duration}` : prefix || id || null;
  return { key: `extra:antigravity-${clean}`, title };
}

/** 官方 `agy --print /usage --output-format json`。 */
export function antigravityWindows(payload: unknown, sampledAt: string, fallbackAccount = "default"): QuotaWindowRow[] {
  const root = asRecord(payload);
  if (root === null) return [];
  if (typeof root.status === "string" && root.status.toUpperCase() !== "SUCCESS") return [];
  const command = asRecord(root.command);
  const data = asRecord(command?.data) ?? root;
  const groups = Array.isArray(data?.groups) ? data.groups : [];
  const rawAccount = typeof data?.email === "string" && data.email.trim()
    ? data.email.trim()
    : typeof data?.account === "string" && data.account.trim()
      ? data.account.trim()
      : fallbackAccount;
  const out: QuotaWindowRow[] = [];
  const seenKeys = new Set<string>();
  let index = 0;
  for (const groupItem of groups) {
    const group = asRecord(groupItem);
    const groupName = typeof group?.group_name === "string" ? group.group_name : "";
    const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
    for (const bucketItem of buckets) {
      const bucket = asRecord(bucketItem);
      if (!bucket) continue;
      const directPercent = typeof bucket.used_percent === "number" ? clampPercent(bucket.used_percent) : null;
      const remaining = typeof bucket.remaining_fraction === "number" && Number.isFinite(bucket.remaining_fraction)
        ? bucket.remaining_fraction : null;
      const percent = directPercent ?? (remaining === null ? null : clampPercent(Math.round(Math.max(0, (1 - remaining) * 100) * 100) / 100));
      if (percent === null) continue;
      const id = typeof bucket.id === "string" ? bucket.id.trim() : "";
      const minutes = antigravityWindowMinutes(bucket.window);
      const meta = antigravityBucketMeta(id, groupName, minutes, index++);
      if (seenKeys.has(meta.key)) continue;
      seenKeys.add(meta.key);
      const description = typeof bucket.description === "string" && bucket.description.trim()
        ? bucket.description.trim() : null;
      const made = row({
        provider: "antigravity",
        account: rawAccount,
        label: "Antigravity",
        key: meta.key,
        title: meta.title,
        percent,
        minutes,
        resetsAt: isoText(bucket.reset_time ?? bucket.resets_at),
        sampledAt,
        receivedAt: sampledAt,
        description,
      });
      if (made) out.push(made);
    }
  }
  return out;
}
