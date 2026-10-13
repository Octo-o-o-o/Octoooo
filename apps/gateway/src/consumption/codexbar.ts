import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { stat } from "node:fs/promises";
import { assertSourceRoots, type ConsumptionConfig } from "./config.js";
import { addDays, costMicro, dayInZone, token, tokenSum, validDay, summarize, consumptionActive,
  type ConsumptionSnapshot, type ConsumptionTool } from "./contract.js";

const exec = promisify(execFile);
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_payload");
  return value as Record<string, unknown>;
}

/** 0.60.5 cost JSON only. Daily rows are the sole base table; projects/totals are never added. */
export function parseCodexBarCost(input: unknown, tool: ConsumptionTool, timeZone: string, now = Date.now()): ConsumptionSnapshot {
  if (!Array.isArray(input) || input.length !== 1) throw new Error("invalid_payload");
  const source = record(input[0]);
  if (source.provider !== tool || source.source !== "local" || source.error !== undefined ||
      source.provenance !== "listPriceEstimate" || source.currencyCode !== "USD" ||
      typeof source.updatedAt !== "string" || !Number.isFinite(Date.parse(source.updatedAt)) ||
      Date.parse(source.updatedAt) > now + 60_000 ||
      !Number.isSafeInteger(source.historyDays) || Number(source.historyDays) < 1 || Number(source.historyDays) > 90 ||
      !Array.isArray(source.daily) || source.daily.length > 90) throw new Error("invalid_payload");
  const observed_at = new Date(source.updatedAt).toISOString();
  const to = addDays(dayInZone(observed_at, timeZone), 1);
  const from = addDays(to, -Number(source.historyDays));
  const coverage = record(source.coverage);
  const priced = token(coverage.priced), unpriced = token(coverage.unpriced);
  const unmetered = token(coverage.unmetered), estimated = token(coverage.estimated);
  if ([priced, unpriced, unmetered, estimated].includes(null)) throw new Error("invalid_payload");
  const seen = new Set<string>();
  const days = source.daily.map((value) => {
    const row = record(value);
    if (!validDay(row.date) || row.date < from || row.date >= to || seen.has(row.date)) throw new Error("invalid_payload");
    seen.add(row.date);
    // Codex input/output already include cache/reasoning. Claude's cache components are separate.
    const cacheRead = token(row.cacheReadTokens), cacheWrite = token(row.cacheCreationTokens);
    const input = tool === "claude" ? tokenSum([token(row.inputTokens), cacheRead, cacheWrite]) : token(row.inputTokens);
    const output = token(row.outputTokens), total = token(row.totalTokens), reasoning = token(row.reasoningTokens);
    const expected = tokenSum([input, output]);
    if ((expected !== null && total !== null && expected !== total) ||
        (input !== null && ((cacheRead ?? 0) > input || (cacheWrite ?? 0) > input)) ||
        (output !== null && (reasoning ?? 0) > output)) throw new Error("invalid_payload");
    const validatedCost = costMicro(row.totalCost);
    return { day: row.date, input_tokens: input, output_tokens: output, total_tokens: total ?? expected,
      cache_read_tokens: cacheRead, cache_write_tokens: cacheWrite, reasoning_tokens: reasoning,
      reference_cost_microusd: priced === 0 || (row.totalCost === 0 && (unpriced! > 0 || unmetered! > 0 || estimated! > 0)) ? null : validatedCost };
  }).sort((a, b) => a.day.localeCompare(b.day));
  // Validate aggregate arithmetic too; unknown fields stay unknown rather than becoming zero.
  const sum = summarize(days);
  if (source.totals !== undefined) {
    const total = token(record(source.totals).totalTokens);
    if (total !== null && sum.total_tokens !== null && total !== sum.total_tokens) throw new Error("invalid_payload");
  }
  return { schema_version: "consumption/1", tool, reader: "codexbar-cost", reader_version: "0.60.5",
    observed_at, from, to, day_basis: "source_calendar", time_zone: timeZone, scope: "local_native_logs",
    // The CLI does not expose every skipped-file boundary. Established history is not complete source coverage.
    history_coverage: unmetered! > 0 || estimated! > 0 ? "partial" : "unknown",
    cost_coverage: unpriced! > 0 || unmetered! > 0 || estimated! > 0 ? "partial" :
      days.some((row) => row.reference_cost_microusd === null) ? "unknown" : priced! > 0 ? "complete" : "unknown",
    cost_basis: "list_price_estimate", days };
}

export async function verifyReader(config: ConsumptionConfig, signal: AbortSignal): Promise<string> {
  const before = await readerIdentity(config);
  const hash = createHash("sha256");
  const stream = createReadStream(config.executable, { signal });
  for await (const chunk of stream) hash.update(chunk);
  if (hash.digest("hex") !== config.sha256) throw new Error("reader_changed");
  const { stdout } = await exec(config.executable, ["--version"], {
    signal, timeout: 10_000, killSignal: "SIGKILL", maxBuffer: 4096, encoding: "utf8",
  });
  if (stdout.trim() !== "CodexBar 0.60.5") throw new Error("unsupported_version");
  if (before !== await readerIdentity(config)) throw new Error("reader_changed");
  return before;
}

export async function readerIdentity(config: ConsumptionConfig): Promise<string> {
  assertSourceRoots(config);
  if (process.platform !== "darwin") throw new Error("unsupported_platform");
  // 0.60.5 CLICostCommand reads the pinned bucket timezone before falling back to process TZ.
  let zone = config.timeZone;
  for (const domain of ["com.steipete.codexbar", "com.steipete.codexbar.debug", "NSGlobalDomain"]) {
    try {
      const { stdout } = await exec("/usr/bin/defaults", ["read", domain, "tokenCostUsageBucketTimeZone"],
        { timeout: 2000, killSignal: "SIGKILL", maxBuffer: 4096, encoding: "utf8" });
      const value = stdout.trim();
      if (value) { zone = new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone; break; }
    } catch (error) {
      if ((error as { code?: unknown }).code !== 1) throw new Error("calendar_unavailable", { cause: error });
    }
  }
  if (zone !== config.timeZone) throw new Error("calendar_changed");
  const info = await stat(config.executable, { bigint: true });
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs, zone].join(":");
}

export async function readCodexBar(config: ConsumptionConfig, tool: ConsumptionTool, signal: AbortSignal): Promise<ConsumptionSnapshot> {
  const timeZone = config.timeZone;
  const { stdout } = await exec(config.executable,
    ["cost", "--provider", tool, "--format", "json", "--days", "90", "--provider-native-only"],
    { signal, timeout: config.timeoutMs, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024,
      encoding: "utf8", env: { ...process.env, ...config.sourceEnvironment, TZ: timeZone } });
  return parseCodexBarCost(JSON.parse(stdout) as unknown, tool, timeZone);
}

function relaxedSnapshot(value: unknown, timeZone: string, now: number): ConsumptionSnapshot | null {
  try {
    const source = record(value);
    const tool = source.provider;
    if (typeof tool !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(tool) || source.error !== undefined) return null;
    if ((source.source !== "local" && source.source !== "web") || source.currencyCode !== "USD" ||
        !["listPriceEstimate", "mixed", "unknown"].includes(String(source.provenance))) return null;
    if (typeof source.updatedAt !== "string" || !Number.isFinite(Date.parse(source.updatedAt)) ||
        Date.parse(source.updatedAt) > now + 60_000 ||
        !Number.isSafeInteger(source.historyDays) || Number(source.historyDays) < 1 || Number(source.historyDays) > 90 ||
        !Array.isArray(source.daily) || source.daily.length > 90) return null;
    const observed_at = new Date(source.updatedAt).toISOString();
    const to = addDays(dayInZone(observed_at, timeZone), 1);
    const from = addDays(to, -Number(source.historyDays));
    const coverage = record(source.coverage);
    const priced = token(coverage.priced), unpriced = token(coverage.unpriced);
    const unmetered = token(coverage.unmetered), estimated = token(coverage.estimated);
    if ([priced, unpriced, unmetered, estimated].includes(null)) return null;
    const seen = new Set<string>();
    const days = source.daily.map((item) => {
      const row = record(item);
      if (!validDay(row.date) || row.date < from || row.date >= to || seen.has(row.date)) throw new Error("invalid_payload");
      seen.add(row.date);
      const cacheRead = token(row.cacheReadTokens), cacheWrite = token(row.cacheCreationTokens);
      const rawInput = token(row.inputTokens), output = token(row.outputTokens);
      const reported = token(row.totalTokens), reasoning = token(row.reasoningTokens);
      const folded = tokenSum([rawInput, cacheRead, cacheWrite]);
      const separate = tokenSum([folded, output]);
      const withReasoning = tokenSum([folded, output, reasoning]);
      const input = (separate !== null && reported !== null && separate === reported) ||
        (withReasoning !== null && reported !== null && withReasoning === reported) ? folded : rawInput;
      const validatedCost = costMicro(row.totalCost);
      return { day: row.date, input_tokens: input, output_tokens: output, total_tokens: reported ?? tokenSum([input, output]),
        cache_read_tokens: cacheRead, cache_write_tokens: cacheWrite, reasoning_tokens: reasoning,
        reference_cost_microusd: priced === 0 || (row.totalCost === 0 && (unpriced! > 0 || unmetered! > 0 || estimated! > 0)) ? null : validatedCost };
    }).sort((a, b) => a.day.localeCompare(b.day));
    return { schema_version: "consumption/1", tool, reader: "codexbar-cost", reader_version: "0.60.5",
      observed_at, from, to, day_basis: "source_calendar", time_zone: timeZone, scope: "reader_reported",
      history_coverage: unmetered! > 0 || estimated! > 0 ? "partial" : "unknown",
      cost_coverage: unpriced! > 0 || unmetered! > 0 || estimated! > 0 ? "partial" :
        days.some((row) => row.reference_cost_microusd === null) ? "unknown" : priced! > 0 ? "complete" : "unknown",
      cost_basis: source.provenance === "listPriceEstimate" ? "list_price_estimate" : "source_reported", days };
  } catch { return null; }
}

/** One CodexBar scan. Providers without tokens or cost in the latest 30 source days are omitted. */
export function parseCodexBarCosts(input: unknown, timeZone: string, now = Date.now()): ConsumptionSnapshot[] {
  if (!Array.isArray(input)) throw new Error("invalid_payload");
  return input.flatMap((value) => {
    const snapshot = relaxedSnapshot(value, timeZone, now);
    if (!snapshot) return [];
    const from = addDays(snapshot.to, -30);
    return consumptionActive(snapshot.days.filter((day) => day.day >= from && day.day < snapshot.to)) ? [snapshot] : [];
  });
}

export async function readCodexBarAll(config: ConsumptionConfig, signal: AbortSignal): Promise<ConsumptionSnapshot[]> {
  const timeZone = config.timeZone;
  const { stdout } = await exec(config.executable,
    ["cost", "--provider", "all", "--format", "json", "--days", "90"],
    { signal, timeout: Math.max(config.timeoutMs, 180_000), killSignal: "SIGKILL", maxBuffer: 32 * 1024 * 1024,
      encoding: "utf8", env: { ...process.env, ...config.sourceEnvironment, TZ: timeZone } });
  return parseCodexBarCosts(JSON.parse(stdout) as unknown, timeZone);
}
