import { randomUUID, createHash, createPublicKey, verify } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { canonicalHost, HostError, identifier } from "@anyvia/contracts/host";
import type { MigrationStore, ExecutionArchive } from "./execution-migration.js";
import { entityColumns } from "./execution-schema.js";
import type { ExecutionTable } from "../modules/execution/ports/database.js";
import type { RecoveryAnchor } from "../modules/execution/ports/security.js";
import { exportExecution } from "./execution-migration.js";
import { recoveryFile } from "./host-transport/remote-recovery.js";
import { verifyHandoffExclusion, type HandoffExclusionPort } from "./handoff-exclusion.js";
import type { HandoffAuthorization } from "../modules/execution/ports/migration.js";
export type { HandoffAuthorization } from "../modules/execution/ports/migration.js";
const exec = promisify(execFile);
export function verifyHandoff(envelope: { authorization: HandoffAuthorization; signature: string }, authorityKey: string, now = Date.now()): HandoffAuthorization {
  const a = envelope.authorization, key = createPublicKey(recoveryFile(authorityKey, false));
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(canonicalHost(a)), key, Buffer.from(envelope.signature, "base64url")) || a.format !== "anyvia.exclusive-handoff/1" || !Number.isSafeInteger(a.issued_at) || !Number.isSafeInteger(a.expires_at) || a.issued_at > now || a.expires_at <= now || a.expires_at - a.issued_at > 300000 || a.old_issuer_disabled !== true || !/^sha256:[0-9a-f]{64}$/.test(a.archive_digest) || a.source_authority === a.target_authority) throw new HostError("RESTORE_QUARANTINED");
  [a.id, a.tenant, a.source_authority, a.target_authority, a.fresh_owner, a.archive_id].forEach(identifier); return a;
}
/** No PID is killed by this tool. SQLite handoff needs every old writer already
 * stopped; PG disables only the explicitly selected constrained app role. */
export async function freezeExecution(store: MigrationStore, tenant: string, appRole?: string | string[]): Promise<{ authority: string; frozen_at: number; writer_exclusion: string }> {
  identifier(tenant); const now = Date.now();
  if (store.engine === "sqlite") {
    const result = await exec(process.platform === "darwin" ? "/usr/sbin/lsof" : "lsof", ["-t", "--", store.path], { timeout: 10000 }).catch(error => { if (error.code === 1) return { stdout: "" }; throw new HostError("CAPABILITY_UNVERIFIED"); });
    if (result.stdout.trim()) throw new HostError("DELIVERY_UNKNOWN");
    const db = new Database(store.path, { fileMustExist: true }); try { return db.transaction(() => { const guard = db.prepare("SELECT authority_id FROM collaboration_tenant_guard WHERE tenant_id=?").get(tenant) as { authority_id: string } | undefined; const row = db.prepare("SELECT data,revision FROM collaboration_tenants WHERE tenant_id=? AND id=?").get(tenant, tenant) as { data: string; revision: number } | undefined; if (!guard || !row) throw new HostError("TENANT_MISMATCH"); const data = JSON.parse(row.data); data.quarantined = true; data.authority_epoch = (BigInt(data.authority_epoch) + 1n).toString(); data.revision = (BigInt(row.revision) + 1n).toString(); db.prepare("UPDATE collaboration_tenant_guard SET quarantined=1 WHERE tenant_id=?").run(tenant); db.prepare("UPDATE collaboration_tenants SET data=?,revision=? WHERE tenant_id=? AND id=?").run(canonicalHost(data), data.revision, tenant, tenant); return { authority: guard.authority_id, frozen_at: now, writer_exclusion: "kernel-open-handle-empty-plus-persistent-quarantine" }; }).exclusive(); } finally { db.close(); }
  }
  const roles = typeof appRole === "string" ? [appRole] : appRole;
  if (!roles?.length || roles.length > 32 || new Set(roles).size !== roles.length || roles.some(role => !/^[a-z_][a-z0-9_]{0,62}$/.test(role))) throw new HostError("INVALID_REQUEST");
  const client = await store.pool.connect();
  try {
    const configured = (await client.query("SELECT rolname,rolsuper,rolbypassrls,rolname=current_user AS current FROM pg_roles WHERE rolname=ANY($1::text[])", [roles])).rows; if (configured.length !== roles.length || configured.some(role => role.rolsuper || role.rolbypassrls || role.current)) throw new HostError("AUTH_REVOKED");
    const writers = (await client.query(`WITH RECURSIVE reachable(member,roleid) AS (SELECT member,roleid FROM pg_auth_members UNION SELECT r.member,m.roleid FROM reachable r JOIN pg_auth_members m ON m.member=r.roleid)
      SELECT r.rolname FROM pg_roles r WHERE r.rolcanlogin AND r.rolname<>current_user AND NOT r.rolsuper AND (
        EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='collaboration' AND c.relkind='r' AND (has_table_privilege(r.oid,c.oid,'INSERT') OR has_table_privilege(r.oid,c.oid,'UPDATE') OR has_table_privilege(r.oid,c.oid,'DELETE')))
        OR EXISTS(SELECT 1 FROM reachable m JOIN pg_roles target ON target.oid=m.roleid WHERE m.member=r.oid AND target.rolname=ANY($1::text[])))`, [roles])).rows;
    if (writers.some(row => !roles.includes(row.rolname))) throw new HostError("CAPABILITY_UNVERIFIED");
    // No unknown role is changed. All discovered login/SET ROLE writers must be explicit inputs.
    for (const role of roles) await client.query('ALTER ROLE "' + role + '" NOLOGIN');
    await client.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename=ANY($1::text[]) AND pid<>pg_backend_pid()", [roles]);
    if (Number((await client.query("SELECT count(*) AS n FROM pg_stat_activity WHERE usename=ANY($1::text[])", [roles])).rows[0].n)) throw new HostError("DELIVERY_UNKNOWN");
    await client.query("BEGIN"); await client.query("SELECT set_config('anyvia.tenant',$1,true)", [tenant]);
    const row = (await client.query("SELECT authority_id FROM collaboration.tenant_guard WHERE tenant_id=$1 FOR UPDATE", [tenant])).rows[0]; if (!row) throw new HostError("TENANT_MISMATCH");
    await client.query("UPDATE collaboration.tenant_guard SET quarantined=1 WHERE tenant_id=$1", [tenant]); await client.query("UPDATE collaboration.tenants SET data=(data::jsonb || jsonb_build_object('quarantined',true,'revision',(revision+1)::text,'authority_epoch',((data::jsonb->>'authority_epoch')::bigint+1)::text))::text,revision=revision+1 WHERE tenant_id=$1 AND id=$1", [tenant]); await client.query("COMMIT");
    return { authority: row.authority_id, frozen_at: now, writer_exclusion: "constrained-role-nologin-zero-live-sessions-plus-quarantine" };
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; } finally { client.release(); }
}
export async function exportFrozenExecution(store: MigrationStore, tenants: string[], directory: string): Promise<ExecutionArchive> {
  for (const tenant of tenants) {
    const sqlite = store.engine === "sqlite" ? new Database(store.path, { readonly: true, fileMustExist: true }) : null, client = store.engine === "postgres" ? await store.pool.connect() : null;
    try { if (client) { await client.query("BEGIN READ ONLY"); await client.query("SELECT set_config('anyvia.tenant',$1,true)", [tenant]); } const row = sqlite ? sqlite.prepare("SELECT quarantined FROM collaboration_tenant_guard WHERE tenant_id=?").get(tenant) as { quarantined: number } | undefined : (await client!.query("SELECT quarantined FROM collaboration.tenant_guard WHERE tenant_id=$1", [tenant])).rows[0]; if (!row || Number(row.quarantined) !== 1) throw new HostError("RESTORE_QUARANTINED"); if (client) await client.query("COMMIT"); } finally { if (client) { await client.query("ROLLBACK").catch(() => {}); client.release(); } sqlite?.close(); }
  }
  return exportExecution(store, tenants, directory);
}
/** Activate only a quarantined import under fresh signed recovery authority.
 * Old memberships, grants, device/Host credentials and sessions stay disabled.
 * Unresolved tasks retain unknown execution and risk occupancy. */
export async function activateExecution(store: MigrationStore, archiveDirectory: string, envelope: { authorization: HandoffAuthorization; signature: string }, authorityKey: string, cleanupProbe: (allocation: string, incarnation: string, service: string) => Promise<string>, anchor: RecoveryAnchor, exclusion: HandoffExclusionPort): Promise<{ authority: string; fresh_owner: string; state: "requires_fresh_enrollment" }> {
  const a = verifyHandoff(envelope, authorityKey), manifest = recoveryFile(archiveDirectory + "/manifest.json", true);
  const archive = JSON.parse(manifest.toString()) as ExecutionArchive; if (archive.id !== a.archive_id || !archive.tenants.includes(a.tenant) || "sha256:" + createHash("sha256").update(manifest).digest("hex") !== a.archive_digest) throw new HostError("IDEMPOTENCY_CONFLICT");
  const history = await anchor.read(a.tenant); if (!history.complete) throw new HostError("RESTORE_QUARANTINED");
  const deleted = new Set(history.records.filter(record => (record.value as { kind?: string }).kind === "content_deleted").map(record => (record.value as { object_id: string }).object_id));
  const revoked = new Set(history.records.filter(record => (record.value as { kind?: string }).kind === "membership_revoked").map(record => (record.value as { user_id: string }).user_id)); if (revoked.has(a.fresh_owner)) throw new HostError("AUTH_REVOKED");
  const capabilities = new Map<string, string>(); for (const proof of a.cleanup) capabilities.set(proof.allocation, await cleanupProbe(proof.allocation, proof.incarnation, proof.service));
  if (typeof exclusion !== "function") throw new HostError("RESTORE_QUARANTINED");
  const liveExclusion = await exclusion(a); verifyHandoffExclusion(liveExclusion, a, authorityKey);
  verifyHandoff(envelope, authorityKey);
  const sqlite = store.engine === "sqlite" ? new Database(store.path, { fileMustExist: true }) : null, client = store.engine === "postgres" ? await store.pool.connect() : null;
  const table = (name: string) => sqlite ? "collaboration_" + name : "collaboration." + name;
  const changes = (name: string, value: Record<string, unknown>): Record<string, unknown> => {
    if (name === "memberships") return { status: value.role === "cleanup_service" ? "active" : revoked.has(String(value.id)) ? "revoked" : "historical_inactive" };
    if (name === "grants") return { active: (value.operations as string[]).every(operation => ["infrastructure.stop", "infrastructure.delete"].includes(operation)) && a.cleanup.some(proof => proof.service === value.actor_id && value.scope === "infrastructure:" + proof.allocation) && value.active === true };
    if (name === "devices") return { revoked_at: Date.now(), credential_generation: (BigInt(String(value.credential_generation)) + 1n).toString() };
    if (name === "nodes") return { revoked_at: Date.now(), generation: (BigInt(String(value.generation)) + 1n).toString(), connection_epoch: (BigInt(String(value.connection_epoch)) + 1n).toString(), draining: true };
    if (name === "auth_sessions") return { state: "revoked" }; if (name === "vaults") return { locked: true };
    if (name === "streams") return { authority_id: a.target_authority, authorization_generation: (BigInt(String(value.authorization_generation)) + 1n).toString() };
    if (name === "tasks") return !["completed", "failed", "cancelled", "expired"].includes(String(value.state)) ? { state: "unknown", reason: "exclusive_handoff_requires_original_evidence" } : {};
    if (name === "sources" && deleted.has(String(value.id))) return { state: "deleted", body: null, payload: null, request_digest: null };
    if (name === "artifacts" && (deleted.has(String(value.id)) || (value.source_refs as Array<{ id: string }>).some(ref => deleted.has(ref.id)))) return { state: "deleted" };
    return {};
  };
  const checkObligations = (rows: Array<{ data: string }>) => { for (const row of rows) { const obligation = JSON.parse(row.data), proof = a.cleanup.find(proof => proof.allocation === obligation.allocation_id && proof.incarnation === obligation.incarnation && proof.service === obligation.service_principal); if (!proof || capabilities.get(proof.allocation) !== proof.capability_digest) throw new HostError("AUTH_REVOKED"); } };
  const update = (name: string, row: { id: string; revision: string; data: string }, patch: Record<string, unknown>) => {
    const value = { ...JSON.parse(row.data), ...patch, revision: (BigInt(row.revision) + 1n).toString() }, fields = entityColumns(name as ExecutionTable, value), values = [canonicalHost(value), value.revision, ...Object.values(fields), a.tenant, row.id, row.revision];
    const assignments = ["data", "revision", ...Object.keys(fields)].map((field, index) => field + "=$" + (index + 1)).join(",");
    return { value, values, sql: "UPDATE " + table(name) + " SET " + assignments + " WHERE tenant_id=$" + (values.length - 2) + " AND id=$" + (values.length - 1) + " AND revision=$" + values.length };
  };
  const names = ["memberships", "grants", "devices", "nodes", "auth_sessions", "vaults", "streams", "tasks", "sources", "artifacts"];
  try {
    if (sqlite) {
      // No await/thenable in the SQLite internal business transaction.
      sqlite.transaction(() => {
        verifyHandoff(envelope, authorityKey); verifyHandoffExclusion(liveExclusion, a, authorityKey); const guard = sqlite.prepare("SELECT * FROM collaboration_tenant_guard WHERE tenant_id=?").get(a.tenant) as { quarantined: number; authority_id: string } | undefined; if (!guard || guard.quarantined !== 1 || guard.authority_id !== a.source_authority) throw new HostError("RESTORE_QUARANTINED");
        checkObligations(sqlite.prepare("SELECT data FROM collaboration_cleanup_obligations WHERE tenant_id=? AND state='active'").all(a.tenant) as Array<{ data: string }>);
        for (const name of names) { let cursor = ""; for (;;) { const batch = sqlite.prepare("SELECT id,CAST(revision AS TEXT) AS revision,data FROM " + table(name) + " WHERE tenant_id=? AND id>? ORDER BY id LIMIT 1000").all(a.tenant, cursor) as Array<{ id: string; revision: string; data: string }>; for (const raw of batch) { cursor = raw.id; const row = raw as { id: string; revision: string; data: string }, patch = changes(name, JSON.parse(row.data)); if (!Object.keys(patch).length) continue; const statement = update(name, row, patch); if (sqlite.prepare(statement.sql.replace(/\$[0-9]+/g, "?")).run(...statement.values).changes !== 1) throw new HostError("IDEMPOTENCY_CONFLICT"); } if (batch.length < 1000) break; } }
        const owner = canonicalHost({ id: a.fresh_owner, revision: "1", user_id: a.fresh_owner, role: "owner", status: "active", recovery_subject: a.id }); sqlite.prepare("INSERT INTO collaboration_memberships(tenant_id,id,revision,created_at,data,user_id,status) VALUES(?,?,1,?,?,?,'active')").run(a.tenant, a.fresh_owner, Date.now(), owner, a.fresh_owner);
        const tenant = sqlite.prepare("SELECT id,CAST(revision AS TEXT) AS revision,data FROM collaboration_tenants WHERE tenant_id=? AND id=?").get(a.tenant, a.tenant) as { id: string; revision: string; data: string }, statement = update("tenants", tenant, { authority_id: a.target_authority, authority_epoch: "1", quarantined: false, recovery_handoff: a.id, recovery_watermark: history.sequence }); sqlite.prepare(statement.sql.replace(/\$[0-9]+/g, "?")).run(...statement.values);
        verifyHandoffExclusion(liveExclusion, a, authorityKey); sqlite.prepare("UPDATE collaboration_tenant_guard SET authority_id=?,quarantined=0 WHERE tenant_id=?").run(a.target_authority, a.tenant);
      }).exclusive();
    } else {
      await client!.query("BEGIN"); await client!.query("SELECT set_config('anyvia.tenant',$1,true)", [a.tenant]); const guard = (await client!.query("SELECT * FROM collaboration.tenant_guard WHERE tenant_id=$1 FOR UPDATE", [a.tenant])).rows[0]; verifyHandoffExclusion(liveExclusion, a, authorityKey); if (!guard || Number(guard.quarantined) !== 1 || guard.authority_id !== a.source_authority) throw new HostError("RESTORE_QUARANTINED");
      checkObligations((await client!.query("SELECT data FROM collaboration.cleanup_obligations WHERE tenant_id=$1 AND state='active'", [a.tenant])).rows);
      for (const name of names) {
        await client!.query("DECLARE migration_rows NO SCROLL CURSOR FOR SELECT id,revision::text,data FROM " + table(name) + " WHERE tenant_id=$1 ORDER BY id", [a.tenant]);
        for (;;) { const rows = (await client!.query("FETCH FORWARD 1000 FROM migration_rows")).rows; for (const row of rows) { const patch = changes(name, JSON.parse(row.data)); if (Object.keys(patch).length) { const statement = update(name, row, patch); if ((await client!.query(statement.sql, statement.values)).rowCount !== 1) throw new HostError("IDEMPOTENCY_CONFLICT"); } } if (rows.length < 1000) break; } await client!.query("CLOSE migration_rows");
      }
      const owner = canonicalHost({ id: a.fresh_owner, revision: "1", user_id: a.fresh_owner, role: "owner", status: "active", recovery_subject: a.id }); await client!.query("INSERT INTO collaboration.memberships(tenant_id,id,revision,created_at,data,user_id,status) VALUES($1,$2,1,$3,$4,$2,'active')", [a.tenant, a.fresh_owner, Date.now(), owner]);
      const tenant = (await client!.query("SELECT id,revision::text,data FROM collaboration.tenants WHERE tenant_id=$1 AND id=$1", [a.tenant])).rows[0], statement = update("tenants", tenant, { authority_id: a.target_authority, authority_epoch: "1", quarantined: false, recovery_handoff: a.id, recovery_watermark: history.sequence }); await client!.query(statement.sql, statement.values);
      await client!.query("UPDATE collaboration.tenant_guard SET authority_id=$1,quarantined=0 WHERE tenant_id=$2", [a.target_authority, a.tenant]); verifyHandoffExclusion(liveExclusion, a, authorityKey); await client!.query("COMMIT");
    }
    return { authority: a.target_authority, fresh_owner: a.fresh_owner, state: "requires_fresh_enrollment" };
  } catch (error) { if (client) await client.query("ROLLBACK").catch(() => {}); throw error; } finally { sqlite?.close(); client?.release(); }
}
export const migrationRequestId = () => randomUUID();
