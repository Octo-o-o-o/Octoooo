import { performance } from "node:perf_hooks";
import { AsyncLocalStorage } from "node:async_hooks";
import type { PoolClient } from "pg";
import type { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import type { TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";

/** Diagnostic wall-slot accounting, including calls crossing phase boundaries.
 * It does not probe SQL, alter queues, or treat concurrent wall time as CPU. */
export class LoadOccupancy {
  private readonly rows = new Map<string, { active: number; started: number; completed: number; area_ms: number; at: number }>();
  constructor(private readonly now: () => number = () => performance.now()) {}
  private row(name: string) {
    let row = this.rows.get(name);
    if (!row) { row = { active: 0, started: 0, completed: 0, area_ms: 0, at: this.now() }; this.rows.set(name, row); }
    const at = this.now(); row.area_ms += row.active * (at - row.at); row.at = at;
    return row;
  }
  enter(name: string): () => void {
    const row = this.row(name); row.started++; row.active++;
    let closed = false;
    return () => { if (closed) throw new Error("Duplicate observation completion"); closed = true; const end = this.row(name); end.active--; end.completed++; };
  }
  snapshot() { return Object.fromEntries([...this.rows.keys()].map(name => [name, { ...this.row(name) }])); }
}

type CostDatabase = {
  withAuthoritySlot<T>(run: () => Promise<T>, interactive?: () => boolean): Promise<T>;
  withLeaseSlot<T>(run: () => Promise<T>): Promise<T>;
  borrowedTransaction<T>(scope: TxScope, plan: TransactionPlan<T>, admission?: number): Promise<T>;
  groupedUnits(tenant: string, units: unknown[]): Promise<void>;
};

export type LoadCostCall = { pid: number; slot_id?: string | undefined; borrowed_at?: number | undefined; lane: string; tenant?: string | undefined; call_id?: string; requested_at?: number; returned_at?: number };

export class LoadControlCost {
  private readonly slots = new LoadOccupancy();
  private readonly units = new LoadOccupancy();
  private readonly failures: Record<string, number> = {};
  private readonly context = new AsyncLocalStorage<{ lane: string; tenant?: string }>();
  private readonly calls = new Map<number, LoadCostCall>();
  private nextCall = 0;
  private nextSlot = 0;
  constructor(private readonly stateProfile = false) {}
  activeCalls(): LoadCostCall[] { return [...this.calls.values()].map(row => ({ ...row })); }
  install(database: PostgresExecutionDatabase): void {
    const target = database as unknown as CostDatabase;
    const authority = target.withAuthoritySlot.bind(target), lease = target.withLeaseSlot.bind(target), borrowed = target.borrowedTransaction.bind(target);
    const track = async <T>(lane: string, run: () => Promise<T>): Promise<T> => { const done = this.slots.enter(lane); try { return await this.context.run({ lane }, run); } finally { done(); } };
    target.withAuthoritySlot = <T>(run: () => Promise<T>, interactive?: () => boolean) => authority(() => track("authority", run), interactive);
    target.withLeaseSlot = <T>(run: () => Promise<T>) => lease(() => track("lease", run));
    target.borrowedTransaction = <T>(scope: TxScope, plan: TransactionPlan<T>, admission?: number) => {
      const run = () => { const context = this.context.getStore(); if (context) context.tenant = scope.tenant; return borrowed(scope, plan, admission); };
      return plan.metadataOnly ? track("metadata", run) : run();
    };
    const grouped = target.groupedUnits.bind(target);
    target.groupedUnits = (tenant, units) => { const context = this.context.getStore(); if (context) context.tenant = tenant; return grouped(tenant, units); };
    if (this.stateProfile) {
      // Add only a scalar comment, never an extra application SQL statement.
      // Track the entire borrowed slot, including between-query ClientRead.
      const connect = database.pool.connect.bind(database.pool) as () => Promise<PoolClient>;
      const attached = new WeakSet<PoolClient>();
      const instrumentedConnect = async () => {
        const client = await connect(), context = this.context.getStore();
        if (!attached.has(client)) {
          attached.add(client); const originalQuery = client.query.bind(client);
          client.query = ((...args: Parameters<typeof originalQuery>) => {
            const current = this.context.getStore(), pid = Number((client as unknown as { processID: number }).processID);
            if (!current || typeof args[0] !== "string" || (args as unknown[]).some(value => typeof value === "function")) return originalQuery(...args);
            const call_id = `${process.pid}.${++this.nextCall}`, row = { slot_id: this.calls.get(pid)?.slot_id, borrowed_at: this.calls.get(pid)?.borrowed_at, pid, lane: current.lane, tenant: current.tenant, call_id, requested_at: Date.now() };
            this.calls.set(pid, row); args[0] = `/*anyvia_cost:${call_id}*/ ${args[0]}`;
            return (originalQuery(...args) as unknown as Promise<unknown>).finally(() => { const active = this.calls.get(pid); if (active?.call_id === call_id) active.returned_at = Date.now(); });
          }) as typeof client.query;
        }
        if (context) {
          const pid = Number((client as unknown as { processID: number }).processID), release = client.release.bind(client);
          this.calls.set(pid, { pid, slot_id: `${process.pid}.slot${++this.nextSlot}`, borrowed_at: Date.now(), lane: context.lane, tenant: context.tenant });
          client.release = error => { this.calls.delete(pid); release(error); };
        }
        return client;
      };
      database.pool.connect = ((...args: unknown[]) => args.length ? (connect as unknown as (...values: unknown[]) => unknown)(...args) : instrumentedConnect()) as typeof database.pool.connect;
    }
    const original = database.transact.bind(database);
    database.transact = async <T>(scope: TxScope, plan: TransactionPlan<T>): Promise<T> => {
      // Only fixed read names and service actor names: no requests or payloads.
      const label = `${plan.metadataOnly ? "hint" : plan.readOnly ? "read" : "write"}:${scope.service ? scope.actor : "interactive"}:${plan.reads.map(read => read.name).join("+")}`;
      const done = this.units.enter(label);
      try { return await original(scope, plan); }
      catch (error) { this.failures[label] = (this.failures[label] ?? 0) + 1; throw error; }
      finally { done(); }
    };
  }
  snapshot() { return { at: Date.now(), mono_ms: performance.now(), cpu: process.cpuUsage(), rss_bytes: process.memoryUsage().rss, slots: this.slots.snapshot(), units: this.units.snapshot(), failures: { ...this.failures } }; }
}
