import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import { localPostgres } from "./multi-device-local-infra.js";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { SchedulerCoordinator } from "../apps/gateway/src/modules/execution/application/scheduler-coordinator.js";

async function main() {
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0) throw new Error("Missing bounded argument"); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || seconds < 30 || seconds > 180) throw new Error("Invalid diagnostic bounds");
  mkdirSync(output, { mode: 0o700 });
  const infra = await localPostgres(output, seconds, 4), databases: PostgresExecutionDatabase[] = [], calls: number[] = [0,0,0,0], rounds: unknown[] = [];
  const tenants = Array.from({ length: 100 }, (_, i) => `lease-control-${i}`), workers = Array.from({ length: 4 }, (_, i) => `load-worker-${seed}-${i}`);
  let gap = 0;
  const safety: string[] = [];
  try {
    await infra.admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) SELECT unnest($1::text[]),'authority-a',0", [tenants]);
    for (let replica = 0; replica < 4; replica++) {
      const pool = new Pool({ host: infra.app.options.host, port: infra.app.options.port, user: infra.app.options.user, password: infra.app.options.password, database: infra.app.options.database, max: 32 });
      pool.on("connect", client => { const query = client.query.bind(client); client.query = ((...args: Parameters<typeof query>) => { calls[replica] = calls[replica]! + 1; return (query(...args) as unknown as Promise<unknown>).then(async value => { if (gap) await sleep(gap); return value; }); }) as typeof client.query; });
      databases.push(new PostgresExecutionDatabase(pool, false, Date.now));
    }
    for (const delay of [0,50]) {
      gap = delay; const coordinators = databases.map((db, i) => new SchedulerCoordinator(db, workers[i]!, Date.now)), start = performance.now(), before = [...calls], outcomes: unknown[] = [];
      await Promise.all(coordinators.map(async (coordinator, replica) => {
        let next = 0; const worker = async () => { while (next < tenants.length) { const tenant = tenants[next++]!, at = performance.now(); outcomes.push({ replica, tenant, owned: await coordinator.owns(tenant), ms: performance.now() - at }); } };
        await Promise.all(Array.from({ length: 32 }, worker));
      }));
      assert.equal(outcomes.length, 400);
      const leases = (await infra.admin.query("SELECT tenant_id,id FROM collaboration.scheduler_workers ORDER BY tenant_id,id")).rows; assert.equal(leases.length, 400);
      rounds.push({ response_gap_ms: delay, elapsed_ms: performance.now() - start, query_calls: calls.map((n,i) => n-before[i]!), outcomes });
      // Fresh coordinators in the next round retain the same original workers
      // and 8s lease semantics. Every touch must reach its actual COMMIT.
    }
    gap=0;
    await infra.admin.query("UPDATE collaboration.tenant_guard SET quarantined=1 WHERE tenant_id=$1",[tenants[1]]);
    const quarantined = await Promise.allSettled(tenants.slice(0,16).map(tenant => databases[0]!.schedulerLease.touch(tenant, "quarantine-control", Date.now())));
    assert.equal(quarantined[1]!.status,"rejected"); assert(quarantined.every((value,index)=>index===1 || value.status==="fulfilled"));
    assert.equal((await infra.admin.query("SELECT count(*)::int AS n FROM collaboration.scheduler_workers WHERE tenant_id=$1 AND id='quarantine-control'",[tenants[1]])).rows[0].n,0);
    safety.push("quarantined-tenant-rejects-without-suppressing-valid-siblings-or-cross-tenant-write");
    const valid = (await infra.admin.query("SELECT tenant_id,expires_at,created_at FROM collaboration.scheduler_workers WHERE id='quarantine-control'")).rows;
    assert.equal(valid.length,15); assert(valid.every(row=>BigInt(row.expires_at)-BigInt(row.created_at)===8000n));
    safety.push("each-original-tenant-RLS-clock-and-8s-expiry-retained");
    const lostPool=new Pool({host:infra.app.options.host,port:infra.app.options.port,user:infra.app.options.user,password:infra.app.options.password,database:infra.app.options.database,max:1});
    let lose=false, connections=0;
    lostPool.on("connect", client=>{connections++;const query=client.query.bind(client);client.query=((...args:Parameters<typeof query>)=>(query(...args) as unknown as Promise<unknown>).then(value=>{if(lose && typeof args[0]==="string" && args[0].includes("EXECUTE anyvia_scheduler_lease")){lose=false;throw Object.assign(new Error("simulated lost original COMMIT response"),{code:"ECONNRESET"});}return value;}))as typeof client.query;});
    const lostDb=new PostgresExecutionDatabase(lostPool,false,Date.now);
    try {
      await lostDb.schedulerLease.touch(tenants[0]!,"loss-prime",Date.now());lose=true;
      await assert.rejects(lostDb.schedulerLease.touch(tenants[0]!,"loss-original",Date.now()));
      assert.equal((await infra.admin.query("SELECT count(*)::int AS n FROM collaboration.scheduler_workers WHERE id='loss-original'")).rows[0].n,1);
      await lostDb.schedulerLease.touch(tenants[0]!,"new-distinct-hint",Date.now());assert.equal(connections,2);
      safety.push("lost-COMMIT-rejects-original-caller-discards-connection-and-never-replays-task-or-hint");
    } finally {await lostDb.close();}
    gap=50;
    const work=tenants.filter((_,index)=>index!==1).slice(0,32).map(tenant=>databases[0]!.schedulerLease.touch(tenant,"close-control",Date.now()));
    const closing=databases[0]!.close(); await Promise.all(work); await closing;
    assert.equal((await infra.admin.query("SELECT count(*)::int AS n FROM collaboration.scheduler_workers WHERE id='close-control'")).rows[0].n,32);
    await assert.rejects(databases[0]!.schedulerLease.touch(tenants[0]!,"after-close",Date.now()));
    safety.push("close-drains-queued-hints-through-original-COMMIT-and-rejects-new-admission");
    assert.equal((await infra.admin.query("SELECT count(*)::int AS n FROM collaboration.effects")).rows[0].n, 0);
    writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", scope: "Actual four replicas, original 100 tenants / 32 live scans and 2 lease slots each; paired no-gap / observed-range 50ms client-return barrier. Every original lease row and result retained; no task effects or changes to durability/TTL/limits. Mechanism control, not SLO acceptance", seed, rounds, safety }, null, 2), { mode: 0o600, flag: "wx" });
    console.log(JSON.stringify({ status: "PASS", rounds: rounds.map(row => Object.fromEntries(Object.entries(row as object).filter(([key])=>key!=="outcomes"))) }));
  } finally { for (const db of databases) await db.close(); await infra.close(); }
}
void main().catch(error => { console.error(JSON.stringify({ status: "FAIL", code: error instanceof assert.AssertionError ? "LEASE_ASSERTION" : "LEASE_CONTROL_ERROR" })); process.exitCode=1; });
