import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, lstatSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { OwnedPostgresResources } from "./multi-device-owned-postgres.js";
import { executionTables } from "../apps/gateway/src/adapters/execution-schema.js";

const exec = promisify(execFile);
export class LocalSyncReplica {
  private networkId: string | null = null;
  private networkAttempted = false;
  private pool: Pool | undefined;
  private password: string | undefined;
  readonly network: string;
  readonly resource: OwnedPostgresResources;
  constructor(private readonly output: string, readonly primary: string, restoring = false) {
    if (!/^anyvia-md-load-[a-f0-9]{12}$/.test(primary)) throw new Error("FIXTURE_ID_INVALID");
    this.network = primary + "-replication";
    const directory = join(output, "standby");
    if (restoring) this.resource = OwnedPostgresResources.restore(directory);
    else { mkdirSync(directory, { mode: 0o700 }); this.resource = new OwnedPostgresResources(`anyvia-md-pg-${randomBytes(6).toString("hex")}`, directory); this.record(); }
  }
  private record(): void {
    const temporary = join(this.output, `.replica-${randomBytes(6).toString("hex")}`);
    writeFileSync(temporary, JSON.stringify({ format: "anyvia.local-sync-replica/1", primary: this.primary, network: this.network, network_id: this.networkId, network_attempted: this.networkAttempted }, null, 2), { mode: 0o600, flag: "wx", flush: true });
    renameSync(temporary, join(this.output, "replica-recovery.json"));
  }
  static restore(output: string, primary: string): LocalSyncReplica | null {
    const path = join(output, "replica-recovery.json"); if (!existsSync(path)) return null;
    const stat = lstatSync(path); if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 8192 || stat.uid !== process.getuid?.() || stat.mode & 0o077) throw new Error("FIXTURE_RECOVERY_INVALID");
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (value.format !== "anyvia.local-sync-replica/1" || value.primary !== primary || value.network !== primary + "-replication" || typeof value.network_attempted !== "boolean" || value.network_id !== null && !/^[a-f0-9]{64}$/.test(value.network_id)) throw new Error("FIXTURE_RECOVERY_INVALID");
    const result = new LocalSyncReplica(output, primary, true); result.networkId = value.network_id; result.networkAttempted = value.network_attempted; return result;
  }
  async prepareNetwork(): Promise<void> {
    if ((await exec("docker", ["network", "ls", "--filter", `name=^${this.network}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim()) throw new Error("FIXTURE_NETWORK_ALREADY_EXISTS");
    this.networkAttempted = true; this.record();
    this.networkId = (await exec("docker", ["network", "create", "--label", `anyvia.task=${this.primary}`, this.network], { timeout: 15000 })).stdout.trim();
    if (!/^[a-f0-9]{64}$/.test(this.networkId)) throw new Error("FIXTURE_NETWORK_ID_INVALID"); this.record();
  }
  async start(admin: Pool, env: string, connection: Record<string, unknown>): Promise<void> {
    this.password = String(connection.password);
    await exec("docker", ["exec", this.primary, "sh", "-c", "printf 'host replication postgres 0.0.0.0/0 scram-sha-256\\n' >> /var/lib/postgresql/data/pg_hba.conf"], { timeout: 10000 });
    await admin.query("SELECT pg_reload_conf()");
    await this.resource.prepare(); this.resource.launching();
    const bootstrap = `chown postgres:postgres /var/lib/postgresql/data && chmod 0700 /var/lib/postgresql/data && gosu postgres pg_basebackup -h ${this.primary} -U postgres -D /var/lib/postgresql/data -R -X stream -c fast && exec gosu postgres postgres -D /var/lib/postgresql/data -c max_connections=180 -c shared_buffers=512MB -c max_wal_size=4GB -c checkpoint_completion_target=0.9`;
    await exec("docker", ["run", "-d", "--name", this.resource.name, "--label", `anyvia.task=${this.resource.name}`, "--network", this.network, "--env-file", env, "--publish", "127.0.0.1::5432", ...this.resource.mountArgs(), "--entrypoint", "sh", "postgres:17.11-alpine", "-c", bootstrap], { timeout: 30000 });
    await this.resource.capture();
    const port = Number((await exec("docker", ["port", this.resource.name, "5432/tcp"], { timeout: 5000 })).stdout.trim().split(":").at(-1));
    this.pool = new Pool({ ...connection, port, user: "postgres", max: 2 }); this.pool.on("error", () => {});
    const deadline = Date.now() + 30000;
    let lastCode = "not_in_recovery";
    for (;;) { try { if ((await this.pool.query("SELECT pg_is_in_recovery() AS ready")).rows[0].ready) break; } catch (error) { lastCode = String((error as { code?: string }).code ?? "connection_error"); } if (Date.now() >= deadline) { writeFileSync(join(this.output, "standby-startup.json"), JSON.stringify({ port, last_code: lastCode }), { mode: 0o600 }); throw new Error("SYNC_REPLICA_START_DEADLINE"); } await new Promise(resolve => setTimeout(resolve, 1000)); }
    await admin.query("ALTER SYSTEM SET synchronous_standby_names='*'"); await admin.query("SELECT pg_reload_conf()");
    for (;;) { if ((await admin.query("SELECT collaboration.synchronous_ready() AS ready")).rows[0].ready) break; if (Date.now() >= deadline) throw new Error("SYNC_REPLICA_ADMISSION_DEADLINE"); await new Promise(resolve => setTimeout(resolve, 1000)); }
  }
  async prove(admin: Pool): Promise<Record<string, unknown>> {
    const lsn = (await admin.query("SELECT pg_current_wal_flush_lsn()::text AS lsn")).rows[0].lsn;
    const deadline = Date.now() + 30000;
    while (!(await this.pool!.query("SELECT pg_last_wal_replay_lsn()>=$1::pg_lsn AS ready", [lsn])).rows[0].ready) { if (Date.now() >= deadline) throw new Error("SYNC_REPLICA_REPLAY_DEADLINE"); await new Promise(resolve => setTimeout(resolve, 100)); }
    const hashes = async (pool: Pool) => {
      const client = await pool.connect(), result: Record<string, { rows: number; sha256: string }> = {};
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        for (const table of [...Object.keys(executionTables), "tenant_guard", "clock_floor"]) {
          const order = table === "tenant_guard" ? "tenant_id" : table === "clock_floor" ? "tenant_id,clock_scope" : "tenant_id,id";
          await client.query(`DECLARE proof_rows NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS data FROM collaboration.${table} t ORDER BY ${order}`);
          const hash = createHash("sha256"); let count = 0;
          for (;;) { const rows = (await client.query("FETCH FORWARD 4000 FROM proof_rows")).rows; if (!rows.length) break; for (const row of rows) { const bytes = Buffer.from(row.data); hash.update(String(bytes.length) + ":"); hash.update(bytes); count++; } }
          await client.query("CLOSE proof_rows"); result[table] = { rows: count, sha256: hash.digest("hex") };
        }
        await client.query("COMMIT"); return result;
      } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    };
    const primary = await hashes(admin), standby = await hashes(this.pool!);
    const mismatch = Object.keys(primary).filter(table => JSON.stringify(primary[table]) !== JSON.stringify(standby[table]));
    if (mismatch.length) {
      const leaseRows = mismatch.includes("scheduler_workers") ? { primary: (await admin.query("SELECT tenant_id,id,revision,created_at,expires_at,data FROM collaboration.scheduler_workers ORDER BY tenant_id,id")).rows, standby: (await this.pool!.query("SELECT tenant_id,id,revision,created_at,expires_at,data FROM collaboration.scheduler_workers ORDER BY tenant_id,id")).rows } : undefined;
      writeFileSync(join(this.output, "replica-convergence.json"), JSON.stringify({ status: "FAIL", confirmed_wal_lsn: lsn, mismatch, primary, standby, scheduler_hint_rows: leaseRows }, null, 2), { mode: 0o600 }); throw new Error("SYNC_REPLICA_CONTENT_MISMATCH");
    }
    return { status: "PASS", confirmed_wal_lsn: lsn, hashes: primary, mode: "actual local streaming synchronous flush; all original tables, guard and clock floor compared after stopping writers" };
  }
  async closeStandby(): Promise<void> {
    const log = join(this.output, "standby-runtime.log");
    if (this.password && !existsSync(log)) { try { const result = await exec("docker", ["logs", this.resource.name], { timeout: 10000, maxBuffer: 32768 }); writeFileSync(log, (result.stdout + result.stderr).replaceAll(this.password, "[redacted]"), { mode: 0o600, flag: "wx" }); } catch { /* Ownership-based cleanup still proceeds. */ } }
    await this.pool?.end(); await this.resource.close();
  }
  async closeNetwork(): Promise<void> {
    const found = (await exec("docker", ["network", "ls", "--filter", `name=^${this.network}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim();
    if (found) {
      const value = JSON.parse((await exec("docker", ["network", "inspect", this.network, "--format", '{"id":{{json .Id}},"task":{{json (index .Labels "anyvia.task")}}}'], { timeout: 10000 })).stdout);
      if (!this.networkAttempted || value.task !== this.primary || this.networkId && value.id !== this.networkId) throw new Error("FIXTURE_NETWORK_OWNERSHIP_UNVERIFIED");
      await exec("docker", ["network", "rm", value.id], { timeout: 15000 });
    }
    this.record();
  }
}
