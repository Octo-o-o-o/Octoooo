import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { PersonalImport } from "../apps/gateway/src/adapters/sqlite/personal-import.js";

const baseline = 1_900_000_000_000;
const password = "independent clock review fixture password";
const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const f of live.splice(0)) { f.vault.dispose(); f.db.close(); } });
async function fixture() {
  const db = new Database(":memory:"); let time = baseline, calls = 0;
  const now = () => { calls++; return time; };
  const vault = new PersonalVault(db, now); live.push({ db, vault }); await vault.initialize(password);
  return { db, vault, now, set: (value: number) => { time = value; }, calls: () => calls, reset: () => { calls = 0; } };
}
function input(event: string, validUntil: number | null = null) {
  return { spaceId: "unified", kind: "fact" as const, semanticKey: event, text: event, purposes: ["reply"],
    source: { namespace: "review", eventId: event, revision: 1, actor: "owner" as const, derivedFrom: [] }, validUntil, caseId: null };
}
function water(db: Database.Database) { return db.prepare("SELECT high_water FROM personal_vault_clock").get(); }

it("UPGRADE.T02.451 failed business audit cannot roll back time or revive an expired record", async () => {
  const f = await fixture(); f.vault.saveRecord(input("expires", baseline + 1000));
  f.db.exec("CREATE TRIGGER review_fail BEFORE INSERT ON personal_audit WHEN NEW.operation='record.saved' BEGIN SELECT RAISE(ABORT,'review rollback'); END;");
  f.set(baseline + 2000);
  expect(() => f.vault.saveRecord(input("rolled-back"))).toThrow("review rollback");
  expect(water(f.db)).toEqual({ high_water: baseline + 2000 });
  expect(f.vault.records("unified", "", true)).toHaveLength(1);
  f.set(baseline + 500);
  expect(f.vault.contextPreview("unified", "reply", null)).toEqual([]);
  expect(() => f.vault.saveRecord(input("clock rollback"))).toThrow("时钟回拨");
});

it("UPGRADE.T02.452 preview rollback persists its one observation without retaining imported content", async () => {
  const source = await fixture(), f = await fixture(); source.vault.saveRecord(input("imported"));
  const importer = new PersonalImport(f.db, f.vault, f.now);
  f.set(baseline + 2000); f.reset();
  const preview = importer.prepare({ format: "anyvia-json", content: JSON.stringify(source.vault.exportSpace("unified")), spaceId: "unified", purposes: ["reply"] });
  expect(preview.created).toBe(1); expect(f.calls()).toBe(1);
  expect(water(f.db)).toEqual({ high_water: baseline + 2000 });
  expect(f.vault.records("unified", "", true)).toEqual([]);
});

it("UPGRADE.T05.251 a failed future read still prevents new grants after wall clock rollback", async () => {
  const f = await fixture(), service = new PersonalDispatch(f.db, f.vault, f.now);
  f.set(baseline + 2000);
  expect(() => f.vault.records("unified", "x".repeat(201))).toThrow("搜索词过长");
  f.set(baseline + 500);
  expect(() => service.createGrant({ hostId: "host", connectionId: "connection", sessionId: "session", nativeRequestId: null,
    spaceId: "unified", purpose: "reply", recordIds: [], parameterDigest: dispatchEffectDigest({}), expiresAt: baseline + 10000,
    maxCalls: 1, maxCostMicros: 0, costUnit: "unit" })).toThrow("时钟回拨");
  expect(f.db.prepare("SELECT COUNT(*) n FROM personal_objects WHERE kind='dispatch_grant'").get()).toEqual({ n: 0 });
});

it("UPGRADE.T02.453 corrupt clock state fails closed without modifying encrypted records", async () => {
  const f = await fixture(); f.vault.saveRecord(input("retained"));
  const before = f.db.prepare("SELECT * FROM personal_objects ORDER BY id").all();
  f.db.prepare("UPDATE personal_vault_clock SET high_water=?").run("invalid-clock");
  expect(() => f.vault.records("unified")).toThrow("时钟损坏");
  expect(() => f.vault.saveRecord(input("rejected"))).toThrow("时钟损坏");
  expect(f.db.prepare("SELECT * FROM personal_objects ORDER BY id").all()).toEqual(before);
});

it("UPGRADE.T02.454 legacy migration retains a known durable dispatch expiry observation", async () => {
  const f = await fixture();
  f.vault.saveRecord(input("legacy expiry", baseline + 1000));
  const service = new PersonalDispatch(f.db, f.vault, f.now);
  f.set(baseline + 2000);
  expect(() => service.admit("missing-dispatch", { hostId: "host", connectionId: "connection" })).toThrow();
  expect(f.db.prepare("SELECT high_water FROM personal_dispatch_clock").get()).toEqual({ high_water: baseline + 2000 });
  f.vault.dispose();
  // Model the predecessor schema: dispatch time is durable but vault clock table did not yet exist.
  f.db.exec("DROP TABLE personal_vault_clock");
  f.set(baseline + 500);
  const migrated = new PersonalVault(f.db, f.now);
  live[live.length - 1]!.vault = migrated;
  await migrated.unlock(password);
  expect(migrated.contextPreview("unified", "reply", null)).toEqual([]);
});

it("UPGRADE.T02.455 a later dispatch sample cannot be forgotten by the vault on rollback", async () => {
  const f = await fixture(); f.vault.saveRecord(input("two clocks expiry", baseline + 1000));
  // The OS wall clock can step forward between the vault and dispatch observations.
  let laterObserved = false;
  const service = new PersonalDispatch(f.db, f.vault, () => { laterObserved = true; return baseline + 2000; });
  expect(() => service.admit("missing-dispatch", { hostId: "host", connectionId: "connection" })).toThrow();
  f.set(baseline + 500);
  // A unified implementation may legitimately eliminate the second observation altogether.
  expect(f.vault.contextPreview("unified", "reply", null)).toHaveLength(laterObserved ? 0 : 1);
});

it("UPGRADE.T05.252 rollback cancellation and revoke retain reservations even when revoke audit fails", async () => {
  const f = await fixture(), service = new PersonalDispatch(f.db, f.vault, f.now), payload = {};
  const host = { hostId: "host", connectionId: "connection" };
  const grant = service.createGrant({ ...host, sessionId: "session", nativeRequestId: null,
    spaceId: "unified", purpose: "reply", recordIds: [], parameterDigest: dispatchEffectDigest(payload), expiresAt: baseline + 10000,
    maxCalls: 1, maxCostMicros: 10, costUnit: "unit" });
  service.enqueue({ ...host, id: "active", grantId: grant.id, grantRevision: 1, sessionId: "session", nativeRequestId: null,
    recordRevisions: {}, expiresAt: baseline + 9000, maxCostMicros: 10, payload });
  const admitted = service.admit("active", host), before = service.inspectBudget(grant.id);
  expect(before.callsReserved).toBe(1);
  f.set(baseline + 2000); f.vault.records("unified"); f.set(baseline + 500);
  expect(service.cancel("active", admitted.view.revision).state).toBe("unknown");
  f.db.exec("CREATE TRIGGER review_revoke_fail BEFORE INSERT ON personal_audit WHEN NEW.operation='dispatch.grant_revoked' BEGIN SELECT RAISE(ABORT,'revoke rollback'); END;");
  const epoch = f.vault.status().authorityEpoch;
  expect(() => service.revokeGrant(grant.id, 1)).toThrow("revoke rollback");
  expect(f.vault.status().authorityEpoch).toBe(epoch);
  expect(service.inspectBudget(grant.id)).toEqual(before);
  expect(water(f.db)).toEqual({ high_water: baseline + 2000 });
  f.db.exec("DROP TRIGGER review_revoke_fail");
  expect(service.revokeGrant(grant.id, 1).active).toBe(false);
  expect(f.vault.status().authorityEpoch).toBeGreaterThan(epoch);
  expect(service.inspectBudget(grant.id)).toEqual(before);
  expect(() => service.consumePermit("active", host, admitted.permit!.token)).toThrow("时钟回拨");
});

it("UPGRADE.T02.456 dispatch and import commit each sample the wall clock once", async () => {
  const source = await fixture(), f = await fixture(); source.vault.saveRecord(input("single sample"));
  const importer = new PersonalImport(f.db, f.vault, f.now);
  const imported = { format: "anyvia-json", content: JSON.stringify(source.vault.exportSpace("unified")), spaceId: "unified", purposes: ["reply"] };
  const preview = importer.prepare(imported); f.reset();
  expect(importer.commit(imported, preview.binding).created).toBe(1); expect(f.calls()).toBe(1);
  const service = new PersonalDispatch(f.db, f.vault, f.now); f.reset();
  expect(() => service.admit("missing", { hostId: "host", connectionId: "connection" })).toThrow();
  expect(f.calls()).toBe(1);
});
