import { expect, it } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import Database from "better-sqlite3";
import { executionFixture, fixtureScope, submission } from "./multi-device-fixture.js";
import { exportExecution, importExecution, createMigrationSqlite } from "../apps/gateway/src/adapters/execution-migration.js";
import { FileRecoveryAnchor } from "../apps/gateway/src/adapters/host-transport/recovery-anchor.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { ExecutionRecovery } from "../apps/gateway/src/modules/execution/application/recovery.js";
it("A24/A25 consistent offline archive keeps original ciphertext / target stays quarantined / independent revoked history", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-migration-test-")), source = join(directory, "source.sqlite"), target = join(directory, "target.sqlite"), archive = join(directory, "archive"); const f = await executionFixture(source);
  try { const task = await f.transactions.submitTask(fixtureScope(), submission()); await f.transactions.reservePlacement(fixtureScope(), task.id, "worker-a"); const manifest = await exportExecution({ engine: "sqlite", path: source }, ["tenant-a"], archive); expect(manifest.frozen).toBe(false); expect(manifest.files.some(row => row.count > 0)).toBe(true); createMigrationSqlite(target); expect((await importExecution({ engine: "sqlite", path: target }, archive)).state).toBe("quarantined"); const raw = new Database(target), db = new SqliteExecutionDatabase(raw);
    try { const original = (f.raw.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data; expect((raw.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data).toBe(original); expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_tenants").get() as { data: string }).data).quarantined).toBe(true);
      const recovery = new ExecutionRecovery(db, { append: async () => { throw new Error("unused"); }, read: async () => ({ complete: true, sequence: "7", records: [{ id: "revoke-a", value: { kind: "membership_revoked", user_id: "alice" } }] }) }, async scope => ({ principal: scope.actor, authority_id: "authority-new", old_issuers_disabled: false, old_writers_excluded: false, membership_history_complete: true, deletion_history_complete: true })); const result = await recovery.quarantineAndRestore({ ...fixtureScope("tenant-a", "recovery-only"), service: true, device: null }); expect(result.incomplete).toContain("old_writer_exclusion"); expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_memberships WHERE id='alice'").get() as { data: string }).data).status).toBe("revoked"); expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_tasks").get() as { data: string }).data).state).toBe("unknown"); expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_grants").get() as { data: string }).data).active).toBe(false);
    } finally { await db.close(); }
    await expect(importExecution({ engine: "sqlite", path: target }, archive)).rejects.toThrow("IDEMPOTENCY_CONFLICT"); expect(JSON.parse(readFileSync(join(archive, "manifest.json"), "utf8")).key_material_included).toBe(false);
  } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
});
it("A24 recovery anchor serializes concurrent append and rejects rollback history", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-anchor-test-")), keys = generateKeyPairSync("ed25519"); let pointer = { sequence: "0", digest: "sha256:genesis" };
  try { const anchor = new FileRecoveryAnchor(directory, keys.privateKey, keys.publicKey, async () => pointer, async (_tenant, next) => { pointer = next; }); const results = await Promise.allSettled([anchor.append("tenant-a", "one", { kind: "membership_revoked", user_id: "alice" }), anchor.append("tenant-a", "two", { kind: "content_deleted", object_id: "private-file" })]); expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1); expect((await anchor.read("tenant-a")).complete).toBe(true); const current = pointer; pointer = { sequence: (BigInt(current.sequence) + 1n).toString(), digest: current.digest }; expect((await anchor.read("tenant-a")).complete).toBe(false); await expect(anchor.append("tenant-a", "three", {})).rejects.toThrow("RESTORE_QUARANTINED"); } finally { rmSync(directory, { recursive: true, force: true }); }
});

it("A28 deletion retries retain one original identity after an independent anchor failure", async () => {
  const f = await executionFixture(); const { CollaborationService } = await import("../apps/gateway/src/modules/execution/application/collaboration.js"); let failed = true; const ids: string[] = [];
  try { await f.database.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: [{ table: "sources", expectedRevision: null, value: { id: "source-delete", revision: "1", owner_id: "alice", space_id: "default", state: "active", body: "synthetic", payload: "encrypted" } }] }) });
    const service = new CollaborationService(f.database, value => JSON.stringify(value), { append: async (_, id) => { ids.push(id); if (failed) throw new Error("isolated pointer failure"); return { sequence: "1", digest: "sha256:confirmed" }; }, read: async () => ({ complete: true, sequence: "1", records: [] }) });
    await expect(service.deleteSource(fixtureScope(), "source-delete")).rejects.toThrow("pointer failure"); failed = false; const result = await service.deleteSource(fixtureScope(), "source-delete"); expect(await service.deleteSource(fixtureScope(), "source-delete")).toEqual(result); expect(new Set(ids).size).toBe(1); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_deletions").get()).toEqual({ n: 1 });
  } finally { await f.close(); }
});
