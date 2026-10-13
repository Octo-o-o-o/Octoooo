import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import type { ConsumptionConfig } from "./config.js";
import { addDays, consumptionActive, dayInZone, type ConsumptionDay, type ConsumptionSnapshot } from "./contract.js";

/** CodexBar already accounts for these. YoUsage's copies would double-count 全部. */
const COVERED = new Set(["codex", "claude-code", "cursor", "system", "user"]);

interface UsageRow {
  id: string;
  ts: number;
  source: string;
  tokens: number;
  cost: number;
  supersedes?: string;
}

function yousageHome(): string | null {
  const explicit = process.env.YOUSAGE_HOME ?? process.env.HUMANUSAGE_HOME;
  if (explicit && existsSync(join(explicit, "ledger"))) return explicit;
  const current = join(homedir(), ".yousage");
  const legacy = join(homedir(), ".humanusage");
  if (existsSync(join(current, "ledger"))) return current;
  if (existsSync(join(legacy, "ledger"))) return legacy;
  return null;
}

function boundaryHour(home: string): number {
  try {
    const rules = JSON.parse(readFileSync(join(home, "rules-v3.json"), "utf8")) as { recovery?: { dayBoundary?: string } };
    const match = /^(\d{2}):(\d{2})$/.exec(rules.recovery?.dayBoundary ?? "");
    if (match) return Number(match[1]);
  } catch { /* default */ }
  return 4;
}

function sourceDay(ts: number, timeZone: string, boundary: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ts));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  const day = `${part("year")}-${part("month")}-${part("day")}`;
  return Number(part("hour")) < boundary ? addDays(day, -1) : day;
}

async function readUsage(home: string): Promise<Map<string, UsageRow>> {
  const ledger = join(home, "ledger");
  const files = (await readdir(ledger)).filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name)).sort();
  const rows = new Map<string, UsageRow>();
  for (const name of files) {
    const stream = createInterface({ input: createReadStream(join(ledger, name), "utf8"), crlfDelay: Infinity });
    for await (const line of stream) {
      if (!line.includes('"ai_usage"')) continue;
      let event: Record<string, unknown>;
      try { event = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
      if (event.kind !== "ai_usage" || typeof event.id !== "string" || typeof event.ts !== "number" || typeof event.source !== "string") continue;
      const tokens = event.tokens as { input?: unknown; output?: unknown } | undefined;
      const input = typeof tokens?.input === "number" ? tokens.input : 0;
      const output = typeof tokens?.output === "number" ? tokens.output : 0;
      rows.set(event.id, {
        id: event.id, ts: event.ts, source: event.source, tokens: input + output,
        cost: typeof event.costUsd === "number" && Number.isFinite(event.costUsd) ? event.costUsd : 0,
        ...(typeof event.supersedes === "string" ? { supersedes: event.supersedes } : {}),
      });
    }
  }
  return rows;
}

/** Daily token and cost from the YoUsage ledger. Cumulative chains contribute only their delta. */
export async function readYousageCosts(config: ConsumptionConfig, now = Date.now()): Promise<ConsumptionSnapshot[]> {
  const home = yousageHome();
  if (!home) return [];
  const rows = await readUsage(home);
  const boundary = boundaryHour(home);
  const observed_at = new Date(now).toISOString();
  const to = addDays(dayInZone(observed_at, config.timeZone), 1);
  const from = addDays(to, -90);
  const buckets = new Map<string, Map<string, { tokens: number; cost: number }>>();
  for (const row of rows.values()) {
    if (COVERED.has(row.source) || !/^[a-z][a-z0-9-]{0,31}$/.test(row.source)) continue;
    const day = sourceDay(row.ts, config.timeZone, boundary);
    if (day < from || day >= to) continue;
    const previous = row.supersedes ? rows.get(row.supersedes) : undefined;
    const tokens = Math.max(0, row.tokens - (previous?.tokens ?? 0));
    const cost = Math.max(0, row.cost - (previous?.cost ?? 0));
    if (tokens === 0 && cost === 0) continue;
    const days = buckets.get(row.source) ?? new Map();
    const cell = days.get(day) ?? { tokens: 0, cost: 0 };
    cell.tokens += tokens;
    cell.cost += cost;
    days.set(day, cell);
    buckets.set(row.source, days);
  }
  const snapshots: ConsumptionSnapshot[] = [];
  for (const [tool, days] of buckets) {
    const series: ConsumptionDay[] = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, cell]) => ({
      day, input_tokens: cell.tokens, output_tokens: 0, total_tokens: cell.tokens,
      cache_read_tokens: null, cache_write_tokens: null, reasoning_tokens: null,
      reference_cost_microusd: cell.cost > 0 ? String(Math.round(cell.cost * 1_000_000)) : null,
    }));
    const recentFrom = addDays(to, -30);
    if (!consumptionActive(series.filter((day) => day.day >= recentFrom))) continue;
    snapshots.push({
      schema_version: "consumption/1", tool, reader: "yousage-ledger", reader_version: "ledger",
      observed_at, from, to, day_basis: "source_calendar", time_zone: config.timeZone, scope: "local_native_logs",
      history_coverage: "unknown", cost_coverage: series.some((day) => day.reference_cost_microusd === null) ? "partial" : "complete",
      cost_basis: "list_price_estimate", days: series,
    });
  }
  return snapshots.sort((a, b) => a.tool.localeCompare(b.tool));
}
