import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { Store } from "../src/store.js";
import { QueryAuthorization } from "../src/authorization.js";
import { SourceObservations, sourceIdentityKey } from "../src/source-observations.js";
import { CodexObserver, codexThreadObservation } from "../src/adapters/codex-observer.js";
import { observeClaudeHook, observeCodexTask } from "../src/adapters/source-ingestion.js";
import { ClaudeExportAdapter, claudeHookObservation } from "../src/adapters/claude-observer.js";
import { UsageFacts, usageKey } from "../src/usage-facts.js";
import type { RoutingService } from "../src/routing.js";
const stores: Store[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); });
const identity = { source_id: "codex", instance_id: "host-install-1", host_id: "mac-1" };
const time = "2026-09-12T12:00:00.000Z";
function fixture() {
  const store = new Store(":memory:"); stores.push(store);
  const authorization = new QueryAuthorization(store, { why: () => null } as unknown as RoutingService);
  return { store, source: new SourceObservations(store, authorization) };
}
describe("read-only sources", () => {
  it("Codex uses native identity, distinguishes notLoaded from completion and strips nested content", () => {
    const result = codexThreadObservation(identity, { thread: { id: "thread-1", name: "same name",
      preview: "secret-preview", path: "/secret/path", turns: [{ text: "secret-turn" }], status: { type: "notLoaded" } } }, time);
    expect(result.status).toBe("unknown"); expect(result.reason).toBe("not_loaded");
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(sourceIdentityKey(result, result.native_id)).not.toBe(sourceIdentityKey({ ...result, host_id: "mac-2" }, result.native_id));
    const active = codexThreadObservation(identity, { thread: { id: "thread-1", status: { type: "active", activeFlags: ["waitingOnApproval"] } } }, time);
    expect(active.status).toBe("needs_attention");
  });
  it("Claude hooks never read transcript paths or echo tool/error payloads", () => {
    const value = claudeHookObservation({ ...identity, source_id: "claude-code" }, { session_id: "session-1", hook_event_name: "StopFailure",
      last_assistant_message: "secret-error", transcript_path: "/secret/file", tool_input: { token: "secret" } }, time, "event-1");
    expect(value.status).toBe("failed"); expect(JSON.stringify(value)).not.toContain("secret");
    expect(() => claudeHookObservation(identity, { session_id: "s", hook_event_name: "MadeUp" }, time, "e")).toThrow();
  });
  it("duplicates and late arrivals preserve source state, fresh reads do not renew old observations", () => {
    const { store, source } = fixture();
    const newer = codexThreadObservation(identity, { thread: { id: "t", status: { type: "idle" } } }, time);
    expect(source.ingest(newer, time).changed).toBe(true);
    expect(source.ingest(newer, "2026-09-12T12:01:00.000Z").changed).toBe(false);
    const late = codexThreadObservation(identity, { thread: { id: "t", status: { type: "active" } } }, "2026-09-12T11:59:00.000Z");
    expect(source.ingest(late, time).changed).toBe(false);
    expect(source.list(undefined, Date.parse(time))[0]?.status).toBe("idle");
    expect(source.list(undefined, Date.parse(time) - 1)[0]?.availability).toBe("stale");
    const restored = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    expect(restored.list(undefined, Date.parse(time) + 600000)[0]?.availability).toBe("stale");
    expect(restored.list("unbound", Date.parse(time))).toEqual([]);
    expect(() => source.ingest({ ...newer, status: "failed" }, time)).toThrow(/冲突/);
  });
  it("Codex requests never start/resume turns, stop closes transport and blocks late data", async () => {
    const calls: unknown[] = []; let release: ((v: unknown) => void) | undefined; let closed = false;
    const observer = new CodexObserver(identity, { request: (method, params) => { calls.push([method, params]); return new Promise((resolve) => { release = resolve; }); }, close: () => { closed = true; } });
    const pending = observer.read("t"); observer.stop(); release!({ thread: { id: "t", status: { type: "idle" } } });
    await expect(pending).rejects.toThrow(); expect(closed).toBe(true);
    expect(calls).toEqual([["thread/read", { threadId: "t", includeTurns: false }]]);
  });
  it("late, duplicate and invalid hooks cannot overwrite newer instance health, and task failure stays local", () => {
    const { source } = fixture(); const id = { ...identity, source_id: "claude-code" };
    const at = (seconds: number) => new Date(Date.parse(time) + seconds * 1000).toISOString();
    const hook = (event: string, session = "main") => ({ session_id: session, hook_event_name: event });
    expect(observeClaudeHook(source, id, hook("PreToolUse"), time, "new")).toBe(true);
    const before = source.list(undefined, Date.parse(time)); const health = source.health();
    expect(observeClaudeHook(source, id, hook("StopFailure"), at(-10), "old")).toBe(true);
    expect(observeClaudeHook(source, id, hook("StopFailure"), at(-10), "old")).toBe(true);
    expect(observeClaudeHook(source, id, hook("Unsupported"), at(-5), "invalid-old")).toBe(false);
    expect(observeClaudeHook(source, id, hook("Unsupported"), "invalid", "invalid-time")).toBe(false);
    expect(source.list(undefined, Date.parse(time))).toEqual(before); expect(source.health()).toEqual(health);
    expect(observeClaudeHook(source, id, hook("StopFailure", "second"), at(1), "other-task")).toBe(true);
    expect(source.list(undefined, Date.parse(at(1))).find((value) => value.native_id === "main")).toMatchObject({ status: "running", availability: "healthy" });
    expect(source.list(undefined, Date.parse(at(1))).find((value) => value.native_id === "second")).toMatchObject({ status: "failed", availability: "healthy", reason: "source_failure" });
    expect(observeClaudeHook(source, id, hook("Unsupported"), at(2), "invalid-new")).toBe(false);
    expect(source.health()[0]).toMatchObject({ status: "partial_failure", updated_at: at(2) });
    observeClaudeHook(source, id, hook("PreToolUse"), time, "new");
    expect(source.health()[0]?.status).toBe("partial_failure");
    expect(observeClaudeHook(source, id, hook("PreToolUse"), at(3), "recovery")).toBe(true);
    expect(source.health()[0]).toMatchObject({ status: "healthy", updated_at: at(3) });
  });
  it("health ordering survives service reconstruction and late observer completion cannot replace a newer health result", async () => {
    const { store, source } = fixture();
    source.setHealth(identity, "authentication_failed", time);
    source.setHealth(identity, "healthy", "2026-09-12T11:59:59.000Z");
    source.setHealth(identity, "healthy", time);
    const restored = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    expect(restored.health()[0]).toMatchObject({ status: "authentication_failed", updated_at: time });
    let reject: (error: Error) => void = () => { throw new Error("read not started"); };
    const observer = new CodexObserver(identity, { request: () => new Promise((_resolve, fail) => { reject = fail; }), close() {} });
    const pending = observeCodexTask(source, identity, observer, "thread");
    const newer = new Date(Date.now() + 1).toISOString(); source.setHealth(identity, "healthy", newer);
    reject(new Error("synthetic delayed transport failure")); expect(await pending).toBe(false);
    expect(source.health()[0]).toMatchObject({ status: "healthy", updated_at: newer });
  });
  it.each(["success", "failure"] as const)("a superseded Codex %s response cannot overwrite a newer same-thread fact or health", async (late) => {
    const { source } = fixture();
    const reads: Array<{ resolve: (value: unknown) => void; reject: (error: Error) => void }> = [];
    const observer = new CodexObserver(identity, { request: () => new Promise((resolve, reject) => { reads.push({ resolve, reject }); }), close() {} });
    const old = observeCodexTask(source, identity, observer, "thread");
    const newer = observeCodexTask(source, identity, observer, "thread");
    reads[1]!.resolve({ thread: { id: "thread", status: { type: "idle" } } });
    expect(await newer).toBe(true); const current = source.list(); const health = source.health();
    if (late === "success") reads[0]!.resolve({ thread: { id: "thread", status: { type: "active" } } });
    else reads[0]!.reject(new Error("synthetic old failure"));
    expect(await old).toBe(false); expect(source.list()).toEqual(current); expect(source.health()).toEqual(health);
    expect(current[0]?.status).toBe("idle"); observer.stop();
  });
  it("different Codex threads can complete independently and observation time is the request start", async () => {
    const { source } = fixture();
    const reads = new Map<string, (value: unknown) => void>();
    const observer = new CodexObserver(identity, { request: (_method, params) => new Promise((resolve) => { reads.set(params.threadId, resolve); }), close() {} });
    const before = Date.now(); const first = observeCodexTask(source, identity, observer, "one");
    const afterStart = Date.now(); const second = observeCodexTask(source, identity, observer, "two");
    reads.get("two")!({ thread: { id: "two", status: { type: "idle" } } }); expect(await second).toBe(true);
    reads.get("one")!({ thread: { id: "one", status: { type: "active" } } }); expect(await first).toBe(true);
    expect(source.list()).toHaveLength(2);
    const one = source.list().find((value) => value.native_id === "one")!;
    expect(one.status).toBe("running"); expect(Date.parse(one.source_observed_at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(one.source_observed_at)).toBeLessThanOrEqual(afterStart); observer.stop();
  });
  it("stopping an observer leaves no late observation or health mutation", async () => {
    const { source } = fixture(); let closed = false;
    const observer = new CodexObserver(identity, { request: () => new Promise(() => {}), close: () => { closed = true; } });
    const pending = observeCodexTask(source, identity, observer, "thread"); observer.stop();
    expect(await pending).toBe(false); expect(closed).toBe(true);
    expect(source.health()).toEqual([]); expect(source.list()).toEqual([]);
  });
  it("usage deduplicates by account/window/metric, preserves provenance and marks conflicts", () => {
    const { store } = fixture(); const facts = new UsageFacts(store);
    const row = { provider: "codex", account: "account-1", window: "weekly", metric: "used_percent" as const,
      observer: "codexbar-cli", observed_at: time, received_at: time, value: 35, resets_at: null, window_minutes: 10080, currency: null };
    facts.ingest(row);
    expect(() => facts.ingest({ ...row, observed_at: "2026-09-13T12:00:00.000Z" })).toThrow(/未来/);
    expect(() => facts.ingest({ ...row, value: 36 })).toThrow(/冲突/);
    expect(facts.list(Date.parse(time) - 1)[0]?.stale).toBe(true);
    facts.ingest({ ...row, observer: "provider-api", value: 40 });
    expect(facts.list(Date.parse(time))).toMatchObject([{ value: 40, conflict: true, observers: ["codexbar-cli", "provider-api"] }]);
    facts.ingest({ ...row, observed_at: "2026-09-12T11:59:00.000Z", value: 90 });
    facts.health("codexbar-cli", "authentication_failed");
    expect(facts.list(Date.parse(time))[0]?.value).toBe(40);
    expect(facts.healthStatus()[0]?.status).toBe("authentication_failed");
    const restored = new UsageFacts(store); expect(restored.list(Date.parse(time))).toHaveLength(1);
  });
});

describe("duplicate r6 implementation migrations", () => {
  it("Claude exports preserve final per-session identity, strip text, never infer live running, and stop", () => {
    const adapter = new ClaudeExportAdapter(); const who = { ...identity, source_id: "claude-code" };
    const rows = [{type:"system",session_id:"s",cwd:"SECRET"},{type:"assistant",session_id:"s",message:"SECRET"},{type:"result",session_id:"s",is_error:false,result:"SECRET"}];
    const exportText = rows.map(row => JSON.stringify(row)).join("\n");
    const observations = adapter.read(exportText, who, time, "capture-1");
    expect(observations).toHaveLength(1); expect(observations[0]?.status).toBe("completed");
    expect(JSON.stringify(observations)).not.toContain("SECRET");
    expect(adapter.read(JSON.stringify(rows[1]),who,time,"capture-2")[0]?.status).toBe("unknown");
    expect(adapter.read(JSON.stringify({...rows[2],is_error:true}),who,time,"capture-3")[0]?.status).toBe("failed");
    const { source } = fixture(); expect(source.ingest(observations[0]!,time).changed).toBe(true);
    expect(source.ingest(adapter.read(exportText,who,time,"capture-1")[0]!,time).changed).toBe(false);
    expect(() => adapter.read("x".repeat(4*1024*1024+1),who,time,"capture")).toThrow();
    expect(() => adapter.read('{"type":"result"}',who,time,"capture")).toThrow();
    adapter.stop();expect(() => adapter.read(exportText,who,time,"capture-1")).toThrow(/停止/);
  });
  it("crossing reset marks retained usage stale and prefers a fresh post-reset observation", () => {
    const {store} = fixture();const usage = new UsageFacts(store);const observed = Date.parse(time);
    const fact = {provider:"Codex",account:"a",window:"5h",metric:"used_percent" as const,observer:"provider-api",observed_at:time,received_at:time,value:42,resets_at:new Date(observed+1000).toISOString(),window_minutes:300,currency:null};
    usage.ingest(fact); expect(usage.list(observed+999)[0]).toMatchObject({value:42,stale:false});
    expect(usage.list(observed+1000)[0]).toMatchObject({value:42,stale:true});
    const fresh = new Date(observed+2000).toISOString();usage.ingest({...fact,observer:"fixture",observed_at:fresh,received_at:fresh,value:3});
    expect(usage.list(observed+2000)[0]).toMatchObject({value:3,stale:false});
  });
});
describe("usage metric units", () => {
  const base = { provider: "codex", account: "a", window: "5h", observer: "provider-api" as const,
    observed_at: time, received_at: time, resets_at: null, window_minutes: 300 };
  it("percent, tokens and amounts stay separate facts on the same account/window", () => {
    const { store } = fixture(); const facts = new UsageFacts(store);
    facts.ingest({ ...base, metric: "used_percent", value: 42, currency: null });
    facts.ingest({ ...base, metric: "used_tokens", value: 15300, currency: null });
    facts.ingest({ ...base, metric: "spent_amount", value: 3.5, currency: "USD" });
    facts.ingest({ ...base, metric: "balance_amount", value: 12.25, currency: "USD" });
    const list = facts.list(Date.parse(time));
    expect(list).toHaveLength(4);
    expect(list.map((item) => item.metric).sort()).toEqual(["balance_amount", "spent_amount", "used_percent", "used_tokens"]);
    expect(usageKey({ ...base, metric: "used_percent", currency: null }))
      .not.toBe(usageKey({ ...base, metric: "used_tokens", currency: null }));
    expect(usageKey({ ...base, metric: "spent_amount", currency: "USD" }))
      .not.toBe(usageKey({ ...base, metric: "spent_amount", currency: "CNY" }));
  });
  it("rejects wrong unit shapes: currency rules, fractional tokens, unknown metric", () => {
    const { store } = fixture(); const facts = new UsageFacts(store);
    expect(() => facts.ingest({ ...base, metric: "spent_amount", value: 1, currency: null })).toThrow(/无效/);
    expect(() => facts.ingest({ ...base, metric: "spent_amount", value: 1, currency: "usd" })).toThrow(/无效/);
    expect(() => facts.ingest({ ...base, metric: "used_percent", value: 42, currency: "USD" })).toThrow(/无效/);
    expect(() => facts.ingest({ ...base, metric: "used_tokens", value: 42.5, currency: null })).toThrow(/无效/);
    expect(() => facts.ingest({ ...base, metric: "used_bytes", value: 1, currency: null } as never)).toThrow(/无效/);
    facts.ingest({ ...base, metric: "used_tokens", value: null, currency: null });
    expect(facts.list(Date.parse(time))[0]).toMatchObject({ value: null, metric: "used_tokens" });
  });
  it("dedup stays per metric and per currency; same-account percent never merges with tokens", () => {
    const { store } = fixture(); const facts = new UsageFacts(store);
    facts.ingest({ ...base, metric: "used_percent", value: 42, currency: null });
    facts.ingest({ ...base, metric: "used_tokens", value: 100, currency: null });
    expect(facts.list(Date.parse(time))).toHaveLength(2);
    facts.ingest({ ...base, metric: "spent_amount", value: 1, currency: "USD" });
    facts.ingest({ ...base, metric: "spent_amount", value: 2, currency: "CNY" });
    expect(facts.list(Date.parse(time))).toHaveLength(4);
    const later = "2026-09-12T12:01:00.000Z";
    facts.ingest({ ...base, metric: "used_tokens", observed_at: later, received_at: later, value: 200, currency: null });
    const listed = facts.list(Date.parse(later));
    expect(listed.find((item) => item.metric === "used_tokens")?.value).toBe(200);
    expect(listed.find((item) => item.metric === "used_percent")?.value).toBe(42);
    expect(() => facts.ingest({ ...base, metric: "used_tokens", value: 300, currency: "USD" })).toThrow(/无效/);
  });
  it("usageKey with null currency keeps the legacy 4-tuple hash", () => {
    const legacy = createHash("sha256").update(JSON.stringify(["codex", "a", "5h", "used_percent"])).digest("hex");
    expect(usageKey({ provider: "codex", account: "a", window: "5h", metric: "used_percent", currency: null })).toBe(legacy);
    expect(usageKey({ provider: "codex", account: "a", window: "5h", metric: "spent_amount", currency: "USD" })).not.toBe(legacy);
  });
  it("source observations more than five minutes in the future are rejected", () => {
    const { source } = fixture();
    const future = new Date(Date.parse(time) + 400000).toISOString();
    const observation = codexThreadObservation(identity, { thread: { id: "t-future", name: "n", status: { type: "active", activeFlags: [] } } }, future);
    expect(() => source.ingest(observation, time)).toThrow(/超前/);
    const near = new Date(Date.parse(time) + 200000).toISOString();
    expect(() => source.ingest(codexThreadObservation(identity, { thread: { id: "t-near", name: "n", status: { type: "active", activeFlags: [] } } }, near), time)).not.toThrow();
  });
});
describe("source observation freshness", () => {
  it("needs_attention stays countable for 30 minutes, other states expire after 5 minutes", () => {
    const { source } = fixture();
    const base = Date.parse(time);
    const waiting = codexThreadObservation(identity, { thread: { id: "waiting", status: { type: "active", activeFlags: ["waitingOnApproval"] } } }, time);
    const running = codexThreadObservation(identity, { thread: { id: "running", status: { type: "active", activeFlags: [] } } }, time);
    source.ingest(waiting, time); source.ingest(running, time);
    const at = (minutes: number) => new Map(source.list(undefined, base + minutes * 60_000).map((value) => [value.native_id, value]));
    expect(at(10).get("waiting")).toMatchObject({ status: "needs_attention", availability: "healthy", reason: null });
    expect(at(10).get("running")).toMatchObject({ status: "running", availability: "stale", reason: "expired" });
    expect(at(30).get("waiting")?.availability).toBe("healthy");
    expect(at(31).get("waiting")).toMatchObject({ status: "needs_attention", availability: "stale", reason: "expired" });
  });
});
describe("source health sync changes", () => {
  it("advancing the healthy watermark writes no sync change; only a projected status change does", () => {
    const { store, source } = fixture();
    store.database.exec("CREATE TABLE IF NOT EXISTS sync_changes (sequence INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, operation TEXT NOT NULL)");
    const changes = () => (store.database.prepare("SELECT count(*) AS n FROM sync_changes").get() as { n: number }).n;
    const at = (ms: number) => new Date(Date.parse(time) + ms).toISOString();
    source.ingest(codexThreadObservation(identity, { thread: { id: "a", status: { type: "idle" } } }, time), time);
    source.ingest(codexThreadObservation(identity, { thread: { id: "b", status: { type: "idle" } } }, time), time);
    source.setHealth(identity, "healthy", at(1)); source.setHealth(identity, "healthy", at(2));
    expect(changes()).toBe(0);
    expect(source.health()[0]).toMatchObject({ status: "healthy", updated_at: at(2) });
    source.setHealth(identity, "unreachable", at(3));
    expect(changes()).toBe(2);
    source.setHealth(identity, "unreachable", at(4)); source.setHealth(identity, "healthy", at(1));
    expect(changes()).toBe(2);
    source.setHealth(identity, "healthy", at(5));
    expect(changes()).toBe(4);
  });
});
