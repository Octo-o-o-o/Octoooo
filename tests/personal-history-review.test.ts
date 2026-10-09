import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { quarantinePersonalWork } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";
import type { PersonalRecord, PersonalRecordInput } from "@anyvia/contracts/types";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";

const baseline = 1_900_000_000_000;
const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const f of live.splice(0)) { f.vault.dispose(); f.db.close(); } });
async function fixture() {
  const db = new Database(":memory:"), now = () => baseline;
  const vault = new PersonalVault(db, now); live.push({ db, vault });
  await vault.initialize("history independent review fixture password");
  return { db, vault, now };
}
function input(event: string, ancestors: string[] = []): PersonalRecordInput {
  return { spaceId: "unified", kind: "fact", semanticKey: event, text: `sensitive-${event}`, purposes: ["reply"],
    source: { namespace: "history-review", eventId: event, revision: 1, actor: "owner", derivedFrom: ancestors }, validUntil: null, caseId: null };
}
function snapshot(db: Database.Database) {
  return ["personal_objects", "personal_record_versions", "personal_sources", "personal_restrictions", "personal_audit", "personal_vault", "personal_dispatches"].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
}

it("UPGRADE.T02.551 source edits cannot detach descendants or preserve any historical body on root deletion", async () => {
  const f = await fixture(), root = f.vault.saveRecord(input("root"));
  const child = f.vault.saveRecord(input("child", [root.id]));
  const grandchild = f.vault.saveRecord(input("grandchild", [child.id]));
  f.vault.saveRecord(input("child-reworded"), { id: child.id, revision: 1 });
  f.vault.saveRecord(input("root-reworded"), { id: root.id, revision: 1 });
  f.vault.confirmRecord("unified", grandchild.id, 1);
  expect(f.vault.recordVersion("unified", child.id, 2).record.source.derivedFrom).toContain(root.id);
  expect(f.vault.deleteRecord("unified", root.id, 2).deleted.sort()).toEqual([root.id, child.id, grandchild.id].sort());
  const history = f.db.prepare("SELECT envelope,erased_at FROM personal_record_versions").all() as Array<{ envelope: string; erased_at: number | null }>;
  expect(history).toHaveLength(6); expect(history.every(row => row.envelope === "" && row.erased_at !== null)).toBe(true);
  const other = f.vault.createSpace("other");
  for (const event of ["root", "root-reworded", "child", "child-reworded", "grandchild"]) {
    expect(() => f.vault.saveRecord({ ...input(event), spaceId: other.id })).toThrow("旧来源");
  }
  expect(() => f.vault.recordVersion("unified", child.id, 1)).toThrow("资料不存在");
});

it("UPGRADE.T02.552 failure after historical erasure rolls back content, source suppression and cursor restrictions", async () => {
  const f = await fixture(), r = f.vault.saveRecord(input("rollback")); f.vault.confirmRecord("unified", r.id, 1);
  const cursor = f.vault.recordHistory("unified", r.id, 1).nextCursor!, before = snapshot(f.db);
  f.db.exec("CREATE TRIGGER review_delete_failure BEFORE INSERT ON personal_audit WHEN NEW.operation='record.deleted' BEGIN SELECT RAISE(ABORT,'delete audit failure'); END;");
  expect(() => f.vault.deleteRecord("unified", r.id, 2)).toThrow("delete audit failure");
  expect(snapshot(f.db)).toEqual(before);
  expect(f.vault.recordHistory("unified", r.id, 1, cursor).entries.map(entry => entry.revision)).toEqual([1]);
  expect(f.vault.recordVersion("unified", r.id, 1).record.text).toBe(r.text);
  f.db.exec("DROP TRIGGER review_delete_failure"); f.vault.deleteRecord("unified", r.id, 2);
  expect(() => f.vault.recordHistory("unified", r.id, 1, cursor)).toThrow("资料不存在");
});

it("UPGRADE.T02.553 history reads do not mutate business and unrelated deletion invalidates a signed page cursor", async () => {
  const f = await fixture(), r = f.vault.saveRecord(input("read")); f.vault.confirmRecord("unified", r.id, 1);
  const other = f.vault.saveRecord(input("deleted elsewhere")), before = snapshot(f.db);
  const changes = f.db.prepare("SELECT total_changes() n").get();
  const page = f.vault.recordHistory("unified", r.id, 1); f.vault.recordVersion("unified", r.id, 1);
  expect(snapshot(f.db)).toEqual(before); expect(f.db.prepare("SELECT total_changes() n").get()).toEqual(changes);
  const [encoded, signature] = page.nextCursor!.split(".");
  const tampered = JSON.parse(Buffer.from(encoded!, "base64url").toString()) as Record<string, unknown>;
  tampered.before = 100;
  expect(() => f.vault.recordHistory("unified", r.id, 1, `${Buffer.from(JSON.stringify(tampered)).toString("base64url")}.${signature}`)).toThrow("游标");
  f.vault.deleteRecord("unified", other.id, 1);
  expect(() => f.vault.recordHistory("unified", r.id, 1, page.nextCursor!)).toThrow("失效");
});

it("UPGRADE.T02.554 restored history remains owner-readable without reviving unknown dispatch or releasing budget", async () => {
  const f = await fixture(), r = f.vault.saveRecord(input("restore")), dispatch = new PersonalDispatch(f.db, f.vault, f.now);
  const host = { hostId: "host", connectionId: "connection" }, payload = { text: r.text };
  const grantInput = { ...host, sessionId: "session", nativeRequestId: null, spaceId: "unified", purpose: "reply",
    recordIds: [r.id], parameterDigest: dispatchEffectDigest(payload), expiresAt: baseline + 10000, maxCalls: 1, maxCostMicros: 10, costUnit: "unit" };
  const grant = dispatch.createGrant(grantInput);
  dispatch.enqueue({ ...host, id: "restore-intent", grantId: grant.id, grantRevision: 1, sessionId: "session", nativeRequestId: null,
    recordRevisions: { [r.id]: 1 }, expiresAt: baseline + 9000, maxCostMicros: 10, payload });
  const permit = dispatch.admit("restore-intent", host).permit!, budget = dispatch.inspectBudget(grant.id);
  quarantinePersonalWork(f.db);
  expect(f.vault.recordVersion("unified", r.id, 1).record.text).toBe(r.text);
  expect(dispatch.inspect("restore-intent").state).toBe("unknown");
  expect(dispatch.inspectBudget(grant.id)).toEqual(budget);
  expect(() => dispatch.consumePermit("restore-intent", host, permit.token)).toThrow();
  expect(() => dispatch.createGrant(grantInput)).toThrow("隔离");
  expect(dispatch.inspectBudget(grant.id)).toEqual(budget);
});

it("UPGRADE.T02.555 owner history HTTP binds record and space, rejects unsafe versions and locks both routes", async () => {
  const f = await r6Gateway(), base = "/v3/owner/personal/";
  try {
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "independent history HTTP password" })).status).toBe(200);
    const record = await (await f.request(base + "records", owner, "POST", { expected: fixtureBoundary(f),  record: input("http") })).json() as PersonalRecord;
    const version = base + "record-version?" + new URLSearchParams({ spaceId: "unified", id: record.id, revision: "1" });
    expect((await f.request(version, source)).status).toBe(401);
    const response = await f.request(version, owner); expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ historical: true, record: { text: record.text } });
    expect((await f.request(version.replace("spaceId=unified", "spaceId=missing"), owner)).status).toBe(404);
    for (const revision of ["9007199254740992", "1.0", "-1", "01"]) {
      expect((await f.request(version.replace("revision=1", `revision=${revision}`), owner)).status).toBe(400);
    }
    await f.request(base + "vault", owner, "POST", { action: "lock" });
    expect((await f.request(version, owner)).status).toBe(423);
    expect((await f.request(base + "record-history?" + new URLSearchParams({ spaceId: "unified", id: record.id }), owner)).status).toBe(423);
  } finally { await f.close(); }
});
