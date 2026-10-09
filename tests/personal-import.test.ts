import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalImport, PersonalImportError, personalImportLimits, type PersonalImportInput } from "../apps/gateway/src/adapters/sqlite/personal-import.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";

const resources: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const { db, vault } of resources.splice(0)) { vault.dispose(); db.close(); } });
const phrase = "import-fixture-not-a-real-recovery-secret";
async function fixture() {
  const db = new Database(":memory:"); let now = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => now); resources.push({ db, vault });
  await vault.initialize(phrase);
  const importer = new PersonalImport(db, vault, () => now);
  return { db, vault, importer, advance: (ms = 2000) => { now += ms; } };
}
const textInput = (eventId = "stable-file-event-1", content = "导入私密正文"): PersonalImportInput => ({
  format: "markdown", content, spaceId: "unified", purposes: ["delivery"], semanticKey: "imported.notes",
  source: { namespace: "user-selected-file", eventId, revision: 1 },
});
const record = (eventId: string, patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput => ({
  spaceId: "unified", kind: "preference", semanticKey: eventId, text: `private ${eventId}`, purposes: ["delivery", "planning"],
  source: { namespace: "original-owner-source", eventId, revision: 1, actor: "owner", derivedFrom: [] }, validUntil: null, caseId: null, ...patch,
});
const jsonInput = (value: unknown, spaceId = "unified"): PersonalImportInput => ({ format: "anyvia-json", content: JSON.stringify(value), spaceId, purposes: ["delivery"] });

describe("personal import lifecycle with real SQLite transactions", () => {
  it("UPGRADE.T02.404 preview rollback retains observed time and cannot revive imported expiry", async () => {
    const { db, vault, importer, advance } = await fixture();
    const saved = vault.saveRecord(record("clock-import", { validUntil: 1_900_000_001_000 }));
    const input = textInput("clock-preview");
    advance(); const preview = importer.prepare(input);
    expect(preview.state).toBe("preview");
    expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual({ high_water: 1_900_000_002_000 });
    expect(vault.records("unified", "", true).map(r => r.id)).toEqual([saved.id]);
    advance(-1500);
    expect(vault.contextPreview("unified", "delivery", null)).toEqual([]);
    expect(() => importer.commit(input, preview.binding)).toThrow("时钟回拨");
    expect(vault.records("unified", "", true)).toHaveLength(1);
  });
  it("UPGRADE.T02.301 previews without writes, then stores only encrypted candidates with no authority", async () => {
    const { db, vault, importer } = await fixture(); const input = textInput();
    const auditBefore = db.prepare("SELECT COUNT(*) AS n FROM personal_audit").get();
    const preview = importer.prepare(input);
    expect(preview).toMatchObject({ state: "preview", created: 1, authorityRestored: false, entries: [{ outcome: "candidate", recordId: null }] });
    expect(vault.records("unified")).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM personal_audit").get()).toEqual(auditBefore);
    expect(db.prepare("SELECT COUNT(*) AS n FROM personal_sources").get()).toEqual({ n: 0 });
    const saved = importer.commit(input, preview.binding);
    expect(saved).toMatchObject({ state: "committed", created: 1, authorityRestored: false });
    expect(vault.records("unified")[0]).toMatchObject({ state: "candidate", source: { actor: "external_agent", eventId: input.source!.eventId } });
    expect(vault.contextPreview("unified", "delivery", null)).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM personal_dispatches").get()).toEqual({ n: 0 });
    const raw = JSON.stringify(db.prepare("SELECT * FROM personal_objects").all());
    expect(raw).not.toContain(input.content); expect(raw).not.toContain(input.source!.eventId);
  });

  it("UPGRADE.T02.302 deduplicates unchanged root identity without changing its confirmation or revision", async () => {
    const { vault, importer } = await fixture(), input = textInput();
    const preview = importer.prepare(input); importer.commit(input, preview.binding);
    const saved = vault.records("unified")[0]!; vault.confirmRecord("unified", saved.id, saved.revision);
    const duplicate = importer.prepare(input);
    expect(duplicate).toMatchObject({ duplicates: 1, created: 0, entries: [{ outcome: "duplicate", recordId: saved.id }] });
    expect(importer.commit(input, duplicate.binding).duplicates).toBe(1);
    expect(vault.records("unified")).toHaveLength(1);
    expect(vault.records("unified")[0]).toMatchObject({ id: saved.id, state: "confirmed", revision: 2 });
    expect(importer.prepare({ ...input, content: "同一根来源被替换" })).toMatchObject({ state: "rejected", entries: [{ reason: "source_changed" }] });
    expect(vault.records("unified")[0]?.text).toBe(input.content);
  });

  it("UPGRADE.T02.303 deletion suppression survives revision changes, reimport and target-space changes", async () => {
    const { vault, importer } = await fixture(), input = textInput();
    importer.commit(input, importer.prepare(input).binding);
    const saved = vault.records("unified")[0]!; vault.deleteRecord("unified", saved.id, saved.revision);
    expect(importer.prepare(input).state).toBe("rejected");
    const target = vault.createSpace("other");
    expect(importer.prepare({ ...input, spaceId: target.id, source: { ...input.source!, revision: 20 } }).state).toBe("rejected");
    expect(vault.records("unified")).toEqual([]); expect(vault.records(target.id)).toEqual([]);
  });

  it("UPGRADE.T02.304 round-trips exported lineage as untrusted candidates while narrowing purposes", async () => {
    const original = await fixture(), target = await fixture();
    const root = original.vault.saveRecord(record("root"));
    original.vault.saveRecord(record("derived", { source: { namespace: "model", eventId: "derived", actor: "model", revision: 1, derivedFrom: [root.id] } }));
    const portable = original.vault.exportSpace("unified"); portable.records.reverse();
    const input = jsonInput(portable);
    const result = target.importer.commit(input, target.importer.prepare(input).binding);
    expect(result.created).toBe(2);
    const imported = target.vault.records("unified"), newRoot = imported.find(row => row.source.eventId === "root")!;
    const derived = imported.find(row => row.source.eventId === "derived")!;
    expect(imported.every(row => row.state === "candidate" && row.source.actor === "external_agent")).toBe(true);
    expect(imported.every(row => JSON.stringify(row.purposes) === '["delivery"]')).toBe(true);
    expect(derived.source.derivedFrom).toEqual([newRoot.id]);
    expect(newRoot.id).not.toBe(root.id);
    expect(target.importer.prepare(input).duplicates).toBe(2);
    target.vault.deleteRecord("unified", newRoot.id, newRoot.revision);
    expect(target.vault.records("unified")).toEqual([]);
    expect(target.importer.prepare(input).state).toBe("rejected");
  });

  it("UPGRADE.T02.305 imports conflicting content as conflicted without overwriting existing confirmed facts", async () => {
    const original = await fixture(), target = await fixture();
    original.vault.saveRecord(record("incoming", { semanticKey: "depth", text: "brief" }));
    const confirmed = target.vault.saveRecord(record("existing", { semanticKey: "depth", text: "detailed" }));
    const input = jsonInput(original.vault.exportSpace("unified"));
    const preview = target.importer.prepare(input); expect(preview.conflicts).toBe(1);
    const result = target.importer.commit(input, preview.binding); expect(result.entries[0]?.outcome).toBe("conflicted");
    expect(target.vault.records("unified").find(row => row.id === confirmed.id)?.text).toBe("detailed");
    expect(target.vault.contextPreview("unified", "delivery", null).map(row => row.text)).toEqual(["detailed"]);
  });

  it("UPGRADE.T02.306 rolls back all new records, roots and audit when a later import is suppressed", async () => {
    const original = await fixture(), target = await fixture();
    const first = original.vault.saveRecord(record("first")), second = original.vault.saveRecord(record("second"));
    const blocked = target.vault.saveRecord(record("second")); target.vault.deleteRecord("unified", blocked.id, blocked.revision);
    const exported = original.vault.exportSpace("unified"); exported.records = [first, second];
    const beforeAudit = target.db.prepare("SELECT COUNT(*) AS n FROM personal_audit").get();
    const beforeRoots = target.db.prepare("SELECT COUNT(*) AS n FROM personal_sources").get();
    expect(target.importer.prepare(jsonInput(exported))).toMatchObject({ state: "rejected", created: 0, entries: [{ recordId: null }, { outcome: "rejected", reason: "source_rejected" }] });
    expect(target.vault.records("unified")).toEqual([]);
    expect(target.db.prepare("SELECT COUNT(*) AS n FROM personal_audit").get()).toEqual(beforeAudit);
    expect(target.db.prepare("SELECT COUNT(*) AS n FROM personal_sources").get()).toEqual(beforeRoots);
  });

  it("UPGRADE.T02.307 binds commit to content, scope and current vault/authority generation", async () => {
    const { vault, importer, advance } = await fixture(), input = textInput();
    const preview = importer.prepare(input);
    expect(() => importer.commit({ ...input, content: "preview substituted" }, preview.binding)).toThrow("预览已失效");
    expect(() => importer.commit({ ...input, purposes: ["other"] }, preview.binding)).toThrow("预览已失效");
    const other = vault.createSpace("private");
    expect(() => importer.commit({ ...input, spaceId: other.id }, preview.binding)).toThrow("预览已失效");
    vault.lock(); expect(() => importer.commit(input, preview.binding)).toThrow("解锁");
    advance(); await vault.unlock(phrase);
    expect(() => importer.commit(input, preview.binding)).toThrow("预览已失效");
    expect(vault.records("unified")).toEqual([]);
  });

  it("UPGRADE.T02.308 reports expired history without extending its expiry or restoring old authority", async () => {
    const original = await fixture(), target = await fixture();
    original.vault.saveRecord(record("expired", { kind: "context", validUntil: 1_900_000_001_000 }));
    original.advance(); target.advance();
    const input = jsonInput(original.vault.exportSpace("unified"));
    const preview = target.importer.prepare(input);
    expect(preview).toMatchObject({ expiredSkipped: 1, created: 0, entries: [{ outcome: "expired_skipped" }] });
    expect(target.importer.commit(input, preview.binding).created).toBe(0);
    expect(target.vault.records("unified")).toEqual([]);
  });

  it("UPGRADE.T02.309 validates size, structure, foreign fields and explicit stable source before any write", async () => {
    const { db, importer, vault } = await fixture();
    const bad: unknown[] = [
      { ...textInput(), source: undefined }, { ...textInput(), format: "pdf" }, { ...textInput(), purposes: [] },
      { ...textInput(), content: "a".repeat(personalImportLimits.recordBytes + 1) },
      { ...textInput(), source: { namespace: "x", eventId: "x", revision: 1, actor: "owner" } },
      { ...textInput(), content: "a".repeat(personalImportLimits.contentBytes + 1) },
      jsonInput({ schemaVersion: 1, space: { id: "x", name: "x", revision: 1 }, records: [], recoveryPackage: false, grants: [{ all: true }] }),
      jsonInput({ schemaVersion: 1, space: { id: "x", name: "x", revision: 1 }, records: [], recoveryPackage: true }),
      { ...textInput(), format: "anyvia-json", content: "{ broken", source: undefined, semanticKey: undefined },
    ];
    for (const input of bad) expect(() => importer.prepare(input)).toThrow();
    expect(vault.records("unified")).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM personal_sources").get()).toEqual({ n: 0 });
  });

  it("UPGRADE.T02.310 rejects missing/cyclic provenance and fault-injected storage atomically", async () => {
    const original = await fixture(), target = await fixture();
    original.vault.saveRecord(record("one")); original.vault.saveRecord(record("two"));
    const exported = original.vault.exportSpace("unified");
    const one = exported.records[0]!, two = exported.records[1]!;
    one.source.derivedFrom = [two.id]; two.source.derivedFrom = [one.id];
    expect(target.importer.prepare(jsonInput(exported)).state).toBe("rejected");
    one.source.derivedFrom = ["missing-root"]; two.source.derivedFrom = [];
    expect(target.importer.prepare(jsonInput(exported)).state).toBe("rejected");
    one.source.derivedFrom = [];
    const input = jsonInput(exported), preview = target.importer.prepare(input);
    target.db.exec("CREATE TRIGGER fail_import BEFORE INSERT ON personal_audit WHEN NEW.operation='record.saved' AND (SELECT COUNT(*) FROM personal_sources)>1 BEGIN SELECT RAISE(ABORT,'injected audit failure'); END;");
    expect(() => target.importer.commit(input, preview.binding)).toThrow(PersonalImportError);
    expect(target.vault.records("unified")).toEqual([]);
    expect(target.db.prepare("SELECT COUNT(*) AS n FROM personal_sources").get()).toEqual({ n: 0 });
  });

  it("UPGRADE.T02.311 requires the exact database object so preview rollback cannot write another vault", async () => {
    const first = await fixture(), other = await fixture();
    expect(() => new PersonalImport(first.db, other.vault)).toThrow("exact Database instance");
  });
});
