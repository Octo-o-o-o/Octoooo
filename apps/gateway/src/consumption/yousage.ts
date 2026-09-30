import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { assertSourceRoots, type ConsumptionConfig } from "./config.js";
import { addDays, consumptionActive, costMicro, dayInZone, type ConsumptionDay, type ConsumptionSnapshot } from "./contract.js";

/** CodexBar already accounts for these. YoUsage's copies would double-count 全部. */
const COVERED = new Set(["codex", "claude-code", "cursor", "system", "user"]);

interface UsageRow {
  id: string;
  ts: number;
  source: string;
  input: number;
  output: number;
  cost: number | null;
  partial: boolean;
  supersedes?: string;
}

function boundaryMinutes(home: string): number {
  try {
    const rules = JSON.parse(readFileSync(join(home, "rules-v3.json"), "utf8")) as { recovery?: { dayBoundary?: string } };
    const match = /^(\d{2}):(\d{2})$/.exec(rules.recovery?.dayBoundary ?? "");
    if (match && Number(match[1]) < 24 && Number(match[2]) < 60) return Number(match[1]) * 60 + Number(match[2]);
  } catch { /* default */ }
  return 240;
}

function sourceDay(ts: number, timeZone: string, boundary: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ts));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  const day = `${part("year")}-${part("month")}-${part("day")}`;
  return Number(part("hour")) * 60 + Number(part("minute")) < boundary ? addDays(day, -1) : day;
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
      if (![input, output].every(value => Number.isSafeInteger(value) && value >= 0) || !Number.isFinite(event.ts)) throw new Error("invalid_ledger_row");
      rows.set(event.id, {
        id: event.id, ts: event.ts, source: event.source, input, output,
        cost: costMicro(event.costUsd) === null ? null : Number(costMicro(event.costUsd)),
        partial: event.costPartial === true,
        ...(typeof event.supersedes === "string" ? { supersedes: event.supersedes } : {}),
      });
    }
  }
  return rows;
}

/** Daily token and cost from the YoUsage ledger. Same-day revisions replace their contribution; cross-day revisions retain the prior baseline. */
export async function readYousageCosts(config: ConsumptionConfig, now = Date.now()): Promise<ConsumptionSnapshot[]> {
  const home = config.yousage?.home;
  if (!home) return [];
  assertSourceRoots(config);
  const rows = await readUsage(home);
  assertSourceRoots(config);
  const boundary = boundaryMinutes(home);
  const observed_at = new Date(now).toISOString();
  const to = addDays(dayInZone(observed_at, config.timeZone), 1);
  const from = addDays(to, -90);
  type Cell = { input: number; output: number; cost: number; unpriced: number };
  type Active = { row: UsageRow; day: string; baseIn: number; baseOut: number; baseCost: number | null; contribution: Cell };
  const buckets = new Map<string, Map<string, Cell>>();
  const active = new Map<string, Active>();
  function adjust(tool: string, day: string, contribution: Cell, sign: number): void {
    if (COVERED.has(tool) || day < from || day >= to) return;
    const days = buckets.get(tool) ?? new Map<string, Cell>();
    const cell = days.get(day) ?? { input: 0, output: 0, cost: 0, unpriced: 0 };
    for (const key of ["input", "output", "cost", "unpriced"] as const) {
      cell[key] += sign * contribution[key];
      if (!Number.isSafeInteger(cell[key]) || cell[key] < 0) throw new Error("invalid_ledger_total");
    }
    days.set(day, cell); buckets.set(tool, days);
  }
  for (const row of [...rows.values()].sort((a, b) => a.ts - b.ts)) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(row.source) || row.ts > now) continue;
    const day = sourceDay(row.ts, config.timeZone, boundary);
    const previous = row.supersedes ? active.get(row.supersedes) : undefined;
    const sameDay = previous?.day === day;
    const broken = row.supersedes !== undefined && previous === undefined;
    const baseIn = broken ? row.input : previous ? sameDay ? previous.baseIn : previous.row.input : 0;
    const baseOut = broken ? row.output : previous ? sameDay ? previous.baseOut : previous.row.output : 0;
    const baseCost = broken ? row.cost : previous ? sameDay ? previous.baseCost : previous.row.cost : 0;
    if (previous) {
      if (sameDay) adjust(previous.row.source, day, previous.contribution, -1);
      active.delete(row.supersedes!);
    }
    const input = Math.max(0, row.input - baseIn), output = Math.max(0, row.output - baseOut);
    const known = row.cost !== null && baseCost !== null;
    const contribution = { input, output, cost: known ? Math.max(0, row.cost! - baseCost!) : 0,
      unpriced: !known || row.partial ? 1 : 0 };
    adjust(row.source, day, contribution, 1);
    active.set(row.id, { row, day, baseIn, baseOut, baseCost, contribution });
  }
  const snapshots: ConsumptionSnapshot[] = [];
  for (const [tool, days] of buckets) {
    const series: ConsumptionDay[] = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, cell]) => ({
      day, input_tokens: cell.input, output_tokens: cell.output, total_tokens: cell.input + cell.output,
      cache_read_tokens: null, cache_write_tokens: null, reasoning_tokens: null,
      reference_cost_microusd: cell.cost > 0 || cell.unpriced === 0 ? String(cell.cost) : null,
    }));
    const recentFrom = addDays(to, -30);
    if (!consumptionActive(series.filter((day) => day.day >= recentFrom))) continue;
    snapshots.push({
      schema_version: "consumption/1", tool, reader: "yousage-ledger", reader_version: "ledger",
      observed_at, from, to, day_basis: "source_calendar", time_zone: config.timeZone, scope: "local_native_logs",
      day_boundary: `${String(Math.floor(boundary / 60)).padStart(2, "0")}:${String(boundary % 60).padStart(2, "0")}`,
      history_coverage: "unknown", cost_coverage: [...days.values()].some((day) => day.unpriced > 0) ? "partial" : "complete",
      cost_basis: "source_reported", days: series,
    });
  }
  return snapshots.sort((a, b) => a.tool.localeCompare(b.tool));
}
