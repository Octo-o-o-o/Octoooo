import { execFile, fork } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { executionSchema, executionTables } from "../apps/gateway/src/adapters/execution-schema.js";

import { OwnedPostgresResources } from "./multi-device-owned-postgres.js";
import { LocalSyncReplica } from "./multi-device-sync-replica.js";

const exec = promisify(execFile);
/** Test-only resources have an exclusive name, loopback listener and a recovery record. */
export async function localPostgres(output: string, maximumSeconds: number, poolSize = 32, sqlProfile = false, synchronousReplica = false) {
  const dockerHost = process.env.DOCKER_HOST ?? (await exec("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], { timeout: 10000 })).stdout.trim();
  if (!/^unix:\/\/\//.test(dockerHost)) throw new Error("LOCAL_DOCKER_UNIX_SOCKET_REQUIRED");
  const name = `anyvia-md-load-${randomBytes(6).toString("hex")}`, label = `anyvia.task=${name}`, password = randomBytes(24).toString("hex");
  const resources = new OwnedPostgresResources(name, output);
  const replica = synchronousReplica ? new LocalSyncReplica(output, name) : null;
  const env = join(output, "container.env"); writeFileSync(env, `POSTGRES_PASSWORD=${password}\nPGPASSWORD=${password}\nPOSTGRES_USER=postgres\nPOSTGRES_DB=anyvia_test\n`, { mode: 0o600, flag: "wx" });
  let admin: Pool | undefined, app: Pool | undefined;
  const worker = fork(fileURLToPath(new URL("./multi-device-infra-worker.cjs", import.meta.url)), [name], { env: { ...process.env, DOCKER_HOST: dockerHost }, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  let sequence = 0; const pending = new Map<number, { resolve(value: Record<string, string> | null): void; reject(error: Error): void; timer: NodeJS.Timeout }>();
  worker.on("message", (value: { id: number; error: string | null; stats?: Record<string, string> }) => { const request = pending.get(value.id); if (!request) return; pending.delete(value.id); clearTimeout(request.timer); if (value.error) request.reject(new Error(value.error)); else request.resolve(value.stats ?? null); });
  worker.on("exit", () => { for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error("Infrastructure controller stopped")); } pending.clear(); });
  const control = (kind: "pause" | "unpause" | "stats" | "native" | "logs" | "pause-for") => new Promise<Record<string, string> | null>((resolve, reject) => { const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(new Error("Infrastructure controller deadline")); }, 25000); pending.set(id, { resolve, reject, timer }); worker.send({ id, kind, ...(kind === "pause-for" ? { duration_ms: 500 } : {}) }); });
  const fault = async (kind: "pause" | "unpause") => { await control(kind); };
  const timeout = setTimeout(() => { void resources.close().catch(() => {}); void replica?.resource.close().catch(() => {}); }, maximumSeconds * 1000);
  const close = async () => { clearTimeout(timeout); if (worker.connected) { try { const logs = await control("logs"); if (logs?.log) writeFileSync(join(output, "postgres-runtime.log"), logs.log.replaceAll(password, "[redacted]"), { mode: 0o600, flag: "wx" }); } catch { /* Exact resource cleanup still proceeds. */ } worker.disconnect(); } await app?.end(); await admin?.end(); await replica?.closeStandby(); await resources.close(); await replica?.closeNetwork(); };
  try {
    await resources.prepare(); resources.launching();
    await replica?.prepareNetwork();
    await exec("docker", ["run", "--detach", "--rm", "--name", name, "--label", label, "--env-file", env, ...(replica ? ["--network", replica.network] : []), ...resources.mountArgs(), "--publish", "127.0.0.1::5432", "postgres:17.11-alpine", "-c", "max_connections=180", "-c", "shared_buffers=512MB", "-c", "max_wal_size=4GB", "-c", "checkpoint_completion_target=0.9", "-c", "track_wal_io_timing=on", ...(sqlProfile ? ["-c", "shared_preload_libraries=pg_stat_statements", "-c", "pg_stat_statements.track_planning=on", "-c", "pg_stat_statements.track=all", "-c", "track_io_timing=on"] : [])], { timeout: 30000 }); await resources.capture();
    const port = Number((await exec("docker", ["port", name, "5432/tcp"], { timeout: 5000 })).stdout.trim().split(":").at(-1));
    const connection = { host: "127.0.0.1", port, database: "anyvia_test", password, connectionTimeoutMillis: 5000, max: poolSize };
    admin = new Pool({ ...connection, user: "postgres" }); admin.on("error", () => {});
    const deadline = Date.now() + 30000;
    for (;;) { try { await admin.query("SELECT 1"); break; } catch { if (Date.now() > deadline) throw new Error("Local PostgreSQL startup deadline"); await new Promise(resolve => setTimeout(resolve, 1000)); } }
    await admin.query(executionSchema("postgres"));
    if (sqlProfile) await admin.query("CREATE EXTENSION pg_stat_statements");
    await admin.query(`CREATE ROLE anyvia_app LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; GRANT USAGE ON SCHEMA collaboration TO anyvia_app; GRANT SELECT ON collaboration.schema_version TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.synchronous_ready() TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.advance_clock(text,text,bigint,boolean) TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.acquire_authority(text,text,boolean,boolean) TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.acquire_authority_batch(text,text[],boolean,boolean) TO anyvia_app; GRANT SELECT,UPDATE ON collaboration.tenant_guard TO anyvia_app; GRANT SELECT,INSERT,UPDATE ON collaboration.clock_floor TO anyvia_app; ${Object.keys(executionTables).map(table => `GRANT SELECT,INSERT,UPDATE ON collaboration.${table} TO anyvia_app;`).join(" ")}`);
    app = new Pool({ ...connection, user: "anyvia_app" }); app.on("error", () => {});
    await replica?.start(admin, env, connection);
    const stats = async () => await control("stats");
    return { name, label, admin, app, close, fault, stats, nativeStats: async () => await control("native"), replica, pauseFor: async () => await control("pause-for") };
  } catch (error) { await close(); throw error; }
}

export async function localTls(directory: string) {
  const openssl = async (args: string[]) => { await exec("openssl", args, { cwd: directory, timeout: 10000 }); };
  await openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt", "-days", "1", "-subj", "/CN=Anyvia local load CA"]);
  for (const kind of ["server", "client"]) {
    writeFileSync(join(directory, `${kind}.ext`), kind === "server" ? "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n" : "extendedKeyUsage=clientAuth\n", { mode: 0o600 });
    await openssl(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", `${kind}.key`, "-out", `${kind}.csr`, "-subj", `/CN=${kind}`]);
    await openssl(["x509", "-req", "-in", `${kind}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", `${kind}.crt`, "-days", "1", "-extfile", `${kind}.ext`]);
  }
  return { ca: readFileSync(join(directory, "ca.crt")), key: readFileSync(join(directory, "server.key")), cert: readFileSync(join(directory, "server.crt")), clientKey: readFileSync(join(directory, "client.key")), clientCert: readFileSync(join(directory, "client.crt")) };
}
