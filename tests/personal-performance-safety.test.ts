import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import type { PersonalRecord, PersonalRecordInput } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { selectPersonalContext } from "../apps/gateway/src/modules/personal/domain/policy.js";

const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const item of live.splice(0)) { item.vault.dispose(); item.db.close(); } });
const input = (id: string, patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput => ({ spaceId: "unified", semanticKey: id, text: `safety-${id}`, kind: "fact", purposes: ["reply"], validUntil: null, caseId: null,
  source: { namespace: "perf-safety", eventId: id, revision: 1, actor: "owner", derivedFrom: [] }, ...patch });
async function fixture() {
  const statements: string[] = [], db = new Database(":memory:", { verbose: sql => statements.push(String(sql)) }); let now = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => now); live.push({ db, vault }); await vault.initialize("performance-safety-recovery-phrase");
  return { db, vault, statements, time: () => now, advance: (ms: number) => { now += ms; } };
}
it("UPGRADE.T02.711 bounded lookup excludes missing, foreign, deleted and expired records using one clock", async () => {
  const f = await fixture(), space = f.vault.createSpace("foreign");
  const a = f.vault.saveRecord(input("a")), b = f.vault.saveRecord(input("b", { spaceId: space.id }));
  const expiry = f.vault.saveRecord(input("expires", { validUntil: f.time() + 1000 }));
  expect(f.vault.recordsByIds("unified", [a.id, b.id, "missing", expiry.id]).map(r => r.id)).toEqual([a.id, expiry.id]);
  f.advance(2000); expect(f.vault.recordsByIds("unified", [expiry.id])).toEqual([]); f.advance(-1500);
  expect(f.vault.recordsByIds("unified", [expiry.id])).toEqual([]);
  f.vault.deleteRecord("unified", a.id, 1); expect(f.vault.recordsByIds("unified", [a.id])).toEqual([]);
  expect(() => f.vault.recordsByIds("unified", [b.id, b.id])).toThrow("集合");
  expect(() => f.vault.recordsByIds("unified", Array.from({ length: 101 }, (_, i) => String(i)))).toThrow("集合");
  f.vault.lock(); expect(() => f.vault.recordsByIds("unified", [])).toThrow("解锁");
});
it("UPGRADE.T05.216 grant and final admission read only bounded current records, never unrelated payloads", async () => {
  const f = await fixture(); const selected = f.vault.saveRecord(input("selected"));
  for (let i = 0; i < 40; i++) f.vault.saveRecord(input(`irrelevant-${i}`));
  const unrelated = f.vault.records("unified").find(r => r.id !== selected.id)!;
  // An unrelated corrupt body proves the authority path does not deserialize the whole scope.
  f.db.exec("DROP TRIGGER personal_history_project_update"); f.db.prepare("UPDATE personal_objects SET envelope='broken' WHERE id=?").run(unrelated.id);
  const service = new PersonalDispatch(f.db, f.vault, f.time), payload = { text: "bound outbound content" };
  const host = { hostId: "host", connectionId: "connection" }, grantInput = { ...host, sessionId: "session", nativeRequestId: null, spaceId: "unified", purpose: "reply", recordIds: [selected.id], parameterDigest: dispatchEffectDigest(payload), expiresAt: f.time() + 10000, maxCalls: 1, maxCostMicros: 1, costUnit: "test" };
  f.statements.length = 0; const grant = service.createGrant(grantInput);
  service.enqueue({ id: "bounded", grantId: grant.id, grantRevision: 1, ...host, sessionId: "session", nativeRequestId: null, recordRevisions: { [selected.id]: 1 }, expiresAt: f.time() + 9000, maxCostMicros: 1, payload });
  expect(service.admit("bounded", host).permit).not.toBeNull();
  expect(f.statements.some(sql => /SELECT \* FROM personal_objects WHERE kind='record' AND space_id=/.test(sql))).toBe(false);
  expect(() => service.createGrant({ ...grantInput, recordIds: [unrelated.id] })).toThrow();
  expect(service.inspectBudget(grant.id).callsReserved).toBe(1);
});
it("UPGRADE.T02.712 large context groups preserve precedence and stable group/tie order without quadratic copies", () => {
  const make = (id: string, patch: Partial<PersonalRecord> = {}): PersonalRecord => ({ ...input(id), id, revision: 1, state: "confirmed", createdAt: 1, updatedAt: 1, semanticKey: "same", ...patch });
  const many = Array.from({ length: 150000 }, (_, i) => make(String(i), { kind: "observation" }));
  const winner = make("winner"), tie = make("tie"), other = make("other", { semanticKey: "other" });
  const records = [many[0]!, other, ...many.slice(1), winner, tie];
  expect(selectPersonalContext(records, "reply", null, 100).map(r => r.id)).toEqual(["winner", "tie", "other"]);
  expect(selectPersonalContext([winner, make("case", { kind: "case_requirement", caseId: "case" }), make("expired", { validUntil: 50 })], "reply", "case", 100).map(r => r.id)).toEqual(["case"]);
});
it("UPGRADE.T02.713 reverse adjacency deletion closes diamond lineage atomically and preserves other scopes", async () => {
  const f = await fixture(), root = f.vault.saveRecord(input("root"));
  const derived = (id: string, parents: string[]) => f.vault.saveRecord({ ...input(id), source: { ...input(id).source, derivedFrom: parents } });
  const left = derived("left", [root.id]), right = derived("right", [root.id]), leaf = derived("leaf", [left.id, right.id]);
  const scope = f.vault.createSpace("other"), unrelated = f.vault.saveRecord(input("other", { spaceId: scope.id }));
  f.db.exec("CREATE TRIGGER fail_delete_audit BEFORE INSERT ON personal_audit WHEN NEW.operation='record.deleted' BEGIN SELECT RAISE(ABORT,'delete failed'); END;");
  expect(() => f.vault.deleteRecord("unified", root.id, 1)).toThrow("delete failed");
  expect(f.vault.records("unified", "", true)).toHaveLength(4);
  expect(f.db.prepare("SELECT count(*) AS n FROM personal_record_versions WHERE erased_at IS NOT NULL").get()).toEqual({ n: 0 });
  f.db.exec("DROP TRIGGER fail_delete_audit");
  expect(new Set(f.vault.deleteRecord("unified", root.id, 1).deleted)).toEqual(new Set([root.id, left.id, right.id, leaf.id]));
  expect(f.vault.recordsByIds(scope.id, [unrelated.id])).toHaveLength(1);
  expect(f.db.prepare("SELECT count(*) AS n FROM personal_record_versions WHERE envelope!=''").get()).toEqual({ n: 1 });
});
