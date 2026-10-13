import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, openSync, closeSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import assert from "node:assert/strict";
import { executionFixture } from "../tests/multi-device-fixture.js";

async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-crash.ts --output <new-private-directory> --seed <integer> --timeout-seconds <60..300>\nTen actual SIGKILL windows: independent Gateway and Host processes at L1–L5, original SQLite transactions/JWS/Host journal and a fsynced synthetic native control effect. No real provider or paid resource. Original IDs, unknown risk and create/session state are inspected after kernel-confirmed exits; L4 Host recovery queries the original effect without replay.\n"); return; }
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0 || !process.argv[at + 1]) throw new Error("INVALID_INPUT"); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds")); if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 60 || seconds > 300) throw new Error("INVALID_INPUT"); mkdirSync(output, { mode: 0o700 });
  const started = Date.now(), results: unknown[] = [], children = new Set<ChildProcess>(); let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; for (const child of children) child.kill("SIGKILL"); }, seconds * 1000);
  const spawnChild = (role: string, home: string) => { const log = openSync(join(home, `${role}-${randomUUID()}.log`), "wx", 0o600); const child = fork(resolve("tests/fixtures/multi-device/crash-window.ts"), [role, home], { execArgv: ["--import", "tsx"], env: { HOME: home, PATH: process.env.PATH }, stdio: ["ignore", log, log, "ipc"] }); closeSync(log); children.add(child); child.once("exit", () => children.delete(child)); return child; };
  const stop = async (child: ChildProcess, signal: NodeJS.Signals) => { if (child.exitCode !== null || child.signalCode !== null) return; const ended = new Promise<void>(resolve => child.once("exit", () => resolve())); child.kill(signal); await ended; };
  const ready = (child: ChildProcess) => new Promise<void>((resolveReady, reject) => { const timer = setTimeout(() => reject(new Error("child readiness deadline")), 5000); child.once("exit", () => { clearTimeout(timer); reject(new Error("child early exit")); }); child.on("message", raw => { if ((raw as { kind: string }).kind === "ready") { clearTimeout(timer); resolveReady(); } }); });
  try {
    for (const component of ["gateway", "host"] as const) for (const stage of ["L1", "L2", "L3", "L4", "L5"]) {
      if (timedOut) throw new Error("RUNNER_TIMEOUT"); const home = join(output, component + "-" + stage); mkdirSync(home, { mode: 0o700 });
      const f = await executionFixture(join(home, "business.sqlite")); const key = f.keys.acquire({ tenant: "tenant-a", owner: "alice", vault: "private:alice", object: "fixture", revision: "1" }); writeFileSync(join(home, "config.json"), JSON.stringify({ vault_key: key.key.toString("base64"), signing_key: f.signing.privateKey.export({ type: "pkcs8", format: "pem" }) }), { mode: 0o600 }); await f.close();
      const gateway = spawnChild("gateway", home), host = spawnChild("host", home); const hostPending = new Set<string>(); let killed = false;
      const done = new Promise<void>((resolveDone, reject) => {
        const localTimer = setTimeout(() => reject(new Error("window deadline")), 8000);
        const finish = () => { clearTimeout(localTimer); resolveDone(); };
        const at = (owner: ChildProcess, point: string) => { void (async () => { if (point === stage && !killed) { killed = true; const victim = component === "gateway" ? gateway : host; await stop(victim, "SIGKILL"); assert.equal(victim.signalCode, "SIGKILL"); if (victim === gateway) { if (owner === host && host.connected) host.send({ kind: "continue", stage: point }); finish(); } else { for (const id of hostPending) if (gateway.connected) gateway.send({ kind: "reply", id, error: "NODE_UNAVAILABLE" }); hostPending.clear(); if (owner === gateway && gateway.connected) gateway.send({ kind: "continue", stage: point }); } } else if (owner.connected) owner.send({ kind: "continue", stage: point }); })().catch(reject); };
        gateway.on("message", raw => { const message = raw as { kind: string; stage: string; id: string }; if (message.kind === "stage") at(gateway, message.stage); else if (message.kind === "done") finish(); else if (message.kind === "request") { if (!host.connected) gateway.send({ kind: "reply", id: message.id, error: "NODE_UNAVAILABLE" }); else { hostPending.add(message.id); host.send(raw); } } });
        host.on("message", raw => { const message = raw as { kind: string; stage: string; id: string }; if (message.kind === "stage") at(host, message.stage); else if (message.kind === "reply") { hostPending.delete(message.id); if (gateway.connected) gateway.send(raw); } });
      });
      await Promise.all([ready(gateway), ready(host)]); gateway.send({ kind: "run" }); await done;
      await stop(gateway, "SIGTERM"); await stop(host, "SIGTERM"); assert(killed);
      const business = new Database(join(home, "business.sqlite"), { readonly: true }); let effect: string | undefined; let actual: Record<string, unknown>;
      try {
        assert.equal(business.pragma("quick_check", { simple: true }), "ok"); const tasks = business.prepare("SELECT data FROM collaboration_tasks").all() as Array<{ data: string }>, messages = business.prepare("SELECT data FROM collaboration_agent_messages").all() as Array<{ data: string }>, effects = business.prepare("SELECT id,data FROM collaboration_effects").all() as Array<{ id: string; data: string }>;
        assert.equal(tasks.length, 1); assert.equal(messages.length, 1); assert(effects.length <= 1); effect = effects[0]?.id;
        const task = JSON.parse(tasks[0]!.data), message = JSON.parse(messages[0]!.data), budget = JSON.parse((business.prepare("SELECT data FROM collaboration_budgets WHERE id='budget-a'").get() as { data: string }).data), checkout = business.prepare("SELECT active_attempt FROM collaboration_checkouts").get() as { active_attempt: string | null };
        const native = existsSync(join(home, "native.jsonl")) ? readFileSync(join(home, "native.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []; assert.equal(native.length, ["L4", "L5"].includes(stage) ? 1 : 0); assert.equal(effects.length, ["L3", "L4", "L5"].includes(stage) ? 1 : 0);
        if (stage !== "L1" || component === "host") { assert.equal(budget.calls_reserved, "1"); assert.notEqual(checkout.active_attempt, null); } else { assert.equal(budget.calls_reserved, "0"); assert.equal(checkout.active_attempt, null); }
        if (stage === "L5") { assert.equal(task.native_session_id, "crash-native-session"); assert.equal(task.state, "session_created"); assert.equal(message.state, "queued"); } else assert.equal(task.native_session_id, null);
        actual = { task_state: task.state, message_state: message.state, effects: effects.length, native_writes: native.length, budget_calls_reserved: budget.calls_reserved, checkout_risk_retained: checkout.active_attempt !== null };
      } finally { business.close(); }
      if (component === "host" && stage === "L4") {
        const recovery = spawnChild("recovery", home); await ready(recovery); const value = await new Promise<{ outcome: string; native_session_id: string }>((resolveValue, reject) => { recovery.on("message", raw => { const message = raw as { kind: string; error?: string; value: { outcome: string; native_session_id: string } }; if (message.kind === "reply") { if (message.error) reject(new Error("original lookup failed")); else resolveValue(message.value); } }); recovery.send({ kind: "request", id: "recover-original", operation: "reconcile", effect }); }); await stop(recovery, "SIGTERM"); assert.equal(value.native_session_id, "crash-native-session"); assert.equal(readFileSync(join(home, "native.jsonl"), "utf8").trim().split("\n").length, 1); actual.original_effect_reconciled_without_replay = true;
      }
      results.push({ component, stage, signal: "SIGKILL", status: "PASS", actual });
    }
    if (timedOut) throw new Error("RUNNER_TIMEOUT");
  } finally { clearTimeout(timer); for (const child of children) await stop(child, "SIGKILL"); }
  writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", seed, started_at: started, ended_at: Date.now(), results, native_provider: "synthetic fsynced control fixture", real_provider: "NOT_RUN", strong_external_nonexecution_proof: "NOT_RUN", child_cleanup_verified: children.size === 0 }, null, 2), { mode: 0o600 }); process.stdout.write(JSON.stringify({ status: "PASS", checks: results.length, output }) + "\n");
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","error":"crash_window_or_durable_invariant_failed"}\n'); process.exitCode = 1; });
