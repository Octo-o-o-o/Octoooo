import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { PersonalRecordInput, PersonalRecordSearchInput } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalSearchOptions } from "../apps/gateway/src/adapters/sqlite/personal-search-index.js";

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
