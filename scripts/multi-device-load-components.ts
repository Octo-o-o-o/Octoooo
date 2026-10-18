import { AsyncLocalStorage } from "node:async_hooks";
import type { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Pool, PoolClient } from "pg";

type Histogram = { count: number; sum: number; max: number; buckets: number[] };
type Admission = { requested: number; entered: number };
type AdmissionDatabase = { pool: Pool; withAuthoritySlot<T>(run: () => Promise<T>, interactive?: () => boolean): Promise<T> };
const marker = "SELECT extract(epoch FROM clock_timestamp())*1000 AS __anyvia_load_observation_ms__,pg_backend_pid() AS __anyvia_load_observation_pid__";
const phase = (sql: string) => sql.startsWith("SELECT pg_advisory_lock(") ? "writer-open" : sql.startsWith("SELECT observed_at,high_water") ? "floor-read-open" : sql.startsWith("COMMIT;") ? "final-commit" : sql.startsWith("EXECUTE anyvia_final_write_") || sql.startsWith("WITH w0") ? "original-write" : sql.startsWith("BEGIN ") ? "group-or-metadata-open" : "other";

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
  private readonly admission = new AsyncLocalStorage<Admission>();
  private readonly values = new Map<string, Histogram>();
  private readonly slowCalls: Array<{ phase: string; pid: number; requested_at: number; server_end_at: number; received_at: number; wire_ms: number; server_end_to_client_ms: number }> = [];
  private readonly clockRegressions: Array<{ phase: string; pid: number; received_at: number; observed_at: number; high_water: number }> = [];
  private slowCallOverflow = false;
  private enabled = false;
  private overflow = false;
  start(): void { this.enabled = true; }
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
    const database = value as AdmissionDatabase, original = database.withAuthoritySlot.bind(database);
    database.withAuthoritySlot = <T>(run: () => Promise<T>, interactive?: () => boolean): Promise<T> => {
      const requested = performance.now();
      return original(() => this.admission.run({ requested, entered: performance.now() }, run), interactive);
    };
    const attached = new WeakSet<PoolClient>();
    const attach = (client: PoolClient) => {
      if (attached.has(client)) return; attached.add(client);
      let readyAt = 0, transaction = "I";
      (client as unknown as { connection: EventEmitter }).connection.on("readyForQuery", (message: { status: string }) => { readyAt = performance.now(); transaction = message.status; });
      const query = client.query.bind(client);
      client.query = ((...args: Parameters<typeof query>) => {
        const sql = typeof args[0] === "string" ? args[0] : "", category = phase(sql), dispatched = performance.now(), requestedAt = Date.now();
        if (this.enabled && readyAt && transaction === "T") this.record(`client-think:${category}`, dispatched - readyAt);
        if (!this.enabled || Number(args.length) !== 1 || category === "other") return query(...args);
        // No extended-protocol/parameterized call is rewritten. The trailing
        // SELECT is read-only; restore the original Result/Result[] shape.
        return query(`${sql}; ${marker}`).then(value => {
          const received = performance.now(), wall = Date.now(), results = value as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
          const observation = results.at(-1)?.rows[0];
          if (!Array.isArray(results) || !observation || observation.__anyvia_load_observation_ms__ === undefined) throw new Error("Load observation marker missing");
          for (const result of results.slice(0, -1)) for (const row of result.rows) {
            if (row.observed_at !== undefined && row.high_water !== undefined && Number(row.observed_at) < Number(row.high_water) && this.clockRegressions.length < 1000) this.clockRegressions.push({ phase: category, pid: Number(observation.__anyvia_load_observation_pid__), received_at: wall, observed_at: Number(row.observed_at), high_water: Number(row.high_water) });
          }
          this.record(`wire:${category}`, received - dispatched);
          this.record(`server-end-to-client:${category}`, wall - Number(observation.__anyvia_load_observation_ms__));
          if (received - dispatched >= 25) {
            if (this.slowCalls.length < 30000) this.slowCalls.push({ phase: category, pid: Number(observation.__anyvia_load_observation_pid__), requested_at: requestedAt, server_end_at: Number(observation.__anyvia_load_observation_ms__), received_at: wall, wire_ms: received - dispatched, server_end_to_client_ms: wall - Number(observation.__anyvia_load_observation_ms__) });
            else this.slowCallOverflow = true;
          }
          const original = results.slice(0, -1); return original.length === 1 ? original[0] : original;
        });
      }) as typeof client.query;
    };
    database.pool.on("connect", attach);
    for (const client of (database.pool as unknown as { _clients: PoolClient[] })._clients) attach(client);
  }
  stop(output: string): void {
    this.enabled = false;
    writeFileSync(output, JSON.stringify({ scope: "diagnostic only; local tenant/global admission partition; original SQL wire duration; server-end to client includes transport/parsing/event-loop, not just application think; client-think measured after ready-for-query in an open transaction; histogram p95/p99 are upper bounds; no SQL/content/credentials retained", overflow: this.overflow, slow_call_threshold_ms: 25, slow_call_overflow: this.slowCallOverflow, slow_calls: this.slowCalls, clock_regressions: this.clockRegressions, metrics: Object.fromEntries([...this.values].map(([name, row]) => [name, { count: row.count, mean_ms: row.sum / row.count, max_ms: row.max, p95_upper_ms: percentile(row, 0.95), p99_upper_ms: percentile(row, 0.99) }])) }, null, 2), { mode: 0o600, flag: "wx" });
  }
}
