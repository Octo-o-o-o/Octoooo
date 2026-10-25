import { expect, it } from "vitest";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { executionFixture, fixtureScope, fixtureTime, seedExecution, submission } from "./multi-device-fixture.js";
import { exportExecution, importExecution, createMigrationSqlite } from "../apps/gateway/src/adapters/execution-migration.js";
import { FileRecoveryAnchor } from "../apps/gateway/src/adapters/host-transport/recovery-anchor.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { ExecutionRecovery } from "../apps/gateway/src/modules/execution/application/recovery.js";
import type { ExecutionDatabase } from "../apps/gateway/src/modules/execution/ports/database.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { IntegrationExecutionTransactions } from "../apps/gateway/src/modules/execution/application/integration-transactions.js";
import { integrationDigest, integrationBindingDigest, integrationPayloadDigest, signHost2Ticket } from "../protocol/src/integration-digest.js";
import { registerIntegrationFixture } from "./integration-directory-fixture.js";

it("restores the actual old-main schema1 archive with legacy receipt accounting and quarantine intact", async () => {
  const captured = new URL("./fixtures/migrations/execution-schema1-main-a65fa427/", import.meta.url);
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex"), manifestBytes = readFileSync(new URL("manifest.json", captured));
  expect(hash(manifestBytes)).toBe("00fc6dbd080d3db6cbcf88399122b283d7884dd4dcb3c4f8be4951ac9cccd0d5");
  const capture = JSON.parse(manifestBytes.toString()) as { hostSourceSha256: string; sources: Array<{ path: string; sha256: string }>; files: Array<{ path: string; sha256: string }> };
  expect(hash(Buffer.from(readFileSync(new URL("../protocol/src/host.ts", import.meta.url), "utf8").replaceAll("\r\n", "\n")))).toBe(capture.hostSourceSha256);
  for (const file of [...capture.sources, ...capture.files]) expect(hash(readFileSync(new URL(file.path, captured)))).toBe(file.sha256);
  const require = createRequire(import.meta.url), oldSchema = require(fileURLToPath(new URL("adapters/execution-schema.js", captured))), oldMigration = require(fileURLToPath(new URL("adapters/execution-migration.js", captured))), oldAdapter = require(fileURLToPath(new URL("adapters/sqlite/execution.js", captured)));
  expect(oldSchema.EXECUTION_SCHEMA_VERSION).toBe(1);
  const directory = mkdtempSync(join(tmpdir(), "anyvia-original-main-archive-")), source = join(directory, "source.sqlite"), target = join(directory, "restored.sqlite"), archive = join(directory, "archive"), keys = new ScopedKeyring();
  oldMigration.createMigrationSqlite(source); const raw = new Database(source);
  try {
    raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run();
    const original = new oldAdapter.SqliteExecutionDatabase(raw, { wallClock: () => fixtureTime }) as ExecutionDatabase;
    await seedExecution(original); keys.unlock({ id: "PUBLIC-main-schema1-key", tenant: "tenant-a", owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: randomBytes(32) });
    const signing = generateKeyPairSync("ed25519"), transactions = new IntegrationExecutionTransactions(original, new ScopedPayloadEncryption(keys), { digest: integrationDigest, binding: integrationBindingDigest, sign: ticket => signHost2Ticket(ticket, "PUBLIC-schema1-signing", signing.privateKey) });
    const { scope, command, refs } = await registerIntegrationFixture({ database: original }); command.payloadDigest = integrationPayloadDigest(command);
    const queued = await transactions.enqueue(scope, command, refs), legacyReceiptId = queued.effectId + ":integration:1";
    await original.transact(scope, { reads: [], apply: () => ({ result: null, writes: [{ table: "receipts", expectedRevision: null, value: { id: legacyReceiptId, revision: "1", effect_id: queued.effectId, event_id: "legacy-native-event", phase: "integration", outcome: "unknown", receipt: "PUBLIC opaque legacy encrypted receipt", amount_micros: "0", source_digest: integrationDigest("PUBLIC legacy native evidence") } }] }) });
    const receiptsBefore = raw.prepare("SELECT data FROM collaboration_receipts ORDER BY id").all(), budgetsBefore = raw.prepare("SELECT data FROM collaboration_budgets ORDER BY id").all();
    const exported = await oldMigration.exportExecution({ engine: "sqlite", path: source }, [scope.tenant], archive);
    expect(exported).toMatchObject({ schema: 1, key_material_included: false }); expect(exported.files).toHaveLength(42);
    const currentExport = await exportExecution({ engine: "sqlite", path: source }, [scope.tenant], join(directory, "current-export"));
    expect(currentExport.schema).toBe(1); expect(currentExport.files).toEqual(exported.files);
    createMigrationSqlite(target); await expect(importExecution({ engine: "sqlite", path: target }, archive)).resolves.toMatchObject({ state: "quarantined", tables: 42 });
    const restored = new Database(target);
    try {
      expect(restored.prepare("SELECT quarantined FROM collaboration_tenant_guard").get()).toEqual({ quarantined: 1 });
      expect(restored.prepare("SELECT state FROM collaboration_effects WHERE id=?").get(queued.effectId)).toEqual({ state: "integration_unknown" });
      expect(restored.prepare("SELECT data FROM collaboration_receipts ORDER BY id").all()).toEqual(receiptsBefore);
      expect(restored.prepare("SELECT data FROM collaboration_budgets ORDER BY id").all()).toEqual(budgetsBefore);
      expect(restored.prepare("SELECT native_receipt_id,state FROM collaboration_integration_receipt_outbox").all()).toEqual([{ native_receipt_id: legacyReceiptId, state: "pending" }]);
      expect(() => new oldAdapter.SqliteExecutionDatabase(restored)).toThrow("PROTOCOL_INCOMPATIBLE");
    } finally { restored.close(); }
    await expect(importExecution({ engine: "sqlite", path: target }, archive)).rejects.toThrow("IDEMPOTENCY_CONFLICT");
    const corruptTarget = join(directory, "corrupt-target.sqlite"); createMigrationSqlite(corruptTarget);
    const corruptManifest = JSON.parse(readFileSync(join(archive, "manifest.json"), "utf8")); corruptManifest.files.at(-1).sha256 = "0".repeat(64);
    writeFileSync(join(archive, "manifest.json"), JSON.stringify(corruptManifest));
    await expect(importExecution({ engine: "sqlite", path: corruptTarget }, archive)).rejects.toThrow("IDEMPOTENCY_CONFLICT");
    const rejected = new Database(corruptTarget); try { expect(rejected.prepare("SELECT count(*) n FROM collaboration_tenant_guard").get()).toEqual({ n: 0 }); expect(rejected.prepare("SELECT count(*) n FROM collaboration_integration_receipt_outbox").get()).toEqual({ n: 0 }); } finally { rejected.close(); }
    expect(raw.prepare("SELECT version FROM collaboration_schema_version").get()).toEqual({ version: 1 });
  } finally { keys.close(); raw.close(); rmSync(directory, { recursive: true, force: true }); }
});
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
