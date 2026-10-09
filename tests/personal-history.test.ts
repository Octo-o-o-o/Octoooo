import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalImport } from "../apps/gateway/src/adapters/sqlite/personal-import.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { quarantinePersonalWork } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";

const password = "personal-history-test-only-recovery-phrase", baseline = 1_900_000_000_000;
const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const f of live.splice(0)) { f.vault.dispose(); f.db.close(); } });
async function fixture() {
  const db = new Database(":memory:"); let time = baseline;
  const resource = { db, vault: new PersonalVault(db, () => time) }; live.push(resource);
  await resource.vault.initialize(password);
  return { ...resource, resource, now: () => time, advance: (ms = 2000) => { time += ms; } };
}
const input = (event = "root", patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput => ({ spaceId: "unified", kind: "fact",
  semanticKey: event, text: `private-history-${event}`, purposes: ["reply"], validUntil: null, caseId: null,
  source: { namespace: "history-test", eventId: event, revision: 1, actor: "owner", derivedFrom: [] }, ...patch });
const versions = (db: Database.Database) => db.prepare("SELECT * FROM personal_record_versions ORDER BY record_id,revision").all();
function removeHistoryGuards(db: Database.Database) {
  for (const name of ["personal_history_immutable", "personal_history_no_delete", "personal_history_project_insert", "personal_history_project_update", "personal_history_project_erase", "personal_history_project_remove"]) db.exec(`DROP TRIGGER IF EXISTS ${name}`);
  // Fault injection reconstructs a pre-guard/corrupt database after disposal.
  // Remove the newer writer guards too, so startup checks see the intended corruption.
  for (const table of ["personal_objects", "personal_record_versions"]) for (const operation of ["insert", "update", "delete"])
    db.exec(`DROP TRIGGER IF EXISTS ${table}_rotation_guard_${operation}`);
}

describe("immutable personal record history", () => {
  it("UPGRADE.T02.513 actual disk reopen keeps encrypted versions and erased tombstones", async () => {
    const directory = mkdtempSync(join(tmpdir(), "anyvia-history-disk-")), path = join(directory, "node.sqlite");
    let db = new Database(path), vault = new PersonalVault(db, () => baseline);
    try {
      await vault.initialize(password); const r = vault.saveRecord(input("disk-secret"));
      vault.confirmRecord("unified", r.id, 1); const cursor = vault.recordHistory("unified", r.id, 1).nextCursor!;
      vault.dispose(); db.close(); expect(readFileSync(path).toString("utf8")).not.toContain(r.text);
      db = new Database(path); vault = new PersonalVault(db, () => baseline);
      expect(() => vault.recordHistory("unified", r.id)).toThrow("解锁"); await vault.unlock(password);
      expect(vault.recordVersion("unified", r.id, 1).record).toEqual(r);
      expect(() => vault.recordHistory("unified", r.id, 1, cursor)).toThrow("失效");
      vault.deleteRecord("unified", r.id, 2); vault.dispose(); db.close();
      db = new Database(path); vault = new PersonalVault(db, () => baseline); await vault.unlock(password);
      expect(() => vault.recordVersion("unified", r.id, 1)).toThrow("资料不存在");
      expect(db.prepare("SELECT count(*) AS n FROM personal_record_versions WHERE envelope!=''").get()).toEqual({ n: 0 });
    } finally {
      vault.dispose(); db.close();
      for (const file of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(file)) unlinkSync(file);
      rmdirSync(directory);
    }
  });
  it("UPGRADE.T02.501 appends exact encrypted revisions and deduplicates retries with CAS", async () => {
    const { vault, db } = await fixture(); const original = input(); const first = vault.saveRecord(original);
    expect(vault.saveRecord(original)).toEqual(first); expect(versions(db)).toHaveLength(1);
    const second = vault.saveRecord({ ...original, text: "private-history-edited" }, { id: first.id, revision: 1 });
    expect(() => vault.saveRecord(original, { id: first.id, revision: 1 })).toThrow("变化");
    vault.confirmRecord("unified", first.id, second.revision);
    expect(vault.recordHistory("unified", first.id).entries.map(e => e.revision)).toEqual([3, 2, 1]);
    expect(vault.recordVersion("unified", first.id, 1)).toMatchObject({ historical: true, record: first, evidenceKind: "observed_write" });
    expect(vault.recordVersion("unified", first.id, 2).record.text).toBe("private-history-edited");
    expect(JSON.stringify(versions(db))).not.toContain("private-history");
    expect(() => db.prepare("UPDATE personal_record_versions SET envelope='changed' WHERE record_id=?").run(first.id)).toThrow("immutable");
    expect(() => db.prepare("DELETE FROM personal_record_versions WHERE record_id=?").run(first.id)).toThrow("immutable");
  });

  it.each(["personal_record_versions", "personal_objects", "personal_sources", "personal_restrictions", "personal_audit"])(
    "UPGRADE.T02.502 failure at %s rolls back history and projection together", async table => {
      const { vault, db, advance } = await fixture(); const first = vault.saveRecord(input());
      const before = versions(db), status = vault.status(); advance();
      db.exec(`CREATE TRIGGER fail_history_write BEFORE INSERT ON ${table} ${table === "personal_audit" ? "WHEN NEW.operation='record.saved'" : ""} BEGIN SELECT RAISE(ABORT,'history write failure'); END;`);
      expect(() => vault.saveRecord(input("new-source", { text: "do not retain" }), { id: first.id, revision: 1 })).toThrow("history write failure");
      expect(versions(db)).toEqual(before); expect(vault.records("unified")[0]).toEqual(first); expect(vault.status()).toEqual(status);
      expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual({ high_water: baseline + 2000 });
    });

  it("UPGRADE.T02.503 preview rolls back all history and import commit leaves only real candidate versions", async () => {
    const { vault, db, now } = await fixture(); const importer = new PersonalImport(db, vault, now);
    const data = { format: "text", content: "private-history-import", spaceId: "unified", purposes: ["reply"],
      semanticKey: "import", source: { namespace: "file", eventId: "one", revision: 1 } };
    const preview = importer.prepare(data); expect(versions(db)).toEqual([]);
    const committed = importer.commit(data, preview.binding); const id = committed.entries[0]!.recordId!;
    expect(vault.recordVersion("unified", id, 1).record.state).toBe("candidate");
    expect(vault.contextPreview("unified", "reply", null)).toEqual([]);
    vault.confirmRecord("unified", id, 1);
    expect(vault.recordVersion("unified", id, 1).record.state).toBe("candidate");
    expect(vault.recordVersion("unified", id, 2).record.state).toBe("confirmed");
  });

  it("UPGRADE.T02.504 authenticated paging is bounded, stable on appended confirmations and invalidated by restriction", async () => {
    const { vault } = await fixture(); const first = vault.saveRecord(input());
    for (let revision = 1; revision < 6; revision++) vault.confirmRecord("unified", first.id, revision);
    const page = vault.recordHistory("unified", first.id, 2); expect(page.entries.map(e => e.revision)).toEqual([6, 5]);
    expect(JSON.stringify(page)).not.toContain(first.text); expect(page.nextCursor).toBeTruthy();
    vault.confirmRecord("unified", first.id, 6);
    const next = vault.recordHistory("unified", first.id, 2, page.nextCursor!);
    expect(next).toMatchObject({ highestRevision: 6, currentRevision: 7 }); expect(next.entries.map(e => e.revision)).toEqual([4, 3]);
    const last = vault.recordHistory("unified", first.id, 50, next.nextCursor!);
    expect(last.entries.map(e => e.revision)).toEqual([2, 1]); expect(last.nextCursor).toBeNull();
    expect(() => vault.recordHistory("unified", first.id, 51)).toThrow("分页");
    expect(() => vault.recordHistory("unified", first.id, 2, page.nextCursor!.slice(0, -1) + "z")).toThrow("游标");
    expect(() => vault.recordHistory("unified", first.id, 2, "x".repeat(2049))).toThrow("游标");
    vault.saveRecord(input("edited", { text: "new version" }), { id: first.id, revision: 7 });
    expect(() => vault.recordHistory("unified", first.id, 2, page.nextCursor!)).toThrow("失效");
  });

  it("UPGRADE.T02.505 rejects lock, cross-space, other record/node cursors, restart and restore generations", async () => {
    const f = await fixture(), other = await fixture(); const r = f.vault.saveRecord(input()); f.vault.confirmRecord("unified", r.id, 1);
    const cursor = f.vault.recordHistory("unified", r.id, 1).nextCursor!;
    const space = f.vault.createSpace("other"), second = f.vault.saveRecord(input("second"));
    expect(() => f.vault.recordVersion(space.id, r.id, 1)).toThrow("资料不存在");
    expect(() => f.vault.recordHistory(space.id, r.id, 1, cursor)).toThrow("资料不存在");
    expect(() => f.vault.recordHistory("unified", second.id, 1, cursor)).toThrow("失效");
    const foreign = other.vault.saveRecord(input()); expect(() => other.vault.recordHistory("unified", foreign.id, 1, cursor)).toThrow("游标");
    f.vault.lock(); expect(() => f.vault.recordVersion("unified", r.id, 1)).toThrow("解锁"); f.advance(); await f.vault.unlock(password);
    expect(() => f.vault.recordHistory("unified", r.id, 1, cursor)).toThrow("失效");
    const fresh = f.vault.recordHistory("unified", r.id, 1).nextCursor!; quarantinePersonalWork(f.db);
    expect(() => f.vault.recordHistory("unified", r.id, 1, fresh)).toThrow("失效");
    expect(f.vault.recordVersion("unified", r.id, 1).historical).toBe(true);
  });

  it("UPGRADE.T02.506 detects ciphertext exchanged between revisions or identities after file-level tampering", async () => {
    const { vault, db } = await fixture(); const a = vault.saveRecord(input("a")), b = vault.saveRecord(input("b"));
    vault.confirmRecord("unified", a.id, 1); removeHistoryGuards(db);
    const envelope = (id: string, revision: number) => (db.prepare("SELECT envelope FROM personal_record_versions WHERE record_id=? AND revision=?").get(id, revision) as { envelope: string }).envelope;
    const original = envelope(a.id, 1);
    db.prepare("UPDATE personal_record_versions SET envelope=? WHERE record_id=? AND revision=1").run(envelope(a.id, 2), a.id);
    expect(() => vault.recordVersion("unified", a.id, 1)).toThrow("校验失败");
    db.prepare("UPDATE personal_record_versions SET envelope=? WHERE record_id=? AND revision=1").run(envelope(b.id, 1), a.id);
    expect(() => vault.recordVersion("unified", a.id, 1)).toThrow("校验失败");
    db.prepare("UPDATE personal_record_versions SET envelope=?, recorded_at=recorded_at+1 WHERE record_id=? AND revision=1").run(original, a.id);
    expect(() => vault.recordVersion("unified", a.id, 1)).toThrow("身份校验失败");
  });

  it("UPGRADE.T02.507 deletion clears every descendant version atomically and keeps source suppression", async () => {
    const { vault, db } = await fixture(); const root = vault.saveRecord(input());
    const child = vault.saveRecord(input("child", { source: { ...input("child").source, derivedFrom: [root.id] } }));
    vault.saveRecord(input("child-edited"), { id: child.id, revision: 1 });
    vault.saveRecord(input("root-edited"), { id: root.id, revision: 1 });
    const before = versions(db);
    expect(() => db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1 WHERE id=?").run(root.id)).toThrow("history erasure required");
    expect(() => db.prepare("DELETE FROM personal_objects WHERE id=?").run(root.id)).toThrow("history erasure required");
    db.exec("CREATE TRIGGER fail_history_erase BEFORE UPDATE ON personal_record_versions WHEN NEW.envelope='' BEGIN SELECT RAISE(ABORT,'erase failure'); END;");
    expect(() => vault.deleteRecord("unified", root.id, 2)).toThrow("erase failure"); expect(versions(db)).toEqual(before);
    db.exec("DROP TRIGGER fail_history_erase");
    expect(vault.deleteRecord("unified", root.id, 2).deleted.sort()).toEqual([root.id, child.id].sort());
    expect(db.prepare("SELECT count(*) AS n FROM personal_record_versions WHERE envelope!='' OR erased_at IS NULL").get()).toEqual({ n: 0 });
    expect(() => vault.recordVersion("unified", child.id, 1)).toThrow("资料不存在");
    expect(() => vault.recordHistory("unified", root.id)).toThrow("资料不存在");
    expect(() => vault.saveRecord(input())).toThrow("旧来源"); expect(() => vault.saveRecord(input("root-edited"))).toThrow("旧来源");
  });

  it("UPGRADE.T02.511 refuses startup when deleted or missing projections retain historical bodies", async () => {
    const f = await fixture(); const r = f.vault.saveRecord(input()); f.vault.dispose(); removeHistoryGuards(f.db);
    f.db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1 WHERE id=?").run(r.id);
    expect(() => new PersonalVault(f.db, f.now)).toThrow("已删除资料仍有历史正文");
    f.db.prepare("DELETE FROM personal_objects WHERE id=?").run(r.id);
    expect(() => new PersonalVault(f.db, f.now)).toThrow("已删除资料仍有历史正文");
  });

  it("UPGRADE.T02.512 metadata paging uses bounded indexed scans without decrypting or writing history", async () => {
    const { vault, db } = await fixture(); const r = vault.saveRecord(input("large", { text: "x".repeat(64 * 1024) }));
    for (let n = 1; n < 75; n++) vault.confirmRecord("unified", r.id, n);
    const before = db.prepare("SELECT total_changes() AS n").get();
    const page = vault.recordHistory("unified", r.id);
    expect(page.entries).toHaveLength(20); expect(page.nextCursor).toBeTruthy();
    expect(vault.recordVersion("unified", r.id, 1).record.text).toHaveLength(64 * 1024);
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
    const plan = db.prepare("EXPLAIN QUERY PLAN SELECT revision,recorded_at,evidence_kind FROM personal_record_versions WHERE record_id=? AND space_id=? AND erased_at IS NULL AND revision<=? ORDER BY revision DESC LIMIT ?").all(r.id, "unified", 75, 21);
    expect(JSON.stringify(plan)).toContain("USING INDEX");
    removeHistoryGuards(db); db.prepare("UPDATE personal_record_versions SET envelope='corrupt ciphertext' WHERE record_id=? AND revision=74").run(r.id);
    expect(vault.recordHistory("unified", r.id).entries).toHaveLength(20);
    expect(() => vault.recordVersion("unified", r.id, 74)).toThrow("校验失败");
  });

  it("UPGRADE.T02.508 migrates only the genuine current version, never fabricates gaps or reseeds corruption", async () => {
    const f = await fixture(); const r = f.vault.saveRecord(input());
    for (let n = 1; n < 7; n++) f.vault.confirmRecord("unified", r.id, n);
    const erased = f.vault.saveRecord(input("deleted")); f.vault.deleteRecord("unified", erased.id, 1);
    f.vault.dispose(); removeHistoryGuards(f.db); f.db.exec("DROP TABLE personal_record_versions; DROP TABLE personal_history_migrations");
    const migrated = new PersonalVault(f.db, f.now); f.resource.vault = migrated; await migrated.unlock(password);
    expect(migrated.recordHistory("unified", r.id)).toMatchObject({ historyStartRevision: 7, earlierVersionsUnavailable: true,
      entries: [{ revision: 7, evidenceKind: "migrated_snapshot" }] });
    expect(() => migrated.recordVersion("unified", r.id, 6)).toThrow("不存在");
    expect(versions(f.db)).toHaveLength(1);
    migrated.confirmRecord("unified", r.id, 7); migrated.dispose(); removeHistoryGuards(f.db);
    f.db.prepare("DELETE FROM personal_record_versions WHERE record_id=? AND revision=7").run(r.id);
    expect(() => new PersonalVault(f.db, f.now)).toThrow("历史不完整");
    expect(versions(f.db)).toHaveLength(1);
  });

  it("UPGRADE.T02.509 migration interruption rolls back seed and marker and then resumes", async () => {
    const f = await fixture(); f.vault.saveRecord(input()); f.vault.dispose(); removeHistoryGuards(f.db);
    f.db.exec("DELETE FROM personal_record_versions; DELETE FROM personal_history_migrations; CREATE TRIGGER fail_seed BEFORE INSERT ON personal_record_versions BEGIN SELECT RAISE(ABORT,'seed failure'); END;");
    expect(() => new PersonalVault(f.db, f.now)).toThrow("seed failure");
    expect(versions(f.db)).toEqual([]); expect(f.db.prepare("SELECT * FROM personal_history_migrations").all()).toEqual([]);
    f.db.exec("DROP TRIGGER fail_seed"); const migrated = new PersonalVault(f.db, f.now); f.resource.vault = migrated;
    await migrated.unlock(password); expect(versions(f.db)).toHaveLength(1);
    expect(migrated.recordVersion("unified", migrated.records("unified")[0]!.id, 1).evidenceKind).toBe("migrated_snapshot");
  });

  it("UPGRADE.T02.510 old confirmed history never re-enters context or grants current authority", async () => {
    const f = await fixture(); const r = f.vault.saveRecord(input());
    f.vault.saveRecord(input("inferred", { source: { ...input("inferred").source, actor: "model" } }), { id: r.id, revision: 1 });
    expect(f.vault.recordVersion("unified", r.id, 1).record.state).toBe("confirmed");
    expect(f.vault.contextPreview("unified", "reply", null)).toEqual([]);
    const service = new PersonalDispatch(f.db, f.vault, f.now);
    expect(() => service.createGrant({ hostId: "h", connectionId: "c", sessionId: "s", nativeRequestId: null, spaceId: "unified",
      purpose: "reply", recordIds: [r.id], parameterDigest: dispatchEffectDigest({}), expiresAt: baseline + 10000, maxCalls: 1, maxCostMicros: 0, costUnit: "unit" })).toThrow();
  });
});
