import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import Database from "better-sqlite3";
import { Pool } from "pg";
import assert from "node:assert/strict";
import { canonicalHost } from "@anyvia/contracts/host";
import { localPostgres } from "./multi-device-local-infra.js";
import { executionFixture, fixtureScope, submission } from "../tests/multi-device-fixture.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { createMigrationSqlite, importExecution } from "../apps/gateway/src/adapters/execution-migration.js";
import { freezeExecution, exportFrozenExecution, activateExecution, type HandoffAuthorization } from "../apps/gateway/src/adapters/exclusive-migration.js";

async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-migration.ts --output <new-private-directory> --seed <integer> --timeout-seconds <60..600>\nActual SQLite→PostgreSQL17→SQLite cutover/cutback in isolated local fixtures. Preserves original ciphertext, IDs and unknown risk; tests omitted LOGIN/SET ROLE writers, live session termination and independent synthetic exclusion proofs. No real data, IAM, Host or issuer is changed.\n"); return; }
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0 || !process.argv[at + 1]) throw new Error("INVALID_INPUT"); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds")); if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 60 || seconds > 600) throw new Error("INVALID_INPUT");
  mkdirSync(output, { mode: 0o700 }); const infraHome = join(output, "postgres"); mkdirSync(infraHome, { mode: 0o700 }); const started = Date.now(), deadline = started + seconds * 1000, results: Array<{ id: string; status: string }> = [];
  const infra = await localPostgres(infraHome, seconds); const source = join(output, "source.sqlite"), target = join(output, "cutback.sqlite"), firstArchive = join(output, "sqlite-archive"), secondArchive = join(output, "postgres-archive");
  const keys = generateKeyPairSync("ed25519"), publicKey = join(output, "authority.pub"); writeFileSync(publicKey, keys.publicKey.export({ format: "pem", type: "spki" }));
  const anchor = { append: async () => { throw new Error("fixture authority is read-only"); }, read: async () => ({ complete: true, sequence: "2", records: [{ id: "member-revoked", value: { kind: "membership_revoked", user_id: "alice" } }, { id: "source-deleted", value: { kind: "content_deleted", object_id: "deleted-source" } }] }) };
  const handoff = (archive: { id: string }, path: string, sourceAuthority: string, targetAuthority: string, owner: string) => {
    const authorization: HandoffAuthorization = { format: "anyvia.exclusive-handoff/1", id: randomUUID(), tenant: "tenant-a", source_authority: sourceAuthority, target_authority: targetAuthority, archive_id: archive.id, archive_digest: "sha256:" + createHash("sha256").update(readFileSync(join(path, "manifest.json"))).digest("hex"), fresh_owner: owner, issued_at: Date.now(), expires_at: Math.min(deadline, Date.now() + 60000), old_issuer_disabled: true, cleanup: [] };
    return { authorization, signature: sign(null, Buffer.from(canonicalHost(authorization)), keys.privateKey).toString("base64url") };
  };
  // Independent authority proofs are synthetic here. Real issuer/Host/IAM
  // exclusion remains a separate required, explicitly authorized acceptance.
  const exclusion = async (a: HandoffAuthorization) => { const nonce = randomUUID(), proof = { format: "anyvia.handoff.exclusion/1" as const, nonce, handoff_id: a.id, tenant: a.tenant, source_authority: a.source_authority, target_authority: a.target_authority, archive_digest: a.archive_digest, generation: "1", old_db_writers_excluded: true as const, old_issuers_disabled: true as const, old_tickets_excluded: true as const, old_io_writers_excluded: true as const, target_activation_exclusive: true as const, basis_digest: "sha256:" + createHash("sha256").update("synthetic independent control domain").digest("hex"), issued_at: Date.now(), expires_at: Math.min(deadline, Date.now() + 30000) }; return { proof, nonce, signature: sign(null, Buffer.from(canonicalHost(proof)), keys.privateKey).toString("base64url") }; };
  const noCleanup = async () => { throw new Error("no allocation in fixture"); };
  let sourceFixture: Awaited<ReturnType<typeof executionFixture>> | undefined;
  try {
    sourceFixture = await executionFixture(source); const task = await sourceFixture.transactions.submitTask(fixtureScope(), submission("migration-unknown")); await sourceFixture.transactions.reservePlacement(fixtureScope(), task.id, "source-worker");
    const ciphertext = (sourceFixture.raw.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data;
    await sourceFixture.database.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: [{ table: "sources", expectedRevision: null, value: { id: "deleted-source", revision: "1", owner_id: "alice", space_id: "default", state: "active", body: "synthetic private content", payload: "synthetic encrypted content", readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] } }] }) });
    await assert.rejects(() => freezeExecution({ engine: "sqlite", path: source }, "tenant-a"), /DELIVERY_UNKNOWN/); await sourceFixture.close(); sourceFixture = undefined;
    await freezeExecution({ engine: "sqlite", path: source }, "tenant-a"); const archive = await exportFrozenExecution({ engine: "sqlite", path: source }, ["tenant-a"], firstArchive);
    const quarantined = new SqliteExecutionDatabase(new Database(source)); try { await assert.rejects(() => quarantined.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: [] }) }), /RESTORE_QUARANTINED/); } finally { await quarantined.close(); }
    await importExecution({ engine: "postgres", pool: infra.admin }, firstArchive); assert.equal((await infra.admin.query("SELECT quarantined FROM collaboration.tenant_guard WHERE tenant_id='tenant-a'")).rows[0].quarantined, 1);
    assert.equal((await infra.admin.query("SELECT data FROM collaboration.agent_messages WHERE tenant_id='tenant-a'")).rows[0].data, ciphertext);
    const first = handoff(archive, firstArchive, "authority-a", "authority-pg", "pg-owner"); await activateExecution({ engine: "postgres", pool: infra.admin }, firstArchive, first, publicKey, noCleanup, anchor, exclusion);
    assert.equal(JSON.parse((await infra.admin.query("SELECT data FROM collaboration.tasks WHERE tenant_id='tenant-a'")).rows[0].data).state, "unknown"); assert.equal((await infra.admin.query("SELECT active_attempt FROM collaboration.checkouts WHERE tenant_id='tenant-a'")).rows[0].active_attempt === null, false);
    assert.equal(JSON.parse((await infra.admin.query("SELECT data FROM collaboration.sources WHERE tenant_id='tenant-a' AND id='deleted-source'")).rows[0].data).body, null); results.push({ id: "A25.actual-sqlite-to-pg-ciphertext-quarantine-unknown-risk-and-tombstone", status: "PASS" });
    await infra.admin.query("CREATE ROLE anyvia_rogue LOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA collaboration TO anyvia_rogue; GRANT UPDATE ON collaboration.tasks TO anyvia_rogue; CREATE ROLE anyvia_inherited LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS; GRANT anyvia_app TO anyvia_inherited;");
    await assert.rejects(() => freezeExecution({ engine: "postgres", pool: infra.admin }, "tenant-a", "anyvia_app"), /CAPABILITY_UNVERIFIED/);
    assert.equal((await infra.admin.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='anyvia_app'")).rows[0].rolcanlogin, true); assert.equal((await infra.admin.query("SELECT quarantined FROM collaboration.tenant_guard WHERE tenant_id='tenant-a'")).rows[0].quarantined, 0);
    const old = await infra.app.connect(); old.on("error", () => {}); await old.query("SELECT 1");
    try { await freezeExecution({ engine: "postgres", pool: infra.admin }, "tenant-a", ["anyvia_app", "anyvia_rogue", "anyvia_inherited"]); await assert.rejects(() => old.query("SELECT 1")); } finally { old.release(true); }
    const oldLogin = new Pool(infra.app.options); oldLogin.on("error", () => {}); try { await assert.rejects(() => oldLogin.query("SELECT 1")); } finally { await oldLogin.end(); }
    assert.equal((await infra.admin.query("SELECT count(*)::integer AS n FROM pg_stat_activity WHERE usename=ANY($1::text[])", [["anyvia_app", "anyvia_rogue", "anyvia_inherited"]])).rows[0].n, 0); results.push({ id: "A25.actual-pg-omitted-login-set-role-writer-refusal-all-owned-writers-nologin-and-zero-sessions", status: "PASS" });
    const backArchive = await exportFrozenExecution({ engine: "postgres", pool: infra.admin }, ["tenant-a"], secondArchive); createMigrationSqlite(target); await importExecution({ engine: "sqlite", path: target }, secondArchive);
    const second = handoff(backArchive, secondArchive, "authority-pg", "authority-cutback", "back-owner"); await activateExecution({ engine: "sqlite", path: target }, secondArchive, second, publicKey, noCleanup, anchor, exclusion);
    const back = new Database(target, { readonly: true }); try {
      assert.equal((back.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data, ciphertext); const tenant = JSON.parse((back.prepare("SELECT data FROM collaboration_tenants").get() as { data: string }).data); assert.equal(tenant.authority_id, "authority-cutback");
      const members = back.prepare("SELECT data FROM collaboration_memberships").all().map(row => JSON.parse((row as { data: string }).data)); assert.equal(members.find(row => row.id === "alice").status, "revoked"); assert.equal(members.find(row => row.id === "pg-owner").status, "historical_inactive"); assert.equal(members.find(row => row.id === "back-owner").status, "active");
      assert.equal((back.prepare("SELECT count(*) AS n FROM collaboration_grants WHERE json_extract(data,'$.active')=1").get() as { n: number }).n, 0); assert.equal(JSON.parse((back.prepare("SELECT data FROM collaboration_tasks").get() as { data: string }).data).state, "unknown");
    } finally { back.close(); }
    results.push({ id: "A25.actual-pg-to-sqlite-cutback-original-identity-ciphertext-retained-no-historical-owner-or-grant-revival", status: "PASS" });
    if (Date.now() > deadline) throw new Error("FIXTURE_TIMEOUT");
  } finally { await sourceFixture?.close(); await infra.close(); }
  writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", seed, started_at: started, ended_at: Date.now(), results, real_IAM_Host_issuer_exclusion: "NOT_RUN", independent_proof_mode: "synthetic signed authority", cleanup_verified: true }, null, 2), { mode: 0o600 }); process.stdout.write(JSON.stringify({ status: "PASS", checks: results.length, output }) + "\n");
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","error":"migration_conformance_or_owned_cleanup_failed"}\n'); process.exitCode = 1; });
