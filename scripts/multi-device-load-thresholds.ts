export type LoadWindowTimings = Readonly<Record<string, { p95_ms?: number | null; p99_ms?: number | null }>>;
type LoadDiagnostic = { expected: boolean; code: string; kind?: string; tenant?: string; node?: string; at?: number };

/** Call after observation drains. A delayed heartbeat rejection is expected
 * only for this exact node after its original revocation actually committed. */
export function classifyCommittedRevocations(diagnostics: LoadDiagnostic[], committed: ReadonlyMap<string, number>): void {
  for (const diagnostic of diagnostics) {
    const at = committed.get(`${diagnostic.tenant}:${diagnostic.node}`);
    if (at !== undefined && diagnostic.at !== undefined && diagnostic.at >= at && diagnostic.kind === "heartbeat" && ["FENCE_STALE", "AUTH_REVOKED"].includes(diagnostic.code)) diagnostic.expected = true;
  }
}

/** Every original window, including offered-traffic warmup, must pass on its
 * own. Aggregate or later-window success cannot erase an earlier failure. */
export function loadWindowWithinSlo(timings: LoadWindowTimings, browserPaint: boolean): boolean {
  return (timings.l1?.p95_ms ?? Infinity) <= 300 && (timings.l1?.p99_ms ?? Infinity) <= 1000 && (timings.placement?.p95_ms ?? Infinity) <= 1000 && (timings.receipt?.p95_ms ?? Infinity) <= 2000 && (!browserPaint || (timings.browser_paint?.p95_ms ?? Infinity) <= 2000);
}
export function loadWindowsWithinSlo(warmup: LoadWindowTimings, measured: readonly LoadWindowTimings[], browserPaint: boolean): boolean {
  return measured.length === 4 && loadWindowWithinSlo(warmup, browserPaint) && measured.every(timings => loadWindowWithinSlo(timings, browserPaint));
}
