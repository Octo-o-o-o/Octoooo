import { createHash } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { UsageMetric, UsageFact } from "@anyvia/contracts/resources";
export const priority: Record<string, number> = { "provider-api": 100, "codexbar-cli": 50, "session-scan": 40, "aindle-snapshot": 25, fixture: 0 };
export const METRICS = new Set<UsageMetric>(["used_percent", "token_count"]);
/** 订阅产品只投影 CodexBar 百分比；本机 token 不是付费口径。 */
const SUBSCRIPTION_USAGE_PROVIDERS = new Set(["antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin"]);
export function subscriptionUsageProvider(provider: string): boolean {
  return SUBSCRIPTION_USAGE_PROVIDERS.has(provider.toLowerCase());
}

export function formatUsageValue(metric: string, value: number | null, window = ""): string {
  if (value === null || !Number.isFinite(value)) return "未知";
  if (window.startsWith("money:")) {
    const symbol = window.endsWith(":usd") ? "$" : "¥";
    return `${symbol}${value.toFixed(2)}`;
  }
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

function durationFromMinutes(windowMinutes?: number | null): string | null {
  if (typeof windowMinutes !== "number" || !Number.isFinite(windowMinutes) || windowMinutes <= 0) return null;
  if (windowMinutes === 1440) return "今日";
  if (windowMinutes % 1440 === 0) return `${windowMinutes / 1440} 天`;
  if (windowMinutes < 1440 && windowMinutes % 60 === 0) return `${windowMinutes / 60} 小时`;
  return `${windowMinutes} 分钟`;
}

export function usageWindowLabel(window: string, windowMinutes?: number | null, provider?: string): string {
  if (window.startsWith("money:balance")) return "余额";
  if (window.startsWith("money:today")) return "今日";
  if (window === "token:24h") return "24 小时";
  if (window === "token:7d") return "7 天";
  const duration = durationFromMinutes(windowMinutes);
  if (window === "extra:mcp") return "MCP";
  if (window === "extra:antigravity-3p-5h") return "Claude/GPT · 5 小时";
  if (window === "extra:antigravity-3p-weekly") return "Claude/GPT · 7 天";
  if (provider?.toLowerCase() === "antigravity" && (window === "primary" || window === "secondary")) {
    return duration ? `Gemini · ${duration}` : "Gemini";
  }
  if ((window === "primary" || window === "secondary" || window === "tertiary") && duration) {
    return duration;
  }
  return window;
}
export function usageKey(fact: Pick<UsageFact, "provider" | "account" | "window" | "metric">): string {
  return createHash("sha256").update(JSON.stringify([fact.provider, fact.account, fact.window, fact.metric])).digest("hex");
}
/** 弱屏哈希、Apple 隐藏邮箱和带数字的随机账号都不是用户起的名字。 */
export function opaqueAccountText(value: string): boolean {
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

export function aindleUsageInput(input: unknown, now = new Date().toISOString()): UsageFact {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApplicationError("用量输入无效");
  const row = input as Record<string, unknown>;
  const fields = ["provider", "account", "window", "metric", "observed_at", "value", "resets_at", "window_minutes"];
  if (Object.keys(row).length !== fields.length || Object.keys(row).some((key) => !fields.includes(key)) ||
    [row.provider, row.account, row.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
    row.metric !== "used_percent" || typeof row.observed_at !== "string" || !Number.isFinite(Date.parse(row.observed_at)) ||
    !(row.value === null || (typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 0)) ||
    !(row.resets_at === null || (typeof row.resets_at === "string" && Number.isFinite(Date.parse(row.resets_at)))) ||
    !(row.window_minutes === null || (typeof row.window_minutes === "number" && Number.isSafeInteger(row.window_minutes) && row.window_minutes > 0))) throw new ApplicationError("用量输入字段无效");
  return { provider: row.provider as string, account: row.account as string, window: row.window as string,
    metric: "used_percent", observer: "aindle-snapshot", observed_at: row.observed_at, received_at: now,
    value: row.value as number | null, resets_at: row.resets_at as string | null, window_minutes: row.window_minutes as number | null };
}
