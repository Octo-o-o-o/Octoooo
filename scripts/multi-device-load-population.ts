import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Pool } from "pg";
import type { LoadCostCall } from "./multi-device-load-cost.js";

type CostReport = { replica: number; at: number; calls: LoadCostCall[] };
type CostState = { pid: number; call_id?: string; state: string; wait_event_type: string | null; wait_event: string | null; blockers: number[] };
export function matchCostPopulation(before: CostReport[], after: CostReport[], observed: CostState[], requested: number, completed: number) {
  return observed.flatMap(state => {
    const first = before.find(report => report.at <= requested && report.calls.some(call => call.pid === state.pid));
    const last = after.find(report => report.replica === first?.replica && report.at >= completed);
    const a = first?.calls.find(call => call.pid === state.pid), b = last?.calls.find(call => call.pid === state.pid);
    // A released/reused PID, a missing report, or another command stays unknown.
    if (!a?.slot_id || a.slot_id !== b?.slot_id || !state.call_id || ![a.call_id, b?.call_id].includes(state.call_id)) return [];
    return [{ ...state, lane: a.lane, tenant: a.tenant, slot_id: a.slot_id }];
  });
}

/** Whole borrowed-slot population, not the oldest or slowest few calls.
 * Samples are non-atomic, exact IDs are mandatory, and waits are not CPU. */
export class LoadCostPopulation {
  private readonly calls = new Map<number, { at: number; calls: LoadCostCall[] }>();
  private readonly changed = new Set<() => void>();
  private readonly samples: unknown[] = [];
  private pending: Promise<void> | undefined;
  private timer?: NodeJS.Timeout;
  private overflow = false;
  private unavailable = 0;
  constructor(private readonly pool: Pool) {}
  update(replica: number, calls: LoadCostCall[], at: number): void { this.calls.set(replica, { at, calls: calls.map(row => ({ ...row })) }); for (const wake of this.changed) wake(); }
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { if (!this.pending) this.pending = this.sample().finally(() => { this.pending = undefined; }); }, 200); this.timer.unref();
  }
  private async sample(): Promise<void> {
    if (this.samples.length >= 1500) { this.overflow = true; return; }
    const before_reports = [...this.calls].map(([replica, row]) => ({ replica, ...row })), expected = before_reports.flatMap(row => row.calls), ids = [...new Set(expected.map(row => row.pid))];
    if (!ids.length) return;
    const requested = Date.now(), began = performance.now();
    try {
      const result = await this.pool.query(`WITH before AS MATERIALIZED (SELECT clock_timestamp() AS at,pg_read_file('/proc/'||pg_backend_pid()||'/schedstat',0,256) AS sched),
        observed AS MATERIALIZED (SELECT a.pid,a.state,a.wait_event_type,a.wait_event,(regexp_match(a.query,'anyvia_cost:([0-9]+[.][0-9]+)'))[1] AS call_id,CASE WHEN a.wait_event='advisory' THEN pg_blocking_pids(a.pid) ELSE ARRAY[]::integer[] END AS blockers FROM pg_stat_activity a CROSS JOIN before WHERE a.usename='anyvia_app' AND a.pid=ANY($1::integer[])),
        after AS MATERIALIZED (SELECT barrier.n,clock_timestamp() AS at,pg_read_file('/proc/'||pg_backend_pid()||'/schedstat',0,256) AS sched FROM (SELECT count(*) AS n FROM observed) barrier)
        SELECT row_to_json(before) AS before,row_to_json(after) AS after,(SELECT json_agg(observed) FROM observed) AS observed FROM before CROSS JOIN after`, [ids]);
      const completed = Date.now(), observerWall = performance.now() - began;
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); this.changed.delete(wake); resolve(); };
        const wake = () => { if (this.calls.size === 4 && [...this.calls.values()].every(row => row.at >= completed)) done(); };
        const timer = setTimeout(done, 2000);
        this.changed.add(wake); wake();
      });
      const after_reports = [...this.calls].map(([replica, row]) => ({ replica, ...row }));
      this.samples.push({ requested_at: requested, completed_at: completed, observer_wall_ms: observerWall, before_reports, after_reports, ...result.rows[0], matched: matchCostPopulation(before_reports, after_reports, result.rows[0].observed ?? [], requested, completed) });
    } catch { this.unavailable++; }
  }
  async stop(output: string): Promise<boolean> {
    clearInterval(this.timer); await this.pending;
    const complete = !this.overflow && !this.unavailable && this.samples.length > 0;
    writeFileSync(output, JSON.stringify({ scope: "All four Gateway borrowed slots every 200ms without overlap. SQL comments only; no application probes or replay. Exact call IDs exclude races. Sampled occupancy is not exclusive lock time or CPU. Own observer schedstat CPU/runqueue brackets retained; wall time includes queue/wire. Cold, business and post-business phases are distinct.", complete, overflow: this.overflow, unavailable: this.unavailable, samples: this.samples }), { mode: 0o600, flag: "wx" });
    return complete;
  }
}
