import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { SqliteStatements } from "../apps/gateway/src/adapters/sqlite/statements.js";
it("reuses SQL compilation but reads current authorization after update and rollback", () => {
  const db = new Database(":memory:"), cache = new SqliteStatements(db);
  db.exec("CREATE TABLE grants(id TEXT PRIMARY KEY, enabled INTEGER); INSERT INTO grants VALUES('device',1)");
  const first = cache.prepare("SELECT enabled FROM grants WHERE id=?");
  expect(first.get("device")).toEqual({ enabled: 1 });
  db.prepare("UPDATE grants SET enabled=0 WHERE id=?").run("device");
  expect(cache.prepare("SELECT enabled FROM grants WHERE id=?")).toBe(first);
  expect(first.get("device")).toEqual({ enabled: 0 });
  expect(() => db.transaction(() => { db.exec("UPDATE grants SET enabled=1"); expect(first.get("device")).toEqual({ enabled: 1 }); throw Error("rollback"); })()).toThrow();
  expect(first.get("device")).toEqual({ enabled: 0 }); db.close();
});
it("bounds compiled statements with LRU eviction and does not reuse an active iterator", () => {
  const db = new Database(":memory:"), cache = new SqliteStatements(db, 2), prepare = vi.spyOn(db, "prepare");
  const first = cache.prepare("SELECT 1 UNION ALL SELECT 2"); const iterator = first.iterate(); iterator.next();
  expect(first.busy).toBe(true); expect(cache.prepare("SELECT 1 UNION ALL SELECT 2")).not.toBe(first); iterator.return?.();
  expect(cache.prepare("SELECT 1 UNION ALL SELECT 2")).toBe(first);
  cache.prepare("SELECT 3"); cache.prepare("SELECT 4");
  expect(cache.prepare("SELECT 1 UNION ALL SELECT 2")).not.toBe(first); expect(prepare).toHaveBeenCalledTimes(5);
  cache.clear(); db.close();
});
it("recompiles schema-dependent results after a schema change", () => {
  const db = new Database(":memory:"), cache = new SqliteStatements(db);
  db.exec("CREATE TABLE facts(id INTEGER); INSERT INTO facts VALUES(1)");
  const statement = cache.prepare("SELECT * FROM facts"); expect(statement.get()).toEqual({ id: 1 });
  db.exec("ALTER TABLE facts ADD COLUMN revision INTEGER DEFAULT 2");
  expect(cache.prepare("SELECT * FROM facts").get()).toEqual({ id: 1, revision: 2 }); db.close();
});
