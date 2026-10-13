import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { SqliteUnitOfWork } from "../apps/gateway/src/adapters/sqlite/unit-of-work.js";
function fixture() { const db = new Database(":memory:"); db.exec("CREATE TABLE writes(value TEXT)"); return { db, unit: new SqliteUnitOfWork(db), insert: (value: string) => db.prepare("INSERT INTO writes VALUES(?)").run(value) }; }
describe("SQLite commit boundary", () => {
  it("waits for outer commit and drops rolled-back savepoint effects", () => {
    const { db, unit, insert } = fixture(); const effects: string[] = [];
    unit.run(() => {
      insert("outer"); unit.afterCommit(() => effects.push("outer"));
      expect(() => unit.run(() => { insert("rollback"); unit.afterCommit(() => effects.push("rollback")); throw Error("rollback"); })).toThrow();
      unit.run(() => { insert("inner"); unit.afterCommit(() => { expect(db.inTransaction).toBe(false); effects.push("inner"); }); });
      expect(effects).toEqual([]);
    });
    expect(effects).toEqual(["outer", "inner"]); expect(db.prepare("SELECT value FROM writes").all()).toEqual([{ value: "outer" }, { value: "inner" }]); db.close();
  });
  it("outer rollback drops successful inner effects and writes", () => {
    const { db, unit, insert } = fixture(); let published = false;
    expect(() => unit.run(() => { unit.run(() => { insert("inner"); unit.afterCommit(() => { published = true; }); }); throw Error("outer rollback"); })).toThrow();
    expect(published).toBe(false); expect(db.prepare("SELECT * FROM writes").all()).toEqual([]); db.close();
  });
  it("rejects async before execution and rolls back returned thenables", () => {
    const { db, unit, insert } = fixture(); let called = false;
    expect(() => unit.run(async () => { called = true; })).toThrow("synchronous"); expect(called).toBe(false);
    expect(() => unit.run(() => { insert("bad"); return Promise.resolve(); })).toThrow("thenable");
    expect(db.prepare("SELECT * FROM writes").all()).toEqual([]); db.close();
  });
  it("rejects effects owned by an unknown outer transaction", () => {
    const { db, unit } = fixture(); expect(() => db.transaction(() => unit.run(() => unit.afterCommit(() => {})))()).toThrow("Unmanaged"); db.close();
  });
  it("effect failure cannot roll back committed data or suppress later effects", () => {
    const { db, unit, insert } = fixture(); let later = false;
    expect(() => unit.run(() => { insert("committed"); unit.afterCommit(() => { throw Error("offline"); }); unit.afterCommit(() => { later = true; }); })).toThrow("Transaction committed");
    expect(later).toBe(true); expect(db.prepare("SELECT value FROM writes").get()).toEqual({ value: "committed" }); db.close();
  });
});
