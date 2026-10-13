import { HostPrepareQueue } from "../apps/gateway/src/adapters/host-transport/prepare-queue.js";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Session } from "node:inspector/promises";
import { createPrivateKey, randomUUID, X509Certificate } from "node:crypto";
import { TLSSocket } from "node:tls";
import { Pool } from "pg";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { HostDirectory } from "../apps/gateway/src/modules/execution/application/host-directory.js";
import { CollaborationService } from "../apps/gateway/src/modules/execution/application/collaboration.js";
import { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { ExecutionServer } from "../apps/gateway/src/adapters/host-transport/server.js";
import { HostDeliveryReader } from "../apps/gateway/src/adapters/host-transport/delivery.js";
import { hostDigest, signTicket } from "../protocol/src/host-ticket.js";

async function main() {
  const path = process.argv[2]!; if (!path || statSync(path).mode & 0o077) throw new Error("Private load configuration required");
  const config = JSON.parse(readFileSync(path, "utf8")); config.replica = Number(process.argv[3] ?? "0"); const keys = new ScopedKeyring(), tenants = config.tenants as string[];
  const runtimeSamples: unknown[] = [], schedulerSamples: unknown[] = [], delay = monitorEventLoopDelay({ resolution: 20 }); delay.enable();
  let previousCpu = process.cpuUsage(), previousTime = performance.now();
  for (const entry of config.keys) keys.unlock({ id: `load-key-${entry.tenant}`, tenant: entry.tenant, owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: Buffer.from(entry.key, "base64") });
  const metrics: Record<string, { count: number; total_ms: number; max_ms: number; phases: Record<string, number> }> = {};
  const database = new PostgresExecutionDatabase(new Pool({ ...config.connection, max: config.pool_max ?? 40 }), false, Date.now, (label, phases) => { const row = metrics[label] ??= { count: 0, total_ms: 0, max_ms: 0, phases: {} }; row.count++; row.total_ms += phases.total!; row.max_ms = Math.max(row.max_ms, phases.total!); for (const [name, time] of Object.entries(phases)) row.phases[name] = (row.phases[name] ?? 0) + time; }); await database.verifyRuntime();
  const originalTransact = database.transact.bind(database);
  database.transact = async (scope, plan) => {
    const before = performance.now();
    const result = await originalTransact(scope, plan);
    if (plan.metadataOnly && plan.reads.some(read => read.name === "waiting") && schedulerSamples.length < 10000) {
      const scan = result as { pending: Array<{ id: string; created_at: number }>; queue: { task: { id: string; created_at: number } } | null };
      schedulerSamples.push({ at: Date.now(), tenant: scope.tenant, duration_ms: performance.now() - before, pending_count: scan.pending.length, selected_task: scan.queue?.task.id ?? null, selected_age_ms: scan.queue ? Date.now() - scan.queue.task.created_at : null });
    }
    if (!plan.readOnly && plan.reads.some(read => read.name === "rootBudget") && plan.reads.some(read => read.name === "nodes")) {
      const placed = result as { id?: unknown; state?: unknown; node_id?: unknown } | null;
      if (placed?.state === "reserved" && typeof placed.id === "string" && typeof placed.node_id === "string") process.send?.({ type: "placement-commit", task: placed.id, at: Date.now() });
    }
    return result;
  };
  const signing = createPrivateKey(config.signing), encryption = new ScopedPayloadEncryption(keys), transactions = new ExecutionTransactions(database, encryption, { digest: hostDigest, sign: ticket => signTicket(ticket, "load-key", signing) }), directory = new HostDirectory(database);
  const tls = Object.fromEntries(Object.entries(config.tls).map(([name, bytes]) => [name, Buffer.from(String(bytes), "base64")])) as Record<string, Buffer>;
  const fingerprint = new X509Certificate(tls.clientCert!).fingerprint256; let origin = ""; const revokedForTest = new Set<string>();
  
  const server = new ExecutionServer({ key: tls.key!, cert: tls.cert!, ca: tls.ca! }, { ...(config.cross_hub ? { prepareQueue: new HostPrepareQueue(database) } : {}), schedule: tenant => scheduler?.wake(tenant), receiptWake: tenant => scheduler?.wakeCompletion(tenant), controlFailure: (code, context) => process.send?.({ type: "failure", code, expected: ["FENCE_STALE", "AUTH_REVOKED"].includes(code) && (context?.superseded_socket === true || revokedForTest.has(`${context?.tenant}:${context?.node}`)), kind: context?.kind, tenant: context?.tenant, node: context?.node, at: Date.now() }), transactions, directory, delivery: new HostDeliveryReader(database, encryption), collaboration: new CollaborationService(database, hostDigest, { append: async () => { throw new Error("No recovery authority in load fixture"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) }),
    sessions: { authenticate: async tenant => { if (!tenants.includes(tenant)) throw new Error("Unknown load tenant"); return { tenant, actor: "alice", device: "device-a", sessionId: "fixture-session", csrf: "load-csrf", strongAuthAt: Date.now() }; }, csrf: (session, token, from) => { if (session.csrf !== token || from !== origin) throw new Error("Invalid load CSRF"); }, logout: async () => {}, rotate: async () => "load-cookie", begin: async () => { throw new Error("Synthetic identity only"); }, callback: async () => { throw new Error("Synthetic identity only"); } },
    nodeIdentity: async request => { const tenant = String(request.headers["x-load-tenant"]), node = String(request.headers["x-load-node"]); if (!(request.socket instanceof TLSSocket) || !request.socket.authorized || request.socket.getPeerCertificate().fingerprint256 !== fingerprint || !tenants.includes(tenant) || !/^node-(a|[0-9]+)$/.test(node)) throw new Error("Invalid simulated identity"); return { tenant, node, generation: "1", certificateThumbprint: fingerprint }; }, resolveEffectActor: async () => "alice" });
  const address = await server.start("127.0.0.1", 0); origin = `https://127.0.0.1:${address.port}`;
  const scheduler = new ExecutionScheduler(database, transactions, { prepare: (tenant, node, draft) => server.requestPrepare(tenant, node, draft), isLocal: (tenant, node) => server.hasLocalNode(tenant, node) }, tenants, `load-worker-${config.seed}-${config.replica}`, Date.now);
  await database.subscribeWake((tenant, node, tasks) => { server.wake(tenant, node); if (tasks.length) for (const task of tasks) scheduler.wakeTask(tenant, task); else if (node === null) scheduler.wake(tenant); });
  const profile = config.profile ? new Session() : null; if (profile) profile.connect();
  let profiling = false;
  const sampleTimer = setInterval(() => { const now = performance.now(), cpu = process.cpuUsage(); runtimeSamples.push({ at: Date.now(), cpu_cores: (cpu.user + cpu.system - previousCpu.user - previousCpu.system) / ((now - previousTime) * 1000), event_loop_p95_ms: delay.percentile(95) / 1e6, event_loop_max_ms: delay.max / 1e6, rss_bytes: process.memoryUsage().rss, pool: { total: database.pool.totalCount, idle: database.pool.idleCount, waiting: database.pool.waitingCount } }); previousCpu = cpu; previousTime = now; delay.reset(); }, 2000); sampleTimer.unref();
  let stopped = false; const stop = async () => { if (stopped) return; stopped = true; await scheduler.stop(); await server.stop(); if (profiling && profile) { const result = await profile.post("Profiler.stop"); writeFileSync(join(dirname(path), `gateway-${config.replica}.cpuprofile`), JSON.stringify(result.profile)); } profile?.disconnect(); clearInterval(sampleTimer); delay.disable(); writeFileSync(join(dirname(path), `gateway-${config.replica}-runtime.json`), JSON.stringify({ runtime: runtimeSamples, scheduler: schedulerSamples }, null, 2)); keys.close(); await database.close(); };
  process.on("message", (request: { id: number; kind: string; tenant?: string; node?: string }) => { void (async () => {
    if (request.kind === "start") { if (profile && !profiling) { await profile.post("Profiler.enable"); await profile.post("Profiler.start"); profiling = true; } scheduler.start(); } else if (request.kind === "revoke") { await directory.revoke({ tenant: request.tenant!, actor: "alice", device: null, service: true, requestId: randomUUID(), observedAt: Date.now() }, request.node!); revokedForTest.add(`${request.tenant}:${request.node}`); process.send?.({ type: "revoked-commit", tenant: request.tenant, node: request.node, at: Date.now() }); } else if (request.kind === "stop") await stop(); else throw new Error("Unknown load control");
    process.send?.({ type: "reply", id: request.id, ok: true, metrics, rss_bytes: process.memoryUsage().rss }); if (request.kind === "stop") process.exit(0);
  })().catch(() => process.send?.({ type: "reply", id: request.id, ok: false })); });
  process.once("SIGTERM", () => { void stop().finally(() => process.exit(0)); }); process.once("disconnect", () => { void stop().finally(() => process.exit(0)); });
  process.send?.({ type: "ready", origin });
}
void main().catch(() => { process.send?.({ type: "failed" }); process.exitCode = 1; });
