/** Public synthetic resource probe. No private data reader or Gateway registration. */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { PersonalSearchIndex } from "../apps/gateway/src/adapters/sqlite/personal-search-index.js";
import { preparePersonalContextBudget } from "../apps/gateway/src/adapters/personal-context-budget.js";
import { probeRank, type ProbeDocument, type ProbeMode } from "./memory-retrieval-probe.js";
import { PreparedCoverageProbe } from "./memory-retrieval-prepared-probe.js";

const seed = "memory-local-resource-v1-20261018", counts = [15, 100, 500, 1000, 10000];
const queries = ["预算 项目", "不 公网", "openGauss required", "DEC-0054", "完全不存在_xyz"];
const immediate = () => new Promise<void>(done => setImmediate(done));
const stats = (values: number[]) => {
  const a = [...values].sort((a, b) => a - b);
  return { n: a.length, p50: a[Math.ceil(a.length * .5) - 1] ?? null, p95: a[Math.ceil(a.length * .95) - 1] ?? null,
    p99: a[Math.ceil(a.length * .99) - 1] ?? null, max: a.at(-1) ?? null };
};
function documents(count: number): ProbeDocument[] {
  return Array.from({ length: count }, (_, i) => {
    let text = `DEC-${String(i % 100).padStart(4, "0")} 样本${i} `;
    const sentence = `不要公网部署，预算及项目要求由本人核对。openGauss is required; preserve source version ${i % 17}. `;
    while (Buffer.byteLength(text + sentence) <= 1024) text += sentence;
    text += "7".repeat(1024 - Buffer.byteLength(text));
    return { id: `synthetic-${String(i).padStart(6, "0")}`, semanticKey: `source-${i}`, text, updatedAt: i };
  });
}
async function worker(mode: ProbeMode, count: number) {
  const docs = documents(count), byId = new Map(docs.map(d => [d.id, d])), memoryBeforeTokenizer = process.memoryUsage();
  const tokenStarted = performance.now(), budget = await preparePersonalContextBudget(), tokenizerPrepareMs = performance.now() - tokenStarted;
  const memoryAfterTokenizer = process.memoryUsage(), legacy = new PersonalSearchIndex();
  let coverage: PreparedCoverageProbe | null = null, peakRss = process.memoryUsage().rss;
  const delay = monitorEventLoopDelay({ resolution: 1 }); delay.enable();
  const timer = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 10);
  const started = performance.now();
  try {
    for (let start = 0; start < docs.length; start += 32) {
      legacy.batch(() => { for (const d of docs.slice(start, start + 32)) legacy.append({ ...d, revision: 1, createdAt: 1,
        state: "confirmed", kind: "fact", purposes: ["evaluation"], spaceId: "synthetic", caseId: null, validUntil: null,
        source: { namespace: seed, eventId: d.id, revision: 1, actor: "model", derivedFrom: [] } }); });
      await immediate();
    }
    const legacyBuildMs = performance.now() - started, coverageStarted = performance.now();
    if (mode === "B1") coverage = new PreparedCoverageProbe(docs);
    const coverageBuildMs = performance.now() - coverageStarted;
    await immediate();
    const indexBuildLagMs = { p95: delay.percentile(95) / 1e6, max: delay.max / 1e6 }; delay.reset();
    const rank = (q: string) => mode === "B0" ? legacy.search(q.toLowerCase(), 5, true, 1, null).map(h => byId.get(h.id)!) :
      mode === "B1" ? coverage!.rank(q) : probeRank(docs, q, "B2");
    if (count <= 500) for (const q of queries) {
      if (JSON.stringify(rank(q).map(d => d.id)) !== JSON.stringify(probeRank(docs, q, mode).map(d => d.id))) throw new Error("baseline_disagreement");
    }
    const pack = (ranked: ProbeDocument[]) => {
      const records: Array<{ id: string; revision: number; values: Record<string, unknown> }> = [];
      const envelope = () => ({ version: 1, purpose: "evaluation", records,
        caseRequirements: { id: "synthetic-case", revision: 1, controlGeneration: 1, hardConstraintsRevision: 1, values: { hardConstraints: ["仅本地评测"] } }, effect: "requirements_transfer_only" });
      for (const d of ranked) {
        records.push({ id: d.id, revision: 1, values: { kind: "fact", semanticKey: d.semanticKey, text: d.text, validUntil: null } });
        if (budget.measure(envelope()).state !== "within_budget") records.pop();
      }
      if (budget.measure(envelope()).state !== "within_budget") throw new Error("mandatory_budget_disagreement");
    };
    await immediate();
    delay.reset();
    const ranking: number[] = [], complete: number[] = [];
    for (let i = 0; i < 10 + 300; i++) {
      const start = performance.now(), ranked = rank(queries[i % queries.length]!); const rankMs = performance.now() - start;
      pack(ranked);
      if (i >= 10) { ranking.push(rankMs); complete.push(performance.now() - start); }
      peakRss = Math.max(peakRss, process.memoryUsage().rss); await immediate();
    }
    const warmLag = { p95: delay.percentile(95) / 1e6, p99: delay.percentile(99) / 1e6, max: delay.max / 1e6 };
    const reserved = legacy.reservedBytes() + (coverage?.reservedBytes() ?? 0), beforeClose = process.memoryUsage();
    coverage?.close(); legacy.close(); global.gc?.(); await immediate();
    const released = process.memoryUsage();
    const p95 = stats(ranking).p95!;
    return { mode, count, seed, syntheticOnly: true, tokenizer: budget.fingerprint, tokenizerPrepareMs, legacyBuildMs, coverageBuildMs,
      rankingMs: stats(ranking), rankingAndFullFieldTokenPackMs: stats(complete),
      indexBuildLagMs, warmEventLoopLagMs: warmLag,
      memoryBeforeTokenizer, memoryAfterTokenizer, beforeClose, released, peakRss,
      maxRssBytes: process.resourceUsage().maxRSS * 1024, combinedDeclaredIndexReservation: reserved,
      resourceGuardPass: p95 <= 100 && stats(complete).p95! <= 100 && warmLag.p95 <= 50 &&
        reserved <= 512 * 1024 * 1024 && Math.max(peakRss, process.resourceUsage().maxRSS * 1024) <= 512 * 1024 * 1024,
      limitations: ["one current host, not minimum supported hardware", "no real Gateway/Owner/authority/SLO load", "B2 rebuilds FTS per query; no adoption claim",
        "tokenizer heap is in process RSS but not declared index reservation", "logical close and optional GC do not prove physical erasure"] };
  } finally { clearInterval(timer); delay.disable(); coverage?.close(); legacy.close(); }
}
const args = process.argv.slice(2);
if (args[0] === "--worker") {
  const mode = args[1] as ProbeMode, count = Number(args[2]);
  if (!["B0", "B1", "B2"].includes(mode) || !counts.includes(count) || mode === "B2" && count > 500) throw new Error("unsupported_worker");
  console.log(JSON.stringify(await worker(mode, count)));
} else if (args[0] === "--out" && args.length === 2) {
  const out = resolve(args[1]!); mkdirSync(out, { recursive: false, mode: 0o700 });
  const save = (name: string, value: unknown) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  save("plan.json", { seed, counts, queries, sourceBytes: 1024, k: 5, warmup: 10, measuredPerMode: 300,
    maxWorkerSeconds: 240, budgets: { warmRankingAndPackP95Ms: 100, deltaB0P95Ms: 50, warmEventLoopP95Ms: 50, processRssBytes: 512 * 1024 * 1024 },
    host: { cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), node: process.versions },
    scriptSha256: createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex"),
    dependencyHashes: Object.fromEntries(["./memory-retrieval-probe.ts", "./memory-retrieval-prepared-probe.ts", "../apps/gateway/src/adapters/personal-context-budget.ts", "../package.json"]
      .map(path => [path, createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex")])),
    declaredBeforeRun: true, description: "development engineering probe; fixed allowed-set synthetic only; no product/quality/SLO acceptance" });
  type ResourceResult = Awaited<ReturnType<typeof worker>>;
  const results: Array<ResourceResult | { mode: ProbeMode; count: number; state: "not_run"; reason: string }> = [];
  for (const count of counts) for (const mode of ["B0", "B1", "B2"] as const) {
    if (mode === "B2" && count > 500) { results.push({ mode, count, state: "not_run", reason: "offline B2 corpus cap 500; not PASS" }); continue; }
    const child = spawnSync(process.execPath, ["--expose-gc", "--import", "tsx", fileURLToPath(import.meta.url), "--worker", mode, String(count)],
      { encoding: "utf8", timeout: 240000, maxBuffer: 2 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    if (child.status !== 0) { save(`${mode}-${count}-failure.json`, { exitCode: child.status, signal: child.signal, error: child.error?.message, stderr: child.stderr }); throw new Error("resource_worker_failed"); }
    const value = JSON.parse(child.stdout) as ResourceResult; save(`${mode}-${count}.json`, value); results.push(value);
  }
  const comparisons = counts.map(count => {
    const b0 = results.find((r): r is ResourceResult => r.mode === "B0" && r.count === count && "rankingMs" in r)!,
      b1 = results.find((r): r is ResourceResult => r.mode === "B1" && r.count === count && "rankingMs" in r)!;
    const p0 = b0.rankingAndFullFieldTokenPackMs.p95, p1 = b1.rankingAndFullFieldTokenPackMs.p95;
    if (p0 === null || p1 === null || b0.rankingMs.n !== 300 || b1.rankingMs.n !== 300) throw new Error("incomplete_resource_samples");
    return { count, deltaP95Ms: p1 - p0, devEngineeringPass: b1.resourceGuardPass && p1 - p0 <= 50 };
  });
  save("summary.json", { results, comparisons, productGo: false, qualityAndAuthorityNotVerified: true });
  console.log(JSON.stringify({ output: out, comparisons, productGo: false }));
} else throw new Error("usage: --out <new unique directory> | --worker <B0|B1|B2> <count>");
