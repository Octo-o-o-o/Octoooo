import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { Pool } from "pg";
import { localPostgres } from "./multi-device-local-infra.js";
import { LoadWaitComponents } from "./multi-device-load-components.js";
import { observeLoadWaits } from "./multi-device-load-waits.js";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { fixtureScope, seedExecution } from "../tests/multi-device-fixture.js";

async function main() {
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0) throw new Error("Missing bounded argument"); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || seconds < 30 || seconds > 180) throw new Error("Invalid diagnostic bounds");
  mkdirSync(output, { mode: 0o700 });
  const infra = await localPostgres(output, seconds, 4), tenant = "wait-observer-control", writer = new PostgresExecutionDatabase(infra.app, false, Date.now), rounds: unknown[] = [];
  const backendProbe = process.argv.includes("--backend-probe");
  try {
    if (backendProbe) await infra.admin.query("CREATE FUNCTION collaboration.load_backend_probe() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT jsonb_build_object('pid',pg_backend_pid(),'at_ms',extract(epoch FROM clock_timestamp())*1000,'sched',pg_read_file('/proc/'||pg_backend_pid()||'/schedstat',0,256)) $$; REVOKE ALL ON FUNCTION collaboration.load_backend_probe() FROM PUBLIC; GRANT EXECUTE ON FUNCTION collaboration.load_backend_probe() TO anyvia_app");
    await infra.admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES($1,'authority-a',0)", [tenant]); await seedExecution(writer, tenant, Date.now());
    for (let round = 0; round < 4; round++) {
      const observed = round % 2 === 1, components = observed ? new LoadWaitComponents([tenant], backendProbe) : undefined;
      const pool = new Pool({ host: infra.app.options.host, port: infra.app.options.port, user: infra.app.options.user, password: infra.app.options.password, database: infra.app.options.database, max: 4 });
      const database = new PostgresExecutionDatabase(pool, false, Date.now, (label, phases) => components?.measure(label, phases)), times: number[] = [];
      let observer: ReturnType<typeof observeLoadWaits> | undefined;
      try {
        components?.install(database);
        const read = (index: number) => { const metadata = backendProbe && index % 2 === 0; return database.transact({ ...fixtureScope(tenant), ...(metadata ? { device: null } : {}), service: true, requestId: "original-reused-observer-scope", observedAt: Date.now() }, { readOnly: true, ...(metadata ? { metadataOnly: true } : {}), reads: [{ name: "nodes", table: "nodes", ids: ["node-a"] }, { name: "dependent", table: "nodes", idsFrom: { read: "nodes", field: "id" } }], apply: rows => ({ result: [rows.get("nodes")![0]!.id, rows.get("dependent")![0]!.id, index], writes: [] }) }); };
        for (let index = 0; index < 16; index++) await read(index);
        components?.start(); if (observed && !backendProbe) observer = observeLoadWaits(infra.admin, join(output, `waits-${round}.json`));
        for (let index = 0; index < 128; index++) { const start = performance.now(); assert.deepEqual(await read(index), ["node-a", "node-a", index]); times.push(performance.now() - start); }
        if (observer) assert.equal(await observer.stop(), true); observer = undefined;
        if (components) {
          const path = join(output, `components-${round}.json`); components.stop(path);
          const proof = JSON.parse(readFileSync(path, "utf8"));
          assert.equal(proof.overflow || proof.slow_call_overflow, false); assert.equal(proof.units.length, 128);
          assert.equal(new Set(proof.units.map((unit: { unit_id: string }) => unit.unit_id)).size, 128);
          assert(proof.units.every((unit: { requested_at: number; selected_at: number; applied_at: number; returned_at: number; group_id: string }) => unit.requested_at <= unit.selected_at && unit.selected_at <= unit.applied_at && unit.applied_at <= unit.returned_at && !!unit.group_id));
          assert(proof.slow_calls.every((call: { pid: number; bytes: number; first_data_at: number; ready_at: number; received_at: number }) => call.pid > 0 && call.bytes > 0 && call.first_data_at <= call.ready_at && call.ready_at <= call.received_at));
          if (backendProbe) {
            assert(proof.slow_calls.length > 0);
            assert(proof.slow_calls.every((call: { backend_probe?: { start: { pid: number; sched: string; at_ms: number }; end: { pid: number; sched: string; at_ms: number } } }) => { const p = call.backend_probe; return p && p.start.pid === p.end.pid && p.end.at_ms >= p.start.at_ms && /^\d+ \d+ \d+\s*$/.test(p.start.sched) && /^\d+ \d+ \d+\s*$/.test(p.end.sched); }));
          } else {
            const waits = JSON.parse(readFileSync(join(output, `waits-${round}.json`), "utf8")); assert(waits.samples.length > 0); assert(waits.samples.every((sample: { observer_ms: number; backends: Array<{ schedstat: string }> }) => sample.observer_ms >= 0 && sample.backends.every(backend => /^\d+ \d+ \d+\s*$/.test(backend.schedstat))));
          }
        }
        times.sort((a, b) => a - b); rounds.push({ round, observed, count: times.length, mean_ms: times.reduce((sum, value) => sum + value, 0) / times.length, p95_ms: times[Math.ceil(times.length * .95) - 1], times });
      } finally { await observer?.stop(); await database.close(); }
    }
    assert.equal((await infra.admin.query("SELECT count(*)::int AS n FROM collaboration.effects")).rows[0].n, 0);
    writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", backend_probe: backendProbe, scope: "Actual application-role dependent reads; paired baseline/observed rounds, identical original IDs/results/counts and actual backend schedstat/socket evidence. This checks observer fidelity/cost, not full-load SLO", seed, rounds }, null, 2), { mode: 0o600, flag: "wx" });
    console.log(JSON.stringify({ status: "PASS", rounds: rounds.map(value => Object.fromEntries(Object.entries(value as object).filter(([key]) => key !== "times"))) }));
  } finally { writer.stopWake(); await infra.close(); }
}
void main().catch(error => { console.error(JSON.stringify({ status: "FAIL", code: error instanceof assert.AssertionError ? "OBSERVATION_ASSERTION" : "OBSERVATION_ERROR", message: String((error as { message?: string }).message ?? "ERROR").slice(0, 180) })); process.exitCode = 1; });
