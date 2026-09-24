import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { QueryAuthorization, parseQueryGrant } from "../src/authorization.js";
import { sourceIdentityKey, sourceInstanceKey } from "../src/source-observations.js";
import { Store } from "../src/store.js";
import type { RoutingService } from "../src/routing.js";
import type { Activity, DeviceScope } from "../src/types.js";

const stores: Store[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); });
function fixture() {
  const store = new Store(":memory:"); stores.push(store);
  const routing = { why: () => null } as unknown as RoutingService;
  const authorization = new QueryAuthorization(store, routing);
  function pair(id: string, scopes: DeviceScope[] = ["activity:view", "quota:view"]) {
    const now = new Date().toISOString(); const code = randomUUID();
    store.createPairing({ code, device_id: id, label: id, requested_at: now,
      expires_at: new Date(Date.now() + 60000).toISOString(), approved_at: null,
      requested_protocol_version: null, requested_capabilities: null, requested_profile: null });
    store.approvePairing(code, "surface", "web-surface", scopes, randomUUID(), now);
    store.database.prepare("UPDATE devices SET presentation_cap='full',auth_class='strong',occasion='work' WHERE id=?").run(id);
    authorization.rebind(id);
  }
  function activity(source = "allowed", createdAt = new Date().toISOString()) {
    const value: Activity = { schema_version: "1.1.0", id: randomUUID(), owner: "owner",
      correlation_id: randomUUID(), title: "private title", body: "private body",
      source: { id: source, kind: "source" }, urgency: "normal", sensitivity: "high",
      presentation_request: "full", actions: [{ id: "action", kind: "choice", label: "private label" }],
      status: "unread", created_at: createdAt, updated_at: createdAt, read_at: null,
      dismissed_at: null, deliveries: [] };
    store.createActivity(value); return value;
  }
  function grant(id: string, sources: string[] = ["allowed"], ids: string[] = [], history = false) {
    authorization.replace(id, parseQueryGrant({ source_ids: sources, activity_ids: ids,
      source_keys: ["quota-account"], include_history: history }));
  }
  return { store, authorization, pair, activity, grant };
}

describe("r6 query authorization", () => {
  it("explicit grants allow DND/no-route queries, exclude old history and other sources", () => {
    const f = fixture(); f.pair("phone"); const old = f.activity(); f.grant("phone");
    const fresh = f.activity(); const denied = f.activity("other");
    expect(f.authorization.project("phone", fresh)?.body).toBe("private body");
    expect(f.authorization.project("phone", old)).toBeNull();
    expect(f.authorization.project("phone", denied)).toBeNull();
    f.grant("phone", ["allowed"], [], true);
    expect(f.authorization.project("phone", old)?.id).toBe(old.id);
  });
  it("backdated events and deletion cannot reuse the grant boundary", () => {
    const f = fixture(); f.pair("phone"); const removed = f.activity(); f.grant("phone");
    f.store.database.prepare("DELETE FROM activities WHERE id=?").run(removed.id);
    const fresh = f.activity("allowed", "2000-01-01T00:00:00.000Z");
    expect(f.authorization.project("phone", fresh)?.id).toBe(fresh.id);
    f.grant("phone"); expect(f.authorization.project("phone", fresh)).toBeNull();
  });
  it("re-pairing loses explicit history even for identical timestamps", () => {
    const f = fixture(); f.pair("phone"); const value = f.activity(); f.grant("phone", [], [value.id]);
    const before = f.authorization.fingerprint("phone"); f.pair("phone");
    expect(f.authorization.fingerprint("phone")).not.toBe(before);
    f.authorization.captureLegacy(); expect(f.authorization.project("phone", value)).toBeNull();
  });
  it("child intersects object grants, clears on parent scope reduction and re-pairing", () => {
    const f = fixture(); f.pair("phone"); f.pair("watch"); const value = f.activity();
    f.grant("watch", [], [value.id]); f.authorization.bindChild("watch", "phone");
    expect(f.authorization.project("watch", value)).toBeNull();
    f.grant("phone", [], [value.id]);
    const projected = f.authorization.project("watch", value);
    expect(projected?.title).toBe("有一项需要查看");
    expect(JSON.stringify(projected)).not.toContain("private");
    const fingerprint = f.authorization.fingerprint("watch");
    f.store.database.prepare("UPDATE devices SET scopes=? WHERE id='phone'").run(JSON.stringify(["activity:view"]));
    expect(f.authorization.active("watch")).toBe(false);
    f.pair("phone"); expect(f.authorization.active("watch")).toBe(false);
    expect(() => f.authorization.fingerprint("watch")).toThrow(); expect(fingerprint).toHaveLength(64);
  });
  it("source identity keys authorize every task of that instance, including later tasks; per-key checks and parents stay exact", () => {
    const f = fixture(); f.pair("phone"); f.pair("watch");
    const identity = { source_id: "claude-code", instance_id: "default", host_id: "mac" };
    const otherHost = { ...identity, host_id: "other-mac" };
    const later = sourceIdentityKey(identity, "session-created-after-grant");
    f.authorization.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [sourceInstanceKey(identity)], include_history: false }));
    expect(f.authorization.sourceObservationAllowed("phone", [later, sourceInstanceKey(identity)])).toBe(true);
    expect(f.authorization.sourceObservationAllowed("phone", [sourceIdentityKey(otherHost, "session-created-after-grant"), sourceInstanceKey(otherHost)])).toBe(false);
    expect(f.authorization.sourceAllowed("phone", later)).toBe(false);
    f.authorization.replace("watch", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [later], include_history: false }));
    f.authorization.bindChild("watch", "phone");
    expect(f.authorization.sourceObservationAllowed("watch", [later, sourceInstanceKey(identity)])).toBe(true);
    f.authorization.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [], include_history: false }));
    expect(f.authorization.sourceObservationAllowed("watch", [later, sourceInstanceKey(identity)])).toBe(false);
  });
  it("rejects child write scopes, circular parents and wildcard grants", () => {
    const f = fixture(); f.pair("parent"); f.pair("writer", ["activity:view", "activity:read"]);
    expect(() => f.authorization.bindChild("writer", "parent")).toThrow();
    f.pair("child"); f.authorization.bindChild("child", "parent");
    expect(() => f.authorization.bindChild("parent", "child")).toThrow();
    expect(() => f.grant("parent", ["*"])).toThrow();
    expect(() => parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [], include_history: true, extra: true })).toThrow();
  });
  it("one grant covers current and later sources without listing each key", () => {
    const f = fixture(); f.pair("phone");
    f.authorization.replace("phone", parseQueryGrant({ source_ids: [], activity_ids: [], source_keys: [], include_history: true, all_capabilities: true }));
    expect(f.authorization.sourceAllowed("phone", "usage-key-created-next-week")).toBe(true);
    expect(f.authorization.sourceObservationAllowed("phone", ["brand-new-task"])).toBe(true);
  });
});
