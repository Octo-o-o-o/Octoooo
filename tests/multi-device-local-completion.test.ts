import { assertOriginalBoundedBackfill, backfillScenarios } from "./multi-device-backfill-fixture.js";
import { expect, test } from "vitest";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { ArtifactService } from "../apps/gateway/src/modules/execution/application/artifacts.js";
import { PrivateArtifactStore } from "../apps/gateway/src/adapters/host-transport/artifact-store.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { type Receipt } from "@anyvia/contracts/host";
import { exportExecution, importExecution, createMigrationSqlite } from "../apps/gateway/src/adapters/execution-migration.js";
import { ExecutionRecovery } from "../apps/gateway/src/modules/execution/application/recovery.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import Database from "better-sqlite3";

test.each(backfillScenarios)("A16 original reservations and bounded backfill: %s", async scenario => {
  const f = await executionFixture();
  try { await assertOriginalBoundedBackfill(f.database, f.transactions, "tenant-a", scenario); }
  finally { await f.close(); }
});

test("A21 object composition followed by a DB failure never publishes; original upload can recover without duplicate artifact", async () => {
  const directory=mkdtempSync(join(tmpdir(),"anyvia-object-db-failure-")),f=await executionFixture(),objects=new PrivateArtifactStore(directory),service=new ArtifactService(f.database,objects);
  const original=f.database.transact.bind(f.database);let fail=true;
  try {
    const task=await f.transactions.submitTask(fixtureScope(),submission("object-db-failure")),id=randomUUID(),bytes=Buffer.from("synthetic staged artifact"),digest="sha256:"+createHash("sha256").update(bytes).digest("hex");
    await service.beginUpload(fixtureScope(),{id,task_id:task.id,bytes:String(bytes.length),digest,media_type:"text/plain"});await service.uploadChunk(fixtureScope(),id,0,bytes,digest);
    f.database.transact=async(scope,plan)=>original(scope,{...plan,apply:(rows,time)=>{const value=plan.apply(rows,time);if(fail&&value.writes.some(write=>write.table==="artifacts")){fail=false;throw new Error("injected_original_DB_failure");}return value;}});
    await expect(service.finishUpload(fixtureScope(),id)).rejects.toThrow("injected_original_DB_failure");
    expect(existsSync(join(directory,...objects.reference("tenant-a",id).split("/")))).toBe(true);expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_artifacts").get()).toEqual({n:0});await expect(service.download(fixtureScope(),id)).rejects.toMatchObject({code:"AUTH_REVOKED"});
    expect(await service.finishUpload(fixtureScope(),id)).toMatchObject({id,digest});expect(await service.finishUpload(fixtureScope(),id)).toMatchObject({id,digest});expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_artifacts").get()).toEqual({n:1});expect(Buffer.from(await service.download(fixtureScope(),id))).toEqual(bytes);
    const orphan=randomUUID();fail=true;
    await service.beginUpload(fixtureScope(),{id:orphan,task_id:task.id,bytes:String(bytes.length),digest,media_type:"text/plain"});await service.uploadChunk(fixtureScope(),orphan,0,bytes,digest);await expect(service.finishUpload(fixtureScope(),orphan)).rejects.toThrow("injected_original_DB_failure");
    expect(existsSync(join(directory,...objects.reference("tenant-a",orphan).split("/")))).toBe(true);
    expect((await service.cleanExpired({...fixtureScope(),actor:"artifact-cleaner",device:null,service:true,observedAt:fixtureTime+3600001})).abandoned).toBe(1);
    expect(existsSync(join(directory,...objects.reference("tenant-a",orphan).split("/")))).toBe(false);expect(existsSync(join(directory,...objects.reference("tenant-a",id).split("/")))).toBe(true);
  }finally{f.database.transact=original;await f.close();rmSync(directory,{recursive:true,force:true});}
});

test.each(["pending", "before-L3", "after-L3", "received", "native-accepted"])("A10 revoke at original %s retains evidence and authorizes no new effect", async phase => {
  const f = await executionFixture();
  const row = (table: string, id: string) => JSON.parse((f.raw.prepare(`SELECT data FROM collaboration_${table} WHERE id=?`).get(id) as { data: string }).data);
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission("revoke-at-" + phase));
    let receipt: Receipt | undefined;
    if (phase !== "pending") await f.transactions.reservePlacement(fixtureScope(), task.id, "original-worker");
    if (!["pending", "before-L3"].includes(phase)) {
      const draft = await f.transactions.taskPreparation(fixtureScope(), task.id);
      const effect = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime });
      receipt = { protocol: "anyvia.host/1", tenant_id: "tenant-a", node_id: "node-a", effect_id: effect.effect_id, event_id: "original-" + phase, binding_digest: row("effects", effect.effect_id).binding_digest, journal_seq: "1", phase: phase === "native-accepted" ? "native_accepted" : "received", outcome: null, native_session_id: phase === "native-accepted" ? "same-native-session" : null, native_turn_id: null, native_request_id: null, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest(phase), evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: phase === "native-accepted" } };
      if (phase !== "after-L3") await f.transactions.applyNativeEvidence(fixtureScope(), receipt, "node-a");
    }
    const before = (f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get() as { n: number }).n;
    await f.transactions.revokeAccess(fixtureScope(), "grant-a", row("grants", "grant-a").revision);
    if (phase === "pending") {
      expect((await f.transactions.reservePlacement(fixtureScope(), task.id, "later-worker")).state).toBe("waiting_placement");
      expect(row("budgets", "budget-a").calls_reserved).toBe("0");
    } else {
      await expect((async () => {
        const draft = await f.transactions.taskPreparation(fixtureScope(), task.id);
        return f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, draft.operation, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime });
      })()).rejects.toThrow();
      expect(row("budgets", "budget-a").calls_reserved).toBe("1");
      expect(row("attempts", row("tasks", task.id).attempt_id).physical_released).toBe(false);
    }
    if (receipt) {
      await f.transactions.applyNativeEvidence(fixtureScope(), receipt, "node-a");
      expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_receipts").get()).toEqual({ n: 1 });
    }
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: before });
    expect(row("grants", "grant-a").active).toBe(false);
  } finally { await f.close(); }
});

test("A20 compressed artifact bytes are bounded opaque data and never expand into the workspace", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-compressed-artifact-")), f = await executionFixture();
  const store = new PrivateArtifactStore(directory), service = new ArtifactService(f.database, store);
  try {
    const bytes = gzipSync(Buffer.alloc(16 * 1024 * 1024)), digest = "sha256:" + createHash("sha256").update(bytes).digest("hex"), id = randomUUID();
    expect(bytes.length).toBeLessThan(32768);
    const task = await f.transactions.submitTask(fixtureScope(), submission("compressed-opaque"));
    await expect(service.beginUpload(fixtureScope(), { id, task_id: task.id, bytes: String(bytes.length), digest, media_type: "application/gzip" })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(readdirSync(directory, { recursive: true })).toEqual([]);
    await service.beginUpload(fixtureScope(), { id, task_id: task.id, bytes: String(bytes.length), digest, media_type: "application/octet-stream" });
    await service.uploadChunk(fixtureScope(), id, 0, bytes, digest); await service.finishUpload(fixtureScope(), id);
    expect(Buffer.from(await service.download(fixtureScope(), id))).toEqual(bytes);
    const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
    expect(files).toHaveLength(2); // original staged chunk and committed opaque object
    expect(files.some(file => file.name === id)).toBe(true);
    expect(files.map(file => statSync(join(file.parentPath, file.name)).size)).toEqual([bytes.length, bytes.length]);
  } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
});

test.each([true, false])("A28 old backup restores deletion watermarks before a new grant (complete=%s)", async complete => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-old-delete-backup-")), f = await executionFixture(join(directory, "source.sqlite"));
  let database: SqliteExecutionDatabase | undefined;
  try {
    await f.database.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: [{ table: "sources", expectedRevision: null, value: { id: "old-content", revision: "1", owner_id: "alice", space_id: "default", state: "active", body: "old synthetic body", payload: "old synthetic ciphertext" } }] }) });
    const archive = join(directory, "archive"), target = join(directory, "restored.sqlite");
    await exportExecution({ engine: "sqlite", path: join(directory, "source.sqlite") }, ["tenant-a"], archive);
    createMigrationSqlite(target); await importExecution({ engine: "sqlite", path: target }, archive);
    const raw = new Database(target); database = new SqliteExecutionDatabase(raw);
    const recovery = new ExecutionRecovery(database, { append: async () => { throw new Error("read only"); }, read: async () => ({ complete, sequence: "2", records: complete ? [{ id: "delete-current", value: { kind: "content_deleted", object_id: "old-content" } }] : [] }) }, async scope => ({ principal: scope.actor, authority_id: "new-authority", old_issuers_disabled: true, old_writers_excluded: true, membership_history_complete: true, deletion_history_complete: complete }));
    const scope = { ...fixtureScope("tenant-a", "independent-recovery"), service: true, device: null };
    expect((await recovery.quarantineAndRestore(scope)).state).toBe("quarantined");
    await database.transact({ ...scope, recoveryAuthorization: true }, { reads: [{ name: "old", table: "grants", ids: ["grant-a"] }], apply: rows => ({ result: undefined, writes: [{ table: "grants", expectedRevision: null, value: { ...rows.get("old")![0]!, id: "new-grant", revision: "1", active: true, recovered_historical: false, scope: "source:old-content", resources: ["old-content"] } }] }) });
    const source = JSON.parse((raw.prepare("SELECT data FROM collaboration_sources WHERE id='old-content'").get() as { data: string }).data);
    expect(source.state).toBe(complete ? "deleted" : "quarantined");
    if (complete) expect(source).toMatchObject({ body: null, payload: null });
    expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_grants WHERE id='grant-a'").get() as { data: string }).data).active).toBe(false);
    expect(JSON.parse((raw.prepare("SELECT data FROM collaboration_tenants").get() as { data: string }).data).quarantined).toBe(true);
  } finally { await database?.close(); await f.close(); rmSync(directory, { recursive: true, force: true }); }
});
