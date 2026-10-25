import {integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import type { Pool} from "pg";
import { type PoolClient } from "pg";
import { canonicalHost, decimal, HostError, identifier } from "@anyvia/contracts/host";
import { CommitUnknown, type ExecutionDatabase, type StoredEntity, type TransactionPlan, type TxScope } from "../../modules/execution/ports/database.js";
import { entityColumns, executionTableName, executionTables, EXECUTION_SCHEMA_VERSION } from "../execution-schema.js";
import { postgresReads, inlinePostgresReads } from "./reads.js";
import { referencedIds } from "../execution-reads.js";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { postgresParameterLiteral } from "./reads.js";

export const POSTGRES_RELEASE = "17.11";
interface PendingUnit { scope: TxScope; plan: TransactionPlan<unknown>; queuedAt: number; resolve(value: unknown): void; reject(error: unknown): void }
interface LeaseTouch { tenant: string; worker: string; observedAt: number; resolve(value: { time: number; peers: string[] }): void; reject(error: unknown): void }
interface WakeHint { tenant: string; node: string | null; tasks?: StoredEntity[] }
interface AheadRead { sql: string; savepoint?: string; opened(results: Array<{ rows: Array<Record<string, unknown>> }>): void; failed(error: unknown): void }
class ReadGraphMismatch extends Error {}
const preparedReadShapes = new WeakMap<PoolClient, Map<string, string>>();
const preparedWriteShapes = new WeakMap<PoolClient, Set<string>>();
const finalWriteShapes = new WeakMap<PoolClient, Set<string>>();
const preparedSchedulerLeases = new WeakSet<PoolClient>();
export class PostgresExecutionDatabase implements ExecutionDatabase {
  private readonly tenantAdmission = new Map<string, { tail: Promise<void>; pending: number }>();
  private waitingAuthoritative = 0;
  private readonly unitQueues = new Map<string, PendingUnit[]>();
  private readonly drainingUnits = new Set<string>();
  private authoritativeActive = 0;
  private readonly authoritativeWaiters: Array<{ resume(): void; queuedAt: number; interactive(): boolean }> = [];
  private interactiveBurst = 0;
  private metadataActive = 0;
  private readonly metadataWaiters: Array<() => void> = [];
  private readonly leaseTouches: LeaseTouch[] = [];
  private leaseTouchDrain: Promise<void> | undefined;
  private leaseActive = 0;
  private readonly leaseWaiters: Array<() => void> = [];
  private notificationClient: PoolClient | undefined;
  private readonly pendingWake = new Map<string, WakeHint>();
  private wakeTimer: ReturnType<typeof setTimeout> | undefined;
  private wakeDrain: Promise<void> | undefined;
  private closing = false;
  private closePromise: Promise<void> | undefined;
  private queueWake(hints: WakeHint[]): void {
    if (this.closing) return;
    for (const hint of hints) {
      const key = JSON.stringify([hint.tenant, hint.node]), previous = this.pendingWake.get(key);
      if (!previous && this.pendingWake.size >= 4096) continue;
      const tasks = new Map([...(previous?.tasks ?? []), ...(hint.tasks ?? [])].map(task => [task.id, task]));
      this.pendingWake.set(key, { tenant: hint.tenant, node: hint.node, ...(tasks.size && tasks.size <= 32 ? { tasks: [...tasks.values()] } : {}) });
    }
    if (!this.wakeTimer && !this.wakeDrain && this.pendingWake.size) {
      this.wakeTimer = setTimeout(() => {
        this.wakeTimer = undefined;
        this.wakeDrain = this.drainWake().finally(() => { this.wakeDrain = undefined; this.queueWake([]); });
      }, 5);
      this.wakeTimer.unref();
    }
  }
  private async drainWake(): Promise<void> {
    // Hints contain no content and own no business state. Publish only after the
    // original COMMIT and authority unlock; notification loss is repaired by
    // the existing periodic scans. Hint-only transactions flush local WAL but
    // need not wait for the standby. Original units retain synchronous replica
    // durability and authorization. NOTIFY's global commit lock must never
    // serialize durable original-chain writes from otherwise unrelated tenants.
    while (!this.closing && this.pendingWake.size) {
      const batch = [...this.pendingWake.entries()].slice(0, 32);
      for (const [key] of batch) this.pendingWake.delete(key);
      let client: PoolClient | undefined, broken = false;
      try {
        client = await this.pool.connect();
        const payloads = batch.map(([, hint]) => { const bytes = JSON.stringify(hint); return Buffer.byteLength(bytes) <= 4000 ? bytes : JSON.stringify({ tenant: hint.tenant, node: hint.node }); });
        // All hints already follow the original durable COMMIT and unlock.
        // Send the same ordered hint-only transaction in one call: waiting for
        // each client response must not hold up later committed wakeups.
        await client.query(`BEGIN; SET LOCAL statement_timeout='1000'; SET LOCAL lock_timeout='250'; SET LOCAL synchronous_commit='local'; SELECT pg_notify('anyvia_execution_wakeup',payload) FROM unnest(ARRAY[${payloads.map(postgresParameterLiteral).join(",")}]::text[]) AS payload; COMMIT`);
      } catch {
        if (client) try { await client.query("ROLLBACK"); } catch { broken = true; }
        // A failed hint cannot change an already committed result or create a
        // retry of any effect. The scheduler/Hub reconcile from their database.
      } finally { client?.release(broken); }
    }
  }
  async subscribeWake(receive: (tenant: string, node: string | null, tasks: StoredEntity[]) => void): Promise<void> {
    if (this.notificationClient) throw new HostError("INVALID_REQUEST"); const client = await this.pool.connect(); this.notificationClient = client;
    client.on("notification", message => { try { const value = JSON.parse(message.payload ?? "") as { tenant: string; node: string | null; tasks?: StoredEntity[] }; identifier(value.tenant); if (value.node !== null) identifier(value.node); const tasks = value.tasks ?? []; if (!Array.isArray(tasks) || tasks.length > 32) return; for (const task of tasks) { identifier(task.id); identifier(task.actor_id); if (task.device_id !== null) identifier(task.device_id); if (!["reserved", "session_created"].includes(String(task.state))) return; } receive(value.tenant, value.node, tasks); } catch { /* A hint never establishes authorization or a business fact. */ } });
    client.on("error", () => { /* Periodic reads still reconcile after notification loss. */ }); await client.query("LISTEN anyvia_execution_wakeup");
  }
  readonly engine = "postgres" as const;
  readonly schedulerLease = {
    touch: async (tenant: string, worker: string, observedAt: number): Promise<{ time: number; peers: string[] }> => {
      identifier(tenant); identifier(worker); if (!Number.isSafeInteger(observedAt) || observedAt < 0) throw new HostError("INVALID_REQUEST");
      if (this.closing) return Promise.reject(new HostError("AUTH_REVOKED"));
      if (this.leaseTouches.length >= 8192) return Promise.reject(new HostError("CAPACITY_EXHAUSTED"));
      const result = new Promise<{ time: number; peers: string[] }>((resolve, reject) => this.leaseTouches.push({ tenant, worker, observedAt, resolve, reject }));
      this.leaseTouchDrain ??= Promise.resolve().then(async () => {
        const drain = async () => {
          while (this.leaseTouches.length) await this.withLeaseSlot(async () => {
            // These are scan hints, never original-chain authority. Batching
            // keeps the same two slots and each original RLS/guard/clock/8s
            // renewal, but avoids one wire/fsync round trip per tenant.
            const batch = this.leaseTouches.splice(0, 16);
            if (batch.length) await this.touchLeaseBatch(batch);
          });
        };
        await Promise.all([drain(), drain()]);
      }).finally(() => { this.leaseTouchDrain = undefined; });
      return result;
    },
    release: async (tenant: string, worker: string): Promise<void> => {
      identifier(tenant); identifier(worker); return this.withLeaseSlot(async () => { const client = await this.pool.connect(); let broken = false; const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
      try { await client.query(`BEGIN; SET LOCAL statement_timeout='10000'; SET LOCAL synchronous_commit='local'; SELECT set_config('anyvia.tenant',${literal(tenant)},true); UPDATE collaboration.scheduler_workers SET revision=revision+1,expires_at=0,data=jsonb_build_object('id',id,'revision',(revision+1)::text,'expires_at',0)::text WHERE tenant_id=${literal(tenant)} AND id=${literal(worker)}; COMMIT`); }
      catch (error) { try { await client.query("ROLLBACK"); } catch { broken = true; } throw error; } finally { client.release(broken); }
      });
    }
  };
  private async touchLeaseBatch(batch: LeaseTouch[]): Promise<void> {
    // Stable row order also bounds lock-order risk if callers concurrently
    // renew overlapping worker/tenant hints. Results retain their own waiter.
    batch.sort((a, b) => a.tenant.localeCompare(b.tenant) || a.worker.localeCompare(b.worker));
    let client: PoolClient | undefined, broken = false;
    try {
      client = await this.pool.connect();
      const literal = postgresParameterLiteral, cold = !preparedSchedulerLeases.has(client);
      const prepare = preparedSchedulerLeases.has(client) ? "" : `PREPARE anyvia_scheduler_lease(text,text,bigint) AS WITH clock AS MATERIALIZED (SELECT GREATEST($3::bigint,(extract(epoch FROM clock_timestamp())*1000)::bigint) AS at), allowed AS MATERIALIZED (SELECT clock.at FROM clock JOIN collaboration.tenant_guard g ON g.tenant_id=$1::text AND g.quarantined=0), renewed AS (INSERT INTO collaboration.scheduler_workers(tenant_id,id,revision,created_at,expires_at,data) SELECT $1::text,$2::text,1,at,at+8000,jsonb_build_object('id',$2::text,'revision','1','expires_at',at+8000)::text FROM allowed ON CONFLICT(tenant_id,id) DO UPDATE SET revision=collaboration.scheduler_workers.revision+1,expires_at=EXCLUDED.expires_at,data=jsonb_build_object('id',$2::text,'revision',(collaboration.scheduler_workers.revision+1)::text,'expires_at',EXCLUDED.expires_at)::text RETURNING id,expires_at) SELECT id FROM renewed UNION ALL SELECT id FROM collaboration.scheduler_workers WHERE tenant_id=$1::text AND id<>$2::text AND expires_at>(SELECT at FROM allowed) LIMIT 65; `;
      const sql = batch.map(unit => `SELECT set_config('anyvia.tenant',${literal(unit.tenant)},true),set_config('anyvia.actor','scheduler-coordinator',true); EXECUTE anyvia_scheduler_lease(${literal(unit.tenant)},${literal(unit.worker)},${unit.observedAt})`).join("; ");
      const results = await client.query(`BEGIN; SET LOCAL statement_timeout='10000'; SET LOCAL synchronous_commit='local'; ${prepare}${sql}; COMMIT`) as unknown as Array<{ rows: Array<{ id: string }> }>;
      preparedSchedulerLeases.add(client);
      // No hint result escapes before the original local durable COMMIT.
      // A quarantined tenant has no self row and rejects only its own caller.
      for (const [index, unit] of batch.entries()) {
        const peers = results[3 + Number(cold) + index * 2 + 1]!.rows.map(row => row.id);
        if (!peers.includes(unit.worker)) unit.reject(new HostError("RESTORE_QUARANTINED"));
        else if (peers.length > 64) unit.reject(new HostError("CAPACITY_EXHAUSTED"));
        else unit.resolve({ time: unit.observedAt, peers });
      }
    } catch (error) {
      // PREPARE can survive a later failure. Never reuse an untracked plan or
      // retry a renewal after losing its COMMIT response.
      if (client) {
        broken = true;
        try { await client.query("ROLLBACK"); } catch { broken = true; }
      }
      for (const unit of batch) unit.reject(error);
    } finally { client?.release(broken); }
  }
  constructor(readonly pool: Pool, private readonly requireSynchronousReplica = true, private readonly wallClock?: () => number, private readonly measure?: (label: string, phases: Record<string, number>) => void) { pool.on("error", () => { /* Idle socket failure cannot print connection credentials; each transaction still checks its own outcome. */ }); }
  async verifyRuntime(): Promise<void> {
    const c = await this.pool.connect();
    try {
      const role = (await c.query("SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication FROM pg_roles WHERE rolname=current_user")).rows[0] as { rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolreplication: boolean };
      const version = (await c.query("SHOW server_version")).rows[0]?.server_version as string;
      const schema = (await c.query("SELECT version FROM collaboration.schema_version")).rows[0]?.version;
      const owned = (await c.query("SELECT 1 FROM pg_tables WHERE schemaname='collaboration' AND tableowner=current_user")).rowCount;
      const authorityFunction = (await c.query("SELECT to_regprocedure('collaboration.acquire_authority(text,text,boolean,boolean)') IS NOT NULL AND to_regprocedure('collaboration.acquire_authority_batch(text,text[],boolean,boolean)') IS NOT NULL AS present")).rows[0]?.present;
      if (role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb || role.rolreplication || owned || !version.startsWith(POSTGRES_RELEASE) || schema !== EXECUTION_SCHEMA_VERSION || !authorityFunction) throw new HostError("PROTOCOL_INCOMPATIBLE");
    } finally { c.release(); }
  }
  async transact<T>(scope: TxScope, plan: TransactionPlan<T>): Promise<T> {
    if (this.closing) throw new HostError("AUTH_REVOKED");
    identifier(scope.tenant); identifier(scope.actor); identifier(scope.requestId);
    if (plan.metadataOnly) {
      if (this.metadataWaiters.length >= 8192) throw new HostError("CAPACITY_EXHAUSTED");
      if (this.metadataActive >= Math.max(1, Math.min(16, Math.floor((this.pool.options.max ?? 20) / 4)))) await new Promise<void>(resolve => this.metadataWaiters.push(resolve)); else this.metadataActive++;
      try { return await this.borrowedTransaction(scope, plan); }
      finally { const next = this.metadataWaiters.shift(); if (next) next(); else this.metadataActive--; }
    }
    if (this.wallClock === Date.now) {
      if (!Number.isSafeInteger(scope.observedAt) || scope.observedAt < 0 || plan.apply.constructor.name === "AsyncFunction") throw new HostError("INVALID_REQUEST");
      if (scope.session) { identifier(scope.session.id); identifier(scope.device); }
      inlinePostgresReads(postgresReads(scope.tenant, plan.reads));
      const queue = this.unitQueues.get(scope.tenant) ?? [];
      if (queue.length >= 256 || this.waitingAuthoritative >= 8192) throw new HostError("CAPACITY_EXHAUSTED");
      this.waitingAuthoritative++;
      const result = new Promise<T>((resolve, reject) => { queue.push({ scope: { ...scope, ...(scope.session ? { session: { ...scope.session } } : {}) }, plan, queuedAt: performance.now(), resolve: value => resolve(value as T), reject }); });
      this.unitQueues.set(scope.tenant, queue);
      if (!this.drainingUnits.has(scope.tenant)) { this.drainingUnits.add(scope.tenant); queueMicrotask(() => { void this.drainUnits(scope.tenant); }); }
      return result;
    }
    // Do not borrow a database connection merely to wait behind this replica's
    // own tenant authority. PostgreSQL remains the authority across replicas.
    const admission = this.tenantAdmission.get(scope.tenant) ?? { tail: Promise.resolve(), pending: 0 };
    if (admission.pending >= 256 || this.waitingAuthoritative >= 8192) throw new HostError("CAPACITY_EXHAUSTED");
    const previous = admission.tail; let release!: () => void;
    admission.tail = new Promise<void>(resolve => { release = resolve; }); admission.pending++; this.waitingAuthoritative++;
    this.tenantAdmission.set(scope.tenant, admission);
    const queuedAt = performance.now(); await previous;
    try { return await this.withAuthoritySlot(() => this.borrowedTransaction(scope, plan, performance.now() - queuedAt), () => !scope.service && !plan.readOnly); }
    finally { admission.pending--; this.waitingAuthoritative--; release(); if (!admission.pending) this.tenantAdmission.delete(scope.tenant); }
  }
  private async withLeaseSlot<T>(run: () => Promise<T>): Promise<T> {
    // Scanning one hundred tenants must not borrow thirty-two connections at
    // every lease renewal. Two slots match the capacity reserved at admission.
    if (this.leaseWaiters.length >= 8192) throw new HostError("CAPACITY_EXHAUSTED");
    if (this.leaseActive >= 2) await new Promise<void>(resolve => this.leaseWaiters.push(resolve)); else this.leaseActive++;
    try { return await run(); }
    finally { const next = this.leaseWaiters.shift(); if (next) next(); else this.leaseActive--; }
  }
  private async withAuthoritySlot<T>(run: () => Promise<T>, interactive: () => boolean = () => false): Promise<T> {
    // Cross-tenant admission happens before borrowing. Leave pool capacity for
    // metadata reconciliation and lease hints rather than filling it with
    // connections waiting for another replica's durable authority lock.
    const capacity = this.pool.options.max ?? 20, metadata = Math.max(1, Math.min(16, Math.floor(capacity / 4)));
    const limit = Math.max(1, Math.min(64, capacity - metadata - 4));
    if (this.authoritativeActive >= limit) await new Promise<void>(resolve => this.authoritativeWaiters.push({ resume: resolve, queuedAt: performance.now(), interactive }));
    else this.authoritativeActive++;
    try { return await run(); }
    finally {
      if (!this.authoritativeWaiters.length) this.authoritativeActive--;
      else {
        // Give original interactive admissions prompt access after a fault,
        // while preserving per-tenant order; every fourth contended grant
        // services the oldest background waiter. A database pause must not
        // cancel this recovery priority merely because every waiter has aged.
        const wanted = this.authoritativeWaiters.findIndex(waiter => this.interactiveBurst < 3 ? waiter.interactive() : !waiter.interactive());
        const index = wanted >= 0 ? wanted : 0, next = this.authoritativeWaiters.splice(index, 1)[0]!;
        this.interactiveBurst = next.interactive() ? this.interactiveBurst + 1 : 0; next.resume();
      }
    }
  }
  private async drainUnits(tenant: string): Promise<void> {
    const queue = this.unitQueues.get(tenant)!;
    try {
      while (queue.length) {
        await this.withAuthoritySlot(async () => {
          // Collect after admission: requests arriving while this tenant waits
          // can share the next durable commit rather than each reserving an
          // already stale singleton window before the pool slot is available.
          const interactive = queue.findIndex(unit => !unit.scope.service);
          // An interactive request keeps its own original COMMIT. Do not hold
          // its response behind later background units in a shared commit.
          // Earlier requests still execute first; background groups retain
          // savepoint isolation and bounded aggregation.
          // Concurrent authorized reads retain separate guard/read/savepoint
          // units but can share the durable floor/COMMIT. Keep each interactive
          // mutation separate, and never move a reader past an earlier writer.
          let readCount = 0;
          while (readCount < Math.min(4, queue.length) && queue[readCount]!.plan.readOnly) readCount++;
          const count = readCount > 0 ? readCount : interactive === 0 ? 1 : interactive > 0 ? Math.min(8, interactive) : 8;
          const units = queue.splice(0, count);
          if (units.length === 1) {
            const unit = units[0]!;
            try { unit.resolve(await this.borrowedTransaction(unit.scope, unit.plan, performance.now() - unit.queuedAt)); } catch (error) { unit.reject(error); }
          } else await this.groupedUnits(tenant, units);
          this.waitingAuthoritative -= units.length;
        // Only original interactive mutations receive the burst priority.
        // Polling reads must share normal FIFO capacity with the receipt and
        // delivery work that produces the state they are trying to observe.
        }, () => queue.some(unit => !unit.scope.service && !unit.plan.readOnly));
      }
    } finally { this.unitQueues.delete(tenant); this.drainingUnits.delete(tenant); }
  }
  private async groupedUnits(tenant: string, units: PendingUnit[]): Promise<void> {
    const readOnly = units.every(unit => unit.plan.readOnly), scopes = [...new Set(units.map(unit => unit.scope.vault ? `vault:${unit.scope.vault}` : `actor:${unit.scope.actor}`))];
    const outcomes: PromiseSettledResult<unknown>[] = [], measurements: Array<Record<string, number>> = [], committedHints: WakeHint[] = [];
    let client: PoolClient | undefined, broken = false, locked = false, commitSent = false, activeSavepoint: string | undefined, begun = false;
    const began = performance.now();
    try {
      const acquired = await this.acquireAuthority(tenant, scopes, readOnly, true); client = acquired.client; locked = true;
      const clocks = acquired.rows as Array<{ clock_scope: string; observed_at: string; high_water: string }>;
      const prepared = [] as string[];
      for (const unit of units) prepared.push(await this.preparedReads(client, unit.scope, unit.plan));
      let readPipeline: Array<Array<{ rows: Array<Record<string, unknown>> }>> | undefined;
      let readPipelineMs = 0, completedReadPipeline = false;
      const fixedReadPipeline = readOnly && units.every(unit => !unit.plan.reads.some(read => read.idsFrom));
      if (readOnly) {
        // These units cannot write business state. Read each original scope on
        // this same connection/snapshot in one wire call, including its guard,
        // session and RLS context. Callbacks remain separate and synchronous;
        // no original result escapes before the durable group COMMIT.
        const started = performance.now();
        try {
          // Fixed graphs need no later SQL. Finish their original snapshot
          // and shared unlock before waiting for the client response, just as
          // for a singleton fixed read. The floor already durably committed.
          if (fixedReadPipeline) commitSent = true;
          let opened = await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SAVEPOINT readonly_pipeline; " + units.map((unit, index) => this.openingSql(unit.scope, unit.plan, "", prepared[index]!, true)).join("; ") + (fixedReadPipeline ? `; COMMIT; SELECT pg_advisory_unlock_shared(hashtextextended(${postgresParameterLiteral(`anyvia.execution:${tenant}`)},0))` : "")) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
          if (fixedReadPipeline) { opened = opened.slice(0, -2); completedReadPipeline = true; locked = false; }
          let offset = 2; readPipeline = [];
          for (const unit of units) { const count = 6 + (unit.scope.session ? 1 : 0); readPipeline.push(opened.slice(offset, offset + count)); offset += count; }
          if (offset !== opened.length) throw new HostError("PROTOCOL_INCOMPATIBLE");
          begun = true;
        } catch (error) {
          if (completedReadPipeline || fixedReadPipeline && !/^[0-9A-Z]{5}$/u.test(String((error as { code?: string }).code))) throw error;
          commitSent = false;
          // An invalid SQL read must not take otherwise valid sibling units
          // down with it. Roll back the read-only attempt and use their original
          // per-unit savepoint path; the already durable clock floor stays.
          try { await client.query("ROLLBACK"); } catch { broken = true; throw error; }
          readPipeline = undefined;
        }
        readPipelineMs = (performance.now() - started) / units.length;
      }
      const ahead = new Map<number, { opened?: Array<{ rows: Array<Record<string, unknown>> }>; error?: unknown }>();
      for (const [index, unit] of units.entries()) {
        const phases: Record<string, number> = { admission: began - unit.queuedAt, pool: acquired.poolMs / units.length, authority_clock: acquired.clockMs / units.length, group_size: units.length }; measurements.push(phases);
        if (readPipeline) phases.pipeline_read = readPipelineMs;
        let mark = performance.now(); const elapsed = (name: string) => { const next = performance.now(); phases[name] = next - mark; mark = next; };
        try {
          const clockScope = unit.scope.vault ? `vault:${unit.scope.vault}` : `actor:${unit.scope.actor}`, clock = clocks.find(row => row.clock_scope === clockScope);
          if (!clock || !Number.isSafeInteger(Number(clock.high_water)) || BigInt(clock.observed_at) < BigInt(clock.high_water) && !unit.plan.readOnly) throw new HostError("AUTH_REVOKED");
          const staged = ahead.get(index), savepoint = `request_unit_${index}`;
          if (staged?.error) throw staged.error;
          const prefix = readPipeline || staged?.opened ? "" : `${begun ? "" : `BEGIN ISOLATION LEVEL REPEATABLE READ${readOnly ? " READ ONLY" : ""};`}${activeSavepoint ? `RELEASE SAVEPOINT ${activeSavepoint}; ` : ""}SAVEPOINT ${savepoint};`;
          // The savepoint precedes the original guard/read/apply/write sequence.
          // Original results and every native handoff wait for the group COMMIT.
          if (!readPipeline) activeSavepoint = savepoint; begun = true;
          const hints: WakeHint[] = [];
          const next = units[index + 1], nextSavepoint = `request_unit_${index + 1}`;
          const advance: AheadRead | undefined = !readPipeline && next ? {
            // The next original guard/read executes after this unit's real SQL
            // writes, on the same connection/snapshot. It never reads a JS
            // overlay or caches authority. Validate this unit's constraints
            // before releasing its savepoint, then create the next savepoint.
            sql: `SET CONSTRAINTS ALL IMMEDIATE; RELEASE SAVEPOINT ${savepoint}; SAVEPOINT ${nextSavepoint}; ${this.openingSql(next.scope, next.plan, "", prepared[index + 1]!, false)}`,
            savepoint: nextSavepoint,
            opened: results => { activeSavepoint = nextSavepoint; ahead.set(index + 1, { opened: results.slice(-(5 + (next.scope.session ? 1 : 0))) }); },
            failed: error => { activeSavepoint = nextSavepoint; ahead.set(index + 1, { error }); }
          } : !readPipeline ? { sql: "SET CONSTRAINTS ALL IMMEDIATE", opened: () => {}, failed: () => {} } : undefined;
          const value = await this.executeUnit(client, unit.scope, unit.plan, Number(clock.high_water), prefix, readOnly, elapsed, prepared[index], undefined, readPipeline?.[index] ?? staged?.opened, hints, advance);
          committedHints.push(...hints);
          outcomes.push({ status: "fulfilled", value });
        } catch (error) {
          if (readPipeline && !completedReadPipeline) await client.query("ROLLBACK TO SAVEPOINT readonly_pipeline");
          if (activeSavepoint) { await client.query(`ROLLBACK TO SAVEPOINT ${activeSavepoint}; RELEASE SAVEPOINT ${activeSavepoint}`); activeSavepoint = undefined; }
          outcomes.push({ status: "rejected", reason: error });
        }
        phases.total = Object.entries(phases).filter(([name]) => !["admission", "group_size", "total"].includes(name)).reduce((sum, [, value]) => sum + value, 0);
      }
      commitSent = true; const committingAt = performance.now();
      if (!completedReadPipeline) { await client.query(`COMMIT; SELECT ${readOnly ? "pg_advisory_unlock_shared" : "pg_advisory_unlock"}(hashtextextended('${`anyvia.execution:${tenant}`.replaceAll("'", "''")}',0))`); locked = false; }
      this.queueWake(committedHints);
      const commitMs = (performance.now() - committingAt) / units.length;
      for (const [index, unit] of units.entries()) {
        const outcome = outcomes[index]!; const phases = measurements[index]!; phases.commit = commitMs; phases.total! += commitMs;
        this.recordMeasure(unit.plan, phases);
        if (outcome.status === "fulfilled") unit.resolve(outcome.value); else unit.reject(outcome.reason);
      }
    } catch (error) {
      if (client) try { await client.query("ROLLBACK"); } catch { broken = true; }
      if (commitSent) broken = true;
      for (const unit of units) unit.reject(commitSent ? new CommitUnknown(unit.scope.requestId) : error);
    } finally {
      if (client) { if (locked && !broken) try { await client.query(`SELECT ${readOnly ? "pg_advisory_unlock_shared" : "pg_advisory_unlock"}(hashtextextended($1,0))`, [`anyvia.execution:${tenant}`]); } catch { broken = true; } client.release(broken); }
    }
  }
  private recordMeasure(plan: TransactionPlan<unknown>, phases: Record<string, number>): void {
    if (!this.measure) return; const label = (plan.metadataOnly ? "hint:" : plan.readOnly ? "read:" : "write:") + plan.reads.filter(read => !["tenant", "privateVault", "member", "device"].includes(read.name)).map(read => read.name).slice(0, 5).join("+");
    try { this.measure(label, phases); } catch { /* Measurements never decide or fail a business transaction. */ }
  }
  private async acquireAuthority(tenant: string, scopes: string[], readOnly: boolean, batch: boolean): Promise<{ client: PoolClient; rows: Array<Record<string, unknown>>; poolMs: number; clockMs: number }> {
    const before = performance.now(), client = await this.pool.connect(), borrowed = performance.now();
    try {
      const result = batch ? await client.query("SELECT clock_scope,observed_at,high_water FROM collaboration.acquire_authority_batch($1,$2,$3,$4)", [tenant, scopes, readOnly, !readOnly && this.requireSynchronousReplica]) : await client.query("SELECT observed_at,high_water FROM collaboration.acquire_authority($1,$2,$3,$4)", [tenant, scopes[0], readOnly, !readOnly && this.requireSynchronousReplica]);
      return { client, rows: result.rows, poolMs: borrowed - before, clockMs: performance.now() - borrowed };
    } catch (error) { client.release(true); throw error; }
  }
  private openingSql(scope: TxScope, plan: TransactionPlan<unknown>, prefix: string, reads: string, readOnly: boolean): string {
    const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const guard = `SELECT quarantined,${!plan.readOnly && this.requireSynchronousReplica ? "collaboration.synchronous_ready()" : "true"} AS synchronous_ready FROM collaboration.tenant_guard WHERE tenant_id=${literal(scope.tenant)}${plan.readOnly ? "" : " FOR UPDATE"}`;
    // The tenant authority already excludes original-chain session/device
    // writers for this entire snapshot. A row-locking SELECT assigns a write
    // XID and WAL to an otherwise pure read, adding another durable commit
    // after its clock floor. Keep row locks for mutations; enforce READ ONLY
    // for observations and still validate both original rows on every call.
    const session = scope.session ? `; SELECT s.data AS session,d.data AS device FROM collaboration.auth_sessions s JOIN collaboration.devices d ON d.tenant_id=s.tenant_id AND d.id=${literal(scope.device!)} WHERE s.tenant_id=${literal(scope.tenant)} AND s.id=${literal(scope.session.id)}${plan.readOnly ? "" : " FOR SHARE OF s,d"}` : "";
    return `${prefix} SET LOCAL statement_timeout='10000'; SET LOCAL lock_timeout='5000'; ${readOnly ? "SET LOCAL synchronous_commit=local;" : ""} SELECT set_config('anyvia.tenant',${literal(scope.tenant)},true),set_config('anyvia.actor',${literal(scope.actor)},true); ${guard}${session}; ${reads}`;
  }
  private async freshClockTransaction<T>(scope: TxScope, plan: TransactionPlan<T>, admissionMs: number): Promise<T> {
    const hints: WakeHint[] = [];
    const readOnly = !!plan.readOnly, completedRead = readOnly && !plan.reads.some(read => read.idsFrom);
    const started = performance.now(), phases: Record<string, number> = { admission: admissionMs }; let mark = started;
    const elapsed = (name: string) => { const at = performance.now(); phases[name] = at - mark; mark = at; };
    const client = await this.pool.connect(); elapsed("pool"); let locked = false, broken = false, commitSent = false, open = false;
    const key = postgresParameterLiteral(`anyvia.execution:${scope.tenant}`), unlock = `SELECT ${readOnly ? "pg_advisory_unlock_shared" : "pg_advisory_unlock"}(hashtextextended(${key},0))`;
    try {
      const reads = await this.preparedReads(client, scope, plan);
      // Acquire authority before the snapshot. Mutations retain exclusive
      // authority and their clock outside the business savepoint; pure reads
      // commit the clock first under shared authority. No result escapes
      // before the corresponding final business COMMIT.
      const tenant = postgresParameterLiteral(scope.tenant), clockScope = postgresParameterLiteral(scope.vault ? `vault:${scope.vault}` : `actor:${scope.actor}`);
      const clock = readOnly
        // The explicit first COMMIT durably flushes the floor and releases its
        // guard-row write before the fresh read-only snapshot. The shared
        // session lock still excludes writers. Sending these ordered commands
        // together removes a round trip without caching authority or data.
        ? `SELECT observed_at,high_water FROM collaboration.acquire_authority(${tenant},${clockScope},true,false); COMMIT; BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SAVEPOINT original_unit;`
        : `SELECT pg_advisory_lock(hashtextextended(${key},0)); COMMIT; BEGIN ISOLATION LEVEL REPEATABLE READ; WITH observed AS MATERIALIZED (SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS at) SELECT at AS observed_at,collaboration.advance_clock(${tenant},${clockScope},at,${this.requireSynchronousReplica}) AS high_water FROM observed; SAVEPOINT original_unit;`;
      locked = true;
      let opened: Array<{ rows: Array<Record<string, unknown>> }>;
      try {
        // Fixed read graphs require no later SQL. Complete their original
        // snapshot and unlock on the server before returning the rows; caller
        // guards and the synchronous callback still run before any result.
        // Dependent graphs retain the original in-snapshot fallback path.
        opened = await client.query(`${clock}${this.openingSql(scope, plan, "", reads, readOnly)}${completedRead ? `; COMMIT; ${unlock}` : ""}`) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
        if (completedRead) { opened = opened.slice(0, -2); locked = false; } else open = true;
      }
      catch (error) {
        if (completedRead && !/^[0-9A-Z]{5}$/u.test(String((error as { code?: string }).code))) { broken = true; throw new CommitUnknown(scope.requestId); }
        // If the guard/read failed after the savepoint, preserve the clock before
        // rejecting. Failure before the clock/savepoint has no observed decision.
        try { await client.query(`ROLLBACK TO SAVEPOINT original_unit; COMMIT; ${unlock}`); locked = false; }
        catch { broken = true; }
        throw error;
      }
      elapsed("authority_context_reads");
      const value = opened.find(result => result.rows[0]?.observed_at !== undefined)?.rows[0], observed = Number(value?.observed_at), time = Number(value?.high_water);
      if (!Number.isSafeInteger(observed) || !Number.isSafeInteger(time) || time < 0 || observed < time && !plan.readOnly) throw new HostError("AUTH_REVOKED");
      // Validate deferred constraints while still inside the business savepoint.
      // A deterministic rejection rolls back only that unit and commits its floor.
      const result = await this.executeUnit(client, scope, plan, time, "", readOnly, elapsed, reads, !readOnly ? () => "SET CONSTRAINTS ALL IMMEDIATE" : undefined, opened, hints);
      if (!completedRead) { commitSent = true; await client.query(`COMMIT; ${unlock}`); locked = false; elapsed("commit"); }
      this.queueWake(hints); return result;
    } catch (error) {
      if (open && !commitSent && !broken) {
        try { await client.query(`ROLLBACK TO SAVEPOINT original_unit; COMMIT; ${unlock}`); locked = false; }
        catch { broken = true; throw new CommitUnknown(scope.requestId); }
        if ((error as { code?: string })?.code === "22012") throw new HostError("IDEMPOTENCY_CONFLICT");
      } else if (!broken) try { await client.query("ROLLBACK"); } catch { broken = true; }
      if (commitSent) { broken = true; throw new CommitUnknown(scope.requestId); } throw error;
    } finally {
      if (locked && !broken) try { await client.query(unlock); } catch { broken = true; }
      client.release(broken); phases.total = performance.now() - started; this.recordMeasure(plan, phases);
    }
  }
  private async borrowedTransaction<T>(scope: TxScope, plan: TransactionPlan<T>, admissionMs = 0): Promise<T> {
    const hints: WakeHint[] = [];
    identifier(scope.tenant); identifier(scope.actor); identifier(scope.requestId);
    if (!Number.isSafeInteger(scope.observedAt) || scope.observedAt < 0 || plan.apply.constructor.name === "AsyncFunction") throw new HostError("INVALID_REQUEST");
    // A read's durable clock floor must commit before its repeatable-read
    // snapshot. Holding that floor's guard-row write through the business read
    // makes otherwise compatible readers serialize across Gateway replicas.
    // The existing shared-authority path commits the floor first, retains the
    // tenant lock and rechecks the original session/RLS in the new snapshot.
    // Mutations retain their exclusive authority and business savepoint.
    if (this.wallClock === Date.now && !plan.metadataOnly) return this.freshClockTransaction(scope, plan, admissionMs);
    const began = performance.now(), phases: Record<string, number> = { admission: admissionMs }; let mark = began; const elapsed = (name: string) => { const next = performance.now(); phases[name] = next - mark; mark = next; };
    const initial = this.wallClock === Date.now && !plan.metadataOnly ? await this.acquireAuthority(scope.tenant, [scope.vault ? `vault:${scope.vault}` : `actor:${scope.actor}`], !!plan.readOnly, false) : null;
    const client = initial?.client ?? await this.pool.connect(); elapsed("pool"); let commitSent = false; let broken = false; let authorityLock = !!initial;
    try {
      if (plan.metadataOnly) return await this.metadata(client, scope, plan);
      // Hold the single authority before sampling the trusted application clock.
      // The floor statement autocommits independently of a later rejected business
      // transaction, so invalid requests cannot rewind a previously observed time.
      let observedAt: number, floor: { high_water: string } | undefined;
      const clockScope = scope.vault ? `vault:${scope.vault}` : `actor:${scope.actor}`;
      if (this.wallClock === Date.now) {
        // Sample the trusted database clock after acquiring the authority lock.
        // This statement commits the floor before the business transaction.
        const acquired = initial!.rows[0] as { observed_at: string; high_water: string } | undefined;
        observedAt = Number(acquired?.observed_at); floor = acquired; phases.pool = initial!.poolMs; phases.authority_clock = initial!.clockMs;
      } else {
        await client.query(`SELECT ${plan.readOnly ? "pg_advisory_lock_shared" : "pg_advisory_lock"}(hashtextextended($1,0))`, [`anyvia.execution:${scope.tenant}`]); authorityLock = true;
        elapsed("authority_lock"); observedAt = this.wallClock?.() ?? scope.observedAt;
        floor = (await client.query("SELECT collaboration.advance_clock($1,$2,$3,$4) AS high_water", [scope.tenant, clockScope, observedAt, !plan.readOnly && this.requireSynchronousReplica])).rows[0] as { high_water: string }; elapsed("clock");
      }
      if (!Number.isSafeInteger(observedAt) || observedAt < 0) throw new HostError("INVALID_REQUEST");
      if (!floor || BigInt(observedAt) < BigInt(floor.high_water) && !plan.readOnly) throw new HostError("AUTH_REVOKED");
      const time = Number(floor.high_water); if (!Number.isSafeInteger(time) || time < 0) throw new HostError("AUTH_REVOKED");
      let finished = false;
      const finish = () => { commitSent = true; return `COMMIT; SELECT ${plan.readOnly ? "pg_advisory_unlock_shared" : "pg_advisory_unlock"}(hashtextextended('${`anyvia.execution:${scope.tenant}`.replaceAll("'", "''")}',0))`; };
      const result = await this.executeUnit(client, scope, plan, time, `BEGIN ISOLATION LEVEL REPEATABLE READ${plan.readOnly ? " READ ONLY" : ""};`, !!plan.readOnly, elapsed, undefined, !plan.readOnly ? () => { finished = true; return finish(); } : undefined, undefined, hints);
      if (!finished) { await client.query(finish()); elapsed("commit"); } authorityLock = false; this.queueWake(hints); return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { broken = true; }
      // The count guard is evaluated by PostgreSQL before the COMMIT command.
      // Its deterministic rejection rolls back all preceding CTE writes.
      if (commitSent && (error as { code?: string })?.code === "22012") throw new HostError("IDEMPOTENCY_CONFLICT");
      if (commitSent) { broken = true; throw new CommitUnknown(scope.requestId); } throw error;
    } finally { if (authorityLock && !broken) { try { await client.query(`SELECT ${plan.readOnly ? "pg_advisory_unlock_shared" : "pg_advisory_unlock"}(hashtextextended($1,0))`, [`anyvia.execution:${scope.tenant}`]); } catch { broken = true; } } client.release(broken); phases.total = performance.now() - began; if (this.measure) { const label = (plan.metadataOnly ? "hint:" : plan.readOnly ? "read:" : "write:") + plan.reads.filter(read => !["tenant", "privateVault", "member", "device"].includes(read.name)).map(read => read.name).slice(0, 5).join("+"); try { this.measure(label, phases); } catch { /* Measurements never decide or fail a business transaction. */ } } }
  }
  private async executeUnit<T>(client: PoolClient, scope: TxScope, plan: TransactionPlan<T>, time: number, prefix: string, readOnlyGroup: boolean, elapsed: (name: string) => void, prepared?: string, finish?: () => string, alreadyOpened?: Array<{ rows: Array<Record<string, unknown>> }>, hints: WakeHint[] = [], advance?: AheadRead): Promise<T> {
      if (scope.session) { identifier(scope.session.id); identifier(scope.device); }
      const readsSql = prepared ?? await this.preparedReads(client, scope, plan);
      const opened = alreadyOpened ?? await client.query(this.openingSql(scope, plan, prefix, readsSql, readOnlyGroup)) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
      const guard = opened.at(scope.session ? -3 : -2)?.rows[0] as { quarantined: number; synchronous_ready: boolean } | undefined;
      if (!guard) throw new HostError("TENANT_MISMATCH");
      if (!plan.readOnly && this.requireSynchronousReplica && !guard.synchronous_ready) throw new HostError("RESTORE_QUARANTINED");
      if (Number(guard.quarantined) !== 0 && !plan.readOnly && scope.recoveryAuthorization !== true) throw new HostError("RESTORE_QUARANTINED");
      if (scope.session) {
        const row = opened.at(-2)?.rows[0];
        const session = row ? JSON.parse(String(row.session)) : null, device = row ? JSON.parse(String(row.device)) : null;
        if (!session || session.state !== "active" || session.user_id !== scope.actor || session.device_id !== scope.device || String(session.refresh_generation) !== scope.session.generation || Number(session.expires_at) <= time || !device || device.revoked_at !== null || session.device_generation !== device.credential_generation) throw new HostError("AUTH_REVOKED");
      }
      elapsed("context_guard"); const rows = await this.decodeRows(client, scope, plan, opened.at(-1)!); elapsed("reads");
      const applied = plan.apply(rows, time); elapsed("apply");
      if (applied && typeof (applied as unknown as { then?: unknown }).then === "function") throw new HostError("INVALID_REQUEST");
      if (applied.result && typeof (applied.result as { then?: unknown }).then === "function") throw new HostError("INVALID_REQUEST");
      if (plan.readOnly && applied.writes.length) throw new HostError("AUTH_REVOKED");
      if (applied.writes.length) {
        if (applied.writes.length > 1000 || new Set(applied.writes.map(write => `${write.table}:${write.value.id}`)).size !== applied.writes.length) throw new HostError("IDEMPOTENCY_CONFLICT");
        const values: unknown[] = [], statements: string[] = [];
        const parameter = (value: unknown) => { values.push(value); return `$${values.length}`; };
        for (const [index, write] of applied.writes.entries()) {
          if (!Object.hasOwn(executionTables, write.table)) throw new HostError("INVALID_REQUEST");
          if(write.table==='instances'&&write.value.provider==='octodesk')integrationOpaqueToken(write.value.id);else identifier(write.value.id); decimal(write.value.revision); const fields = entityColumns(write.table, write.value);
          if (write.expectedRevision === null) {
            const columns = ["tenant_id", "id", "created_at", "data", "revision", ...Object.keys(fields)], row = [scope.tenant, write.value.id, time, canonicalHost(write.value), write.value.revision, ...Object.values(fields)];
            statements.push(`w${index} AS (INSERT INTO ${executionTableName(write.table)}(${columns.join(",")}) VALUES(${row.map(parameter).join(",")}) RETURNING 1)`);
          } else {
            if (BigInt(write.value.revision) !== BigInt(write.expectedRevision) + 1n) throw new HostError("IDEMPOTENCY_CONFLICT");
            const assignments = [`data=${parameter(canonicalHost(write.value))}`, `revision=${parameter(write.value.revision)}`, ...Object.entries(fields).map(([key, value]) => `${key}=${parameter(value)}`)];
            const tenant = parameter(scope.tenant), id = parameter(write.value.id), expected = parameter(write.expectedRevision);
            statements.push(`w${index} AS (UPDATE ${executionTableName(write.table)} SET ${assignments.join(",")} WHERE tenant_id=${tenant} AND id=${id} AND revision=${expected} RETURNING 1)`);
          }
        }
        const wake = applied.writes.filter(write => write.table === "host_prepares" || write.table === "effects" && write.expectedRevision === null).map(write => write.table === "effects" ? (write.value.ticket as { target: { node_id?: string } })?.target.node_id : write.value.node_id).filter((node): node is string => typeof node === "string");
        const taskWake = applied.writes.some(write => write.table === "tasks" && ["waiting_placement", "waiting_dependency", "session_created", "reserved"].includes(String(write.value.state)));
        const taskHints = applied.writes.filter(write => write.table === "tasks" && ["reserved", "session_created"].includes(String(write.value.state))).slice(0, 32).map(write => ({ id: write.value.id, revision: write.value.revision, actor_id: write.value.actor_id, device_id: write.value.device_id, state: write.value.state }));
        const signals: WakeHint[] = [...new Set<string | null>([...wake, ...(taskWake ? [null] : [])])].map(node => ({ tenant: scope.tenant, node, ...(node === null && taskHints.length ? { tasks: taskHints } : {}) }));
        elapsed("encode"); const sql = `WITH ${statements.join(",")} SELECT ${statements.map((_, index) => `(SELECT count(*) FROM w${index}) AS w${index}`).join(",")}`;
        if (finish || advance) {
          // Each CTE is constrained to at most one row by the scoped primary key.
          // Reciprocal count raises division-by-zero on a stale revision before
          // COMMIT, preserving whole-transaction rollback while batching the wire.
          const guarded = sql.replace(/\(SELECT count\(\*\) FROM w(\d+)\) AS w\1/g, "1/(SELECT count(*) FROM w$1) AS w$1");
          const name = "anyvia_final_write_" + createHash("sha256").update(guarded).digest("hex").slice(0, 32), shapes = finalWriteShapes.get(client) ?? new Set<string>(); finalWriteShapes.set(client, shapes);
          let write = inlinePostgresReads({ sql: guarded, values });
          if (shapes.has(name) || shapes.size < 64) {
            if (!shapes.has(name)) { await client.query(`PREPARE ${name} AS ${guarded}`); shapes.add(name); }
            write = `EXECUTE ${name}(${values.map(postgresParameterLiteral).join(",")})`;
          }
          try {
            const result = await client.query(`${write}; ${advance?.sql ?? finish!()}`) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
            advance?.opened(result); elapsed(advance?.savepoint ? "pipelined_write_read" : "write_commit");
          } catch (error) {
            if (advance?.savepoint) {
              // The next savepoint exists only if this write and its deferred
              // constraints succeeded. A next-read SQL error must not erase
              // this original unit; roll back the next read and reject that
              // sibling, while retaining all results until the group COMMIT.
              try { await client.query(`ROLLBACK TO SAVEPOINT ${advance.savepoint}`); advance.failed(error); hints.push(...signals); return applied.result; } catch { /* This unit failed before the next savepoint; its caller rolls it back. */ }
            }
            if (advance && (error as { code?: string }).code === "22012") throw new HostError("IDEMPOTENCY_CONFLICT");
            throw error;
          }
        } else {
          const shape = "anyvia_write_" + createHash("sha256").update(sql).digest("hex").slice(0, 32), shapes = preparedWriteShapes.get(client) ?? new Set<string>(); preparedWriteShapes.set(client, shapes);
          const cache = shapes.has(shape) || shapes.size < 64;
          const counts = (await client.query({ ...(cache ? { name: shape } : {}), text: sql, values })).rows[0]; if (cache) shapes.add(shape); elapsed("write");
          if (statements.some((_, index) => Number(counts[`w${index}`]) !== 1)) throw new HostError("IDEMPOTENCY_CONFLICT");
        }
        hints.push(...signals);
      }
      else if (advance?.savepoint) {
        try { const result = await client.query(advance.sql) as unknown as Array<{ rows: Array<Record<string, unknown>> }>; advance.opened(result); elapsed("pipelined_read"); }
        catch (error) { try { await client.query(`ROLLBACK TO SAVEPOINT ${advance.savepoint}`); advance.failed(error); } catch { throw error; } }
      }
      return applied.result;
  }
  private async preparedReads<T>(client: PoolClient, scope: TxScope, plan: TransactionPlan<T>): Promise<string> {
    const query = postgresReads(scope.tenant, plan.reads), name = "anyvia_read_" + createHash("sha256").update(query.sql).digest("hex").slice(0, 32);
    const shapes = preparedReadShapes.get(client) ?? new Map<string, string>(); preparedReadShapes.set(client, shapes);
    if (!shapes.has(name)) {
      if (shapes.size >= 64) { const old = shapes.keys().next().value!; await client.query(`DEALLOCATE ${old}`); shapes.delete(old); }
      await client.query(`PREPARE ${name} AS ${query.sql}`); shapes.set(name, query.sql);
    } else { const shape = shapes.get(name)!; shapes.delete(name); shapes.set(name, shape); }
    return `EXECUTE ${name}${query.values.length ? `(${query.values.map(postgresParameterLiteral).join(",")})` : ""}`;
  }
  private async decodeRows<T>(client: PoolClient, scope: TxScope, plan: TransactionPlan<T>, found: { rows: Array<Record<string, unknown>> }, committedHint = false): Promise<Map<string, StoredEntity[]>> {
    const rows = new Map<string, StoredEntity[]>();
    const records = found.rows as Array<{ read_name: string; data: string | null; reference_ids: string[] | null }>;
    const pending = [...plan.reads];
    while (pending.length) {
      const ready = pending.filter(read => !read.idsFrom || (Array.isArray(read.idsFrom.read) ? read.idsFrom.read : [read.idsFrom.read]).every(name => rows.has(name)));
      if (!ready.length) throw new HostError("INVALID_REQUEST");
      for (const read of ready) {
      const entries = records.filter(row => row.read_name === read.name), refs = entries.find(row => row.data === null)?.reference_ids;
      if (refs) { if (refs.length > 4096) throw new HostError("CAPACITY_EXHAUSTED"); refs.forEach(identifier); }
      const group = entries.filter((row: { data: string | null }) => row.data !== null), limit = read.limit ?? 10000;
      if (group.length > limit && !read.truncate) throw new HostError("CAPACITY_EXHAUSTED");
      rows.set(read.name, group.slice(0, limit).map(row => JSON.parse(row.data!) as StoredEntity));

      const expected = referencedIds(read, rows), actual = refs ?? null;
      if (expected === null ? actual !== null : actual === null || JSON.stringify([...expected].sort()) !== JSON.stringify([...actual].sort())) { if (committedHint) throw new ReadGraphMismatch(); await client.query("SELECT set_config('anyvia.tenant',$1,true),set_config('anyvia.actor',$2,true)", [scope.tenant, scope.actor]); return this.readRowsUnbatched(client, scope, plan); }
      pending.splice(pending.indexOf(read), 1);
      }
    }
    return rows;
  }
  /** Rare irregular imported JSON is resolved by the original interpreter on
   * this same transaction connection, before the business callback runs. */
  private async readRowsUnbatched<T>(client: PoolClient, scope: TxScope, plan: TransactionPlan<T>): Promise<Map<string, StoredEntity[]>> {
    const rows = new Map<string, StoredEntity[]>(), pending = [...plan.reads];
    while (pending.length) {
      const ready = pending.filter(read => !read.idsFrom || (Array.isArray(read.idsFrom.read) ? read.idsFrom.read : [read.idsFrom.read]).every(name => rows.has(name)));
      if (!ready.length) throw new HostError("INVALID_REQUEST");
      const values: unknown[] = [scope.tenant], queries: string[] = [];
      const parameter = (value: unknown) => { values.push(value); return `$${values.length}`; };
      for (const read of ready) {
        const conditions = ["tenant_id=$1"], ids = referencedIds(read, rows), order = read.order ?? "id", limit = read.limit ?? 10000;
        for (const [column, value] of Object.entries(read.where ?? {})) conditions.push(value === null ? `${column} IS NULL` : `${column}=${parameter(value)}`);
        for (const [column, value] of Object.entries(read.after ?? {})) conditions.push(`${column}>${parameter(value)}`);
        for (const [column, value] of Object.entries(read.before ?? {})) conditions.push(`${column}<${parameter(value)}`);
        if (ids !== null) conditions.push(`${read.idsFrom?.column ?? "id"}=ANY(${parameter(ids)}::text[])`);
        if (read.seek) conditions.push(`(created_at,id)<(${parameter(read.seek.at)}::bigint,${parameter(read.seek.id)}::text)`);
        const ordering = order === "position" ? "CAST(position AS BIGINT),id" : order === "created_at" ? `created_at ${read.descending ? "DESC" : "ASC"},id ${read.descending ? "DESC" : "ASC"}` : `${order},id`;
        queries.push(`(SELECT ${parameter(read.name)}::text AS read_name,data,row_number() OVER(ORDER BY ${ordering}) AS read_order FROM ${executionTableName(read.table)} WHERE ${conditions.join(" AND ")} ORDER BY ${ordering} LIMIT ${parameter(limit + 1)})`);
      }
      const found = await client.query(`SELECT * FROM (${queries.join(" UNION ALL ")}) requested ORDER BY read_name,read_order`, values);
      for (const read of ready) { const entries = found.rows.filter((row: { read_name: string }) => row.read_name === read.name), limit = read.limit ?? 10000; if (entries.length > limit && !read.truncate) throw new HostError("CAPACITY_EXHAUSTED"); rows.set(read.name, entries.slice(0, limit).map((row: { data: string }) => JSON.parse(row.data) as StoredEntity)); pending.splice(pending.indexOf(read), 1); }
    }
    return rows;
  }
  private async metadata<T>(client: PoolClient, scope: TxScope, plan: TransactionPlan<T>): Promise<T> {
    const allowed = new Set(["tenants", "memberships", "nodes", "profiles", "checkouts", "streams", "tasks", "fairness", "agent_actions", "approvals", "instances", "host_prepares", "attempts", "grants"]);
    if (!plan.readOnly || !scope.service || scope.session || scope.device || plan.reads.some(read => !allowed.has(read.table))) throw new HostError("AUTH_REVOKED");
    const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const readsSql = await this.preparedReads(client, scope, plan);
    const opened = await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='10000'; SELECT set_config('anyvia.tenant',${literal(scope.tenant)},true),set_config('anyvia.actor',${literal(scope.actor)},true); SELECT quarantined FROM collaboration.tenant_guard WHERE tenant_id=${literal(scope.tenant)}; ${readsSql}; COMMIT`) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
    const guard = opened.at(-3)?.rows[0]; if (!guard || Number(guard.quarantined)) throw new HostError("RESTORE_QUARANTINED");
    // These immutable hint rows were read in one committed repeatable-read
    // snapshot. This callback cannot read bodies, write or establish authority.
    let rows: Map<string, StoredEntity[]>;
    try { rows = await this.decodeRows(client, scope, plan, opened.at(-2)!, true); }
    catch (error) {
      if (!(error instanceof ReadGraphMismatch)) throw error;
      const restarted = await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='10000'; SELECT set_config('anyvia.tenant',${literal(scope.tenant)},true),set_config('anyvia.actor',${literal(scope.actor)},true); SELECT quarantined FROM collaboration.tenant_guard WHERE tenant_id=${literal(scope.tenant)}`) as unknown as Array<{ rows: Array<{ quarantined: number }> }>;
      const current = restarted.at(-1)?.rows[0]; if (!current || Number(current.quarantined)) throw new HostError("RESTORE_QUARANTINED");
      rows = await this.readRowsUnbatched(client, scope, plan); await client.query("COMMIT");
    }
    const time = this.wallClock?.() ?? scope.observedAt;
    if (!Number.isSafeInteger(time) || time < 0) throw new HostError("INVALID_REQUEST");
    const result = plan.apply(rows, time); if (!result || typeof (result as unknown as { then?: unknown }).then === "function" || result.writes.length || result.result && typeof (result.result as { then?: unknown }).then === "function") throw new HostError("AUTH_REVOKED");
    return result.result;
  }
  stopWake(): void { if (this.notificationClient) { this.notificationClient.release(true); this.notificationClient = undefined; } }
  close(): Promise<void> { return this.closePromise ??= this.drainAndClose(); }
  private async drainAndClose(): Promise<void> {
    this.closing = true; clearTimeout(this.wakeTimer); this.pendingWake.clear(); this.stopWake();
    // Drain admitted units before ending the pool. A queued unit may not own a
    // connection yet; pool.end alone cannot prove that its original COMMIT has
    // finished. New callers fail closed while existing results settle normally.
    while (this.waitingAuthoritative || this.metadataActive || this.leaseActive || this.leaseTouchDrain || this.drainingUnits.size) await new Promise(resolve => setTimeout(resolve, 10));
    await this.wakeDrain; await this.pool.end();
  }
}
