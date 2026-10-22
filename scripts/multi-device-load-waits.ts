import { writeFileSync } from "node:fs";
import type { Pool } from "pg";
import { performance } from "node:perf_hooks";

/** Observation only: no SQL text, tenant content, credentials or workload changes. */
export function observeLoadWaits(pool: Pool, output: string): { stop(): Promise<boolean> } {
  const samples: unknown[] = []; let pending: Promise<void> | undefined, overflow = false;
  const sample = () => {
    if (pending) return;
    if (samples.length >= 12000) { overflow = true; return; }
    const requested = Date.now(), began = performance.now();
    pending = (async () => {
      try {
        const result = await pool.query(`SELECT
          (extract(epoch FROM clock_timestamp())*1000)::bigint::text AS at_ms,
          pg_current_wal_lsn()::text AS current_wal_lsn,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('pid',pid,'replica',application_name,'state',state,'wait_type',wait_event_type,'wait',wait_event,'query_ms',extract(epoch FROM clock_timestamp()-query_start)*1000,'transaction_ms',extract(epoch FROM clock_timestamp()-xact_start)*1000,'blocking_pids',pg_blocking_pids(pid),'schedstat',pg_read_file('/proc/'||pid||'/schedstat',0,256,true),'phase',CASE WHEN query LIKE 'COMMIT;%' THEN 'final-commit' WHEN query LIKE 'SELECT observed_at,%' THEN 'floor-read-open' WHEN query LIKE 'SELECT pg_advisory_lock%' THEN 'writer-open' WHEN query LIKE 'SELECT clock_scope,%' THEN 'group-floor' WHEN query LIKE 'BEGIN%' THEN 'group-or-metadata-open' WHEN query LIKE 'EXECUTE anyvia_final_write%' OR query LIKE 'WITH w0%' THEN 'original-write' ELSE 'other' END)), '[]'::jsonb) FROM pg_stat_activity WHERE datname=current_database() AND usename='anyvia_app') AS backends,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('state',state,'sync_state',sync_state,'write_lsn',write_lsn,'flush_lsn',flush_lsn,'replay_lsn',replay_lsn,'write_lag_ms',extract(epoch FROM write_lag)*1000,'flush_lag_ms',extract(epoch FROM flush_lag)*1000,'replay_lag_ms',extract(epoch FROM replay_lag)*1000,'pending_flush_bytes',pg_wal_lsn_diff(pg_current_wal_lsn(),flush_lsn))), '[]'::jsonb) FROM pg_stat_replication) AS replication`);
        samples.push({ requested_at: requested, completed_at: Date.now(), observer_ms: performance.now() - began, ...result.rows[0] });
      } catch { samples.push({ requested_at: requested, completed_at: Date.now(), unavailable: true }); }
    })().finally(() => { pending = undefined; });
  };
  sample(); const timer = setInterval(sample, 100); timer.unref();
  return { stop: async () => { clearInterval(timer); await pending; writeFileSync(output, JSON.stringify({ scope: "100ms sampled actual PG backend wait and replication state; sampled occupancy, not exact per-transaction wait duration; diagnostics only", overflow, samples }), { mode: 0o600, flag: "wx" }); return !overflow && !samples.some(value => (value as { unavailable?: boolean }).unavailable); } };
}
