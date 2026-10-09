/** Real loopback Gateway search benchmark against the separately generated 100k synthetic fixture. */
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import Database from "better-sqlite3";
import { WebSocket } from "ws";
import type { PersonalRecordSearchResult } from "@anyvia/contracts/types";
import { Gateway } from "../apps/gateway/src/gateway.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = join(root, "artifacts/complete-upgrade-search-benchmark");
const phrase = "synthetic search benchmark public fixture recovery phrase", owner = "synthetic-search-owner-token-0123456789abcdef", source = "synthetic-search-source-token-0123456789abcdef";
const mode = process.argv[2] ?? "--measure";
const name = process.argv[3] ?? readdirSync(base).filter(value => /^2026-[0-9TZ-]+$/.test(value)).sort().reverse().find(value => {
  try { return JSON.parse(readFileSync(join(base, value, "manifest.json"), "utf8")).state === "fixture_built_not_benchmark_pass"; } catch { return false; }
});
if (!name || !/^2026-[0-9TZ-]+$/.test(name)) throw new Error("No complete isolated benchmark fixture found");
const directory = join(base, name);
const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8")) as { scopeIds: string[]; databaseSha256: string; logicalCurrentRecords: number };
if (manifest.logicalCurrentRecords !== 100000 || manifest.scopeIds.length !== 20) throw new Error("Incomplete fixture; refusing reduced benchmark");
const stopPath = join(directory, "STOP-MEASUREMENT");
if (existsSync(stopPath)) throw new Error("Remove the acknowledged fixture STOP-MEASUREMENT file before starting a new run");
const cancelled = () => existsSync(stopPath);
const startedAt = new Date().toISOString();
const label = `${mode.slice(2)}-${startedAt.replace(/[:.]/g, "-")}`;
const output = join(directory, `${label}.json`), requestsPath = join(directory, `${label}-requests.jsonl`);
const write = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Query = { spaceId: string; query: string; includeInactive: boolean; expected: string[]; matched: number };
type Sample = { round: number; index: number; warmup: boolean; space: number; query: string; ms: number; attempts: number; notReady: number; correctness: boolean; error: string | null };

async function oracle(): Promise<Query[]> {
  const db = new Database(join(directory, "fixture.sqlite")), vault = new PersonalVault(db);
  const queries: Query[] = [];
  try {
    await vault.unlock(phrase);
    for (const [space, spaceId] of manifest.scopeIds.entries()) {
      const terms = ["生", "预算", "不要自动批准", "车辆和汽车", "更正", "birthday", "never approve", "Correction:", "automobile", "not a confirmed fact", "UNMATCHED_xyz987", `BENCH_PRIVATE_SENTINEL_${String(space * 5000 + 126).padStart(6, "0")}`];
      const scoped = terms.map((query, index) => ({ spaceId, query, includeInactive: index % 2 !== 0, expected: [] as string[], matched: 0 }));
      for (let offset = 0; offset < 5000; offset++) {
        const index = space * 5000 + offset, id = `benchmark-record-${String(index).padStart(6, "0")}`;
        const r = vault.recordVersion(spaceId, id, index % 100 < 4 ? 2 : 1).record;
        const text = `${r.text}\n${r.semanticKey}`.toLowerCase();
        for (const q of scoped) if ((q.includeInactive || r.validUntil === null || r.validUntil > Date.now()) && text.includes(q.query.toLowerCase())) {
          q.matched++; if (q.expected.length < 20) q.expected.push(id);
        }
      }
      queries.push(...scoped);
    }
    write(join(directory, "query-oracle.json"), { method: "independent literal substring scan over production-decrypted current versions; no search index queried", queries });
    return queries;
  } finally { vault.dispose(); db.close(); }
}
function summary(samples: Sample[]) {
  const values = samples.map(value => value.ms).sort((a, b) => a - b);
  const percentile = (p: number) => values[Math.max(0, Math.ceil(values.length * p) - 1)] ?? null;
  return { count: values.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: values.at(-1) ?? null,
    errors: samples.filter(s => s.error !== null).length, incorrect: samples.filter(s => !s.correctness).length,
    attempts: samples.reduce((n, s) => n + s.attempts, 0), notReady: samples.reduce((n, s) => n + s.notReady, 0) };
}
async function execute(queries: Query[]): Promise<void> {
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "fixture.sqlite"), eventLogPath: join(directory, "activity-events.jsonl"),
    providerInventoryPath: join(root, "devices.yaml"), sourceToken: source, ownerToken: owner, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null });
  const sockets: WebSocket[] = [], socketEvents = [0, 0, 0], samples: Sample[] = [], memory: unknown[] = [];
  let timer: NodeJS.Timeout | undefined, peakRss = 0, peakIndex = 0, peakReservation = 0;
  const delay = monitorEventLoopDelay({ resolution: 20 }); delay.enable();
  const begin = performance.now();
  try {
    const address = await gateway.start();
    const request = async (path: string, token = owner, body?: unknown) => fetch(`${address.url}${path}`, { method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" },
      signal: AbortSignal.timeout(120000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const unlockStarted = performance.now();
    const unlocked = await request("/v3/owner/personal/vault", owner, { action: "unlock", passphrase: phrase });
    if (!unlocked.ok) throw new Error(`Unlock HTTP ${unlocked.status}`); await unlocked.arrayBuffer();
    const unlockMs = performance.now() - unlockStarted;
    // Private, read-only instrumentation; no API or key exposure is introduced by this benchmark.
    const vault = (gateway as unknown as { personal: PersonalVault }).personal;
    const sampleMemory = () => {
      const usage = process.memoryUsage(), diagnostics = vault.searchDiagnostics(), resource = process.resourceUsage();
      peakRss = Math.max(peakRss, usage.rss); peakIndex = Math.max(peakIndex, diagnostics.indexBytes); peakReservation = Math.max(peakReservation, diagnostics.reservedBytes);
      memory.push({ atMs: performance.now() - begin, usage, maxRssKiB: resource.maxRSS, diagnostics });
    };
    timer = setInterval(sampleMemory, 100); sampleMemory();
    const one = async (q: Query, round: number, index: number, warmup: boolean): Promise<Sample> => {
      const start = performance.now(); let attempts = 0, notReady = 0, correctness = false, error: string | null = null;
      try {
        while (performance.now() - start < 120000) {
          if (cancelled()) throw new Error("benchmark_cancelled");
          attempts++;
          const response = await request("/v3/owner/personal/record-search?" + new URLSearchParams({ spaceId: q.spaceId, query: q.query, includeInactive: String(q.includeInactive), limit: "20" }));
          if (!response.ok) throw new Error(`Search HTTP ${response.status}`);
          const result = await response.json() as PersonalRecordSearchResult;
          if (result.state === "not_ready") {
            notReady++; if (result.reason === "failed" || result.reason === "budget_limited") throw new Error(result.reason);
            await sleep(20); continue;
          }
          correctness = result.spaceId === q.spaceId && JSON.stringify(result.records.map(r => r.id)) === JSON.stringify(q.expected)
            && Boolean(result.nextCursor) === (q.matched > 20);
          if (!correctness) error = "oracle_mismatch";
          break;
        }
        if (!correctness && error === null) error = "ready_deadline_120s";
      } catch (e) { error = String(e); }
      const sample = { round, index, warmup, space: manifest.scopeIds.indexOf(q.spaceId), query: q.query, ms: performance.now() - start, attempts, notReady, correctness, error };
      samples.push(sample); appendFileSync(requestsPath, JSON.stringify(sample) + "\n"); return sample;
    };
    if (mode === "--cold") {
      const results: Sample[] = []; let nextSpace = 0;
      await Promise.all(Array.from({ length: 10 }, async () => { while (nextSpace < manifest.scopeIds.length) { const i = nextSpace++; results.push(await one({ spaceId: manifest.scopeIds[i]!, query: "UNMATCHED_xyz987", includeInactive: false, expected: [], matched: 0 }, 0, i, false)); } }));
      sampleMemory();
      write(output, { startedAt, mode, unlockMs, allRequiredSpacesMs: performance.now() - unlockStarted, results: summary(results), memory, peakRss, peakIndex, peakReservation,
        readyPartitionsAtEnd: vault.searchDiagnostics(), scope: "process cold only, OS disk cache not cleared; no UI progress measurement" });
      return;
    }
    for (let i = 0; i < 3; i++) {
      const socket = new WebSocket(address.url.replace(/^http/, "ws") + "/ws"); sockets.push(socket);
      const pending: Array<Record<string, unknown>> = [];
      socket.on("message", data => { const value = JSON.parse(data.toString()) as Record<string, unknown>; pending.push(value); if (value.type === "activity.created") socketEvents[i] = socketEvents[i]! + 1; });
      const next = async (type: string) => { const deadline = Date.now() + 10000; while (Date.now() < deadline) { const index = pending.findIndex(m => m.type === type); if (index >= 0) return pending.splice(index, 1)[0]!; await sleep(10); } throw new Error(`Socket ${type} timeout`); };
      await next("hello"); const id = `benchmark-reader-${Date.now()}-${i}`;
      socket.send(JSON.stringify({ type: "pair.request", device_id: id, label: "Synthetic benchmark", protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
      const challenge = await next("pairing.required");
      const approved = await request(`/v1/pairings/${String(challenge.code)}/approve`, owner, { role: "surface", target: "web-surface", scopes: ["activity:view", "activity:read", "reply:create"] });
      if (!approved.ok) throw new Error(`Pairing HTTP ${approved.status}`); const auth = await approved.json() as { token: string }; await next("pairing.approved");
      socket.send(JSON.stringify({ type: "auth", device_id: id, token: auth.token, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
      await next("auth.ok"); await next("sync");
    }
    const event = async (round: number) => { const response = await request("/v1/events", source, { title: `Synthetic benchmark measured round ${round}`, body: "Real local event ingress and three authenticated socket recipients", sensitivity: "low" }); if (response.status !== 201) throw new Error(`Event HTTP ${response.status}`); await response.arrayBuffer(); };
    for (let round = 1; round <= 3; round++) {
      for (const [warmup, size] of [[true, 100], [false, 2000]] as const) {
        let nextIndex = 0;
        await Promise.all(Array.from({ length: 10 }, async () => { while (nextIndex < size && !cancelled()) { const i = nextIndex++; await one(queries[(i * 37 + round * 17) % queries.length]!, round, i, warmup); } }));
      }
      if (cancelled()) break;
      await event(round); sampleMemory();
      write(join(directory, `${label}-progress.json`), { round, completed: samples.length, measured: summary(samples.filter(s => !s.warmup)) });
    }
    await sleep(100); sampleMemory();
    const measured = samples.filter(s => !s.warmup && s.error !== "Error: benchmark_cancelled"), result = summary(measured);
    const complete = !cancelled() && measured.length === 6000;
    write(output, { startedAt, endedAt: new Date().toISOString(), mode, fixtureDatabaseSha256AtPreparation: manifest.databaseSha256,
      state: complete ? "completed_local_search_only" : "partial_cancelled", targetSamples: 6000, remainingNotRun: 6000 - measured.length,
      measured: result, rounds: [1, 2, 3].map(round => ({ round, ...summary(measured.filter(s => s.round === round)) })),
      warmup: summary(samples.filter(s => s.warmup)), byQuery: [...new Set(measured.map(s => s.query))].map(query => ({ query, ...summary(measured.filter(s => s.query === query)) })),
      memory, peakRss, peakIndex, peakReservation, maxRssKiB: process.resourceUsage().maxRSS, maxRssBytes: process.resourceUsage().maxRSS * 1024,
      eventLoopDelayMs: { p95: delay.percentile(95) / 1e6, max: delay.max / 1e6 }, socketEvents,
      localSearchBudgetPass: complete && result.errors === 0 && result.incorrect === 0 && result.p95 !== null && result.p95 <= 300,
      fullFrozenContractPass: false, limitations: ["28.8 GiB host, not 8 GiB reference", "3 authenticated device sockets, not provider sessions", "Activity not Case", "10 GiB attachment payload not included in this search fixture; separate attachment benchmark exists", "W05 compiler and visible-card latency not measured"] });
  } finally {
    if (timer) clearInterval(timer); delay.disable();
    for (const socket of sockets) socket.terminate(); await gateway.stop();
    if (samples.length) console.log(JSON.stringify({ evidence: output, samples: samples.length, peakRss, peakIndex, peakReservation }));
  }
}
try {
  if (mode === "--measure") {
    const queries = await oracle();
    for (let i = 0; i < 5; i++) {
      const result = await promisify(execFile)(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), fileURLToPath(import.meta.url), "--cold", name], { cwd: root, timeout: 180000, maxBuffer: 1024 * 1024 });
      appendFileSync(join(directory, `${label}-cold-processes.log`), result.stdout + result.stderr);
      if (cancelled()) break;
    }
    if (cancelled()) { write(output, { startedAt, state: "partial_cancelled_during_cold", measuredSamples: 0, remainingNotRun: 6000, fullFrozenContractPass: false }); }
    else await execute(queries);
  } else if (mode === "--cold") await execute([]);
  else throw new Error("Supported modes: --measure, --cold");
} catch (error) { write(output, { startedAt, endedAt: new Date().toISOString(), state: "failed", error: String(error) }); throw error; }
