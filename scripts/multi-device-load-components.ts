import type { LoadActiveSql } from "./multi-device-load-targeted-waits.js";
import { AsyncLocalStorage } from "node:async_hooks";
import type { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Pool, PoolClient } from "pg";
import type { ExecutionDatabase, TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";

type Histogram = { count: number; sum: number; max: number; buckets: number[] };
type Admission = { requested: number; entered: number };
type AdmissionDatabase = { pool: Pool; withAuthoritySlot<T>(run: () => Promise<T>, interactive?: () => boolean): Promise<T> };
type UnitContext = { tenant: string; requests: string[]; unit_ids: string[]; group_id: string };
type UnitObservation = { unit_id: string; tenant: string; request: string; label: string; requested_at: number; selected_at?: number; slot_requested_at?: number; slot_entered_at?: number; group_id?: string; applied_at?: number; business_clock?: number; returned_at?: number; phases?: Record<string, number>; tasks?: string[]; effects?: string[]; client_request_ids?: string[]; row_counts?: Record<string, number> };
type DiagnosticDatabase = AdmissionDatabase & ExecutionDatabase & {
  freshClockTransaction<T>(scope: TxScope, plan: TransactionPlan<T>, admission: number): Promise<T>;
  groupedUnits(tenant: string, units: Array<{ scope: TxScope; plan: TransactionPlan<unknown> }>): Promise<void>;
  executeUnit(...args: unknown[]): Promise<unknown>;
  borrowedTransaction<T>(scope: TxScope, plan: TransactionPlan<T>, admission?: number): Promise<T>;
  readRowsUnbatched(...args: unknown[]): Promise<unknown>;
  recordMeasure(plan: TransactionPlan<unknown>, phases: Record<string, number>): void;
};
const marker = "SELECT extract(epoch FROM clock_timestamp())*1000 AS __anyvia_load_observation_ms__,pg_backend_pid() AS __anyvia_load_observation_pid__";
const phase = (sql: string) => sql.startsWith("SELECT pg_advisory_lock(") ? "writer-open" : sql.startsWith("SELECT observed_at,high_water") ? "floor-read-open" : sql.startsWith("SELECT clock_scope,observed_at,high_water") ? "group-floor" : sql.startsWith("COMMIT") ? "final-commit" : sql.startsWith("EXECUTE anyvia_final_write_") || sql.startsWith("WITH w0") ? "original-write" : sql.startsWith("PREPARE ") ? "prepare" : sql.startsWith("BEGIN ") ? "group-or-metadata-open" : sql.startsWith("SET CONSTRAINTS") ? "advance-read" : sql.startsWith("SELECT * FROM (") ? "fallback-read" : sql.startsWith("SET LOCAL") || sql.startsWith("SAVEPOINT") || sql.startsWith("RELEASE SAVEPOINT") ? "unit-open" : sql.startsWith("ROLLBACK") ? "rollback" : sql.startsWith("SELECT pg_advisory_unlock") ? "unlock" : "other";

export function splitLoadAdmission(total: number, slot: number): { tenant: number; global: number } {
  const global = Math.min(Math.max(0, total), Math.max(0, slot));
  return { tenant: Math.max(0, total - global), global };
}
function percentile(row: Histogram, fraction: number): number {
  let count = 0; const target = Math.ceil(row.count * fraction);
  for (const [index, value] of row.buckets.entries()) { count += value ?? 0; if (count >= target) return index <= 2048 ? index * 2 : 4096 * 2 ** ((index - 2048) / 16); }
  return row.max;
}

/** Explicit diagnostic only. Adds server-end markers to simple-protocol calls;
 * no statement, authorization, lock or durable commit is skipped/reordered. */
export class LoadWaitComponents {
  constructor(private readonly detailTenants: readonly string[] = [], private readonly backendProbe = false) {}
  private readonly admission = new AsyncLocalStorage<Admission>();
  private readonly context = new AsyncLocalStorage<UnitContext>();
  private readonly units = new Map<string, UnitObservation>();
  private readonly observedPlans = new WeakMap<object, UnitObservation>();
  private nextUnit = 0;
  private nextGroup = 0;
  private nextCall = 0;
  private readonly activeSql = new Map<number, LoadActiveSql>();
  activeCalls(): LoadActiveSql[] { return [...this.activeSql.values()]; }
  private readonly values = new Map<string, Histogram>();
  private readonly slowCalls: Array<Record<string, unknown>> = [];
  private readonly fallbacks: Array<Record<string, unknown>> = [];
  private readonly clockRegressions: Array<{ phase: string; pid: number; received_at: number; observed_at: number; high_water: number }> = [];
  private slowCallOverflow = false;
  private enabled = false;
  private overflow = false;
  private observationFailure = false;
  get complete(): boolean { return !this.overflow && !this.slowCallOverflow && !this.observationFailure; }
  start(): void { this.enabled = true; }
  unitId(plan: object): string | undefined { return this.observedPlans.get(plan)?.unit_id; }
  private withUnits<T>(scopes: TxScope[], plans: object[], run: () => Promise<T>): Promise<T> {
    const existing = this.context.getStore();
    if (existing) return run();
    const group_id = String(++this.nextGroup), selected = performance.now(), wall = Date.now(), slot = this.admission.getStore();
    const observed = plans.flatMap(plan => this.observedPlans.has(plan) ? [this.observedPlans.get(plan)!] : []);
    for (const row of observed) { row.selected_at = wall; row.group_id = group_id; if (slot) { row.slot_requested_at = wall - (selected - slot.requested); row.slot_entered_at = wall - (selected - slot.entered); } }
    return this.context.run({ tenant: scopes[0]!.tenant, requests: scopes.map(scope => scope.requestId), unit_ids: observed.map(row => row.unit_id), group_id }, run);
  }
  private record(name: string, value: number): void {
    if (!this.enabled || !Number.isFinite(value)) return;
    if (!this.values.has(name) && this.values.size >= 256) { this.overflow = true; return; }
    const row = this.values.get(name) ?? { count: 0, sum: 0, max: 0, buckets: [] }; this.values.set(name, row);
    const positive = Math.max(0, value), index = positive <= 4096 ? Math.ceil(positive / 2) : 2048 + Math.ceil(Math.log2(positive / 4096) * 16);
    row.count++; row.sum += value; row.max = Math.max(row.max, value); row.buckets[index] = (row.buckets[index] ?? 0) + 1;
  }
  measure(label: string, phases: Record<string, number>): void {
    const slot = this.admission.getStore();
    if (slot && phases.admission !== undefined) {
      const split = splitLoadAdmission(phases.admission, slot.entered - slot.requested);
      this.record(`${label}:tenant-admission`, split.tenant); this.record(`${label}:global-admission`, split.global);
    }
    this.record(`${label}:original-execution`, phases.total!);
  }
  install(value: unknown): void {
    const database = value as DiagnosticDatabase, original = database.withAuthoritySlot.bind(database);
    database.withAuthoritySlot = <T>(run: () => Promise<T>, interactive?: () => boolean): Promise<T> => {
      const requested = performance.now();
      return original(() => this.admission.run({ requested, entered: performance.now() }, run), interactive);
    };
    const transact = database.transact.bind(database);
    database.transact = async <T>(scope: TxScope, plan: TransactionPlan<T>): Promise<T> => {
      if (!this.enabled || !this.detailTenants.includes(scope.tenant)) return transact(scope, plan);
      if (this.units.size >= 30000) { this.overflow = true; return transact(scope, plan); }
      const row: UnitObservation = { unit_id: String(++this.nextUnit), tenant: scope.tenant, request: scope.requestId, label: (plan.metadataOnly ? "hint:" : plan.readOnly ? "read:" : "write:") + plan.reads.map(read => read.name).join("+"), requested_at: Date.now() };
      this.units.set(row.unit_id, row);
      const observed: TransactionPlan<T> = { ...plan, apply: (rows, time) => {
        row.applied_at = Date.now(); row.business_clock = time;
        const result = plan.apply(rows, time), writes = result.writes;
        row.row_counts = Object.fromEntries([...rows].map(([name, values]) => [name, values.length]));
        row.tasks = [...new Set([...plan.reads.filter(read => read.table === "tasks").flatMap(read => rows.get(read.name) ?? []), ...writes.filter(write => write.table === "tasks").map(write => write.value)].map(task => task.id))].slice(0, 128);
        row.effects = [...new Set([...rows.get("effect") ?? [], ...rows.get("effects") ?? [], ...writes.filter(write => write.table === "effects").map(write => write.value)].map(effect => effect.id))].slice(0, 32);
        row.client_request_ids = writes.filter(write => write.table === "tasks" && write.expectedRevision === null).map(write => String(write.value.client_request_id));
        return result;
      } };
      this.observedPlans.set(observed, row);
      this.observedPlans.set(plan, row);
      try { return await transact(scope, observed); } finally { row.returned_at = Date.now(); }
    };
    const fresh = database.freshClockTransaction.bind(database);
    database.freshClockTransaction = <T>(scope: TxScope, plan: TransactionPlan<T>, admission: number): Promise<T> => this.withUnits([scope], [plan], () => fresh(scope, plan, admission));
    const borrowed = database.borrowedTransaction.bind(database);
    database.borrowedTransaction = <T>(scope: TxScope, plan: TransactionPlan<T>, admission?: number): Promise<T> => this.withUnits([scope], [plan], () => borrowed(scope, plan, admission));
    const grouped = database.groupedUnits.bind(database);
    database.groupedUnits = (tenant, units) => this.withUnits(units.map(unit => unit.scope), units.map(unit => unit.plan), () => grouped(tenant, units));
    const execute = database.executeUnit.bind(database);
    database.executeUnit = (...args) => execute(...args);
    const fallback = database.readRowsUnbatched.bind(database);
    database.readRowsUnbatched = async (...args) => { const context = this.context.getStore(), at = Date.now(); try { return await fallback(...args); } finally { if (this.enabled && context && this.detailTenants.includes(context.tenant)) { if (this.fallbacks.length < 30000) this.fallbacks.push({ ...context, requested_at: at, returned_at: Date.now() }); else this.overflow = true; } } };
    const measure = database.recordMeasure.bind(database);
    database.recordMeasure = (plan, phases) => { const row = this.observedPlans.get(plan); if (row) row.phases = { ...phases }; measure(plan, phases); };
    const attached = new WeakSet<PoolClient>();
    const attach = (client: PoolClient) => {
      if (attached.has(client)) return; attached.add(client);
      let readyAt = 0, transaction = "I";
      let active: { bytes: number; chunks: number; first_data_at?: number; last_data_at?: number; parse_ms: number; chunk_start: number; ready_at?: number } | undefined;
      (client as unknown as { connection: EventEmitter }).connection.on("readyForQuery", (message: { status: string }) => { readyAt = performance.now(); transaction = message.status; });
      const stream = (client as unknown as { connection: { stream: EventEmitter } }).connection.stream;
      stream.prependListener("data", (chunk: Buffer) => { if (!active) return; active.bytes += chunk.length; active.chunks++; active.first_data_at ??= Date.now(); active.last_data_at = Date.now(); active.chunk_start = performance.now(); });
      stream.on("data", () => { if (active) active.parse_ms += performance.now() - active.chunk_start; });
      (client as unknown as { connection: EventEmitter }).connection.on("readyForQuery", () => { if (active) active.ready_at = Date.now(); });
      const query = client.query.bind(client);
      client.query = ((...args: Parameters<typeof query>) => {
        const sql = typeof args[0] === "string" ? args[0] : "", category = phase(sql), dispatched = performance.now(), requestedAt = Date.now(), context = this.context.getStore();
        if (this.enabled && readyAt && transaction === "T") this.record(`client-think:${category}`, dispatched - readyAt);
        if (!this.enabled) return query(...args);
        const detailed = !!context && this.detailTenants.includes(context.tenant);
        const marked = detailed && Number(args.length) === 1 && !!sql;
        // Test-owned PG only. The probe reads this very backend's cumulative
        // scheduler counters, bracketing the original SQL without an observer
        // connection or a timing guess from a neighbouring statement. Never
        // prefix recovery SQL in an aborted transaction.
        const probed = marked && this.backendProbe && transaction !== "E" && category !== "rollback";
        const probe = "SELECT collaboration.load_backend_probe() AS __anyvia_backend_probe__";
        const begin = probed ? /^BEGIN\b[^;]*;/u.exec(sql)?.[0] : undefined;
        const instrumented = probed ? begin ? `${begin} ${probe}; ${sql.slice(begin.length)}` : `${probe}; ${sql}` : sql;
        const io = { bytes: 0, chunks: 0, parse_ms: 0, chunk_start: 0 } as NonNullable<typeof active>; active = io;
        // No extended-protocol/parameterized call is rewritten. The trailing
        // SELECT is read-only; restore the original Result/Result[] shape.
        const tagged = detailed && this.backendProbe && !!sql;
        const callId = tagged ? `${process.pid}.${++this.nextCall}` : undefined;
        const pid = Number((client as unknown as { processID: number }).processID);
        if (callId) this.activeSql.set(pid, { call_id: callId, pid, tenant: context!.tenant, group_id: context!.group_id, unit_ids: context!.unit_ids, phase: category, requested_at: requestedAt });
        const originalSql = marked ? `${instrumented}; ${marker}${probed ? "; " + probe : ""}` : sql;
        const send = query as unknown as (...values: unknown[]) => Promise<unknown>;
        const pending = (tagged ? send(`/*anyvia_load:${callId}*/ ${originalSql}`, ...args.slice(1)) : marked ? query(originalSql) : query(...args)) as unknown as Promise<unknown>;
        return pending.then(value => {
          const received = performance.now(), wall = Date.now(), results = value as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
          const observation = marked && Array.isArray(results) ? results.at(probed ? -2 : -1)?.rows[0] : undefined;
          const startProbe = probed ? results[begin ? 1 : 0]?.rows[0]?.__anyvia_backend_probe__ as { pid: number; at_ms: number; sched: string } | undefined : undefined;
          const endProbe = probed ? results.at(-1)?.rows[0]?.__anyvia_backend_probe__ as typeof startProbe : undefined;
          if (probed && (!startProbe || !endProbe || startProbe.pid !== endProbe.pid)) { this.observationFailure = true; throw new Error("Load backend probe missing"); }
          const original = marked ? probed && begin ? [results[0]!, ...results.slice(2, -2)] : results.slice(probed ? 1 : 0, probed ? -2 : -1) : results;
          if (marked && (!observation || observation.__anyvia_load_observation_ms__ === undefined)) { this.observationFailure = true; throw new Error("Load observation marker missing"); }
          if (observation) for (const result of original) for (const row of result.rows) {
            if (row.observed_at !== undefined && row.high_water !== undefined && Number(row.observed_at) < Number(row.high_water) && this.clockRegressions.length < 1000) this.clockRegressions.push({ phase: category, pid: Number(observation.__anyvia_load_observation_pid__), received_at: wall, observed_at: Number(row.observed_at), high_water: Number(row.high_water) });
          }
          this.record(`wire:${category}`, received - dispatched);
          if (observation) this.record(`server-end-to-client:${category}`, wall - Number(observation.__anyvia_load_observation_ms__));
          if (detailed) {
            if (this.slowCalls.length < 120000) this.slowCalls.push({ call_id: callId, phase: category, pid: Number((client as unknown as { processID: number }).processID), ...context!, requested_at: requestedAt, received_at: wall, wire_ms: received - dispatched, ...io, ready_to_callback_ms: io.ready_at === undefined ? undefined : wall - io.ready_at, ...(observation ? { server_end_at: Number(observation.__anyvia_load_observation_ms__), server_end_to_client_ms: wall - Number(observation.__anyvia_load_observation_ms__) } : {}), ...(startProbe && endProbe ? { backend_probe: { start: startProbe, end: endProbe } } : {}) });
            else this.slowCallOverflow = true;
          }
          if (!marked) return value;
          return original.length === 1 ? original[0] : original;
        }).finally(() => { if (active === io) active = undefined; if (this.activeSql.get(pid)?.call_id === callId) this.activeSql.delete(pid); });
      }) as typeof client.query;
    };
    database.pool.on("connect", attach);
    for (const client of (database.pool as unknown as { _clients: PoolClient[] })._clients) attach(client);
  }
  stop(output: string): void {
    this.enabled = false;
    writeFileSync(output, JSON.stringify({ scope: "diagnostic only; every SQL call for declared tenants, actual slot/group boundaries, original request/unit IDs, PID and socket bytes/parser intervals. Shared group time is never divided into individual critical paths. Server-end to client includes response transport and scheduling, not just Node CPU. No SQL/content/credentials retained", detail_tenants: this.detailTenants, observation_failure: this.observationFailure, units: [...this.units.values()], overflow: this.overflow, slow_call_threshold_ms: 0, slow_call_overflow: this.slowCallOverflow, slow_calls: this.slowCalls, fallbacks: this.fallbacks, clock_regressions: this.clockRegressions, metrics: Object.fromEntries([...this.values].map(([name, row]) => [name, { count: row.count, mean_ms: row.sum / row.count, max_ms: row.max, p95_upper_ms: percentile(row, 0.95), p99_upper_ms: percentile(row, 0.99) }])) }, null, 2), { mode: 0o600, flag: "wx" });
  }
}
