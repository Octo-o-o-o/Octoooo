import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Pool } from "pg";

export type LoadActiveSql = { call_id: string; pid: number; tenant: string; group_id: string; unit_ids: string[]; phase: string; requested_at: number };

/** Diagnostic only: at most four actual slow calls, once per 200ms, using the
 * already owned admin pool. A unique SQL comment prevents PID reuse or a later
 * statement from being attributed to the original call. No SQL is retained. */
export class LoadTargetedWaits {
  private readonly active = new Map<number, LoadActiveSql[]>();
  private readonly samples: unknown[] = [];
  private pending: Promise<void> | undefined;
  private readonly timer: NodeJS.Timeout;
  private overflow = false;
  private unavailable = false;
  private written = false;
  get complete(): boolean { return !this.overflow && !this.unavailable; }
  constructor(private readonly pool: Pick<Pool, "query">) { this.timer = setInterval(() => { void this.sample(); }, 200); this.timer.unref(); }
  update(replica: number, calls: LoadActiveSql[]): void {
    if (calls.length > 128 || calls.some(call => !Number.isSafeInteger(call.pid) || !Number.isFinite(call.requested_at) || !/^[0-9]+\.[0-9]+$/u.test(call.call_id))) { this.unavailable = true; return; }
    this.active.set(replica, calls);
  }
  async sample(): Promise<void> {
    if (this.pending) return this.pending;
    const selected = [...this.active.values()].flat().filter(call => Date.now() - call.requested_at >= 200).sort((a, b) => a.requested_at - b.requested_at).slice(0, 4);
    if (!selected.length) return;
    if (this.samples.length >= 5000) { this.overflow = true; return; }
    const began = performance.now();
    this.pending = (async () => {
      try {
        const result = await this.pool.query(`WITH victims AS MATERIALIZED (
          SELECT pid,state,wait_event_type,wait_event,substring(query FROM '[/][*]anyvia_load:([0-9]+[.][0-9]+)[*][/]') AS call_id,
            extract(epoch FROM query_start)*1000 AS query_start_ms,pg_blocking_pids(pid) AS blocking_pids
          FROM pg_stat_activity WHERE datname=current_database() AND usename='anyvia_app' AND pid=ANY($1::int[])
        ), blockers AS MATERIALIZED (
          SELECT pid,state,wait_event_type,wait_event,substring(query FROM '[/][*]anyvia_load:([0-9]+[.][0-9]+)[*][/]') AS last_call_id,
            extract(epoch FROM query_start)*1000 AS query_start_ms
          FROM pg_stat_activity WHERE pid IN (SELECT unnest(blocking_pids) FROM victims)
        ) SELECT extract(epoch FROM clock_timestamp())*1000 AS at_ms,
          coalesce((SELECT jsonb_agg(to_jsonb(victims)) FROM victims),'[]'::jsonb) AS victims,
          coalesce((SELECT jsonb_agg(to_jsonb(blockers)) FROM blockers),'[]'::jsonb) AS blockers`, [selected.map(call => call.pid)]);
        const row = result.rows[0];
        const witnesses = (row.victims as Array<{ pid: number; call_id: string | null }>).map(victim => {
          const expected = selected.find(call => call.pid === victim.pid)!;
          return { ...victim, expected_call: expected, call_id_matched: victim.call_id === expected.call_id };
        });
        this.samples.push({ requested_at: Date.now() - (performance.now() - began), observer_ms: performance.now() - began, at_ms: row.at_ms, witnesses, blockers: row.blockers });
      } catch { this.unavailable = true; this.samples.push({ unavailable: true, observer_ms: performance.now() - began }); }
    })().finally(() => { this.pending = undefined; });
    return this.pending;
  }
  async stop(output: string): Promise<boolean> {
    clearInterval(this.timer); await this.pending;
    if (!this.written) { this.written = true; writeFileSync(output, JSON.stringify({ scope: "Targeted sampled occupancy only, not exact durations or an atomic whole-system snapshot. observer_ms includes pool/wire/client scheduling, not just SQL cost. Only call_id_matched witnesses identify the original SQL. Blocker last_call_id may identify an already returned call holding authority. No SQL, bodies or credentials retained.", overflow: this.overflow, unavailable: this.unavailable, samples: this.samples }), { mode: 0o600, flag: "wx" }); }
    return this.complete;
  }
}
