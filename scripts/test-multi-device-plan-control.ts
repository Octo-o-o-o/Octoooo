import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { localPostgres } from "./multi-device-local-infra.js";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import type { TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";
import { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { seedExecution, submission } from "../tests/multi-device-fixture.js";
import { canonicalHost } from "@anyvia/contracts/host";
import { postgresReads, postgresParameterLiteral } from "../apps/gateway/src/adapters/postgres/reads.js";
import { entityColumns } from "../apps/gateway/src/adapters/execution-schema.js";

const summary = (values: number[]) => { const sorted = [...values].sort((a,b) => a-b); return { samples: values.length, p50_ms: sorted[Math.ceil(sorted.length*.5)-1], p95_ms: sorted[Math.ceil(sorted.length*.95)-1], p99_ms: sorted[Math.ceil(sorted.length*.99)-1], max_ms: sorted.at(-1) }; };
let activeOutput: string | undefined;
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-plan-control.ts --output <new-absolute-directory> --seed <integer> --timeout-seconds <60..900> [--specialization-control]\nDiagnostic only. Four inverse-order pairs of the original scheduler metadata reads on one owned PG17.11; auto versus transaction-local force_generic_plan, or original auto versus metadata constant specialization with auto. 100 synthetic tenants, million historical task rows; specialization control also seeds 100 nodes/tenant. Same original RLS/guard/callback and read-only snapshot. No Host/provider/native side effect. Not a full-load or SLO acceptance. Resources recovered via output/recovery.json.\n"); return; }
  const arg = (name: string) => process.argv[process.argv.indexOf(name)+1]!;
  const output=arg("--output"), seed=Number(arg("--seed")), seconds=Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds<60 || seconds>900) throw new Error("Invalid bounded control");
  mkdirSync(output,{mode:0o700});
  activeOutput=output;
  const infra=await localPostgres(output,seconds,128,true,false), database=new PostgresExecutionDatabase(infra.app,false,Date.now), keys=new ScopedKeyring();
  const plans: TransactionPlan<unknown>[]=[];
  const tenants=Array.from({length:100},(_,i)=>`load-tenant-${i}`), scope=(tenant:string):TxScope=>({tenant,actor:"scheduler",device:null,service:true,requestId:"plan-control-original",observedAt:Date.now()});
  const results: Array<Record<string,unknown>>=[];
  const specialize = process.argv.includes("--specialization-control");
  try {
    for (const tenant of tenants) {
      await infra.admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES($1,'authority-a',0)",[tenant]); await seedExecution(database,tenant,Date.now());
      if (specialize) {
        const originals=await Promise.all(["nodes","instances","checkouts"].map(async table=>JSON.parse((await infra.admin.query(`SELECT data FROM collaboration.${table} WHERE tenant_id=$1`,[tenant])).rows[0].data)));
        for(let index=1;index<100;index++)for(const [table,value] of [["nodes",{...originals[0],id:`node-${index}`,enrollment_key:`plan-public-${index}`}],["instances",{...originals[1],id:`instance-${index}`,node_id:`node-${index}`}],["checkouts",{...originals[2],id:`checkout-${index}`,node_id:`node-${index}`}]] as const){const fields=entityColumns(table,value),values=[tenant,value.id,1,Date.now(),JSON.stringify(value),...Object.values(fields)];await infra.admin.query(`INSERT INTO collaboration.${table}(tenant_id,id,revision,created_at,data,${Object.keys(fields).join(",")}) VALUES(${values.map((_,i)=>`$${i+1}`).join(",")})`,values);}
      }
      const historical={...submission("synthetic-history"),text:"synthetic historical task"};
      await infra.admin.query("INSERT INTO collaboration.tasks(tenant_id,id,revision,created_at,data,actor_id,device_id,space_id,client_request_id,root_id,state) SELECT $1,'archive-'||g,1,$2::bigint-g,jsonb_build_object('id','archive-'||g,'revision','1','actor_id','alice','device_id','device-a','space_id','default','client_request_id','archive-'||g,'root_id',NULL,'state','completed','execution','completed','billing','not_charged','reason','synthetic_historical_fixture','input',$3::jsonb,'created_at',$2::bigint-g,'node_id',NULL,'instance_id',NULL,'checkout_id',NULL,'native_session_id',NULL,'context_trace_complete',true,'required_effect_ids','[]'::jsonb)::text,'alice','device-a','default','archive-'||g,NULL,'completed' FROM generate_series(1,10000) g",[tenant,Date.now()-86400000,JSON.stringify(historical)]);
    }
    // Capture both actual production scheduler plans, stopping before placement.
    keys.unlock({id:"plan-key",tenant:tenants[0]!,owner:"alice",vault:"private:alice",authorizationGeneration:"1",key:Buffer.alloc(32,7)});
    const transactions=new ExecutionTransactions(database,new ScopedPayloadEncryption(keys),{digest: value=>createHash("sha256").update(canonicalHost(value)).digest("hex"),sign:()=>{throw new Error("No authorization in read control");}});
    await transactions.submitTask({...scope(tenants[0]!),actor:"alice",device:"device-a",service:false},{...submission("plan-pending"),deadline:Date.now()+1_800_000});
    const original=database.transact.bind(database), captured=new Error("captured-original-read-plans");
    database.transact=async (context,plan)=>{if(plan.metadataOnly){plans.push(plan as TransactionPlan<unknown>);if(plans.length===2)throw captured;}return original(context,plan);};
    const scheduler=new ExecutionScheduler(database,transactions,{prepare:async()=>{throw new Error("No native in control");}},tenants,"plan-control-scheduler",Date.now);
    try { await (scheduler as unknown as {tickTenant(tenant:string,scan:boolean):Promise<void>}).tickTenant(tenants[0]!,true); } catch(error){if(error!==captured)throw error;}
    await scheduler.stop();database.transact=original;assert.equal(plans.length,2);
    for (const table of ["tasks","nodes","instances","checkouts","agent_actions","approvals","attempts","memberships","grants","fairness"]) await infra.admin.query(`VACUUM (ANALYZE) collaboration.${table}`);
    await infra.admin.query("CHECKPOINT");
    const expected=new Map<string,string>(), counters=async()=> (await infra.admin.query("SELECT sum(total_plan_time)::float8 AS plan_ms,sum(total_exec_time)::float8 AS execution_ms,sum(plans)::text AS plans,sum(calls)::text AS calls FROM pg_stat_statements WHERE userid=(SELECT oid FROM pg_roles WHERE rolname='anyvia_app') AND query LIKE 'PREPARE anyvia_read_%'")).rows[0];
    const modes = specialize ? ["auto", "specialized_auto"] : ["auto", "force_generic_plan"];
    for (let pair=0;pair<4;pair++) for (const mode of pair%2?[...modes].reverse():modes) {
      process.stdout.write(JSON.stringify({phase:"paired-case",pair,mode})+"\n");
      await infra.admin.query("SELECT pg_stat_statements_reset()");
      const pools:Pool[]=[], adapters:PostgresExecutionDatabase[]=[], timings:number[]=[];
      const attach=(client:PoolClient)=>{const query=client.query.bind(client);client.query=((...args:Parameters<typeof query>)=>{if(typeof args[0]==="string"&&args[0].startsWith("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout")) args[0]=args[0].replace("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;",`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL plan_cache_mode=${mode==="specialized_auto"?"auto":mode};`);return query(...args);}) as typeof client.query;};
      for(let replica=0;replica<4;replica++){
        const options=infra.app.options,pool=new Pool({host:options.host,port:options.port,user:options.user,password:options.password,database:options.database,max:32,connectionTimeoutMillis:5000});pool.on("connect",attach);pools.push(pool);
        const adapter=new PostgresExecutionDatabase(pool,false,Date.now);
        if(mode==="specialized_auto") {
          const cached=new WeakMap<PoolClient,Set<string>>();
          (adapter as unknown as {preparedReads(client:PoolClient,scope:TxScope,plan:TransactionPlan<unknown>):Promise<string>}).preparedReads=async(client,context,plan)=>{
            const query=postgresReads(context.tenant,plan.reads,true), name="anyvia_read_"+createHash("sha256").update(query.sql).digest("hex").slice(0,32), shapes=cached.get(client)??new Set<string>();cached.set(client,shapes);
            if(!shapes.has(name)){await client.query(`PREPARE ${name} AS ${query.sql}`);shapes.add(name);}
            return `EXECUTE ${name}(${query.values.map(postgresParameterLiteral).join(",")})`;
          };
        }
        adapters.push(adapter);
      }
      let completed=0,next=0;const before=performance.now();
      try {
        const worker=async()=>{for(;;){const index=next++;if(index>=2000)return;const tenant=tenants[index%tenants.length]!,kind=Math.floor(index/tenants.length)%2,plan=plans[kind]!,start=performance.now();const digest=await adapters[index%4]!.transact(scope(tenant),{...plan,apply:rows=>({result:createHash("sha256").update(canonicalHost([...rows])).digest("hex"),writes:[]})});timings.push(performance.now()-start);const key=`${tenant}:${kind}`;if(expected.has(key))assert.equal(digest,expected.get(key));else expected.set(key,digest);completed++;}};
        await Promise.all(Array.from({length:32},worker));
        const row={pair,mode,completed,elapsed_ms:performance.now()-before,timings:summary(timings),query_counters:await counters(),original_plan_count:plans.length,identical_read_results:true};results.push(row);writeFileSync(join(output,"control-progress.json"),JSON.stringify(results,null,2),{mode:0o600});process.stdout.write(JSON.stringify(row)+"\n");
      }finally{await Promise.all(adapters.map(adapter=>adapter.close()));}
    }
    const rejected=(await infra.admin.query("SELECT count(*)::text AS effects FROM collaboration.effects")).rows[0];assert.equal(rejected.effects,"0");
    writeFileSync(join(output,"results.json"),JSON.stringify({schema:"anyvia.plan-control/1",status:"DIAGNOSTIC_COMPLETE",seed,results,original_read_plans:plans.map(plan=>plan.reads),nodes_per_tenant:specialize?100:1,scope:"Read-only paired original scheduler plans; million historical rows. Cannot establish full workload/Host/browser SLO. Only plan mode or metadata constant specialization varied; original RLS, guard and fresh snapshots retained.",side_effects:0},null,2),{mode:0o600});
  }finally{keys.close();await infra.close();}
}
void main().catch(error=>{const failure={status:"FAIL",code:String((error as {code?:string}).code??"CONTROL_FAILED"),error:error instanceof Error?error.message:"unknown"};if(activeOutput)writeFileSync(join(activeOutput,"failure.json"),JSON.stringify(failure),{mode:0o600,flag:"wx"});process.stderr.write(JSON.stringify(failure)+"\n");process.exitCode=1;});
