import { execFileSync, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { writePrivateFileExclusive } from "../src/private-fs.js";
import { join, resolve } from "node:path";
import { Agent, createServer } from "node:https";
import { expect, test } from "vitest";
import type { Pool } from "pg";
import { LoadErrorEvidence, LoadRequestEvidence, loadCoverageWithinBounds, loadDiagnosticFlags, loadErrorCode, type LoadOffer } from "../scripts/multi-device-load-evidence.js";
import { loadRequest } from "../scripts/multi-device-load-http.js";
import { localTls } from "../scripts/multi-device-local-infra.js";
import { proveNativeLoadPaint } from "../scripts/multi-device-load-paint-proof.js";
import { evaluateLoadEvidence } from "../scripts/analyze-multi-device-load.js";
import { EventEmitter } from "node:events";
import { ExecutionServer, type ExecutionServerDependencies } from "../apps/gateway/src/adapters/host-transport/server.js";
import { HostError } from "@anyvia/contracts/host";
import { inlinePostgresReads, postgresReads } from "../apps/gateway/src/adapters/postgres/reads.js";
import type { ReadSet } from "../apps/gateway/src/modules/execution/ports/database.js";

test("an unexpected error after 200 expected examples still fails the full count", () => {
  const errors = new LoadErrorEvidence();
  for (let i = 0; i < 250; i++) errors.record({ phase: "control", code: "FENCE_STALE", expected: true });
  errors.record({ phase: "L1", code: "LOAD_REQUEST_TIMEOUT", expected: false });
  expect(errors.summary()).toMatchObject({ total: 251, expected: 250, unexpected: 1, samples_omitted: 51, pass: false });
  expect(errors.samples).toHaveLength(200);
});

test("delayed errors use every original principal and frame time, including omitted samples", () => {
  const errors = new LoadErrorEvidence(1);
  for (let i = 0; i < 220; i++) errors.record({ phase: "control", code: "AUTH_REVOKED", expected: false, kind: "heartbeat", tenant: "tenant-a", node: "node-a", at: 1001, completed_at: 2000 });
  errors.record({ phase: "control", code: "AUTH_REVOKED", expected: false, kind: "heartbeat", tenant: "tenant-a", node: "node-a", at: 999, completed_at: 3000 });
  errors.record({ phase: "control", code: "AUTH_REVOKED", expected: false, kind: "heartbeat", tenant: "tenant-b", node: "node-a", at: 1001 });
  expect(errors.summary(new Map([["tenant-a:node-a", 1000]]))).toMatchObject({ expected: 220, unexpected: 2, pass: false });
  expect(errors.summary()).toMatchObject({ expected: 0, unexpected: 222 });
});

test("unknown error text is excluded and an observation overflow cannot pass", () => {
  const errors = new LoadErrorEvidence(2, 1);
  errors.record({ phase: "control", code: "FENCE_STALE", expected: true });
  errors.record({ phase: "L1", code: loadErrorCode(new Error("private signed ticket")), expected: true });
  expect(errors.summary()).toMatchObject({ total: 2, expected: 1, unexpected: 1, overflow: 1, complete: false, pass: false });
  expect(loadErrorCode({ code: "cookie=private" })).toBe("UNKNOWN_ERROR");
  expect(JSON.stringify(errors.summary())).not.toContain("private");
});

const offer = (): LoadOffer => ({ client_request_id: randomUUID(), tenant: "tenant-a", window: 0, seq: 0, planned: 1, plannedWall: 1001, submitted: 2, submittedWall: 1002 });
test("a timeout committed under the original ID stays unknown with its latency and failure", () => {
  const requests = new LoadRequestEvidence(), original = offer(); requests.offer(original);
  requests.finish({ ...original, completed: 15002, completedWall: 16002, elapsed_ms: 15000, code: "LOAD_REQUEST_TIMEOUT" });
  requests.reconcile([{ tenant: original.tenant, client_request_id: original.client_request_id, id: "task-a", state: "completed" }]);
  expect(requests.summary()).toMatchObject({ offered: 1, accepted: 0, unknown: 1, committed_original_ids: 1, late_committed_unknown: 1, pass: false });
  expect(requests.requests.get(original.client_request_id)).toMatchObject({ outcome: "unknown", elapsed_ms: 15000, code: "LOAD_REQUEST_TIMEOUT", verified_task: "task-a" });
});

test("missing IPC outcomes, duplicates, cross-tenant lookup and request overflow fail closed", () => {
  const original = offer(), requests = new LoadRequestEvidence(1); requests.offer(original);
  expect(requests.summary()).toMatchObject({ pending: 1, pass: false });
  requests.offer(original); requests.offer({ ...offer(), seq: 1 });
  requests.finish({ ...original, task: "task-a", completed: 3, completedWall: 1003, elapsed_ms: 1 });
  requests.reconcile([{ tenant: "tenant-b", client_request_id: original.client_request_id, id: "task-a", state: "completed" }]);
  expect(requests.summary()).toMatchObject({ invalid: 2, overflow: 1, accepted_missing_from_database: 1, pass: false });
  requests.reconcile([{ tenant: "tenant-a", client_request_id: original.client_request_id, id: "task-a", state: "completed" }, { tenant: "tenant-a", client_request_id: original.client_request_id, id: "task-b", state: "completed" }]);
  expect(requests.summary().invalid).toBe(3);
});

test("every offered original ID can close 1:1 without replacing identities", () => {
  const requests = new LoadRequestEvidence(), original = offer(); requests.offer(original);
  requests.finish({ ...original, task: "task-a", completed: 3, completedWall: 1003, elapsed_ms: 1 });
  expect(requests.summary().pass).toBe(false);
  requests.reconcile([{ tenant: "tenant-a", client_request_id: original.client_request_id, id: "task-a", state: "completed" }]);
  expect(requests.summary()).toMatchObject({ offered: 1, accepted: 1, unknown: 0, rejected: 0, pending: 0, pass: true });
});

test("fast percentiles cannot hide a missing endpoint sample, child failure or observer loss", () => {
  const window = { offered_tasks: 1000, accepted_tasks: 1000, durable_receipt_events: 20000, gateway_receipt_acks: 20000, timings: { l1: { samples: 1000 }, placement: { samples: 1000 }, receipt: { samples: 1000 }, browser_paint: { samples: 1000 } } };
  expect(loadCoverageWithinBounds([window], [1000], true, false, false)).toBe(true);
  for (const key of ["l1", "placement", "receipt", "browser_paint"]) expect(loadCoverageWithinBounds([{ ...window, timings: { ...window.timings, [key]: { samples: 999 } } }], [1000], true, false, false)).toBe(false);
  expect(loadCoverageWithinBounds([window], [1000], true, true, false)).toBe(false);
  expect(loadCoverageWithinBounds([window], [1000], true, false, true)).toBe(false);
});

test("every profile flag is rejected before resources exist in a formal run", () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-formal-guard-"));
  try {
    for (const flag of loadDiagnosticFlags) {
      const output = join(root, flag.slice(2)); let stderr = "";
      try { execFileSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/test-multi-device-load.ts"), "--formal", flag, "--output", output], { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 }); }
      catch (error) { stderr = String((error as { stderr?: unknown }).stderr ?? ""); }
      expect(stderr).toContain("Formal acceptance forbids diagnostic profiles"); expect(existsSync(output)).toBe(false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30000);

test("an HTTP timeout after a local commit has a stable code and never repeats POST", async () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-request-timeout-")), tls = await localTls(root), agent = new Agent({ ca: tls.ca });
  const committed = new Map<string, string>(); let posts = 0;
  const server = createServer(tls, (request, response) => {
    if (request.method === "POST") {
      posts++; const chunks: Buffer[] = []; request.on("data", chunk => chunks.push(Buffer.from(chunk))); request.on("end", () => { const input = JSON.parse(Buffer.concat(chunks).toString()); committed.set(input.client_request_id, "task-a"); /* deliberately lose the response after commit */ });
    } else { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ id: committed.get(request.url!.split("/").at(-1)!) })); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  try {
    const port = (server.address() as { port: number }).port, origin = `https://127.0.0.1:${port}`, id = randomUUID();
    await expect(loadRequest(origin, "tenant-a", "tasks", agent, "POST", { client_request_id: id }, 100)).rejects.toMatchObject({ code: "LOAD_REQUEST_TIMEOUT" });
    expect(await loadRequest(origin, "tenant-a", "lookup/" + id, agent)).toEqual({ id: "task-a" }); expect(posts).toBe(1);
  } finally { agent.destroy(); await new Promise<void>(done => server.close(() => done())); rmSync(root, { recursive: true, force: true }); }
});

test("native Paint proof binds the same frozen original cohort and retains late/missing/duplicate marks", () => {
  const a = randomUUID(), b = randomUUID(), frame = "frame-a", trace = { overflow: false, completed: true, dataLoss: false };
  const samples = [{ task: a, frame, at: 100 }, { task: b, frame, at: 200 }], marks = new Map([[a, { start: 10, end: 30, pid: 1 }], [b, { start: 40, end: 60, pid: 1 }]]), paints = [{ frame, at: 20, pid: 1 }, { frame, at: 50, pid: 1 }];
  expect(proveNativeLoadPaint([a, b], samples, marks, paints, trace).complete).toBe(true);
  const frozen = samples.slice(0, 1); // A callback arriving after this boundary cannot fill the frozen proof.
  expect(proveNativeLoadPaint([a, b], frozen, marks, paints, trace)).toMatchObject({ complete: false, missing_samples: [b] });
  expect(proveNativeLoadPaint([a, b], [...samples, samples[0]!], marks, paints, trace)).toMatchObject({ complete: false, duplicate_samples: [a] });
  expect(proveNativeLoadPaint([a], samples, marks, paints, trace)).toMatchObject({ complete: false, unexpected_samples: [b] });
  expect(proveNativeLoadPaint([a, b], samples, new Map([[a, marks.get(a)!]]), paints, trace)).toMatchObject({ complete: false, missing_native_paint: [b] });
  expect(proveNativeLoadPaint([a, b], samples, marks, [{ frame, at: 20, pid: 1 }, { frame, at: 61, pid: 1 }], trace).complete).toBe(false);
  for (const loss of [{ ...trace, overflow: true }, { ...trace, completed: false }, { ...trace, dataLoss: true }]) expect(proveNativeLoadPaint([a, b], samples, marks, paints, loss).complete).toBe(false);
});

test("analysis keeps local acceptance, diagnostic completion, old schemas and whole-product status distinct", () => {
  const metric = (repeat: number, count: number) => ({ repeat, offered_tasks: count, accepted_tasks: count, durable_receipt_events: count*20, gateway_receipt_acks: count*20, timings: Object.fromEntries(["l1","placement","receipt"].map(key=>[key,{samples:count,p95_ms:100,p99_ms:200}])) });
  const environment = {gateway_pool_connections_total:128,tenants:100,connections:10000,historical_task_rows:1000000,offered_tps:100,receipt_events_per_task:20,warmup_seconds:10,steady_seconds:30,durability:{fsync:"on",synchronous_commit:"on",full_page_writes:"on"}};
  const result = {status:"PARTIAL",mode:"full",replicas:4,warmup:metric(0,1000),repeats:[metric(1,3000),metric(2,3000),metric(3,3000),metric(4,1000)],offeredTasks:11000,acceptedTasks:11000,durableEvents:220000,receiptAcks:220000,error_summary:{pass:true,overflow:0},request_summary:{pass:true,offered:11000,checked_original_ids:11000,unknown:0,pending:0},coverage_pass:true,timings:{...metric(1,10000).timings,reconnect:{samples:100,p95_ms:500},revocation:{samples:100,p95_ms:500}}};
  expect(evaluateLoadEvidence(result,environment)).toMatchObject({formal_local_status:"PASS",overall_status:"PARTIAL"});
  expect(evaluateLoadEvidence({...result,status:"DIAGNOSTIC_COMPLETE",diagnostic_modes:["--sql-profile"]},environment)).toMatchObject({formal_local_status:"NOT_RUN",overall_status:"DIAGNOSTIC_COMPLETE"});
  expect(evaluateLoadEvidence({...result,request_summary:{}},environment).formal_local_status).toBe("FAIL");
  const failed = evaluateLoadEvidence({...result,repeats:result.repeats.slice(0,3)},environment);expect(failed.formal_local_status).toBe("FAIL");expect(failed.windows[4]!.status).toBe("NOT_RUN");
  expect(evaluateLoadEvidence(result,{...environment,connections:9999}).formal_local_status).toBe("FAIL");
  expect(evaluateLoadEvidence(result,{...environment,durability:{...environment.durability,fsync:"off"}}).formal_local_status).toBe("FAIL");
});

test("a load worker exit or IPC disconnect leaves its original offered request unresolved", async () => {
  const root=mkdtempSync(join(tmpdir(),"anyvia-load-ipc-")),tls=await localTls(root);
  const server=createServer(tls,()=>{});await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  try {
    for(const stop of ["exit","disconnect"]){
      const config=join(root,stop+".json");writePrivateFileExclusive(config,JSON.stringify({origins:[`https://127.0.0.1:${(server.address() as {port:number}).port}`],tenants:["tenant-a"],ca:tls.ca.toString("base64"),tps:1}));
      const evidence=new LoadRequestEvidence(),child=fork(resolve("scripts/multi-device-load-client.ts"),[config],{execArgv:["--import","tsx"],stdio:["ignore","ignore","ignore","ipc"]});
      try {
        await new Promise<void>((done,reject)=>{const timer=setTimeout(()=>reject(new Error("Worker offered evidence deadline")),5000);child.on("message",message=>{const value=message as LoadOffer & {type:string};if(value.type==="ready")child.send({id:1,kind:"window",repeat:0,duration:1});if(value.type==="offered"){evidence.offer(value);clearTimeout(timer);done();}});child.once("error",reject);});
        const exited=new Promise<void>(done=>child.once("exit",()=>done()));if(stop==="exit")child.kill("SIGKILL");else child.disconnect();await exited;
        expect(evidence.summary()).toMatchObject({offered:1,pending:1,lookup_status:"NOT_RUN",checked_original_ids:0,pass:false});
      }finally{if(child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");}
    }
  }finally{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));rmSync(root,{recursive:true,force:true});}
},15000);

test("a delayed heartbeat failure reports the original frame arrival, before revocation", async () => {
  let now=100,release!:()=>void,entered!:()=>void,failed!:(value:unknown)=>void;
  const held=new Promise<void>(done=>{release=done;}),started=new Promise<void>(done=>{entered=done;}),failure=new Promise<unknown>(done=>{failed=done;});
  const socket=new EventEmitter() as EventEmitter & {send(value:string):void;close():void};let welcomed!:()=>void;const welcome=new Promise<void>(done=>{welcomed=done;});
  socket.send=()=>welcomed();socket.close=()=>socket.emit("close");
  const deps={now:()=>now,directory:{connect:async()=>({connection_epoch:"1",stream_id:"down",stream_generation:"1"}),heartbeatBatch:async()=>{entered();await held;throw new HostError("AUTH_REVOKED");}},controlFailure:(_code:string,context:unknown)=>failed(context)} as unknown as ExecutionServerDependencies;
  const server=new ExecutionServer({} as ConstructorParameters<typeof ExecutionServer>[0],deps);
  try {
    (server as unknown as {attach(socket:unknown,identity:unknown):void}).attach(socket,{tenant:"tenant-a",node:"node-a"});
    socket.emit("message",Buffer.from(JSON.stringify({cursor:"0"})));await welcome;
    socket.emit("message",Buffer.from(JSON.stringify({kind:"heartbeat",connection_epoch:"1"})));await started;now=200;release();
    expect(await failure).toMatchObject({tenant:"tenant-a",node:"node-a",kind:"heartbeat",observed_at:100});
  }finally{release();await server.stop();}
});

test("the diagnostic query alternative preserves the complete original SQL values and bounds", () => {
  const reads:ReadSet[]=[{name:"pending",table:"tasks",where:{state:"waiting_placement",actor_id:"quoted'actor"},limit:16,order:"created_at"},{name:"effects",table:"effects",idsFrom:{read:"pending",field:"required_effect_ids"},where:{operation:"append"},limit:32}];
  expect(inlinePostgresReads(postgresReads("tenant-a",reads,true))).toBe(inlinePostgresReads(postgresReads("tenant-a",reads)));
  const injected:ReadSet[]=[{name:"state",table:"tasks",where:{state:"queued'); DROP TABLE collaboration.tasks; --"},limit:1}];
  expect(inlinePostgresReads(postgresReads("tenant-a",injected,true))).toBe(inlinePostgresReads(postgresReads("tenant-a",injected)));
  for(const limit of [0,10001,NaN])for(const diagnostic of [false,true])expect(()=>postgresReads("tenant-a",[{name:"bad",table:"tasks",limit}],diagnostic)).toThrow();
});

test("slow-call sampling bounds targets and leaves a reused PID unassigned", async () => {
  const { LoadTargetedWaits } = await import("../scripts/multi-device-load-targeted-waits.js");
  const directory = mkdtempSync(join(tmpdir(), "targeted-wait-evidence-"));
  let targets: number[] = [];
  const pool = { query: async (_sql: string, values: number[][]) => { targets = values[0]!; return { rows: [{ at_ms: Date.now(), victims: [{ pid: 1, call_id: "9.9", state: "active", wait_event_type: "Lock", wait_event: "advisory", blocking_pids: [] }, { pid: 2, call_id: "1.2", state: "active", wait_event_type: "IO", wait_event: "WalSync", blocking_pids: [] }], blockers: [] }] }; } } as unknown as Pick<Pool, "query">;
  const observer = new LoadTargetedWaits(pool), output = join(directory, "evidence.json");
  try {
    observer.update(0, Array.from({ length: 8 }, (_, index) => ({ pid: index + 1, call_id: `1.${index + 1}`, tenant: "tenant-a", group_id: "original", unit_ids: ["original"], phase: "writer-open", requested_at: Date.now() - 1000 + index })));
    await observer.sample(); await observer.stop(output);
    expect(targets).toEqual([1, 2, 3, 4]);
    const proof = JSON.parse(readFileSync(output, "utf8"));
    expect(proof.samples[0].witnesses.map((row: { call_id_matched: boolean }) => row.call_id_matched)).toEqual([false, true]);
    expect(proof.overflow).toBe(false); expect(proof.unavailable).toBe(false);
  } finally { await observer.stop(output); rmSync(directory, { recursive: true, force: true }); }
});
