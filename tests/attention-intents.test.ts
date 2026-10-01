import { mkdtempSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Store } from "../src/store.js";
import { EventJournal, type EventJournalHooks } from "../src/events.js";
import { ActivityService } from "../src/activity-service.js";
import { AttentionIntents } from "../src/attention-intents.js";
import { SourceObservations, type ObservationInput } from "../src/source-observations.js";
import { QueryAuthorization } from "../src/authorization.js";
import { RoutingService } from "../src/routing.js";
import { ProviderRegistry } from "../src/providers.js";

const cleanup: Array<() => void> = [];
afterEach(() => { vi.restoreAllMocks(); for (const fn of cleanup.splice(0).reverse()) fn(); });
function setup(hooks: EventJournalHooks = {}) {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-intent-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "store.sqlite");
  let store = new Store(path); cleanup.push(() => store.close());
  const providers = ProviderRegistry.fromFile("devices.yaml");
  const log = join(dir, "events.jsonl");
  function services() {
    const journal = new EventJournal(store, log, undefined, hooks);
    const activities = new ActivityService(store, journal, providers);
    const source = new SourceObservations(store, new QueryAuthorization(store, new RoutingService(store, journal, providers)));
    const deliver = vi.fn(async () => { expect(store.database.inTransaction).toBe(false); });
    const intents = new AttentionIntents(store, activities, journal, deliver);
    return { journal, activities, source, deliver, intents };
  }
  return { get store() { return store; }, log, ...services(), restart() { store.close(); store = new Store(path); return services(); } };
}
function observation(id = "one", status: ObservationInput["status"] = "needs_attention"): ObservationInput {
  return { schema_version: "1.2.0", source_id: "codex", instance_id: "local", host_id: "test", native_id: "thread",
    observation_id: id, source_observed_at: new Date().toISOString(), status, capability: "observe", availability: "healthy", reason: null, title: "private task" };
}
it("rolls back observation and intent together before commit without side effects", () => {
  const f = setup();
  expect(() => f.store.runInTransaction(() => { f.source.ingest(observation(), undefined, true); throw new Error("crash"); })).toThrow("crash");
  expect(f.source.list()).toEqual([]);
  expect(f.store.database.prepare("SELECT * FROM attention_intents").all()).toEqual([]);
  expect(readFileSync(f.log, "utf8")).toBe(""); expect(f.deliver).not.toHaveBeenCalled();
});
it("recovers committed observation plus intent across an actual database reopen and repeated drains", async () => {
  const f = setup(); const input = observation(); f.source.ingest(input, undefined, true);
  const next = f.restart(); await next.intents.drain();
  next.source.ingest(input, undefined, true); await Promise.all([next.intents.drain(), next.intents.drain()]);
  expect(next.activities.list(true)).toHaveLength(1); expect(next.deliver).toHaveBeenCalledTimes(1);
});
it("rolls back activity, event and consumption together and retries the same intent", async () => {
  const f = setup(); f.source.ingest(observation(), undefined, true);
  const original = f.store.appendEvent.bind(f.store);
  vi.spyOn(f.store, "appendEvent").mockImplementationOnce(() => { throw new Error("before commit"); });
  await expect(f.intents.drain()).rejects.toThrow("before commit");
  expect(f.activities.list(true)).toHaveLength(0); expect(readFileSync(f.log, "utf8")).toBe("");
  expect(f.store.database.prepare("SELECT activity_id FROM attention_intents").get()).toEqual({ activity_id: null });
  vi.spyOn(f.store, "appendEvent").mockImplementation(original); await f.intents.drain(); expect(f.activities.list(true)).toHaveLength(1);
});
it("recovers after SQLite commit before JSONL without creating a second reminder", async () => {
  let fail = true; const f = setup({ afterSqlite() { expect(f.store.database.inTransaction).toBe(false); if (fail) throw new Error("after commit"); } });
  f.source.ingest(observation(), undefined, true); await expect(f.intents.drain()).rejects.toThrow("after commit");
  expect(f.activities.list(true)).toHaveLength(1); expect(readFileSync(f.log, "utf8")).toBe("");
  fail = false; const next = f.restart(); await next.intents.drain(); expect(next.activities.list(true)).toHaveLength(1);
  expect(readFileSync(f.log, "utf8").trim().split("\n")).toHaveLength(1);
});
it("freezes a notification with a lost receipt, including an interrupted sending attempt on restart", async () => {
  const f = setup(); f.source.ingest(observation(), undefined, true);
  f.deliver.mockRejectedValueOnce(new Error("receipt lost")); await expect(f.intents.drain()).rejects.toThrow("receipt lost");
  expect(f.store.database.prepare("SELECT delivery_state FROM attention_intents").get()).toEqual({ delivery_state: "uncertain" });
  f.store.database.prepare("UPDATE attention_intents SET delivery_state='sending'").run();
  const next = f.restart(); await next.intents.drain(); expect(next.deliver).not.toHaveBeenCalled(); expect(next.activities.list(true)).toHaveLength(1);
});
it("does not turn history imports into reminders and preserves each new attention cycle", async () => {
  const f = setup(); f.source.ingest(observation("history")); await f.intents.drain(); expect(f.activities.list(true)).toHaveLength(0);
  f.source.ingest(observation("idle", "idle"), undefined, true);
  f.source.ingest(observation("new"), undefined, true); f.source.ingest(observation("still"), undefined, true);
  await f.intents.drain(); expect(f.activities.list(true)).toHaveLength(1);
  f.source.ingest(observation("left", "running"), undefined, true); f.source.ingest(observation("again"), undefined, true);
  await f.intents.drain(); expect(f.activities.list(true)).toHaveLength(2);
});
it("rejects publication before the real outer commit", () => {
  const f = setup(); expect(() => f.store.runInTransaction(() => {
    const created = f.activities.createInTransaction({ title: "t", body: "b", sourceId: "webhook" });
    f.activities.publishCreated(created);
  })).toThrow("outer commit"); expect(f.activities.list(true)).toHaveLength(0); expect(readFileSync(f.log, "utf8")).toBe("");
});
it("adds the table to an old temporary database without rewriting existing records", async () => {
  const f = setup(); f.store.database.exec("DROP TABLE attention_intents");
  const next = f.restart(); next.source.ingest(observation(), undefined, true); await next.intents.drain();
  expect(next.activities.list(true)).toHaveLength(1);
});
it("nested activity read does not export rolled-back events", () => {
  const f = setup();
  const created = f.activities.create({ sourceId: "webhook", title: "transaction", body: "private" });
  const before = readFileSync(f.log, "utf8");
  expect(() => f.store.runInTransaction(() => {
    f.activities.markRead(created.activity.id, "web-surface");
    expect(readFileSync(f.log, "utf8")).toBe(before);
    throw Error("outer rollback");
  })).toThrow("outer rollback");
  expect(f.activities.get(created.activity.id)?.status).toBe("unread");
  expect(readFileSync(f.log, "utf8")).toBe(before);
  f.store.runInTransaction(() => {
    f.activities.markRead(created.activity.id, "web-surface");
    expect(readFileSync(f.log, "utf8")).toBe(before);
  });
  expect(f.activities.get(created.activity.id)?.status).toBe("read");
  expect(readFileSync(f.log, "utf8").trim().split("\n")).toHaveLength(2);
});
it("delivery state and event roll back together before any external publication", () => {
  const f = setup(); const created = f.activities.create({ sourceId: "webhook", title: "delivery", body: "private" });
  const before = readFileSync(f.log, "utf8");
  vi.spyOn(f.store, "appendEvent").mockImplementationOnce(() => { throw Error("event write failed"); });
  expect(() => f.activities.recordDelivery(created.activity.id, "web-surface")).toThrow("event write failed");
  expect(f.activities.get(created.activity.id)?.deliveries).toEqual([]);
  expect(readFileSync(f.log, "utf8")).toBe(before);
});
it("journal append inside a rolled-back outer transaction publishes nothing", () => {
  const f = setup(); const before = readFileSync(f.log, "utf8"), activityId = crypto.randomUUID();
  expect(() => f.store.runInTransaction(() => {
    f.journal.append({ schemaVersion: "1.0.0", correlationId: crypto.randomUUID(), type: "activity.delivered", source: { id: "gateway", kind: "gateway" }, subject: { kind: "activity", id: activityId }, security: { sourceTrust: "owner", actionRisk: "L0", sideEffectAllowed: false }, payload: { kind: "inline", content_type: "application/json", data: { activity_id: activityId, surface_id: "web-surface", status: "delivered" } } });
    expect(readFileSync(f.log, "utf8")).toBe(before);
    throw Error("rollback journal");
  })).toThrow("rollback journal");
  expect(f.store.listEvents()).toEqual([]); expect(readFileSync(f.log, "utf8")).toBe(before);
});
