import { LoadControlCost } from "./multi-device-load-cost.js";
import { LoadWaitComponents } from "./multi-device-load-components.js";
import { LoadChainEvidence } from "./multi-device-load-chain.js";
import { LoadPathEvidence } from "./multi-device-load-path.js";
import { HostPrepareQueue } from "../apps/gateway/src/adapters/host-transport/prepare-queue.js";
import { readFileSync, statSync, writeFileSync, createReadStream, existsSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Session } from "node:inspector/promises";
import { createPrivateKey, randomUUID, X509Certificate } from "node:crypto";
import { TLSSocket } from "node:tls";
import { Pool } from "pg";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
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
  const components = config.wait_profile ? new LoadWaitComponents(tenants.slice(50, 54), config.capacity_profile === true) : undefined;
  const phaseWindows = new Map<number, Record<string, { count: number; sum: Record<string, number>; max: Record<string, number> }>>(); let waitProfileStarted = 0, waitProfileOverflow = false;
  const queueSamples: unknown[] = [];
  const database = new PostgresExecutionDatabase(new Pool({ ...config.connection, max: config.pool_max ?? 40, ...(config.wait_profile ? { application_name: `load-gateway-${config.replica}` } : {}) }), config.synchronous_replica === true, Date.now, (label, phases) => { const row = metrics[label] ??= { count: 0, total_ms: 0, max_ms: 0, phases: {} }; row.count++; row.total_ms += phases.total!; row.max_ms = Math.max(row.max_ms, phases.total!); for (const [name, time] of Object.entries(phases)) row.phases[name] = (row.phases[name] ?? 0) + time;
    components?.measure(label, phases);
    if (config.wait_profile && waitProfileStarted) {
      const at = Math.floor(Date.now() / 100) * 100;
      if (!phaseWindows.has(at) && phaseWindows.size >= 12000) { waitProfileOverflow = true; return; }
      const window = phaseWindows.get(at) ?? {}; phaseWindows.set(at, window);
      const entry = window[label] ??= { count: 0, sum: {}, max: {} }; entry.count++;
      for (const [key, value] of Object.entries(phases)) { entry.sum[key] = (entry.sum[key] ?? 0) + value; entry.max[key] = Math.max(entry.max[key] ?? 0, value); }
    }
  }); await database.verifyRuntime();
  const controlCost = config.control_cost_profile ? new LoadControlCost(config.cost_population_profile === true) : undefined; controlCost?.install(database);
  components?.install(database);
  const chainEvidence = config.wait_profile ? new LoadChainEvidence(plan => components?.unitId(plan)) : undefined; chainEvidence?.install(database);
  const pathEvidence = config.wait_profile ? new LoadPathEvidence(tenants.slice(50, 54)) : undefined;
  const originalTransact = database.transact.bind(database);
  const preparedScopes = new WeakMap<object, { attempt_id: string; binding_digest: string; prepared_at: number }>();
  const admissionFailureDetails: Record<string, { count: number; min_clock_delta_ms: number; max_clock_delta_ms: number }> = {};
  database.transact = async (scope, plan) => {
    const before = performance.now();
    const prepared = preparedScopes.get(scope);
    const observedPlan = prepared ? { ...plan, apply: (rows: Parameters<typeof plan.apply>[0], time: number) => {
      try { return plan.apply(rows, time); } catch (error) {
        if ((error as { code?: string }).code === "TARGET_CHANGED") {
          const task = rows.get("task")?.[0], attempt = rows.get("attempts")?.find(row => row.id === task?.attempt_id);
          const reason = prepared.prepared_at > time ? "prepare_clock_future" : prepared.prepared_at + 5000 < time ? "prepare_expired_in_queue" : prepared.attempt_id !== attempt?.id ? "attempt_changed" : attempt?.unresolved !== 1 ? "attempt_closed" : "binding_or_state_changed";
          const delta = prepared.prepared_at - time, row = admissionFailureDetails[reason] ??= { count: 0, min_clock_delta_ms: delta, max_clock_delta_ms: delta }; row.count++; row.min_clock_delta_ms = Math.min(row.min_clock_delta_ms, delta); row.max_clock_delta_ms = Math.max(row.max_clock_delta_ms, delta);
        }
        throw error;
      }
    } } : plan;
    const result = await originalTransact(scope, observedPlan);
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
  pathEvidence?.watchTransactions(transactions);
  const heartbeatSamples: Array<{ at: number; items: number; ms: number }> = [], heartbeatNodes = new Set<string>();
  const heartbeatBatch = directory.heartbeatBatch.bind(directory);
  directory.heartbeatBatch = async (scope, items) => { const before=performance.now();try{return await heartbeatBatch(scope,items);}finally{for(const item of items)heartbeatNodes.add(`${scope.tenant}:${item.node}`);if(heartbeatSamples.length<100000)heartbeatSamples.push({at:Date.now(),items:items.length,ms:performance.now()-before});} };
  const admissionFailures: Record<string, Record<string, number>> = {};
  const observedTransactions = transactions as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const name of ["reservePlacement", "taskPreparation", "authorizeAndRecordDelivery"]) {
    const original = observedTransactions[name]!;
    observedTransactions[name] = async (...args) => { if (name === "authorizeAndRecordDelivery") preparedScopes.set(args[0] as object, args[3] as { attempt_id: string; binding_digest: string; prepared_at: number }); try { return await original.apply(transactions, args); } catch (error) { const code = String((error as { code?: string }).code ?? "INTERNAL_ERROR"), counts = admissionFailures[name] ??= {}; counts[code] = (counts[code] ?? 0) + 1; throw error; } finally { preparedScopes.delete(args[0] as object); } };
  }
  const tls = Object.fromEntries(Object.entries(config.tls).map(([name, bytes]) => [name, Buffer.from(String(bytes), "base64")])) as Record<string, Buffer>;
  const fingerprint = new X509Certificate(tls.clientCert!).fingerprint256; let origin = "";

  const delivery = new HostDeliveryReader(database, encryption); chainEvidence?.watchDelivery(delivery);
  const retirementWitnesses: unknown[] = []; let retirementOverflow = false;
  const server = new ExecutionServer({ key: tls.key!, cert: tls.cert!, ca: tls.ca! }, { ...(config.cross_hub ? { prepareQueue: new HostPrepareQueue(database) } : {}), schedule: tenant => scheduler?.wake(tenant), receiptWake: tenant => scheduler?.wakeCompletion(tenant), controlRetirement: witness => { if (retirementWitnesses.length < 100000) retirementWitnesses.push(witness); else retirementOverflow = true; }, controlFailure: (code, context) => process.send?.({ type: "failure", code, expected: ["FENCE_STALE", "AUTH_REVOKED"].includes(code) && context?.superseded_socket === true, kind: context?.kind, tenant: context?.tenant, node: context?.node, at: context?.observed_at, completed_at: Date.now() }), transactions, directory, delivery, collaboration: new CollaborationService(database, hostDigest, { append: async () => { throw new Error("No recovery authority in load fixture"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) }),
    sources: new ExecutionSources(database, encryption),
    ...(config.browser_paint ? { staticResponse: async (request, response) => { const path = new URL(request.url ?? "/", "https://localhost").pathname; if (!path.startsWith("/execution/")) return false; const root = resolve("apps/web/dist/execution"), file = resolve(root, "." + path.slice(10), path.endsWith("/") ? "index.html" : ""), within = relative(root, file); if (within.startsWith("..") || isAbsolute(within) || !existsSync(file)) return false; response.setHeader("cache-control", "no-store"); response.setHeader("content-type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); createReadStream(file).pipe(response); return true; } } : {}),
    sessions: { authenticate: async tenant => { if (!tenants.includes(tenant)) throw new Error("Unknown load tenant"); return { tenant, actor: "alice", device: "device-a", sessionId: "fixture-session", csrf: "load-csrf", strongAuthAt: Date.now() }; }, csrf: (session, token, from) => { if (session.csrf !== token || from !== origin) throw new Error("Invalid load CSRF"); }, logout: async () => {}, rotate: async () => "load-cookie", begin: async () => { throw new Error("Synthetic identity only"); }, callback: async () => { throw new Error("Synthetic identity only"); } },
    nodeIdentity: async request => { const tenant = String(request.headers["x-load-tenant"]), node = String(request.headers["x-load-node"]); if (!(request.socket instanceof TLSSocket) || !request.socket.authorized || request.socket.getPeerCertificate().fingerprint256 !== fingerprint || !tenants.includes(tenant) || !/^node-(a|[0-9]+)$/.test(node)) throw new Error("Invalid simulated identity"); return { tenant, node, generation: "1", certificateThumbprint: fingerprint }; }, resolveEffectActor: async () => "alice" });
  const address = await server.start("127.0.0.1", 0); origin = `https://127.0.0.1:${address.port}`;
  const scheduler = new ExecutionScheduler(database, transactions, { prepare: (tenant, node, draft) => server.requestPrepare(tenant, node, draft), isLocal: (tenant, node) => server.hasLocalNode(tenant, node) }, tenants, `load-worker-${config.seed}-${config.replica}`, Date.now);
  pathEvidence?.watchScheduler(scheduler); pathEvidence?.watchHub(server, delivery);
  await database.subscribeWake((tenant, node, tasks) => { server.wake(tenant, node); if (tasks.length) for (const task of tasks) scheduler.wakeTask(tenant, task); else if (node === null) scheduler.wake(tenant); });
  const profile = config.profile ? new Session() : null; if (profile) profile.connect();
  let profiling = false;
  const sampleTimer = setInterval(() => { const now = performance.now(), cpu = process.cpuUsage(); runtimeSamples.push({ at: Date.now(), cpu_cores: (cpu.user + cpu.system - previousCpu.user - previousCpu.system) / ((now - previousTime) * 1000), event_loop_p95_ms: delay.percentile(95) / 1e6, event_loop_max_ms: delay.max / 1e6, rss_bytes: process.memoryUsage().rss, pool: { total: database.pool.totalCount, idle: database.pool.idleCount, waiting: database.pool.waitingCount } }); previousCpu = cpu; previousTime = now; delay.reset(); }, 2000); sampleTimer.unref();
  const queueTimer = config.wait_profile ? setInterval(() => {
    if (!waitProfileStarted) return;
    if (config.capacity_profile && process.connected) process.send?.({ type: "active-sql", calls: components?.activeCalls() ?? [] });
    if (queueSamples.length >= 12000) { waitProfileOverflow = true; return; }
    const state = database as unknown as { waitingAuthoritative: number; authoritativeActive: number; authoritativeWaiters: unknown[]; unitQueues: Map<string, unknown[]>; metadataActive: number; metadataWaiters: unknown[]; leaseActive: number; leaseWaiters: unknown[]; pendingWake: Map<string, unknown>; wakeDrain?: Promise<void> };
    queueSamples.push({ at: Date.now(), waiting_units: state.waitingAuthoritative, active_tenants: state.authoritativeActive, global_waiters: state.authoritativeWaiters.length, tenant_queues: [...state.unitQueues.values()].map(queue => queue.length), metadata_active: state.metadataActive, metadata_waiters: state.metadataWaiters.length, lease_active: state.leaseActive, lease_waiters: state.leaseWaiters.length, pool_waiters: database.pool.waitingCount, notification_pending_hints: state.pendingWake.size, notification_drain_active: !!state.wakeDrain });
  }, 100) : undefined; queueTimer?.unref();
  const costTimer = config.cost_population_profile ? setInterval(() => { process.send?.({ type: "cost-population", at: Date.now(), calls: controlCost?.activeCalls() ?? [] }); }, 100) : undefined; costTimer?.unref();
  let stopped = false; const stop = async () => { if (stopped) return; stopped = true; await scheduler.stop(); await server.stop(); if (profiling && profile) { const result = await profile.post("Profiler.stop"); writeFileSync(join(dirname(path), `gateway-${config.replica}.cpuprofile`), JSON.stringify(result.profile)); } profile?.disconnect(); clearInterval(sampleTimer); clearInterval(queueTimer); clearInterval(costTimer); components?.stop(join(dirname(path), `gateway-${config.replica}-components.json`)); if (config.wait_profile) writeFileSync(join(dirname(path), `gateway-${config.replica}-waits.json`), JSON.stringify({ scope: "100ms client admission snapshots and completed-original-unit phase aggregates; no authority or workload modification", started_at: waitProfileStarted, overflow: waitProfileOverflow, queues: queueSamples, phases: [...phaseWindows].map(([at, labels]) => ({ at, labels })) }), { mode: 0o600, flag: "wx" }); delay.disable(); writeFileSync(join(dirname(path), `gateway-${config.replica}-runtime.json`), JSON.stringify({ runtime: runtimeSamples, scheduler: schedulerSamples, metrics, admissionFailures, admissionFailureDetails, heartbeat: { observed_nodes: heartbeatNodes.size, samples: heartbeatSamples } }, null, 2)); keys.close(); await database.close(); writeFileSync(join(dirname(path), `gateway-${config.replica}-retirements.json`), JSON.stringify({ scope: "Authenticated old heartbeat connections retired only after an original committed transaction observed a newer epoch; original arrival retained; no lease renewal or error reclassification", overflow: retirementOverflow, witnesses: retirementWitnesses }), { mode: 0o600, flag: "wx" }); chainEvidence?.stop(join(dirname(path), `gateway-${config.replica}-chain.json`)); pathEvidence?.stop(join(dirname(path), `gateway-${config.replica}-path.json`)); };
  process.on("message", (request: { id: number; kind: string; tenant?: string; node?: string }) => { void (async () => {
    if (request.kind === "cost-snapshot") {
      if (!controlCost || !/^(control-before-start|control-before-end|business-start|business-offered|business-complete|control-after-end)$/.test(request.tenant ?? "")) throw new Error("Invalid cost boundary");
      writeFileSync(join(dirname(path), `gateway-${config.replica}-cost-${request.tenant}.json`), JSON.stringify({ ...controlCost.snapshot(), metrics }, null, 2), { mode: 0o600, flag: "wx" });
    } else if (request.kind === "start") { waitProfileStarted = Date.now(); components?.start(); pathEvidence?.start(); if (profile && !profiling) { await profile.post("Profiler.enable"); await profile.post("Profiler.start"); profiling = true; } scheduler.start(); } else if (request.kind === "revoke") { await directory.revoke({ tenant: request.tenant!, actor: "alice", device: null, service: true, requestId: randomUUID(), observedAt: Date.now() }, request.node!); process.send?.({ type: "revoked-commit", tenant: request.tenant, node: request.node, at: Date.now() }); } else if (request.kind === "stop") await stop(); else throw new Error("Unknown load control");
    process.send?.({ type: "reply", id: request.id, ok: true, observation_complete: !retirementOverflow && !waitProfileOverflow && (components?.complete ?? true) && (chainEvidence?.complete ?? true) && (pathEvidence?.complete ?? true), metrics, rss_bytes: process.memoryUsage().rss }); if (request.kind === "stop") process.exit(0);
  })().catch(() => process.send?.({ type: "reply", id: request.id, ok: false })); });
  process.once("SIGTERM", () => { void stop().finally(() => process.exit(0)); }); process.once("disconnect", () => { void stop().finally(() => process.exit(0)); });
  process.send?.({ type: "ready", origin });
}
void main().catch(() => { process.send?.({ type: "failed" }); process.exitCode = 1; });
