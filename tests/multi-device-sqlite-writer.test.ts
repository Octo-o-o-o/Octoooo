import { test, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, chmodSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { finalizePrivateSqlite } from "../src/private-fs.js";
import { RuntimeWriterLease } from "../apps/gateway/src/runtime-writer-lease.js";
import { seedExecution, fixtureScope } from "./multi-device-fixture.js";

test("A09 participating writers share a database-bound lease; replacing SQLite refuses before the business callback", async () => {
  const home = mkdtempSync(join(tmpdir(), "anyvia-execution-writer-")), path = join(home, "business.sqlite");
  const lease = RuntimeWriterLease.acquire(path)!; const raw = new Database(path), db = new SqliteExecutionDatabase(raw, { migrate: true, writerGuard: () => lease.assertCurrent() });
  try {
    raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run(); await seedExecution(db);
    finalizePrivateSqlite(path,new Map());
    expect(() => RuntimeWriterLease.acquire(path)).toThrow(/已有写者/);
    raw.pragma("wal_checkpoint(TRUNCATE)"); const snapshot = readFileSync(path); if(process.platform==="win32"){expect(()=>renameSync(path,join(home,"blocked.sqlite"))).toThrow();raw.close();} renameSync(path, join(home, "old-open.sqlite")); writeFileSync(path, snapshot); chmodSync(path, 0o600);
    let applied = false; await expect(db.transact(fixtureScope(), { reads: [], apply: () => { applied = true; return { result: true, writes: [] }; } })).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); expect(applied).toBe(false);
    // A replacement's obtainable lock is not an exclusion proof for this old
    // open handle. The original ledger remains readable and is not destroyed.
    const retained=raw.open?raw:new Database(join(home,"old-open.sqlite"));try{expect(retained.prepare("SELECT count(*) AS n FROM collaboration_nodes").get()).toEqual({n:1});}finally{if(retained!==raw)retained.close();}
  } finally { if(raw.open)await db.close(); lease.close(); rmSync(home, { recursive: true }); }
});

test("A09 file replacement in the synchronous application callback rolls the original unit back", async () => {
  const home = mkdtempSync(join(tmpdir(), "anyvia-execution-replaced-")), path = join(home, "business.sqlite"); const raw = new Database(path), db = new SqliteExecutionDatabase(raw, { migrate: true });
  try {
    raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run(); await seedExecution(db); raw.pragma("wal_checkpoint(TRUNCATE)");
    const before = readFileSync(path); await expect(db.transact(fixtureScope(), { reads: [], apply: () => { renameSync(path, join(home, "old-open.sqlite")); writeFileSync(path, before); return { result: true, writes: [] }; } })).rejects.toMatchObject({ code: process.platform==="win32"?"EBUSY":"RESTORE_QUARANTINED" });
    expect(raw.prepare("SELECT count(*) AS n FROM collaboration_nodes").get()).toEqual({n:1});
  } finally { await db.close(); rmSync(home, { recursive: true }); }
});
