import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { migratePersonalSchema, quarantinePersonalWork } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";

async function fixture(currentWriter = false) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-obligation-review-"));
  const path = join(directory, "isolated.sqlite"), db = new Database(path);
  const vault = new PersonalVault(db, () => 1900000000000);
  await vault.initialize("public-independent-obligation-review");
  const writer = new Database(path), cases = new PersonalCases(db, vault), obligations = cases.obligations();
  // A current second writer reaches the corruption oracle; legacy-writer tests
  // retain a bare connection and must still fail closed at the database guards.
  const writerVault = currentWriter ? new PersonalVault(writer, () => 1900000000000) : null;
  if (writerVault) await writerVault.unlock("public-independent-obligation-review");
  const expected = { ...vault.status(), nodeId: vault.status().nodeId! };
  const c = cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Owner closure review", expectations: [], hardConstraints: [] }, "owner", expected);
  const o = obligations.create({ clientId: randomUUID(), caseId: c.id, caseRevision: 1, spaceId: c.spaceId, kind: "acceptance", statement: "Verify delivery", sourceText: "Explicit Owner report", responsible: { kind: "owner", label: "Owner" }, dueAt: null }, "owner", expected);
  obligations.change(c.spaceId, c.id, o.id, 1, { kind: "resolve", reason: "Owner inspected delivery" }, "owner", expected);
  const input = { caseId: c.id, spaceId: c.spaceId, revision: 1, reason: "Close review", acceptanceText: "Owner accepts", obligationSequence: obligations.sequence(), acceptedExceptions: [] };
  return { db, writer, vault, cases, obligations, expected, c, o, input,
    close() { writerVault?.dispose(); writer.close(); vault.dispose(); db.close(); rmSync(directory, { recursive: true, force: true }); } };
}

it("UPGRADE.T03.470 a second connection erasing responsibility ciphertext invalidates an already prepared closure", async () => {
  const f = await fixture(true);
  try {
    const witness = await f.obligations.prepareClosure(f.input, "owner", f.expected);
    f.writer.prepare("UPDATE personal_objects SET envelope='' WHERE id=?").run(`case-obligation:${f.o.id}`);
    expect(() => f.cases.conclude(f.input, witness.id, "owner", f.expected)).toThrow();
    expect(f.cases.get(f.c.spaceId, f.c.id).state).toBe("open");
    expect(f.db.prepare("SELECT consumed FROM personal_closure_witnesses WHERE id=?").get(witness.id)).toEqual({ consumed: 0 });
  } finally { f.close(); }
});

it("UPGRADE.T03.471 an old writer cannot premark a responsibility erased and leave its encrypted versions behind after Case deletion", async () => {
  const f = await fixture();
  try {
    // A database guard may reject this legacy write. If accepted, deletion must
    // still discover and erase its current and historical encrypted bodies.
    try { f.writer.prepare("UPDATE personal_obligations SET erased=1 WHERE id=?").run(f.o.id); } catch { /* fail-closed guard */ }
    f.cases.delete(f.c.spaceId, f.c.id, 1, "owner", f.expected);
    const remaining = f.db.prepare("SELECT id FROM personal_objects WHERE (id=? OR id LIKE ?) AND envelope!=''").all(`case-obligation:${f.o.id}`, `case-revision:obligation:${f.o.id}:%`);
    expect(remaining).toEqual([]);
  } finally { f.close(); }
});

it("UPGRADE.T03.472 a second connection removing responsibility history invalidates pagination rather than silently truncating it", async () => {
  const f = await fixture();
  try {
    const page = f.obligations.history(f.c.spaceId, f.c.id, f.o.id, 1);
    expect(page.nextCursor).not.toBeNull();
    // An immutable-history guard is also an acceptable rejection boundary.
    let rejected = false;
    try { f.writer.prepare("DELETE FROM personal_obligation_versions WHERE id=? AND revision=1").run(f.o.id); } catch { rejected = true; }
    if (!rejected) expect(() => f.obligations.history(f.c.spaceId, f.c.id, f.o.id, 1, page.nextCursor!)).toThrow();
    else expect(f.obligations.version(f.c.spaceId, f.c.id, f.o.id, 1).historical).toBe(true);
  } finally { f.close(); }
});

it("UPGRADE.T03.473 closure consumption and acceptance roll back together and the same witness can succeed exactly once", async () => {
  const f = await fixture();
  try {
    const witness = await f.obligations.prepareClosure(f.input, "owner", f.expected);
    f.db.exec("CREATE TRIGGER independent_close_failure BEFORE INSERT ON personal_audit WHEN NEW.operation='case.closed' BEGIN SELECT RAISE(ABORT,'independent rollback'); END");
    expect(() => f.cases.conclude(f.input, witness.id, "owner", f.expected)).toThrow("independent rollback");
    expect(f.db.prepare("SELECT consumed FROM personal_closure_witnesses WHERE id=?").get(witness.id)).toEqual({ consumed: 0 });
    expect(f.db.prepare("SELECT * FROM personal_case_decisions").all()).toEqual([]);
    f.db.exec("DROP TRIGGER independent_close_failure");
    expect(f.cases.conclude(f.input, witness.id, "owner", f.expected)).toMatchObject({ state: "closed", remote: { state: "unknown" } });
    expect(f.db.prepare("SELECT consumed FROM personal_closure_witnesses WHERE id=?").get(witness.id)).toEqual({ consumed: 1 });
    expect(() => f.cases.conclude(f.input, witness.id, "owner", f.expected)).toThrow();
    expect(f.db.prepare("SELECT * FROM personal_case_decisions").all()).toHaveLength(1);
  } finally { f.close(); }
});

it("UPGRADE.T03.474 a valid witness cannot cross Case identity or survive lock and restore quarantine", async () => {
  const f = await fixture();
  try {
    const other = f.cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Other review", expectations: [], hardConstraints: [] }, "owner", f.expected);
    const witness = await f.obligations.prepareClosure(f.input, "owner", f.expected);
    expect(() => f.cases.conclude({ ...f.input, caseId: other.id }, witness.id, "owner", f.expected)).toThrow();
    f.vault.lock();
    expect(() => f.cases.conclude(f.input, witness.id, "owner", f.expected)).toThrow();
    f.db.transaction(() => quarantinePersonalWork(f.db)).immediate();
    expect(f.db.prepare("SELECT consumed FROM personal_closure_witnesses WHERE id=?").get(witness.id)).toEqual({ consumed: 1 });
    expect(f.db.prepare("SELECT state FROM personal_cases WHERE id=?").get(f.c.id)).toEqual({ state: "open" });
  } finally { f.close(); }
});

it("UPGRADE.T03.475 responsibility reads preserve business metadata and history bodies", async () => {
  const f = await fixture();
  try {
    const snapshot = () => JSON.stringify({ obligations: f.db.prepare("SELECT * FROM personal_obligations").all(), versions: f.db.prepare("SELECT * FROM personal_obligation_versions").all(), sequence: f.obligations.sequence(), audit: f.db.prepare("SELECT * FROM personal_audit").all(), objects: f.db.prepare("SELECT * FROM personal_objects WHERE kind='case' ORDER BY id").all() });
    const before = snapshot();
    f.obligations.get(f.c.spaceId, f.c.id, f.o.id);
    f.obligations.list(f.c.spaceId, f.c.id);
    const page = f.obligations.history(f.c.spaceId, f.c.id, f.o.id, 1);
    f.obligations.history(f.c.spaceId, f.c.id, f.o.id, 1, page.nextCursor!);
    expect(f.obligations.version(f.c.spaceId, f.c.id, f.o.id, 1)).toMatchObject({ historical: true });
    expect(snapshot()).toBe(before);
  } finally { f.close(); }
});

it("UPGRADE.T03.476 deleting a Case also erases orphaned historical ciphertext whose legacy reference was lost", async () => {
  const f = await fixture();
  try {
    f.writer.prepare("DELETE FROM personal_obligation_versions WHERE id=? AND revision=1").run(f.o.id);
    expect(() => f.obligations.history(f.c.spaceId, f.c.id, f.o.id)).toThrow();
    f.cases.delete(f.c.spaceId, f.c.id, 1, "owner", f.expected);
    expect(f.db.prepare("SELECT id FROM personal_objects WHERE (id=? OR id LIKE ?) AND envelope!=''").all(`case-obligation:${f.o.id}`, `case-revision:obligation:${f.o.id}:%`)).toEqual([]);
  } finally { f.close(); }
});

it("UPGRADE.T03.477 migration invalidates legacy closure proofs that never observed responsibility ciphertext mutation", async () => {
  const f = await fixture(true);
  try {
    // Reconstruct the immediately preceding migration's trigger coverage only;
    // keep real tables, encryption, proof creation and the production migration.
    for (const name of ["personal_obligation_content_insert", "personal_obligation_content_update", "personal_obligation_content_delete", "personal_obligation_version_insert", "personal_obligation_version_update", "personal_obligation_version_delete"])
      f.db.exec(`DROP TRIGGER ${name}`);
    const witness = await f.obligations.prepareClosure(f.input, "owner", f.expected);
    f.writer.prepare("UPDATE personal_objects SET envelope='' WHERE id=?").run(`case-obligation:${f.o.id}`);
    expect(f.obligations.sequence()).toBe(f.input.obligationSequence);
    migratePersonalSchema(f.db);
    expect(f.obligations.sequence()).toBeGreaterThan(f.input.obligationSequence);
    expect(() => f.cases.conclude(f.input, witness.id, "owner", f.expected)).toThrow();
    expect(f.cases.get(f.c.spaceId, f.c.id).state).toBe("open");
  } finally { f.close(); }
});

it("UPGRADE.T03.478 a fresh closure scan refuses unresolved responsibilities hidden by a legacy erased flag", async () => {
  const f = await fixture(true);
  try {
    f.obligations.change(f.c.spaceId, f.c.id, f.o.id, 2, { kind: "reopen", reason: "Delivery not actually accepted" }, "owner", f.expected);
    expect(f.obligations.get(f.c.spaceId, f.c.id, f.o.id).state).toBe("waiting_acceptance");
    f.writer.prepare("UPDATE personal_obligations SET erased=1 WHERE id=?").run(f.o.id);
    const freshInput = { ...f.input, obligationSequence: f.obligations.sequence() };
    await expect(f.obligations.prepareClosure(freshInput, "owner", f.expected)).rejects.toThrow();
    expect(f.db.prepare("SELECT * FROM personal_closure_witnesses").all()).toEqual([]);
    expect(f.cases.get(f.c.spaceId, f.c.id).state).toBe("open");
  } finally { f.close(); }
});
