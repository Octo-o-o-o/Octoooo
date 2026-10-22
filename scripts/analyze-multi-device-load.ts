import { readFileSync, statSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const finite = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : Infinity;

/** Re-evaluate every original window. PARTIAL is never whole-product PASS;
 * historical schemas without complete request/error evidence cannot inherit it. */
export function evaluateLoadEvidence(result: Row, environment: Row, paint: Row = {}) {
  const browser = environment.browser_paint === true, diagnostic = result.diagnostic_only === true || ["wait_profile", "sql_profile", "resource_profile", "profile", "native_profile", "surface_http_diagnostic"].some(key => environment[key] === true) || Array.isArray(result.diagnostic_modes) && result.diagnostic_modes.length > 0;
  const measured = [row(result.warmup), ...(Array.isArray(result.repeats) ? result.repeats.map(row) : [])];
  const expected = [1000, 3000, 3000, 3000, 1000];
  const windows = expected.map((offered, repeat) => {
    const value = measured.find(value => value.repeat === repeat);
    if (!value) return { repeat, status: "NOT_RUN", failures: ["window_missing"] };
    const timings = row(value.timings), failures: string[] = [];
    for (const [key, count] of Object.entries({ offered_tasks: offered, accepted_tasks: offered, durable_receipt_events: offered * 20, gateway_receipt_acks: offered * 20 })) if (value[key] !== count) failures.push(key);
    for (const key of ["l1", "placement", "receipt", ...(browser ? ["browser_paint"] : [])]) if (row(timings[key]).samples !== offered) failures.push(`${key}.samples`);
    for (const [key, percentile, limit] of [["l1","p95_ms",300],["l1","p99_ms",1000],["placement","p95_ms",1000],["receipt","p95_ms",2000],...(browser?[["browser_paint","p95_ms",2000]]:[])] as Array<[string,string,number]>) if (finite(row(timings[key])[percentile]) > limit) failures.push(`${key}.${percentile}`);
    return { repeat, status: failures.length ? "FAIL" : "PASS", failures, offered_tasks: value.offered_tasks, accepted_tasks: value.accepted_tasks, durable_receipt_events: value.durable_receipt_events, gateway_receipt_acks: value.gateway_receipt_acks, timings };
  });
  const durability = row(environment.durability);
  const frozen = result.mode === "full" && result.replicas === 4 && environment.gateway_pool_connections_total === 128 && environment.tenants === 100 && environment.connections === 10000 && environment.historical_task_rows === 1000000 && environment.offered_tps === 100 && environment.receipt_events_per_task === 20 && environment.warmup_seconds === 10 && environment.steady_seconds === 30 && ["fsync", "synchronous_commit", "full_page_writes"].every(key => durability[key] === "on");
  const errors = row(result.error_summary), requests = row(result.request_summary), all = row(result.timings);
  const countComplete = result.offeredTasks === 11000 && result.acceptedTasks === 11000 && result.durableEvents === 220000 && result.receiptAcks === 220000 && errors.pass === true && errors.overflow === 0 && requests.pass === true && requests.offered === 11000 && requests.checked_original_ids === 11000 && requests.unknown === 0 && requests.pending === 0 && result.coverage_pass === true;
  const paintProof = !browser || paint.status === "PASS" && paint.samples === 11000 && row(paint.cohort_proof).complete === true && paint.trace_completed === true && paint.trace_data_loss === false && paint.trace_overflow === false;
  const recovery = row(all.reconnect).samples === 100 && finite(row(all.reconnect).p95_ms) <= 75000 && row(all.revocation).samples === 100 && finite(row(all.revocation).p95_ms) <= 2000;
  const aggregate = ["l1", "placement", "receipt", ...(browser ? ["browser_paint"] : [])].every(key => row(all[key]).samples === 10000) && finite(row(all.l1).p95_ms) <= 300 && finite(row(all.l1).p99_ms) <= 1000 && finite(row(all.placement).p95_ms) <= 1000 && finite(row(all.receipt).p95_ms) <= 2000 && (!browser || finite(row(all.browser_paint).p95_ms) <= 2000);
  const pass = !diagnostic && frozen && countComplete && paintProof && recovery && aggregate && windows.every(window => window.status === "PASS") && result.status === "PARTIAL";
  return { schema: "anyvia.load-analysis/1", formal_local_status: diagnostic ? "NOT_RUN" : pass ? "PASS" : "FAIL", overall_status: diagnostic ? result.status === "DIAGNOSTIC_COMPLETE" ? "DIAGNOSTIC_COMPLETE" : "FAIL" : pass ? "PARTIAL" : "FAIL", diagnostic_only: diagnostic, frozen_workload: frozen, original_cohort_complete: countComplete, native_paint_complete: paintProof, reconnect_revoke_pass: recovery, windows, request_summary: requests, error_summary: errors, scope: "Author local evidence only; real OS/provider/IaaS/public network/72h/monthly/hosted CI/signing/release remain separate. No replay or DB restoration." };
}

function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/analyze-multi-device-load.ts --input <existing-absolute-load-directory> --output <new-absolute-analysis-directory>\nRead-only, bounded JSON analysis and SHA binding. Preserves FAIL/NOT_RUN and diagnostic-only status; never changes raw evidence or resubmits requests. At most 128MiB per input file.\n"); return; }
  const arg = (key: string) => process.argv[process.argv.indexOf(key) + 1]!;
  const input = arg("--input"), output = arg("--output"); if (!isAbsolute(input) || !isAbsolute(output) || input === output) throw new Error("Absolute distinct input/output required");
  const fingerprints: Row = {};
  const read = (name: string): Row => {
    const path = join(input, name); if (!existsSync(path)) return {};
    if (!statSync(path).isFile() || statSync(path).size > 128*1024*1024) throw new Error("Evidence input bound exceeded");
    const bytes = readFileSync(path); fingerprints[name] = { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length }; return row(JSON.parse(bytes.toString()));
  };
  const result = read("results.json"), failure = read("failure.json"), environment = read("environment.json"), paint = read("browser-paint-proof.json");
  const value = evaluateLoadEvidence(Object.keys(result).length ? result : failure, environment, paint);
  const terminal = read("terminal-state.json"), original = read("original-request-evidence.json"), errors = read("error-evidence.json");
  const taskStates: Record<string, number> = {};
  for (const task of Array.isArray(terminal.tasks) ? terminal.tasks : []) { const state = String(row(task).state); taskStates[state] = (taskStates[state] ?? 0) + 1; }
  mkdirSync(output, { mode: 0o700 });
  writeFileSync(join(output, "results.json"), JSON.stringify({ ...value, input, raw_result_status: result.status ?? "NOT_RUN", raw_failure_present: Object.keys(failure).length > 0, final_original_requests: original.summary ?? "NOT_RUN", final_errors: errors, terminal_task_states: taskStates, fingerprints }, null, 2), { mode: 0o600, flag: "wx" });
  process.stdout.write(JSON.stringify({ status: value.overall_status, formal_local_status: value.formal_local_status, output }) + "\n");
  process.exitCode = value.overall_status === "FAIL" ? 1 : 0;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
