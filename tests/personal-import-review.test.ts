import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import type { PersonalRecordInput } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalImport, type PersonalImportInput } from "../apps/gateway/src/adapters/sqlite/personal-import.js";

const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const item of live.splice(0)) { item.vault.dispose(); item.db.close(); } });
async function fixture() {
  const db = new Database(":memory:"), now = () => 1_900_000_000_000;
  const vault = new PersonalVault(db, now); live.push({ db, vault });
  await vault.initialize("independent import review fixture password");
  return { db, vault, importer: new PersonalImport(db, vault, now) };
}
function record(event: string, patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput {
  return { spaceId: "unified", kind: "preference", semanticKey: "review.preference", text: event, purposes: ["reply"],
    source: { namespace: "review", eventId: event, revision: 1, actor: "owner", derivedFrom: [] }, validUntil: null, caseId: null, ...patch };
}
function json(value: unknown, spaceId = "unified"): PersonalImportInput {
  return { format: "anyvia-json", content: JSON.stringify(value), spaceId, purposes: ["reply"] };
}
function counts(db: Database.Database) {
  return ["personal_objects", "personal_sources", "personal_audit"].map(table => db.prepare(`SELECT COUNT(*) n FROM ${table}`).get());
}

it("UPGRADE.T02.351 forged owner/confirmed JSON remains an unconfirmed external candidate", async () => {
  const source = await fixture(), target = await fixture();
  source.vault.saveRecord(record("fabricated owner preference"));
  const input = json(source.vault.exportSpace("unified"));
  target.importer.commit(input, target.importer.prepare(input).binding);
  expect(target.vault.records("unified")[0]).toMatchObject({ state: "candidate", source: { actor: "external_agent" } });
  expect(target.vault.contextPreview("unified", "reply", null)).toEqual([]);
  expect(target.db.prepare("SELECT COUNT(*) n FROM personal_dispatches").get()).toEqual({ n: 0 });
});

it("UPGRADE.T02.352 concurrent owner facts are rechecked at commit and imported conflicts never enter context", async () => {
  const source = await fixture(), target = await fixture();
  source.vault.saveRecord(record("incoming brief"));
  const input = json(source.vault.exportSpace("unified")), preview = target.importer.prepare(input);
  expect(preview.entries[0]?.outcome).toBe("candidate");
  const owner = target.vault.saveRecord(record("new detailed preference"));
  // Binding covers input/authority, not a frozen classification of future concurrent data.
  const committed = target.importer.commit(input, preview.binding);
  expect(committed.entries[0]?.outcome).toBe("conflicted");
  expect(target.vault.records("unified")).toHaveLength(2);
  expect(target.vault.contextPreview("unified", "reply", null).map(row => row.id)).toEqual([owner.id]);
});

it("UPGRADE.T02.353 a batch cannot attach derived content to a guessed existing target ID outside its export graph", async () => {
  const source = await fixture(), target = await fixture();
  const root = target.vault.saveRecord(record("target-only root"));
  source.vault.saveRecord(record("child"));
  const exported = source.vault.exportSpace("unified");
  exported.records[0]!.source.derivedFrom = [root.id];
  const before = counts(target.db);
  const rejected = target.importer.prepare(json(exported));
  expect(rejected).toMatchObject({ state: "rejected", created: 0 });
  expect(() => target.importer.commit(json(exported), rejected.binding)).toThrow("导入未提交");
  expect(counts(target.db)).toEqual(before);
  expect(target.vault.records("unified")).toHaveLength(1);
});

it("UPGRADE.T02.354 an existing root in another space is not deduplicated or disclosed into the target space", async () => {
  const source = await fixture(), target = await fixture();
  source.vault.saveRecord(record("cross-space"));
  const input = json(source.vault.exportSpace("unified"));
  target.importer.commit(input, target.importer.prepare(input).binding);
  const other = target.vault.createSpace("unrelated");
  const before = counts(target.db);
  const scoped = { ...input, spaceId: other.id }, rejected = target.importer.prepare(scoped);
  expect(rejected).toMatchObject({ state: "rejected", created: 0 });
  expect(rejected.entries.every(row => row.recordId === null)).toBe(true);
  expect(() => target.importer.commit(scoped, rejected.binding)).toThrow("导入未提交");
  expect(target.vault.records(other.id)).toEqual([]);
  expect(counts(target.db)).toEqual(before);
});

it("UPGRADE.T02.355 changed export IDs cannot reconnect a deleted root or leave staged preview writes", async () => {
  const source = await fixture(), target = await fixture();
  const root = source.vault.saveRecord(record("deleted-root"));
  source.vault.saveRecord(record("derived", { source: { namespace: "model", eventId: "derived", revision: 1, actor: "model", derivedFrom: [root.id] } }));
  const exported = source.vault.exportSpace("unified"), initial = json(exported);
  target.importer.commit(initial, target.importer.prepare(initial).binding);
  const importedRoot = target.vault.records("unified").find(value => value.source.eventId === "deleted-root")!;
  target.vault.deleteRecord("unified", importedRoot.id, importedRoot.revision);
  exported.records.find(value => value.id === root.id)!.id = "renamed-export-root";
  for (const row of exported.records) row.source.derivedFrom = row.source.derivedFrom.map(id => id === root.id ? "renamed-export-root" : id);
  const before = counts(target.db);
  const rejected = target.importer.prepare(json(exported));
  expect(rejected).toMatchObject({ state: "rejected", created: 0 });
  expect(() => target.importer.commit(json(exported), rejected.binding)).toThrow("导入未提交");
  expect(target.vault.records("unified")).toEqual([]);
  expect(counts(target.db)).toEqual(before);
});

it("UPGRADE.T02.356 deleting an imported ancestor after preview invalidates the late commit", async () => {
  const source = await fixture(), target = await fixture();
  const root = source.vault.saveRecord(record("root"));
  const initial = json(source.vault.exportSpace("unified"));
  target.importer.commit(initial, target.importer.prepare(initial).binding);
  source.vault.saveRecord(record("late-derived", { source: { namespace: "model", eventId: "late", revision: 1, actor: "model", derivedFrom: [root.id] } }));
  const incoming = json(source.vault.exportSpace("unified")), preview = target.importer.prepare(incoming);
  expect(preview.state).toBe("preview");
  const stored = target.vault.records("unified")[0]!;
  target.vault.deleteRecord("unified", stored.id, stored.revision);
  const before = counts(target.db);
  expect(() => target.importer.commit(incoming, preview.binding)).toThrow("预览已失效");
  expect(target.vault.records("unified")).toEqual([]);
  expect(counts(target.db)).toEqual(before);
});
