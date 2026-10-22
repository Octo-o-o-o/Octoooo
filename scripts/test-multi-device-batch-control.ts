import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { Pool } from "pg";
import { localPostgres } from "./multi-device-local-infra.js";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import type { TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";
import { fixtureScope, seedExecution } from "../tests/multi-device-fixture.js";

async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-batch-control.ts --output <new-absolute-directory> --seed <integer> --timeout-seconds <30..180> [--dependent]\nActual local PG application role. An original writer followed by two authorized reads; --dependent adds a reference graph. Hold one read callback for 500ms and observe a second replica writer. No effects or providers. Diagnostic, not SLO acceptance.\n"); return; }
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0 || !process.argv[at + 1]) throw new Error(`Missing ${name}`); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 30 || seconds > 180) throw new Error("Invalid bounded control");
  mkdirSync(output, { mode: 0o700 });
  const infra = await localPostgres(output, seconds, 4, false, false), writer = new PostgresExecutionDatabase(infra.app, false, Date.now);
  const options = infra.app.options, pool = new Pool({ host: options.host, port: options.port, user: options.user, password: options.password, database: options.database, max: 2 });
  const groups: Array<{ label: string; phases: Record<string, number> }> = [], database = new PostgresExecutionDatabase(pool, false, Date.now, (label, phases) => groups.push({ label, phases }));
  const tenant = "mixed-batch-control", scope: TxScope = { ...fixtureScope(tenant), device: null, service: true, observedAt: Date.now() }, callbacks: string[] = [];
  let release!: () => void, entered!: () => void, complete = false, writerMs = 0, readReleased = false;
  const gate = new Promise<void>(done => { release = done; }), held = new Promise<void>(done => { entered = done; });
  const state = database as unknown as { executeUnit(...args: unknown[]): Promise<unknown> }, execute = state.executeUnit.bind(database);
  state.executeUnit = async (...args) => { if ((args[1] as TxScope).requestId === "mixed-read-0") { entered(); await gate; } return execute(...args); };
  const audit = (id: string): TransactionPlan<string> => ({ reads: [], apply: () => { callbacks.push(id); return { result: id, writes: [{ table: "audit", expectedRevision: null, value: { id, revision: "1", actor_id: "alice", operation: "batch-control", object_id: "fixture", at: Date.now() } }] }; } });
  const work: Promise<unknown>[] = [];
  try {
    await infra.admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES($1,'authority-a',0)", [tenant]); await seedExecution(writer, tenant, Date.now());
    work.push(database.transact({ ...scope, requestId: "mixed-write" }, audit("mixed-write")));
    for (let index = 0; index < 2; index++) work.push(database.transact({ ...scope, requestId: `mixed-read-${index}` }, { readOnly: true, reads: [{ name: "node", table: "nodes", ids: ["node-a"] }, ...(process.argv.includes("--dependent") ? [{ name: "dependentNode", table: "nodes" as const, idsFrom: { read: "node", field: "id" } }] : [])], apply: rows => { callbacks.push(`mixed-read-${index}`); return { result: rows.get("node")![0]!.revision, writes: [] }; } }));
    work.forEach(promise => { void promise.catch(() => {}); });
    await held;
    const locks = await infra.admin.query("SELECT mode FROM pg_locks WHERE locktype='advisory' AND granted AND classid=((hashtextextended($1,0)>>32)&4294967295)::oid AND objid=(hashtextextended($1,0)&4294967295)::oid AND objsubid=1", [`anyvia.execution:${tenant}`]);
    const started = performance.now();
    const other = writer.transact({ ...scope, actor: "other-writer", requestId: "other-replica-write" }, audit("other-replica-write")).then(value => { complete = true; writerMs = performance.now() - started; return value; });
    work.push(other); void other.catch(() => {});
    await Promise.race([other, new Promise<void>(done => setTimeout(done, 500))]);
    const progressedWhileHeld = complete;
    release(); readReleased = true;
    const outcomes = await Promise.allSettled(work);
    const effects = Number((await infra.admin.query("SELECT count(*) AS n FROM collaboration.effects")).rows[0].n);
    const proof = { status: progressedWhileHeld && effects === 0 && outcomes.every(value => value.status === "fulfilled") ? "PASS" : "FAIL", seed, dependent_graph: process.argv.includes("--dependent"), writer_progressed_while_read_callback_held: progressedWhileHeld, writer_ms: writerMs, held_ms: 500, lock_modes_during_held_callback: locks.rows.map(row => row.mode), callbacks, group_measures: groups, effects, scope: "same original units and FIFO order; actual PG role/RLS/durable clock; client-side read callback barrier only; no authority, durability or limits bypass; not SLO acceptance" };
    writeFileSync(join(output, "results.json"), JSON.stringify(proof, null, 2), { mode: 0o600, flag: "wx" });
    console.log(JSON.stringify({ status: proof.status, writer_ms: writerMs, writer_progressed_while_read_callback_held: progressedWhileHeld, lock_modes: proof.lock_modes_during_held_callback }));
    assert.equal(proof.status, "PASS", "read units must not inherit a preceding writer's exclusive authority or hold its COMMIT");
  } finally { if (!readReleased) release(); await Promise.allSettled(work); await database.close(); writer.stopWake(); await infra.close(); }
}
void main().catch(error => { console.error(JSON.stringify({ status: "FAIL", code: error instanceof assert.AssertionError ? "BATCH_CONTROL_ASSERTION" : "BATCH_CONTROL_ERROR" })); process.exitCode = 1; });
