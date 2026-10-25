import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, openSync, closeSync, writeSync, fsyncSync, fstatSync, constants, readSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { Pool } from "pg";
import { canonicalHost, HostError, identifier, decimal } from "@anyvia/contracts/host";
import { strictSourceJson } from "@anyvia/contracts/source-delivery";
import { integrationOpaqueToken } from "@anyvia/contracts/integration-digest";
import { entityColumns, executionTables, executionSchema,executionDrainPendingIntegration,executionIndexLegacyIntegrationReceipts, EXECUTION_SCHEMA_VERSION } from "./execution-schema.js";
import type { ExecutionTable, StoredEntity } from "../modules/execution/ports/database.js";
export type MigrationStore = { engine: "sqlite"; path: string } | { engine: "postgres"; pool: Pool };
interface ArchiveRow { tenant_id: string; id: string; revision: string; created_at: string; data: string }
export interface ExecutionArchive { format: "anyvia.execution.archive/1"; id: string; schema: number; engine: string; frozen: false; tenants: string[]; files: Array<{ name: string; sha256: string; count: number }>; key_material_included: false }
const archiveVersions = [1, 2, 3, 4, 5, EXECUTION_SCHEMA_VERSION];
const tablesForArchive = (schema: number): ExecutionTable[] => (Object.keys(executionTables) as ExecutionTable[]).filter(table => (schema >= 2 || table !== "integration_receipt_outbox") && (schema >= 4 || table !== "integration_query_cursors"));
/** Bounded, UTF-8/duplicate-key checked rows from one unchanged no-follow file handle. */
async function* archiveRows(path: string, expected: ExecutionArchive["files"][number]): AsyncGenerator<Record<string, unknown>> {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const before = fstatSync(fd); if (!before.isFile() || before.nlink !== 1) { closeSync(fd); throw new HostError("INVALID_REQUEST"); }
  const hash = createHash("sha256"); let pending = Buffer.alloc(0), count = 0;
  const buffer = Buffer.alloc(65536);
  try {
    for (;;) {
      const length = readSync(fd, buffer); if (!length) break; const bytes = Buffer.from(buffer.subarray(0, length)); hash.update(bytes); pending = Buffer.concat([pending, bytes]);
      for (;;) { const end = pending.indexOf(10); if (end < 0) break; if (!end || end > 16 * 1048576) throw new HostError("CAPACITY_EXHAUSTED"); const row = strictSourceJson(pending.subarray(0, end)); if (!row || typeof row !== "object" || Array.isArray(row)) throw new HostError("INVALID_REQUEST"); pending = pending.subarray(end + 1); count++; yield row as Record<string, unknown>; }
      if (pending.byteLength > 16 * 1048576) throw new HostError("CAPACITY_EXHAUSTED");
    }
    const after = fstatSync(fd);
    if (pending.length || count !== expected.count || hash.digest("hex") !== expected.sha256 || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw new HostError("IDEMPOTENCY_CONFLICT");
  } finally { closeSync(fd); }
}
/** One consistent database snapshot; encrypted payloads and every original identity remain byte exact. */
export async function exportExecution(store: MigrationStore, tenants: string[], directory: string): Promise<ExecutionArchive> {
  if (!tenants.length || new Set(tenants).size !== tenants.length) throw new HostError("INVALID_REQUEST"); tenants.forEach(identifier); mkdirSync(directory, { recursive: false, mode: 0o700 });
  const sqlite = store.engine === "sqlite" ? new Database(store.path, { readonly: true, fileMustExist: true }) : null; const client = store.engine === "postgres" ? await store.pool.connect() : null;
  const manifest: ExecutionArchive = { format: "anyvia.execution.archive/1", id: randomUUID(), schema: EXECUTION_SCHEMA_VERSION, engine: store.engine, frozen: false, tenants, files: [], key_material_included: false };
  try {
    if (sqlite) sqlite.exec("BEGIN"); else await client!.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const versions=sqlite?sqlite.prepare('SELECT version FROM collaboration_schema_version').all() as Array<{version:number}>:(await client!.query('SELECT version FROM collaboration.schema_version')).rows as Array<{version:number}>;
    if(versions.length!==1||!archiveVersions.includes(versions[0]!.version))throw new HostError('PROTOCOL_INCOMPATIBLE');
    manifest.schema=versions[0]!.version;
    for (const tenant of tenants) {
      if (client) await client.query("SELECT set_config('anyvia.tenant',$1,true)", [tenant]);
      for (const table of ["tenant_guard", "clock_floor", ...tablesForArchive(manifest.schema)]) {
        const name = `${createHash("sha256").update(tenant).digest("hex")}.${table}.jsonl`, fd = openSync(join(directory, name), "wx", 0o600), hash = createHash("sha256"); let count = 0;
        const emit = (row: Record<string, unknown>) => { for (const key of ["revision", "created_at", "high_water"]) if (row[key] !== undefined) row[key] = String(row[key]); const bytes = Buffer.from(canonicalHost(row) + "\n"); hash.update(bytes); let offset = 0; while (offset < bytes.length) { const written = writeSync(fd, bytes, offset); if (!written) throw new HostError("CAPACITY_EXHAUSTED"); offset += written; } count++; };
        try {
          if (sqlite) for (const row of sqlite.prepare(`SELECT ${table in executionTables ? "tenant_id,id,CAST(revision AS TEXT) AS revision,CAST(created_at AS TEXT) AS created_at,data" : "*"} FROM collaboration_${table} WHERE tenant_id=? ORDER BY ${table === "tenant_guard" ? "tenant_id" : table === "clock_floor" ? "clock_scope,authority_id" : "id"}`).iterate(tenant)) emit(row as Record<string, unknown>);
          else { await client!.query(`DECLARE export_rows NO SCROLL CURSOR FOR SELECT ${table in executionTables ? "tenant_id,id,revision::text,created_at::text,data" : "*"} FROM collaboration.${table} WHERE tenant_id=$1 ORDER BY ${table === "tenant_guard" ? "tenant_id" : table === "clock_floor" ? "clock_scope,authority_id" : "id"}`, [tenant]); for (;;) { const rows = await client!.query("FETCH FORWARD 1000 FROM export_rows"); for (const row of rows.rows) emit(row); if (rows.rows.length < 1000) break; } await client!.query("CLOSE export_rows"); }
          fsyncSync(fd);
        } finally { closeSync(fd); }
        if (table === "tenant_guard" && count !== 1) throw new HostError("TENANT_MISMATCH"); manifest.files.push({ name, sha256: hash.digest("hex"), count });
      }
    }
    if (sqlite) sqlite.exec("COMMIT"); else await client!.query("COMMIT");
    const manifestFd = openSync(join(directory, "manifest.json"), "wx", 0o600); try { writeFileSync(manifestFd, canonicalHost(manifest) + "\n"); fsyncSync(manifestFd); } finally { closeSync(manifestFd); }
    if (process.platform !== "win32") { const parent = openSync(directory, "r"); try { fsyncSync(parent); } finally { closeSync(parent); } }
    return manifest;
  } catch (error) { try { if (sqlite?.inTransaction) sqlite.exec("ROLLBACK"); if (client) await client.query("ROLLBACK"); } catch { /* partial archive stays private and has no successful manifest */ } throw error; }
  finally { sqlite?.close(); client?.release(); }
}
/** Offline import always quarantines the destination. It never grants writing authority or decrypts content. */
export async function importExecution(store: MigrationStore, directory: string): Promise<{ state: "quarantined"; archive: string; tables: number }> {
  const manifestFd = openSync(join(directory, "manifest.json"), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); let manifest: ExecutionArchive; try { const stat = fstatSync(manifestFd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576) throw new HostError("INVALID_REQUEST"); manifest = strictSourceJson(readFileSync(manifestFd)) as ExecutionArchive; } finally { closeSync(manifestFd); } if (manifest.format !== "anyvia.execution.archive/1" || !archiveVersions.includes(manifest.schema) || manifest.key_material_included !== false) throw new HostError("PROTOCOL_INCOMPATIBLE"); if (!Array.isArray(manifest.tenants) || !manifest.tenants.length || manifest.tenants.length > 1000 || new Set(manifest.tenants).size !== manifest.tenants.length || !Array.isArray(manifest.files) || manifest.files.some(file => !Number.isSafeInteger(file.count) || file.count < 0 || !/^[0-9a-f]{64}$/u.test(file.sha256))) throw new HostError("INVALID_REQUEST"); manifest.tenants.forEach(identifier);
  const archiveTables = tablesForArchive(manifest.schema);
  const expected = manifest.tenants.flatMap(tenant => ["tenant_guard", "clock_floor", ...archiveTables].map(table => `${createHash("sha256").update(tenant).digest("hex")}.${table}.jsonl`)); if (expected.length !== manifest.files.length || new Set(manifest.files.map(file => file.name)).size !== expected.length || manifest.files.some(file => !expected.includes(file.name))) throw new HostError("IDEMPOTENCY_CONFLICT");
  const sqlite = store.engine === "sqlite" ? new Database(store.path, { readonly: false, fileMustExist: true }) : null; const client = store.engine === "postgres" ? await store.pool.connect() : null;
  try {
    if (sqlite) { sqlite.pragma("foreign_keys=ON"); sqlite.exec("BEGIN IMMEDIATE"); } else await client!.query("BEGIN");
    const versions=sqlite?sqlite.prepare('SELECT version FROM collaboration_schema_version').all() as Array<{version:number}>:(await client!.query('SELECT version FROM collaboration.schema_version')).rows as Array<{version:number}>;
    if(versions.length!==1||versions[0]!.version!==EXECUTION_SCHEMA_VERSION)throw new HostError('PROTOCOL_INCOMPATIBLE');
    for (const tenant of manifest.tenants) {
      if (client) await client.query("SELECT set_config('anyvia.tenant',$1,true)", [tenant]);
      const occupied = sqlite ? sqlite.prepare("SELECT 1 FROM collaboration_tenant_guard WHERE tenant_id=?").get(tenant) : (await client!.query("SELECT 1 FROM collaboration.tenant_guard WHERE tenant_id=$1", [tenant])).rows[0]; if (occupied) throw new HostError("IDEMPOTENCY_CONFLICT");
      for (const table of ["tenant_guard", "clock_floor", ...archiveTables]) {
        const file = manifest.files.find(file => file.name === `${createHash("sha256").update(tenant).digest("hex")}.${table}.jsonl`)!;
        for await (const item of archiveRows(join(directory, file.name), file)) {
          const row = item as ArchiveRow & Record<string, unknown>; const allowed = table in executionTables ? ["tenant_id", "id", "revision", "created_at", "data"] : table === "tenant_guard" ? ["tenant_id", "high_water", "authority_id", "quarantined"] : ["tenant_id", "clock_scope", "authority_id", "high_water"]; if (Object.keys(row).length !== allowed.length || Object.keys(row).some(key => !allowed.includes(key))) throw new HostError("INVALID_REQUEST"); if (row.tenant_id !== tenant) throw new HostError("TENANT_MISMATCH"); let fields: Record<string, unknown>;
          if (table in executionTables) { if (typeof row.data !== "string" || typeof row.id !== "string" || typeof row.revision !== "string" || typeof row.created_at !== "string") throw new HostError("INVALID_REQUEST"); decimal(row.revision); decimal(row.created_at); const value = strictSourceJson(Buffer.from(row.data)) as StoredEntity; if (!value || typeof value !== "object" || Array.isArray(value)) throw new HostError("INVALID_REQUEST"); if (table === "instances" && value.provider === "octodesk") integrationOpaqueToken(row.id); else identifier(row.id); if (value.id !== row.id || value.revision !== row.revision) throw new HostError("IDEMPOTENCY_CONFLICT"); fields = { ...row,data:canonicalHost(value), ...entityColumns(table as ExecutionTable, value) }; }
          else { if (typeof row.authority_id !== "string" || typeof row.high_water !== "string") throw new HostError("INVALID_REQUEST"); identifier(row.authority_id); decimal(row.high_water); if (table === "clock_floor" && (typeof row.clock_scope !== "string" || row.clock_scope.length > 300) || table === "tenant_guard" && ![0, 1].includes(Number(row.quarantined))) throw new HostError("INVALID_REQUEST"); fields = { ...row, ...(table === "tenant_guard" ? { quarantined: 1 } : {}) }; }
          const columns = Object.keys(fields), values = Object.values(fields); if (sqlite) sqlite.prepare(`INSERT INTO collaboration_${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`).run(...values);
          else await client!.query(`INSERT INTO collaboration.${table}(${columns.join(",")}) VALUES(${columns.map((_, i) => `$${i + 1}`).join(",")})`, values);
        }
      }
      if(manifest.schema===1){if(sqlite)sqlite.prepare(executionIndexLegacyIntegrationReceipts('sqlite',true)).run(tenant);else await client!.query(executionIndexLegacyIntegrationReceipts('postgres',true),[tenant]);}
      if(sqlite)sqlite.prepare(executionDrainPendingIntegration('sqlite',true)).run(tenant);else await client!.query(executionDrainPendingIntegration('postgres',true),[tenant]);
      if (sqlite) { const row = sqlite.prepare("SELECT data FROM collaboration_tenants WHERE tenant_id=? AND id=?").get(tenant, tenant) as { data: string }; const data = JSON.parse(row.data); data.quarantined = true; data.revision = (BigInt(data.revision) + 1n).toString(); sqlite.prepare("UPDATE collaboration_tenants SET data=?,revision=? WHERE tenant_id=? AND id=?").run(canonicalHost(data), data.revision, tenant, tenant); }
      else { const row = (await client!.query("SELECT data FROM collaboration.tenants WHERE tenant_id=$1 AND id=$1", [tenant])).rows[0]; const data = JSON.parse(row.data); data.quarantined = true; data.revision = (BigInt(data.revision) + 1n).toString(); await client!.query("UPDATE collaboration.tenants SET data=$1,revision=$2 WHERE tenant_id=$3 AND id=$3", [canonicalHost(data), data.revision, tenant]); }
    }
    if (sqlite) sqlite.exec("COMMIT"); else await client!.query("COMMIT"); return { state: "quarantined", archive: manifest.id, tables: manifest.files.length };
  } catch (error) { try { if (sqlite?.inTransaction) sqlite.exec("ROLLBACK"); if (client) await client.query("ROLLBACK"); } catch { /* require original target reconciliation before another import */ } throw error; }
  finally { sqlite?.close(); client?.release(); }
}
export function createMigrationSqlite(path: string): void { const db = new Database(path); try { db.exec(executionSchema("sqlite")); } finally { db.close(); } }
