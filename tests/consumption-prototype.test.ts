import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { parseCodexBarCost } from "../experiments/usage-consumption/codexbar.js";
import { parseConsumptionConfig } from "../experiments/usage-consumption/config.js";
import { consumptionRange, costMicro, summarize } from "../experiments/usage-consumption/contract.js";
import { ConsumptionStore } from "../experiments/usage-consumption/store.js";

const now = Date.parse("2026-09-23T10:00:00Z");
function payload(provider = "codex", totalCost: number | undefined = 0.000123) {
  return [{ provider, source: "local", provenance: "listPriceEstimate", currencyCode: "USD",
    updatedAt: "2026-09-23T09:00:00Z", historyDays: 30,
    coverage: { priced: 1, unpriced: 0, unmetered: 0, estimated: 0 },
    daily: [{ date: "2026-09-23", inputTokens: 100, cacheReadTokens: 80,
      cacheCreationTokens: 20, outputTokens: 10, reasoningTokens: 5,
      totalTokens: provider === "claude" ? 210 : 110, totalCost: totalCost as number | undefined }],
    projects: [{ path: "/private/project", daily: [{ totalTokens: 999999 }] }],
  }];
}
const parse = (value: unknown = payload()) => parseCodexBarCost(value, "codex", "Asia/Shanghai", now);
const databases: Database.Database[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
function store() {
  const db = new Database(":memory:"); databases.push(db);
  return { db, store: new ConsumptionStore(db, "dataset-1") };
}

describe("isolated consumption P0", () => {
  it("preserves Codex cache/reasoning subsets, ignores project totals and strips paths", () => {
    const result = parse();
    expect(result.days[0]).toMatchObject({ input_tokens: 100, output_tokens: 10, total_tokens: 110,
      cache_read_tokens: 80, reasoning_tokens: 5, reference_cost_microusd: "123" });
    expect(JSON.stringify(result)).not.toContain("private");
    expect(result.history_coverage).toBe("unknown");
  });
  it("normalizes Claude cache-exclusive input exactly once", () => {
    const result = parseCodexBarCost(payload("claude"), "claude", "Asia/Shanghai", now);
    expect(result.days[0]).toMatchObject({ input_tokens: 200, output_tokens: 10, total_tokens: 210 });
  });
  it("keeps unpriced cost unknown and exposes only the priced subtotal", () => {
    const input = payload();
    input[0]!.daily.push({ ...input[0]!.daily[0]!, date: "2026-09-22", totalCost: undefined });
    input[0]!.coverage.unpriced = 1;
    const result = parse(input);
    expect(result.cost_coverage).toBe("partial");
    expect(summarize(result.days)).toMatchObject({ total_tokens: 220, reference_cost_microusd: "123" });
    expect(result.days[0]!.reference_cost_microusd).toBeNull();
  });
  it("does not turn empty or missing metrics into zero", () => {
    expect(summarize([])).toMatchObject({ total_tokens: null, reference_cost_microusd: null });
    const input = payload() as unknown as Record<string, unknown>[];
    input[0]!.daily = [{ date: "2026-09-23" }];
    expect(parse(input).days[0]).toMatchObject({ input_tokens: null, total_tokens: null, reference_cost_microusd: null });
  });
  it.each([
    (p: ReturnType<typeof payload>) => { p[0]!.provider = "claude"; },
    (p: ReturnType<typeof payload>) => { p[0]!.source = "remote"; },
    (p: ReturnType<typeof payload>) => { p[0]!.daily.push(p[0]!.daily[0]!); },
    (p: ReturnType<typeof payload>) => { p[0]!.daily[0]!.date = "2026-02-30"; },
    (p: ReturnType<typeof payload>) => { p[0]!.daily[0]!.totalTokens = 191; },
    (p: ReturnType<typeof payload>) => { p[0]!.daily[0]!.inputTokens = -1; },
    (p: ReturnType<typeof payload>) => { p[0]!.daily[0]!.outputTokens = Number.MAX_SAFE_INTEGER + 1; },
    (p: ReturnType<typeof payload>) => { p[0]!.daily[0]!.reasoningTokens = 11; },
    (p: ReturnType<typeof payload>) => { p[0]!.updatedAt = "2026-09-24T00:00:00Z"; },
  ])("rejects malformed or incompatible reader output (%#)", (mutate) => {
    const input = payload(); mutate(input); expect(() => parse(input)).toThrow("invalid_payload");
  });
  it("compares upstream totals to the daily base table", () => {
    expect(() => parse([{ ...payload()[0], totals: { totalTokens: 111 } }])).toThrow("invalid_payload");
  });
  it("stores USD in integer micro-units and rejects unsafe values", () => {
    expect(costMicro(0.1 + 0.2)).toBe("300000");
    expect(costMicro(0)).toBe("0");
    expect(() => costMicro(Infinity)).toThrow();
    expect(() => costMicro(1e20)).toThrow();
  });
  it("replaces revisions including decreases; does not accumulate snapshot totals", () => {
    const { store: s } = store();
    const first = parse();
    expect(s.replace(first)).toBe("updated");
    expect(s.replace(first)).toBe("unchanged");
    const input = payload(); input[0]!.updatedAt = "2026-09-23T09:30:00Z";
    input[0]!.daily[0]!.inputTokens = 80; input[0]!.daily[0]!.totalTokens = 90;
    expect(s.replace(parse(input))).toBe("updated");
    expect(s.get("codex")!.days[0]!.total_tokens).toBe(90);
    expect(s.replace(first)).toBe("older");
    expect(s.get("codex")!.days[0]!.total_tokens).toBe(90);
  });
  it("rejects conflicting same-time snapshots atomically", () => {
    const { store: s } = store(); s.replace(parse());
    const changed = payload(); changed[0]!.daily[0]!.totalCost = 0.1;
    expect(() => s.replace(parse(changed))).toThrow("snapshot_conflict");
    expect(s.get("codex")!.days[0]!.reference_cost_microusd).toBe("123");
  });
  it("isolates dataset identities and survives store reinitialization", () => {
    const { db, store: s } = store(); s.replace(parse());
    expect(new ConsumptionStore(db, "dataset-1").get("codex")).toEqual(parse());
    expect(new ConsumptionStore(db, "dataset-2").get("codex")).toBeNull();
  });
  it("marks stale snapshots and uses current requested days without filling missing days", () => {
    const { store: s } = store(); s.replace(parse());
    const result = s.query("codex", { days: 7 }, now + 10 * 86_400_000, 900000)!;
    expect(result.stale).toBe(true);
    expect(result.requested_range_covered).toBe(false);
    expect(result.days).toEqual([]);
    expect(result.summary.total_tokens).toBeNull();
  });
  it.each(["days=1", "days=7&days=30", "from=2026-02-30&to=2026-03-01", "from=2026-01-01&to=2026-09-23", "path=secret"])("bounds query %s", (query) => {
    expect(() => consumptionRange(new URLSearchParams(query))).toThrow();
  });
  it("accepts half-open day ranges and defaults to 30 days", () => {
    expect(consumptionRange(new URLSearchParams())).toEqual({ days: 30 });
    expect(consumptionRange(new URLSearchParams("from=2026-09-22&to=2026-09-23")))
      .toEqual({ from: "2026-09-22", to: "2026-09-23", days: 30 });
  });
  it("is disabled by default and requires a pinned executable when enabled", () => {
    expect(parseConsumptionConfig({})).toBeUndefined();
    expect(() => parseConsumptionConfig({ OCTO_CONSUMPTION_ENABLED: "true" })).toThrow();
    expect(parseConsumptionConfig({ OCTO_CONSUMPTION_ENABLED: "true", OCTO_CONSUMPTION_EXECUTABLE: "/bin/reader",
      OCTO_CONSUMPTION_SHA256: "a".repeat(64) })!.providers).toEqual(["codex", "claude"]);
  });
});
