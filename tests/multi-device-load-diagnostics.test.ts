import { execFileSync } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { classifyCommittedRevocations, loadWindowWithinSlo, loadWindowsWithinSlo, type LoadWindowTimings } from "../scripts/multi-device-load-thresholds.js";
import { LoadChainEvidence } from "../scripts/multi-device-load-chain.js";
import type { ExecutionDatabase, StoredEntity, TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";

const healthyWindow: LoadWindowTimings = { l1: { p95_ms: 100, p99_ms: 200 }, placement: { p95_ms: 200 }, receipt: { p95_ms: 300 }, browser_paint: { p95_ms: 500 } };
test("all five complete timing windows can satisfy the unchanged full-load thresholds", () => { expect(loadWindowsWithinSlo(healthyWindow, Array(4).fill(healthyWindow), true)).toBe(true); });
test("later successful steady windows cannot erase a warmup SLO failure", () => { expect(loadWindowsWithinSlo({ ...healthyWindow, l1: { p95_ms: 301, p99_ms: 500 } }, Array(4).fill(healthyWindow), false)).toBe(false); });
test("a healthy aggregate cannot erase a fault-window SLO failure", () => { expect(loadWindowsWithinSlo(healthyWindow, [healthyWindow, healthyWindow, healthyWindow, { ...healthyWindow, l1: { p95_ms: 320.45, p99_ms: 500 } }], false)).toBe(false); });
test("an incomplete window set cannot provide full-load timing acceptance", () => { expect(loadWindowsWithinSlo(healthyWindow, Array(3).fill(healthyWindow), false)).toBe(false); });
test("unknown browser Paint remains a failure when browser acceptance is selected", () => { expect(loadWindowsWithinSlo({ ...healthyWindow, browser_paint: { p95_ms: null } }, Array(4).fill(healthyWindow), true)).toBe(false); });
test("short screening uses the exact original boundary and cannot replace five windows", () => {
  const boundary = { l1: { p95_ms: 300, p99_ms: 1000 }, placement: { p95_ms: 1000 }, receipt: { p95_ms: 2000 }, browser_paint: { p95_ms: 2000 } };
  expect(loadWindowWithinSlo(boundary, true)).toBe(true);
  expect(loadWindowWithinSlo({ ...boundary, placement: { p95_ms: 1000.001 } }, true)).toBe(false);
  expect(loadWindowWithinSlo({ ...boundary, browser_paint: { p95_ms: null } }, true)).toBe(false);
  expect(loadWindowsWithinSlo(boundary, [], true)).toBe(false);
});

test("short screening and control accounting reject reduced context before resources", () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-short-context-"));
  try {
    for (const flag of ["--short-window", "--control-cost-profile", "--population-cost-profile"]) {
      const output = join(root, flag.slice(2)); let stderr = "";
      try { execFileSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/test-multi-device-load.ts"), flag, "--output", output, "--seed", "1", "--timeout-seconds", "30", "--mode", "smoke"], { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 }); }
      catch (error) { stderr = String((error as { stderr?: unknown }).stderr ?? ""); }
      expect(stderr).toContain("require the original full context"); expect(existsSync(output)).toBe(false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a heartbeat rejection delivered while observations drain uses the final committed revocation evidence", async () => {
  const diagnostics: Array<{ expected: boolean; code: string; kind: string; tenant: string; node: string; at: number }> = [];
  const committed = new Map([["tenant-a:node-a", 1000]]);
  classifyCommittedRevocations(diagnostics, committed);
  await Promise.resolve(); diagnostics.push({ expected: false, code: "FENCE_STALE", kind: "heartbeat", tenant: "tenant-a", node: "node-a", at: 2919 });
  expect(diagnostics[0]!.expected).toBe(false);
  classifyCommittedRevocations(diagnostics, committed); expect(diagnostics[0]!.expected).toBe(true);
});
test("revocation classification retains pre-commit, wrong-principal, unrelated and unknown failures", () => {
  const base = { expected: false, code: "AUTH_REVOKED", kind: "heartbeat", tenant: "tenant-a", node: "node-a", at: 1001 };
  const diagnostics = [{ ...base, at: 999 }, { expected: false, code: "AUTH_REVOKED", kind: "heartbeat", tenant: "tenant-a", node: "node-a" }, { ...base, tenant: "tenant-b" }, { ...base, node: "node-b" }, { ...base, kind: "receipt.batch" }, { ...base, code: "INTERNAL_ERROR" }];
  classifyCommittedRevocations(diagnostics, new Map([["tenant-a:node-a", 1000]])); expect(diagnostics.every(value => !value.expected)).toBe(true);
});
test("a previously proven expected failure remains recorded with its original identity", () => {
  const diagnostics = [{ expected: true, code: "FENCE_STALE", kind: "heartbeat", tenant: "tenant-a", node: "old-socket", at: 999 }];
  classifyCommittedRevocations(diagnostics, new Map()); expect(diagnostics).toEqual([{ expected: true, code: "FENCE_STALE", kind: "heartbeat", tenant: "tenant-a", node: "old-socket", at: 999 }]);
});

test("HTTP-only Surface diagnostics cannot be selected as browser Paint acceptance", () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-load-diagnostic-")), output = join(root, "evidence");
  try {
    let stderr = "";
    try {
      execFileSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/test-multi-device-load.ts"), "--output", output, "--seed", "1", "--timeout-seconds", "30", "--mode", "full", "--browser-paint", "--surface-http-diagnostic"], { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 });
    } catch (error) { stderr = String((error as { stderr?: unknown }).stderr ?? ""); }
    expect(stderr).toContain("HTTP Surface diagnostic cannot provide browser Paint acceptance");
    expect(existsSync(output)).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("rejection evidence preserves the original error and excludes payloads and signed tickets", async () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-load-chain-")), output = join(root, "trace.json");
  const scope: TxScope = { tenant: "tenant-a", actor: "alice", device: null, service: true, requestId: "original-request", observedAt: 10 };
  const rows = new Map<string, StoredEntity[]>([["task", [{ id: "task-a", revision: "1", state: "reserved", deadline: 20, payload: "private-payload", signed_ticket: "private-ticket" }]]]);
  const original = Object.assign(new Error("private-diagnostic"), { code: "AUTH_REVOKED" }); let calls = 0;
  const database: ExecutionDatabase = { engine: "postgres", close: async () => {}, transact: async <T,>(_scope: TxScope, plan: TransactionPlan<T>) => { calls++; return plan.apply(rows, 30).result; } };
  try {
    const evidence = new LoadChainEvidence(); evidence.install(database);
    await expect(database.transact(scope, { reads: [], apply: () => { throw original; } })).rejects.toBe(original);
    expect(calls).toBe(1); evidence.stop(output);
    const text = readFileSync(output, "utf8"), trace = JSON.parse(text);
    expect(trace.entries).toEqual([{ phase: "original-apply-rejection", tenant: "tenant-a", actor: "alice", request: "original-request", requested_at: expect.any(Number), applied_at: expect.any(Number), business_clock: 30, code: "AUTH_REVOKED", rows: expect.objectContaining({ task: [{ id: "task-a", state: "reserved", deadline: 20 }] }) }]);
    expect(text).not.toContain("private-payload"); expect(text).not.toContain("private-ticket"); expect(text).not.toContain("private-diagnostic");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
