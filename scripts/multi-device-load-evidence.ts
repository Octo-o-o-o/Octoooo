/** Bounded examples are presentation only. Verdicts use every observed error. */
export type LoadDiagnostic = { phase: string; code: string; expected: boolean; kind?: string; tenant?: string; node?: string; at?: number; completed_at?: number; client_request_id?: string; window?: number; elapsed_ms?: number };
export const loadErrorCode = (error: unknown): string => {
  const code = (error as { code?: unknown })?.code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(code) ? code : "UNKNOWN_ERROR";
};
export class LoadErrorEvidence {
  readonly samples: LoadDiagnostic[] = [];
  private readonly groups = new Map<string, { diagnostic: LoadDiagnostic; count: number }>();
  private total = 0;
  private overflow = 0;
  private unknownCount = 0;
  private readonly codeCounts: Record<string, number> = {};
  constructor(private readonly sampleLimit = 200, private readonly groupLimit = 100000) {}
  record(diagnostic: LoadDiagnostic): void {
    this.total++;
    if (diagnostic.code === "UNKNOWN_ERROR") this.unknownCount++;
    const code = Object.hasOwn(this.codeCounts, diagnostic.code) || Object.keys(this.codeCounts).length < 256 ? diagnostic.code : "OTHER_CODES";
    this.codeCounts[code] = (this.codeCounts[code] ?? 0) + 1;
    if (this.samples.length < this.sampleLimit) this.samples.push({ ...diagnostic });
    // Keep original principal/time for delayed revocation classification. Never
    // substitute the callback completion time for when a frame was submitted.
    const key = JSON.stringify([diagnostic.phase, diagnostic.code, diagnostic.expected, diagnostic.kind, diagnostic.tenant, diagnostic.node, diagnostic.at]);
    const old = this.groups.get(key);
    if (old) old.count++;
    else if (this.groups.size < this.groupLimit) this.groups.set(key, { diagnostic: { ...diagnostic }, count: 1 });
    else this.overflow++;
  }
  summary(committed: ReadonlyMap<string, number> = new Map()) {
    const expected = (value: LoadDiagnostic) => value.code !== "UNKNOWN_ERROR" && (value.expected || (value.kind === "heartbeat" && ["FENCE_STALE", "AUTH_REVOKED"].includes(value.code) && value.at !== undefined && value.at >= (committed.get(`${value.tenant}:${value.node}`) ?? Infinity)));
    let expectedCount = 0;
    for (const { diagnostic, count } of this.groups.values()) {
      if (expected(diagnostic)) expectedCount += count;
    }
    return { total: this.total, expected: expectedCount, unexpected: this.total - expectedCount, unknown: this.unknownCount, overflow: this.overflow, samples_omitted: this.total - this.samples.length, codes: { ...this.codeCounts }, complete: this.overflow === 0, pass: this.total === expectedCount && this.overflow === 0, samples: this.samples.map(value => ({ ...value, expected: expected(value) })) };
  }
}

export type LoadOffer = { client_request_id: string; tenant: string; window: number; seq: number; planned: number; plannedWall: number; submitted: number; submittedWall: number };
export type LoadRequest = LoadOffer & { outcome: "pending" | "accepted" | "rejected" | "unknown"; completed?: number; completedWall?: number; elapsed_ms?: number; code?: string; task?: string; verified_task?: string; verified_state?: string };
export class LoadRequestEvidence {
  readonly requests = new Map<string, LoadRequest>();
  private invalid = 0;
  private overflow = 0;
  private lookupCompleted = false;
  constructor(private readonly limit = 50000) {}
  offer(value: LoadOffer): void {
    if (!/^[a-f0-9-]{36}$/.test(value.client_request_id) || !value.tenant || ![value.window, value.seq, value.planned, value.plannedWall, value.submitted, value.submittedWall].every(Number.isFinite) || this.requests.has(value.client_request_id)) { this.invalid++; return; }
    if (this.requests.size >= this.limit) { this.overflow++; return; }
    const { client_request_id, tenant, window, seq, planned, plannedWall, submitted, submittedWall } = value;
    this.requests.set(client_request_id, { client_request_id, tenant, window, seq, planned, plannedWall, submitted, submittedWall, outcome: "pending" });
  }
  finish(value: LoadOffer & { task?: string; completed: number; completedWall: number; elapsed_ms: number; code?: string; rejected?: boolean }): void {
    const row = this.requests.get(value.client_request_id);
    if (!row || row.outcome !== "pending" || row.tenant !== value.tenant || row.window !== value.window || row.seq !== value.seq || value.completed < row.submitted || !Number.isFinite(value.elapsed_ms) || value.elapsed_ms < 0) { this.invalid++; return; }
    Object.assign(row, { completed: value.completed, completedWall: value.completedWall, elapsed_ms: value.elapsed_ms, outcome: value.task ? "accepted" : value.rejected ? "rejected" : "unknown", ...(value.task ? { task: value.task } : { code: value.code ?? "UNKNOWN_ERROR" }) });
  }
  reconcile(rows: readonly { tenant: string; client_request_id: string; id: string; state: string }[]): void {
    this.lookupCompleted = true;
    const seen = new Set<string>();
    for (const value of rows) {
      const row = this.requests.get(value.client_request_id);
      if (!row || row.tenant !== value.tenant || seen.has(value.client_request_id) || row.task && row.task !== value.id) { this.invalid++; continue; }
      seen.add(value.client_request_id); row.verified_task = value.id; row.verified_state = value.state;
    }
  }
  summary() {
    const rows = [...this.requests.values()], count = (outcome: LoadRequest["outcome"]) => rows.filter(row => row.outcome === outcome).length;
    const accepted = count("accepted"), pending = count("pending"), rejected = count("rejected"), unknown = count("unknown");
    const missing = rows.filter(row => row.outcome === "accepted" && !row.verified_task).length;
    const incomplete = rows.filter(row => row.outcome === "accepted" && row.verified_state !== "completed").length;
    return { offered: rows.length + this.overflow, accepted, rejected, unknown, pending, invalid: this.invalid, overflow: this.overflow, accepted_missing_from_database: missing, accepted_not_completed: incomplete, checked_original_ids: this.lookupCompleted ? rows.length : 0, lookup_status: this.lookupCompleted ? "COMPLETE" : "NOT_RUN", committed_original_ids: rows.filter(row => !!row.verified_task).length, late_committed_unknown: rows.filter(row => row.outcome === "unknown" && row.verified_task).length, pass: this.lookupCompleted && !this.invalid && !this.overflow && !pending && !rejected && !unknown && !missing && !incomplete && accepted === rows.length };
  }
}

export const loadDiagnosticFlags = ["--wait-profile", "--sql-profile", "--resource-profile", "--native-profile", "--profile", "--surface-http-diagnostic", "--capacity-profile", "--control-cost-profile", "--population-cost-profile", "--short-window"] as const;
export function loadDiagnosticModes(argv: readonly string[]): string[] { return loadDiagnosticFlags.filter(flag => argv.includes(flag)); }

/** Missing endpoint samples and observation loss are failures, even with fast p95. */
export type LoadCoverageWindow = { offered_tasks: number; accepted_tasks: number; durable_receipt_events: number; gateway_receipt_acks: number; timings: Record<string, { samples: number }> };
export function loadCoverageWithinBounds(windows: readonly LoadCoverageWindow[], expected: readonly number[], browser: boolean, overflow: boolean, childFailed: boolean): boolean {
  return !overflow && !childFailed && windows.length === expected.length && windows.every((window, index) => window.offered_tasks === expected[index] && window.accepted_tasks === window.offered_tasks && window.durable_receipt_events === window.offered_tasks * 20 && window.gateway_receipt_acks === window.offered_tasks * 20 && ["l1", "placement", "receipt", ...(browser ? ["browser_paint"] : [])].every(key => window.timings[key]?.samples === window.offered_tasks));
}
