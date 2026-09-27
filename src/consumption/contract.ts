import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";

export type ConsumptionTool = string;
export type Coverage = "complete" | "partial" | "unknown";
export interface ConsumptionDay {
  day: string;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  reference_cost_microusd: string | null;
}
export interface ConsumptionSnapshot {
  schema_version: "consumption/1";
  tool: ConsumptionTool;
  reader: "codexbar-cost" | "yousage-ledger";
  reader_version: "0.60.5" | "ledger";
  observed_at: string;
  from: string;
  to: string;
  day_basis: "source_calendar";
  time_zone: string;
  scope: "local_native_logs" | "reader_reported";
  day_boundary?: string;
  history_coverage: Coverage;
  cost_coverage: Coverage;
  cost_basis: "list_price_estimate" | "source_reported";
  days: ConsumptionDay[];
}

export function consumptionToolLabel(tool: string): string {
  const known: Record<string, string> = {
    codex: "Codex", claude: "Claude", cursor: "Cursor", antigravity: "Antigravity",
    grok: "Grok", zcode: "Zcode", kimi: "Kimi", devin: "Devin", opencode: "OpenCode",
  };
  return known[tool] ?? tool.replace(/(^|-)([a-z])/g, (_match, separator, char) => `${separator ? " " : ""}${char.toUpperCase()}`);
}
export function consumptionActive(days: readonly { total_tokens: number | null; reference_cost_microusd: string | null }[]): boolean {
  return days.some((day) => (day.total_tokens ?? 0) > 0 ||
    (day.reference_cost_microusd !== null && /^[0-9]+$/.test(day.reference_cost_microusd) && BigInt(day.reference_cost_microusd) > 0n));
}
export function consumptionKey(dataset: string, tool: ConsumptionTool): string {
  return `consumption:${createHash("sha256").update(JSON.stringify(["consumption/1", dataset, tool])).digest("hex")}`;
}
export function validDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function addDays(day: string, count: number): string {
  return new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);
}
export function dayInZone(at: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(at));
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function consumptionRange(params: URLSearchParams): { from?: string; to?: string; days: number } {
  if ([...params.keys()].some((key) => !["from", "to", "days"].includes(key)) ||
      [...params.keys()].some((key) => params.getAll(key).length !== 1)) throw new ClientError("消耗查询参数无效");
  const from = params.get("from"), to = params.get("to");
  if (from !== null || to !== null) {
    if (params.has("days") || !validDay(from) || !validDay(to) || to <= from ||
        Date.parse(to) - Date.parse(from) > 90 * 86_400_000) throw new ClientError("日期范围须为 1 至 90 个来源统计日（结束日不含）");
    return { from, to, days: 30 };
  }
  const raw = params.get("days") ?? "30";
  if (!["7", "30", "90"].includes(raw)) throw new ClientError("仅支持最近 7、30、90 日");
  return { days: Number(raw) };
}
export function token(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("invalid_payload");
  return value;
}
export function tokenSum(values: readonly (number | null)[]): number | null {
  if (values.some((v) => v === null)) return null;
  return token(values.reduce<number>((sum, value) => sum + value!, 0));
}
export function costMicro(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("invalid_payload");
  const micro = Math.round(value * 1_000_000);
  if (!Number.isSafeInteger(micro)) throw new Error("invalid_payload");
  return String(micro);
}
export function summarize(days: ConsumptionDay[]) {
  const priced = days.filter((row) => row.reference_cost_microusd !== null);
  return {
    input_tokens: days.length ? tokenSum(days.map((row) => row.input_tokens)) : null,
    output_tokens: days.length ? tokenSum(days.map((row) => row.output_tokens)) : null,
    total_tokens: days.length ? tokenSum(days.map((row) => row.total_tokens)) : null,
    reference_cost_microusd: priced.length
      ? priced.reduce((sum, row) => sum + BigInt(row.reference_cost_microusd!), 0n).toString() : null,
  };
}
