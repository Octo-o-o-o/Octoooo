import Database from "better-sqlite3";
import { expect, test } from "vitest";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { fixtureScope, fixtureTime, seedExecution } from "./multi-device-fixture.js";

test("fresh transaction clock accepts an older request stamp and still rejects a real scoped wall-clock rollback", async () => {
  let now = fixtureTime; const raw = new Database(":memory:"), database = new SqliteExecutionDatabase(raw, { migrate: true, wallClock: () => now });
  raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run();
  try { await seedExecution(database); const scope = fixtureScope(); const plan = { reads: [], apply: () => ({ result: true, writes: [] }) };
    now += 1000; expect(await database.transact(scope, plan)).toBe(true); now += 1000; expect(await database.transact(scope, plan)).toBe(true);
    now -= 1; await expect(database.transact(scope, plan)).rejects.toThrow("AUTH_REVOKED");
    expect(await database.transact({ ...scope, actor: "bob" }, plan)).toBe(true);
  } finally { await database.close(); }
});
