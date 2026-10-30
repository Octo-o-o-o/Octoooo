import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Store } from "../src/store.js";
import { QueryAuthorization, parseQueryGrant } from "../src/authorization.js";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { SourceObservations, sourceIdentityKey } from "../src/source-observations.js";
import { UsageFacts, usageKey } from "../src/usage-facts.js";
import { ConsistentSync } from "../src/sync.js";
import { SyncCache } from "../src/sync-cache.js";
import type { RoutingService } from "../src/routing.js";
import type { Activity } from "../src/types.js";
const stores: Store[] = []; const dirs: string[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function services(path = ":memory:") {
  const store = new Store(path); stores.push(store);
  const auth = new QueryAuthorization(store, { why: () => null } as unknown as RoutingService);
  const source = new SourceObservations(store, auth); const usage = new UsageFacts(store);
  const sync = new ConsistentSync(store, auth, source, usage);
  return { store, auth, source, usage, sync };
}
function fixture(path = ":memory:") {
  const f = services(path); const now = new Date().toISOString();
  for (const id of ["phone", "other"]) {
    f.store.createPairing({ code: id, device_id: id, label: id, requested_at: now, expires_at: new Date(Date.now() + 60000).toISOString(), approved_at: null,
      requested_protocol_version: null, requested_capabilities: null, requested_profile: null });
    f.store.approvePairing(id, "surface", "web-surface", ["activity:view"], randomUUID(), now); f.auth.rebind(id);
    f.auth.replace(id, parseQueryGrant({ source_ids: ["allowed"], activity_ids: [], source_keys: [], include_history: true }));
  }
  function activity(source = "allowed") {
    const value: Activity = { schema_version: "1.1.0", id: randomUUID(), owner: "owner", correlation_id: randomUUID(), title: "title", body: "secret",
      source: { id: source, kind: "source" }, urgency: "normal", sensitivity: "high", presentation_request: "full", actions: [], status: "unread",
      created_at: now, updated_at: now, read_at: null, dismissed_at: null, deliveries: [] };
    f.store.createActivity(value); return value;
  }
  return { ...f, activity };
}
describe("consistent sync", () => {
  it("reuses an unchanged cursor without extending expiry or copying visible state", () => {
    const f = fixture(); f.activity(); const now = Date.now();
    const first = f.sync.snapshot("phone", 50, undefined, new Date(now).toISOString());
    const initial = f.store.database.prepare("SELECT COUNT(*) AS count FROM sync_cursors").get();
    for (let i = 1; i <= 100; i++) {
      const page = f.sync.delta("phone", first.cursor!, 50, new Date(now + i * 1000).toISOString());
      expect(page.cursor).toBe(first.cursor); expect(page.changes).toEqual([]);
    }
    expect(f.store.database.prepare("SELECT COUNT(*) AS count FROM sync_cursors").get()).toEqual(initial);
    const renewed = f.sync.delta("phone", first.cursor!, 50, new Date(now + 7 * 86400000 - 60000).toISOString());
    expect(renewed.cursor).not.toBe(first.cursor);
    expect(() => f.sync.delta("phone", first.cursor!, 50, new Date(now + 7 * 86400000 + 1).toISOString())).toThrow();
  });
  it.each([false, true])("time-only source/usage changes converge through paged deltas after restart=%s", (restart) => {
    const dir = mkdtempSync(join(tmpdir(), "octoooo-sync-clock-")); dirs.push(dir);
    const path = join(dir, "state.sqlite"); let f: ReturnType<typeof services> = fixture(path);
    const now = Date.now(); const time = new Date(now).toISOString();
    const observation = codexThreadObservation({ source_id: "codex", instance_id: "fixture", host_id: "fixture-host" },
      { thread: { id: "clock-thread", status: { type: "active", activeFlags: [] } } }, time);
    f.source.ingest(observation, time);
    const usage = { provider: "codex", account: "clock-account", window: "weekly", metric: "used_percent" as const,
      observer: "provider-api", observed_at: new Date(now - 290000).toISOString(), received_at: time, value: 42, resets_at: null, window_minutes: 10080 };
    f.usage.ingest(usage); f.usage.ingest({ ...usage, observer: "codexbar-cli", observed_at: time, value: 60 });
    f.store.database.prepare("UPDATE devices SET scopes=? WHERE id='phone'").run(JSON.stringify(["activity:view", "quota:view"]));
    f.auth.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [],
      source_keys: [sourceIdentityKey(observation, observation.native_id), usageKey(usage)], include_history: true }));
    const cache = new SyncCache(); const epoch = cache.begin(); const first = f.sync.snapshot("phone", 50, undefined, time);
    expect(cache.acceptSnapshot(epoch, first)).toBe(true);
    expect(cache.list().find((item) => item.kind === "usage")?.value).toMatchObject({ value: 42, stale: false });
    const outsider = f.sync.snapshot("other", 50, undefined, time);
    if (restart) { f.store.close(); stores.splice(stores.indexOf(f.store), 1); f = services(path); }
    for (const elapsed of [20000, 301000]) {
      const at = new Date(now + elapsed).toISOString(); let more: boolean;
      do {
        const cursor = cache.cursor!; const delta = f.sync.delta("phone", cursor, 1, at);
        expect(cache.acceptDelta(epoch, cursor, delta)).toBe(true); more = delta.has_more;
      } while (more);
      expect(cache.list().find((item) => item.kind === "usage")?.value).toEqual(f.usage.forDevice("phone", f.auth, now + elapsed)[0]!.value);
      expect(cache.list().find((item) => item.kind === "source")?.value).toEqual(f.source.list("phone", now + elapsed)[0]);
      if (elapsed === 20000) expect(cache.list().find((item) => item.kind === "usage")?.value).toMatchObject({ value: 60, stale: false });
      const unchanged = f.sync.delta("phone", cache.cursor!, 50, at);
      expect(unchanged.changes).toEqual([]); expect(unchanged.through).toBe(unchanged.from);
    }
    expect(cache.list().find((item) => item.kind === "source")?.value).toMatchObject({ availability: "stale" });
    expect(cache.list().find((item) => item.kind === "usage")?.value).toMatchObject({ stale: true });
    const hidden = f.sync.delta("other", outsider.cursor!, 50, new Date(now + 301000).toISOString());
    expect(hidden.changes).toEqual([]); expect(JSON.stringify(hidden)).not.toContain("clock-account");
  });
  it.each([0, 1])("a downgrade on snapshot item %i invalidates already staged and remaining pages", (index) => {
    const f = fixture(); f.activity(); f.activity();
    f.store.database.prepare("UPDATE activities SET sensitivity='low'").run();
    const cache = new SyncCache(); const epoch = cache.begin();
    const first = f.sync.snapshot("phone", 1);
    expect(JSON.stringify(first.items)).toContain("secret");
    expect(cache.acceptSnapshot(epoch, first)).toBe(true);
    const all = f.sync.snapshot("phone");
    const changed = all.items[index]!.id;
    f.store.database.prepare("UPDATE activities SET sensitivity='high' WHERE id=?").run(changed);
    expect(() => f.sync.snapshot("phone", 1, first.next_page!)).toThrow("需要重新同步");
    expect(cache.cursor).toBeNull(); expect(cache.list()).toEqual([]);
    cache.invalidate(); const freshEpoch = cache.begin();
    expect(cache.acceptSnapshot(freshEpoch, f.sync.snapshot("phone"))).toBe(true);
    expect(JSON.stringify(cache.list().find((item) => item.id === changed))).not.toContain("secret");
  });
  it("snapshot pages stay consistent through insert/delete; delta converges and cursor commits only at completion", () => {
    const f = fixture(); const a = f.activity(); const b = f.activity(); const cache = new SyncCache(); const epoch = cache.begin();
    const first = f.sync.snapshot("phone", 1);
    expect(first.total).toBe(2); expect(first.complete).toBe(false); expect(first.cursor).toBeNull();
    expect(cache.acceptSnapshot(epoch, first)).toBe(true); expect(cache.cursor).toBeNull(); expect(cache.list()).toEqual([]);
    f.store.database.prepare("DELETE FROM activities WHERE id=?").run(a.id); const c = f.activity();
    const last = f.sync.snapshot("phone", 1, first.next_page!);
    expect(last.snapshot_id).toBe(first.snapshot_id); expect(last.watermark).toBe(first.watermark); expect(last.total).toBe(2);
    expect(new Set([...first.items, ...last.items].map((item) => item.id))).toEqual(new Set([a.id, b.id]));
    expect(cache.acceptSnapshot(epoch, last)).toBe(true); expect(cache.cursor).toBe(last.cursor);
    const delta = f.sync.delta("phone", last.cursor!);
    expect(cache.acceptDelta(epoch, last.cursor!, delta)).toBe(true);
    expect(new Set(cache.list().map((item) => item.id))).toEqual(new Set([b.id, c.id]));
    expect(JSON.stringify(cache.list())).not.toContain("secret");
  });
  it("unauthorized objects never appear as delta tombstone identifiers", () => {
    const f = fixture(); const snapshot = f.sync.snapshot("phone"); const forbidden = f.activity("forbidden");
    const delta = f.sync.delta("phone", snapshot.cursor!);
    expect(delta.changes).toEqual([]); expect(delta.through).toBeGreaterThan(snapshot.watermark);
    expect(JSON.stringify(delta)).not.toContain(forbidden.id);
  });
  it("cross-device, expiration, scope changes and cursor gaps force explicit reset", () => {
    const f = fixture(); f.activity(); f.activity(); const first = f.sync.snapshot("phone", 1);
    expect(() => f.sync.snapshot("other", 1, first.next_page!)).toThrow();
    expect(() => f.sync.snapshot("phone", 1, first.next_page!, new Date(Date.now() + 3600000).toISOString())).toThrow();
    f.auth.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [], include_history: false }));
    expect(() => f.sync.snapshot("phone", 1, first.next_page!)).toThrow();
    const empty = f.sync.snapshot("phone"); f.activity(); f.activity();
    f.store.database.prepare("DELETE FROM sync_changes WHERE sequence=?").run(empty.watermark + 1);
    expect(() => f.sync.delta("phone", empty.cursor!)).toThrow();
  });
  it("persistent snapshots/cursors resume across a real SQLite close/reopen", () => {
    const dir = mkdtempSync(join(tmpdir(), "octoooo-sync-")); dirs.push(dir); const path = join(dir, "state.sqlite");
    const f = fixture(path); f.activity(); f.activity(); const first = f.sync.snapshot("phone", 1);
    f.store.close(); stores.splice(stores.indexOf(f.store), 1);
    const restored = services(path); const last = restored.sync.snapshot("phone", 1, first.next_page!);
    expect(last.complete).toBe(true); expect(last.snapshot_id).toBe(first.snapshot_id);
    expect(restored.sync.delta("phone", last.cursor!).changes).toEqual([]);
  });
  it("client drops old responses and partial snapshots, rejects duplicate/out-of-order pages", () => {
    const f = fixture(); f.activity(); f.activity(); const cache = new SyncCache(); const old = cache.begin();
    const first = f.sync.snapshot("phone", 1); expect(cache.acceptSnapshot(old, first)).toBe(true);
    const current = cache.begin(); const late = f.sync.snapshot("phone", 1, first.next_page!);
    expect(cache.acceptSnapshot(old, late)).toBe(false); expect(cache.list()).toEqual([]);
    expect(cache.acceptSnapshot(current, late)).toBe(false); expect(cache.cursor).toBeNull();
    const epoch = cache.begin(); const all = f.sync.snapshot("phone"); expect(cache.acceptSnapshot(epoch, all)).toBe(true);
    const delta = f.sync.delta("phone", all.cursor!); cache.invalidate();
    expect(cache.acceptDelta(epoch, all.cursor!, delta)).toBe(false); expect(cache.list()).toEqual([]);
  });
});
describe("sync change-log retention", () => {
  const count = (f: ReturnType<typeof fixture>) => (f.store.database.prepare("SELECT count(*) AS n FROM sync_changes").get() as { n: number }).n;
  const reason = (fn: () => unknown): string => { try { fn(); return "none"; } catch (error) { return (error as { reason?: string }).reason ?? "other"; } };
  it("prunes only below the lowest live delta cursor or snapshot watermark, so no live cursor ever sees a gap", () => {
    const f = fixture(); const start = Date.now(); const at = (ms: number) => new Date(start + ms).toISOString();
    f.activity(); f.activity(); expect(count(f)).toBeGreaterThan(0);
    const phone = f.sync.snapshot("phone", 50, undefined, at(0));
    expect(phone.complete).toBe(true); expect(count(f)).toBe(0);
    const later = [f.activity(), f.activity()]; expect(count(f)).toBe(2);
    const partial = f.sync.snapshot("other", 1, undefined, at(1000));
    expect(partial.complete).toBe(false); expect(count(f)).toBe(2);
    const delta = f.sync.delta("phone", phone.cursor!, 50, at(2000));
    expect(delta.changes.map((change) => change.id).sort()).toEqual(later.map((activity) => activity.id).sort());
    expect(count(f)).toBe(2);
    let rest = partial;
    while (!rest.complete) rest = f.sync.snapshot("other", 1, rest.next_page!, at(3000));
    expect(rest.watermark).toBe(partial.watermark); expect(rest.total).toBe(4);
    // "other" snapshotted after the later activities, so its delta is empty; "phone" still replays them from its old cursor.
    expect(f.sync.delta("other", rest.cursor!, 50, at(4000)).changes).toEqual([]);
    expect(count(f)).toBe(2);
    expect(f.sync.delta("phone", phone.cursor!, 50, at(5000)).changes).toHaveLength(2);
    expect(reason(() => f.sync.delta("phone", phone.cursor!, 50, at(6000)))).toBe("none");
  });
  it("after every cursor expires the log is emptied and a stale cursor is rejected as expired, not as a gap", () => {
    const f = fixture(); const start = Date.now(); const at = (ms: number) => new Date(start + ms).toISOString();
    f.activity(); const phone = f.sync.snapshot("phone", 50, undefined, at(0)); f.activity(); f.activity();
    expect(count(f)).toBe(2);
    const week = 8 * 24 * 60 * 60 * 1000;
    const fresh = f.sync.snapshot("other", 50, undefined, at(week));
    expect(fresh.complete).toBe(true); expect(count(f)).toBe(0);
    expect(reason(() => f.sync.delta("phone", phone.cursor!, 50, at(week + 1000)))).toMatch(/^(expired|cursor_invalid)$/u);
    f.activity();
    expect(f.sync.delta("other", fresh.cursor!, 50, at(week + 2000)).changes).toHaveLength(1);
    expect(reason(() => f.sync.delta("other", fresh.cursor!, 50, at(week + 3000)))).toBe("none");
  });
});

describe("sync performance proofs", () => {
  it("pages an unchanged snapshot without rereading all activities, then skips repeated empty projection", () => {
    const f = fixture(); for (let i = 0; i < 120; i++) f.activity();
    let gets = 0, projections = 0;
    const get = f.store.getActivity.bind(f.store), project = f.auth.project.bind(f.auth);
    f.store.getActivity = id => { gets++; return get(id); };
    f.auth.project = (id, activity) => { projections++; return project(id, activity); };
    let page = f.sync.snapshot("phone", 10); let items = page.items.length;
    while (!page.complete) { page = f.sync.snapshot("phone", 10, page.next_page!); items += page.items.length; }
    expect(items).toBe(120); expect(gets).toBeLessThanOrEqual(120); expect(projections).toBe(120);
    const cursor = f.sync.delta("phone", page.cursor!).cursor;
    const before = projections;
    for (let i = 0; i < 10; i++) expect(f.sync.delta("phone", cursor).cursor).toBe(cursor);
    expect(projections).toBe(before);
    const fresh = f.activity();
    const left = f.sync.delta("phone", cursor, 1), replay = f.sync.delta("phone", cursor, 1);
    expect(left.changes).toEqual(replay.changes); expect(left.changes.some(c => c.id === fresh.id)).toBe(true);
  });
  it("freezes the original cap and rejects raw legacy-grant removal, not just changed activity fields", () => {
    const f = fixture(); const a = f.activity(), b = f.activity();
    f.store.database.exec("UPDATE devices SET auth_class='strong',occasion='work',presentation_cap='full'; UPDATE query_authorizations SET mode='legacy' WHERE device_id='phone'");
    const row = f.store.database.prepare("SELECT binding_id FROM query_authorizations WHERE device_id='phone'").get() as { binding_id: string };
    for (const activity of [a,b]) f.store.database.prepare("INSERT INTO legacy_object_grants VALUES (?,?,'full')").run(row.binding_id,activity.id);
    const first = f.sync.snapshot("phone", 1); expect(JSON.stringify(first.items)).toContain("secret");
    const hidden = first.items[0]!.id === a.id ? b.id : a.id;
    f.store.database.prepare("DELETE FROM legacy_object_grants WHERE activity_id=?").run(hidden);
    expect(() => f.sync.snapshot("phone", 1, first.next_page!)).toThrow("需要重新同步");
  });
  it("invalidates raw policy and wearable changes even when old cursor membership has the same keys", () => {
    const f = fixture(); f.activity();
    const page = f.sync.snapshot("phone"); f.sync.delta("phone", page.cursor!);
    f.store.database.exec("UPDATE devices SET form_factor='wearable' WHERE id='phone'");
    expect(() => f.sync.delta("phone", page.cursor!)).toThrow("需要重新同步");
    const fresh = f.sync.snapshot("phone"); f.sync.delta("phone", fresh.cursor!);
    f.store.database.exec("UPDATE query_authorizations SET grant_json='{}' WHERE device_id='phone'");
    expect(() => f.sync.delta("phone", fresh.cursor!)).toThrow("需要重新同步");
  });
  it("resets pre-upgrade cursors without proof and prunes derived snapshot and cursor rows", () => {
    const f = fixture(); f.activity(); const now = Date.now(), page = f.sync.snapshot("phone", 50, undefined, new Date(now).toISOString());
    f.store.database.prepare("DELETE FROM sync_cursor_authorities WHERE token=?").run(page.cursor);
    expect(() => f.sync.delta("phone", page.cursor!)).toThrow("需要重新同步");
    f.sync.snapshot("phone", 50, undefined, new Date(now + 8 * 86400000).toISOString());
    expect(f.store.database.prepare("SELECT COUNT(*) AS n FROM sync_snapshot_items WHERE snapshot_id=?").get(page.snapshot_id)).toEqual({ n: 0 });
    expect(f.store.database.prepare("SELECT COUNT(*) AS n FROM sync_cursor_proofs WHERE token=?").get(page.cursor)).toEqual({ n: 0 });
  });
});

it("raw source/usage authorization revocation invalidates snapshot pages and receipts", () => {
  const f = fixture(), time = new Date().toISOString();
  const observation = codexThreadObservation({ source_id: "codex", instance_id: "fixture", host_id: "host" },
    { thread: { id: "source-boundary", status: { type: "active", activeFlags: [] } } }, time);
  f.source.ingest(observation, time);
  const usage = { provider: "codex", account: "boundary", window: "weekly", metric: "used_percent" as const,
    observer: "provider-api", observed_at: time, received_at: time, value: 42, resets_at: null, window_minutes: 10080 };
  f.usage.ingest(usage);
  f.store.database.prepare("UPDATE devices SET scopes=? WHERE id='phone'").run(JSON.stringify(["activity:view", "quota:view"]));
  f.auth.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [sourceIdentityKey(observation, observation.native_id), usageKey(usage)], include_history: true }));
  const page = f.sync.snapshot("phone", 1); expect(page.total).toBe(2);
  f.store.database.prepare("UPDATE query_authorizations SET grant_json=? WHERE device_id='phone'").run(JSON.stringify({source_ids:[],activity_ids:[],source_keys:[],include_history:true}));
  expect(f.source.list("phone")).toEqual([]);
  expect(() => f.sync.snapshot("phone", 1, page.next_page!)).toThrow("需要重新同步");
  expect(() => f.sync.receivedSnapshotPage("phone", page.snapshot_id, 0, 1, page.authorization)).toThrow("需要重新同步");
});
