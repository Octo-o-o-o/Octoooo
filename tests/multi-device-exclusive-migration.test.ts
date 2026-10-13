import { test, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import Database from "better-sqlite3";
import { canonicalHost } from "../protocol/src/host.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { seedExecution } from "./multi-device-fixture.js";
import { createMigrationSqlite, importExecution } from "../apps/gateway/src/adapters/execution-migration.js";
import { freezeExecution, exportFrozenExecution, activateExecution, type HandoffAuthorization } from "../apps/gateway/src/adapters/exclusive-migration.js";

test("offline exclusive migration needs a fresh authority signature and current independent anchors; historical Owner cannot reactivate", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-exclusive-migration-")), source = join(directory, "source.sqlite"), target = join(directory, "target.sqlite"), archivePath = join(directory, "archive");
  const database = new SqliteExecutionDatabase(new Database(source), { migrate: true }); try { database.db.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES(?,?,0)").run("tenant-a", "authority-a"); await seedExecution(database); } finally { await database.close(); }
  try {
    await freezeExecution({ engine: "sqlite", path: source }, "tenant-a"); const archive = await exportFrozenExecution({ engine: "sqlite", path: source }, ["tenant-a"], archivePath);
    createMigrationSqlite(target); await importExecution({ engine: "sqlite", path: target }, archivePath);
    const keys = generateKeyPairSync("ed25519"), publicKey = join(directory, "authority.pub"); writeFileSync(publicKey, keys.publicKey.export({ format: "pem", type: "spki" }));
    const a: HandoffAuthorization = { format: "anyvia.exclusive-handoff/1", id: "fresh-handoff", tenant: "tenant-a", source_authority: "authority-a", target_authority: "authority-new", archive_id: archive.id, archive_digest: "sha256:" + createHash("sha256").update(readFileSync(join(archivePath, "manifest.json"))).digest("hex"), fresh_owner: "recovery-owner", issued_at: Date.now(), expires_at: Date.now() + 60000, old_issuer_disabled: true, cleanup: [] };
    const envelope = { authorization: a, signature: sign(null, Buffer.from(canonicalHost(a)), keys.privateKey).toString("base64url") }, noCleanup = async () => { throw new Error("No obligation in fixture"); }, anchor = { append: async () => { throw new Error("No append during migration"); }, read: async () => ({ complete: true, sequence: "1", records: [{ id: "current-revocation", value: { kind: "membership_revoked", user_id: "alice" } }] }) };
    let exclusionFault = "";
    const exclusion = async () => { const nonce = randomUUID(), proof = { format: "anyvia.handoff.exclusion/1" as const, nonce, handoff_id: a.id, tenant: a.tenant, source_authority: a.source_authority, target_authority: a.target_authority, archive_digest: a.archive_digest, generation: "1", old_db_writers_excluded: true as const, old_issuers_disabled: true as const, old_tickets_excluded: true as const, old_io_writers_excluded: true as const, target_activation_exclusive: true as const, basis_digest: "sha256:" + createHash("sha256").update("synthetic excluded writers").digest("hex"), issued_at: Date.now(), expires_at: Date.now() + 30000, ...(exclusionFault ? { [exclusionFault]: false } : {}) }; return { proof, nonce, signature: sign(null, Buffer.from(canonicalHost(proof)), keys.privateKey).toString("base64url") }; };
    await expect(activateExecution({ engine: "sqlite", path: target }, archivePath, { ...envelope, signature: sign(null, Buffer.from(canonicalHost(a)), generateKeyPairSync("ed25519").privateKey).toString("base64url") }, publicKey, noCleanup, anchor, exclusion)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" });
    await expect(activateExecution({ engine: "sqlite", path: target }, archivePath, envelope, publicKey, noCleanup, { ...anchor, read: async () => ({ complete: false, sequence: "0", records: [] }) }, exclusion)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" });
    for (const flag of ["old_db_writers_excluded", "old_issuers_disabled", "old_tickets_excluded", "old_io_writers_excluded", "target_activation_exclusive"]) { exclusionFault = flag; await expect(activateExecution({ engine: "sqlite", path: target }, archivePath, envelope, publicKey, noCleanup, anchor, exclusion)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); }
    exclusionFault = "";
    const result = await activateExecution({ engine: "sqlite", path: target }, archivePath, envelope, publicKey, noCleanup, anchor, exclusion); expect(result.state).toBe("requires_fresh_enrollment");
    const db = new Database(target, { readonly: true }); try { const rows = db.prepare("SELECT data FROM collaboration_memberships").all() as Array<{ data: string }>, members = rows.map(row => JSON.parse(row.data)); expect(members.find(row => row.id === "alice").status).toBe("revoked"); expect(members.find(row => row.id === "recovery-owner").role).toBe("owner"); expect((db.prepare("SELECT count(*) AS n FROM collaboration_grants WHERE json_extract(data,'$.active')=1").get() as { n: number }).n).toBe(0); } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
