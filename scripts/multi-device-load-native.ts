import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

/** Explicit --native-profile only. Counters are not an atomic snapshot and
 * backend CPU/runqueue totals are not a request's critical-path duration. */
export function observeLoadNative(read: () => Promise<Record<string, string> | null>, output: string) {
  const samples: Array<{ requested_at: number; completed_at: number; observer_ms: number; counters?: string; unavailable?: boolean }> = [];
  let pending: Promise<void> | undefined, overflow = false;
  const sample = () => {
    if (pending) return;
    if (samples.length >= 2400) { overflow = true; return; }
    const before = performance.now(), requested_at = Date.now();
    pending = read().then(value => { samples.push({ requested_at, completed_at: Date.now(), observer_ms: performance.now() - before, ...(value?.native ? { counters: value.native } : { unavailable: true }) }); }).catch(() => { samples.push({ requested_at, completed_at: Date.now(), observer_ms: performance.now() - before, unavailable: true }); }).finally(() => { pending = undefined; });
  };
  sample(); const timer = setInterval(sample, 500); timer.unref();
  return { stop: async () => {
    clearInterval(timer); await pending;
    const complete = !overflow && samples.length > 0 && samples.every(value => !value.unavailable);
    writeFileSync(output, JSON.stringify({ schema: "anyvia.load-native/1", scope: "Owned local PG only; 500ms nonoverlapping fixed read-only Linux counter collection. Observer subprocess/CLI cost is included and must be compared with observer-off runs. Snapshots internally non-atomic; no per-request causal allocation.", complete, overflow, samples }), { mode: 0o600, flag: "wx" });
    return complete;
  } };
}
