import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { PersonalRecordInput, PersonalRecordSearchInput } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalSearchOptions } from "../apps/gateway/src/adapters/sqlite/personal-search-index.js";
import { PersonalSearchIndex } from "../apps/gateway/src/adapters/sqlite/personal-search-index.js";

const live: Array<{ db: Database.Database; vault: PersonalVault }> = [];
afterEach(() => { for (const f of live.splice(0)) { f.vault.dispose(); f.db.close(); } });
async function fixture(options: PersonalSearchOptions = {}) {
  const db = new Database(":memory:"), vault = new PersonalVault(db, () => 1_900_000_000_000, options);
  live.push({ db, vault }); await vault.initialize("search-test-recovery-phrase"); return { db, vault };
}
const input = (id: string, spaceId = "unified", text = `中文资料 Alpha %_ ${id}`): PersonalRecordInput => ({ spaceId, text, semanticKey: id, kind: "fact", purposes: ["reply"], validUntil: null, caseId: null,
  source: { namespace: "search-test", eventId: id, revision: 1, actor: "owner", derivedFrom: [] } });
async function settle(vault: PersonalVault, request: PersonalRecordSearchInput = { spaceId: "unified" }) {
  for (let i = 0; i < 300; i++) {
    const result = vault.searchRecords(request);
    if (result.state === "ready" || result.reason === "failed" || result.reason === "budget_limited") return result;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  throw new Error("Index remained building");
}
it("UPGRADE.T02.701 literal search, keyset pages and stale cursor before rebuilding", async () => {
  const { vault } = await fixture();
  for (let i = 0; i < 25; i++) vault.saveRecord(input(String(i)));
  expect(vault.searchRecords({ spaceId: "unified" })).toMatchObject({ state: "not_ready", reason: "building" });
  const first = await settle(vault, { spaceId: "unified", limit: 10 }); expect(first.state).toBe("ready");
  if (first.state !== "ready") throw new Error("not ready");
  const second = vault.searchRecords({ spaceId: "unified", limit: 10, cursor: first.nextCursor! });
  expect(second.state).toBe("ready"); if (second.state !== "ready") throw new Error("not ready");
  expect(new Set([...first.records, ...second.records].map(r => r.id)).size).toBe(20);
  for (const query of ["中", "中文", "中文资料", "ALPHA", "%_"]) {
    const result = vault.searchRecords({ spaceId: "unified", query, limit: 50 });
    expect(result.state === "ready" && result.records.length).toBe(25);
  }
  expect(() => vault.searchRecords({ spaceId: "unified", query: "different", cursor: first.nextCursor! })).toThrow("失效");
  vault.deleteRecord("unified", first.records[0]!.id, 1);
  expect(vault.searchDiagnostics().indexBytes).toBe(0);
  expect(vault.searchDiagnostics().partitions).toEqual([]);
  expect(() => vault.searchRecords({ spaceId: "unified", cursor: first.nextCursor! })).toThrow("失效");
  expect((await settle(vault, { spaceId: "unified", limit: 50 })).state).toBe("ready");
});
it("UPGRADE.T02.702 rollback never changes sequence or pollutes a ready cache", async () => {
  const { vault, db } = await fixture(); vault.saveRecord(input("kept")); await settle(vault);
  const before = vault.searchDiagnostics(), sequence = db.prepare("SELECT * FROM personal_search_state").get();
  expect(() => vault.withObservedTime(() => db.transaction(() => {
    vault.saveRecord(input("rolled-back"));
    expect(() => vault.searchRecords({ spaceId: "unified" })).toThrow("事务"); throw new Error("rollback");
  })())).toThrow("rollback");
  expect(db.prepare("SELECT * FROM personal_search_state").get()).toEqual(sequence);
  expect(vault.searchDiagnostics()).toEqual(before);
  const result = vault.searchRecords({ spaceId: "unified" }); expect(result.state === "ready" && result.records.length).toBe(1);
});
it("UPGRADE.T02.703 twenty scopes can finish concurrently without a single-slot rebuild loop", async () => {
  const { vault } = await fixture({ budgetBytes: 4 * 1024 * 1024, batchSize: 1 });
  const scopes = Array.from({ length: 20 }, (_, i) => vault.createSpace(`scope${i}`).id);
  for (const scope of scopes) vault.saveRecord(input(scope, scope));
  const results = await Promise.all(scopes.map(spaceId => settle(vault, { spaceId })));
  expect(results.every(r => r.state === "ready" && r.records.length === 1)).toBe(true);
  expect(vault.searchDiagnostics().reservedBytes).toBeLessThanOrEqual(4 * 1024 * 1024);
  vault.lock(); expect(vault.searchDiagnostics().indexBytes).toBe(0);
  await new Promise(resolve => setTimeout(resolve, 10)); expect(vault.searchDiagnostics().partitions).toHaveLength(0);
  expect(() => vault.searchRecords({ spaceId: scopes[0]! })).toThrow("解锁");
});
it("UPGRADE.T02.704 abandoned ready scopes do not pin budget and oversize is explicit", async () => {
  const { vault } = await fixture({ budgetBytes: 128 * 1024 });
  const spaces = Array.from({ length: 5 }, (_, i) => vault.createSpace(`abandoned${i}`).id);
  for (const spaceId of spaces) { vault.saveRecord(input(spaceId, spaceId)); }
  for (const spaceId of spaces) vault.searchRecords({ spaceId });
  await new Promise(resolve => setTimeout(resolve, 100));
  const last = await settle(vault, { spaceId: spaces[4]! }); expect(last.state).toBe("ready");
  vault.saveRecord(input("large", "unified", "界".repeat(4000)));
  const limited = await settle(vault); expect(limited).toMatchObject({ state: "not_ready", reason: "budget_limited" });
  expect("records" in limited).toBe(false);
  const record = vault.records("unified", "", true)[0]!; vault.deleteRecord("unified", record.id, record.revision);
  vault.rebuildRecordSearch("unified"); const empty = await settle(vault);
  expect(empty.state === "ready" && empty.records.length).toBe(0);
});
it("UPGRADE.T02.705 corrupted encrypted input fails rather than reporting an empty ready result", async () => {
  const { vault, db } = await fixture(); const record = vault.saveRecord(input("damage"));
  db.exec("DROP TRIGGER personal_history_project_update");
  db.prepare("UPDATE personal_objects SET envelope='broken' WHERE id=?").run(record.id);
  expect(await settle(vault)).toMatchObject({ state: "not_ready", reason: "failed" });
  expect(() => vault.searchRecords({ spaceId: "unified", limit: 51 })).toThrow("参数");
});
it("UPGRADE.T02.706 disk connection commits invalidate cache and plaintext index is never persisted", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-search-")), path = join(directory, "vault.sqlite");
  const db = new Database(path), vault = new PersonalVault(db, () => 1_900_000_000_000);
  let other: Database.Database | null = null, writer: PersonalVault | null = null;
  try {
    await vault.initialize("search-test-recovery-phrase"); vault.saveRecord(input("disk", "unified", "UNIQUE_PLAINTEXT_SEARCH_SENTINEL"));
    expect((await settle(vault)).state).toBe("ready");
    other = new Database(path); writer = new PersonalVault(other, () => 1_900_000_000_000); await writer.unlock("search-test-recovery-phrase");
    writer.saveRecord(input("external"));
    expect(vault.searchRecords({ spaceId: "unified" })).toMatchObject({ state: "not_ready", reason: "stale" });
    const result = await settle(vault); expect(result.state === "ready" && result.records.length).toBe(2);
    const external = writer.records("unified").find(r => r.semanticKey === "external")!;
    writer.deleteRecord("unified", external.id, external.revision);
    expect(vault.searchDiagnostics().indexBytes).toBeGreaterThan(0);
    vault.status(); // No search call: owner polling alone clears an external deletion's stale plaintext.
    expect(vault.searchDiagnostics().partitions).toEqual([]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE sql LIKE '%fts5%'").all()).toEqual([]);
    for (const file of readdirSync(directory)) expect(readFileSync(join(directory, file)).includes(Buffer.from("UNIQUE_PLAINTEXT_SEARCH_SENTINEL"))).toBe(false);
  } finally {
    writer?.dispose(); other?.close(); vault.dispose(); db.close();
    for (const file of readdirSync(directory)) unlinkSync(join(directory, file)); rmdirSync(directory);
  }
});
it("UPGRADE.T02.707 ready index expiry uses persistent effective time after clock rollback", async () => {
  const db = new Database(":memory:"); let time = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => time); live.push({ db, vault }); await vault.initialize("search-test-recovery-phrase");
  vault.saveRecord({ ...input("expires"), validUntil: time + 1000 }); await settle(vault);
  time += 2000;
  expect(vault.searchRecords({ spaceId: "unified", includeInactive: false })).toMatchObject({ state: "ready", records: [] });
  time -= 1500;
  expect(vault.searchRecords({ spaceId: "unified", includeInactive: false })).toMatchObject({ state: "ready", records: [] });
  const inactive = vault.searchRecords({ spaceId: "unified" }); expect(inactive.state === "ready" && inactive.records.length).toBe(1);
});
it("UPGRADE.T02.708 compact trigram candidates preserve full Unicode and punctuation literal semantics", async () => {
  const { vault } = await fixture();
  const texts = ["中文资料甲", "中文资料乙", 'Alpha quote"hello', 'Alpha quote"other', "literal %_[]() punctuation", "😀😺🚀星空", "😀😺🚀深海", 'three """ quotes', "abc prefix one", "abc prefix two"];
  const saved = texts.map((text, i) => vault.saveRecord(input(`unicode-${i}`, "unified", text))); await settle(vault);
  for (const query of ["中文资料甲", "中文", "中", "ALPHA", 'quote"hello', "%_[]()", "😀😺🚀星空", "😀😺", "😀", '"""', "abc prefix two", "abc nonexistent"]) {
    const result = vault.searchRecords({ spaceId: "unified", query, limit: 50 });
    expect(result.state).toBe("ready");
    if (result.state === "ready") expect(result.records.map(r => r.id).sort()).toEqual(saved.filter(r => `${r.text}\n${r.semanticKey}`.toLowerCase().includes(query.toLowerCase())).map(r => r.id).sort());
  }
});
it("UPGRADE.T02.709 in-memory batch rollback exposes no partial rows and the same index can recover", () => {
  const index = new PersonalSearchIndex(128 * 1024);
  const record = { ...input("first"), id: "first", revision: 1, state: "confirmed" as const, createdAt: 1, updatedAt: 1 };
  try {
    expect(() => index.batch(() => { index.append(record); throw new Error("rollback"); })).toThrow("rollback");
    expect(index.search("", 20, true, 1, null)).toEqual([]);
    index.batch(() => index.append(record)); expect(index.search("", 20, true, 1, null)).toHaveLength(1);
    expect(() => index.batch(() => index.append({ ...record, id: "oversized", text: "界".repeat(4000) }))).toThrow("budget");
    expect(index.search("", 20, true, 1, null).map(r => r.id)).toEqual(["first"]);
  } finally { index.close(); }
});
it("UPGRADE.T02.710 readiness, rebuild, invalid cursors and failed partitions do not observe clock or write durable state", async () => {
  const db = new Database(":memory:"); let allowClock = true, samples = 0;
  const vault = new PersonalVault(db, () => { if (!allowClock) throw new Error("unexpected clock sample"); samples++; return 1_900_000_000_000; }, { budgetBytes: 128 * 1024 });
  live.push({ db, vault }); await vault.initialize("search-test-recovery-phrase");
  const failedSpace = vault.createSpace("failed"), readySpace = vault.createSpace("ready");
  vault.saveRecord(input("large", "unified", "界".repeat(4000)));
  const broken = vault.saveRecord(input("broken", failedSpace.id));
  vault.saveRecord(input("ok-a", readySpace.id)); vault.saveRecord(input("ok-b", readySpace.id));
  db.exec("DROP TRIGGER personal_history_project_update"); db.prepare("UPDATE personal_objects SET envelope='broken' WHERE id=?").run(broken.id);
  allowClock = false;
  const changes = () => db.prepare("SELECT total_changes() AS n").get();
  const before = changes(), beforeSamples = samples;
  for (let i = 0; i < 100; i++) expect(vault.searchRecords({ spaceId: "unified" })).toMatchObject({ state: "not_ready", reason: "building" });
  vault.searchRecords({ spaceId: failedSpace.id }); vault.searchRecords({ spaceId: readySpace.id });
  for (let i = 0; i < 200 && vault.searchDiagnostics().queueLength; i++) await new Promise(resolve => setTimeout(resolve, 2));
  expect(vault.searchRecords({ spaceId: "unified" })).toMatchObject({ state: "not_ready", reason: "budget_limited" });
  expect(vault.searchRecords({ spaceId: failedSpace.id })).toMatchObject({ state: "not_ready", reason: "failed" });
  expect(() => vault.searchRecords({ spaceId: readySpace.id, cursor: "invalid" })).toThrow("游标");
  expect(changes()).toEqual(before); expect(samples).toBe(beforeSamples);
  allowClock = true; const ready = vault.searchRecords({ spaceId: readySpace.id, limit: 1 }); expect(ready.state).toBe("ready"); expect(samples).toBe(beforeSamples + 1);
  allowClock = false; const beforeRebuild = changes();
  expect(vault.rebuildRecordSearch(readySpace.id)).toMatchObject({ state: "not_ready", reason: "building" }); expect(changes()).toEqual(beforeRebuild);
  db.prepare("UPDATE personal_vault SET vault_generation=vault_generation+1").run(); const beforeStale = changes();
  expect(vault.searchRecords({ spaceId: readySpace.id })).toMatchObject({ state: "not_ready", reason: "stale" });
  if (ready.state === "ready") expect(() => vault.searchRecords({ spaceId: readySpace.id, cursor: ready.nextCursor! })).toThrow("失效");
  expect(changes()).toEqual(beforeStale);
  allowClock = true; // Teardown lock audit observes time; it is not a readiness read.
});
it("UPGRADE.T02.714 ready expiry observation remains durable across disk restart and wall-clock rollback", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-search-clock-")), path = join(directory, "vault.sqlite"); let time = 1_900_000_000_000;
  let db = new Database(path), vault = new PersonalVault(db, () => time);
  try {
    await vault.initialize("search-test-recovery-phrase"); const record = vault.saveRecord({ ...input("disk-expiry"), validUntil: time + 1000 });
    await settle(vault); time += 2000;
    expect(vault.searchRecords({ spaceId: "unified", includeInactive: false })).toMatchObject({ state: "ready", records: [] });
    vault.dispose(); db.close(); time -= 1500;
    db = new Database(path); vault = new PersonalVault(db, () => time); await vault.unlock("search-test-recovery-phrase");
    expect(await settle(vault, { spaceId: "unified", includeInactive: false })).toMatchObject({ state: "ready", records: [] });
    const manual = vault.searchRecords({ spaceId: "unified", includeInactive: true }); expect(manual.state === "ready" && manual.records.length).toBe(1);
    expect(() => vault.confirmRecord("unified", record.id, 1)).toThrow("时钟回拨");
  } finally { vault.dispose(); db.close(); for (const file of readdirSync(directory)) unlinkSync(join(directory, file)); rmdirSync(directory); }
});
it("UPGRADE.T02.715 batch decryption still authenticates every record identity with the original AAD", async () => {
  const { vault, db } = await fixture();
  const first = vault.saveRecord(input("aad-first")), second = vault.saveRecord(input("aad-second"));
  db.exec("DROP TRIGGER personal_history_project_update");
  db.prepare("UPDATE personal_objects SET envelope=(SELECT envelope FROM personal_objects WHERE id=?) WHERE id=?").run(first.id, second.id);
  expect(await settle(vault)).toMatchObject({ state: "not_ready", reason: "failed" });
  expect(vault.searchDiagnostics().indexBytes).toBe(0);
});
it.each(["deletion", "generation"] as const)("UPGRADE.T02.716 cached batch context discards results after an external %s commit during append", async change => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-search-batch-")), path = join(directory, "vault.sqlite");
  const db = new Database(path), vault = new PersonalVault(db, () => 1_900_000_000_000);
  let other: Database.Database | null = null, writer: PersonalVault | null = null;
  const append = PersonalSearchIndex.prototype.append;
  let mutated = false;
  const spy = vi.spyOn(PersonalSearchIndex.prototype, "append").mockImplementation(function (this: PersonalSearchIndex, record) {
    append.call(this, record);
    if (!mutated) {
      mutated = true;
      if (change === "deletion") writer!.deleteRecord("unified", record.id, record.revision);
      else other!.prepare("UPDATE personal_vault SET vault_generation=vault_generation+1").run();
    }
  });
  try {
    await vault.initialize("search-test-recovery-phrase"); vault.saveRecord(input("batch-first")); vault.saveRecord(input("batch-second"));
    other = new Database(path); writer = new PersonalVault(other, () => 1_900_000_000_000); await writer.unlock("search-test-recovery-phrase");
    expect(vault.searchRecords({ spaceId: "unified" })).toMatchObject({ state: "not_ready", reason: "building" });
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(mutated).toBe(true);
    expect(vault.searchDiagnostics().partitions).toEqual([]);
    expect(vault.searchDiagnostics().indexBytes).toBe(0);
    const result = await settle(vault);
    expect(result.state === "ready" && result.records.length).toBe(change === "deletion" ? 1 : 2);
  } finally {
    spy.mockRestore(); writer?.dispose(); other?.close(); vault.dispose(); db.close();
    for (const file of readdirSync(directory)) unlinkSync(join(directory, file)); rmdirSync(directory);
  }
});
