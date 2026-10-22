import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { HostFrameAssembler } from "@anyvia/contracts/host-frames";
import { performance } from "node:perf_hooks";
import type { ExecutionTicket, HostEnvelope, Receipt } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { executionFixture, fixtureScope, fixtureTime, seedExecution, submission } from "./multi-device-fixture.js";
import { HostPrepareQueue } from "../apps/gateway/src/adapters/host-transport/prepare-queue.js";

test("unacknowledged TLS envelopes have a bounded wire window, then replay the same effect until a durable ACK", async () => {
  const f = await loopFixture(); await f.scheduler.stop(); await f.transport.stop();
  const ws = new WebSocket(`${f.origin.replace("https:", "wss:")}/v1/execution/host/ws`, { cert: readFileSync(join(f.temporary, "client.crt")), key: readFileSync(join(f.temporary, "client.key")), ca: readFileSync(join(f.temporary, "ca.crt")) });
  const assembler = new HostFrameAssembler(), frames: HostEnvelope[] = []; let epoch = "", firstAt = 0;
  ws.on("message", bytes => {
    const decoded = assembler.accept(Buffer.from(bytes.toString()), Date.now()) as Record<string, unknown> | null; if (!decoded) return;
    if (decoded.kind === "welcome") epoch = String(decoded.connection_epoch);
    else if (decoded.kind === "prepare") { const draft = decoded.draft as ExecutionTicket; ws.send(JSON.stringify({ kind: "prepare.result", request_id: decoded.request_id, connection_epoch: epoch, result: { attempt_id: draft.attempt_id, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime + 1000 } })); }
    else if (decoded.protocol === "anyvia.host/1" && ["execute", "gap"].includes(String(decoded.kind))) { if (!frames.length) firstAt = performance.now(); frames.push(decoded as unknown as HostEnvelope); }
  });
  try {
    await new Promise<void>((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    ws.send(JSON.stringify({ protocol: "anyvia.host/1", node_id: "node-a", tenant_id: "tenant-a", node_generation: "1", boot_id: randomUUID(), host_version: "fixture", manifest_digest: hostDigest("manifest-a"), cursor: "0", stream_id: null, stream_generation: null }));
    await expect.poll(() => epoch, { timeout: 3000 }).not.toBe("");
    const task = await f.transactions.submitTask(fixtureScope(), submission("lost-wire-ack")); await f.transactions.reservePlacement(fixtureScope(), task.id, "wire-worker");
    const draft = await f.transactions.taskPreparation(fixtureScope(), task.id), ready = await f.server.requestPrepare("tenant-a", "node-a", draft);
    expect(ready.prepared_at).toBe(draft.issued_at);
    await expect(f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { ...ready, prepared_at: fixtureTime + 1000 })).rejects.toMatchObject({ code: "TARGET_CHANGED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", ready);
    await expect.poll(() => frames.length, { timeout: 3000 }).toBe(1);
    for (let i = 0; i < 10; i++) f.server.wake("tenant-a", "node-a");
    await new Promise(resolve => setTimeout(resolve, 300)); expect(frames).toHaveLength(1);
    expect(f.raw.prepare("SELECT durable_ack FROM collaboration_deliveries").get()).toEqual({ durable_ack: 0 });
    const first = frames[0]!;
    const observations: Receipt[] = (["received", "handoff_intent", "native_accepted"] as const).map((phase, i) => ({ protocol: "anyvia.host/1", tenant_id: "tenant-a", node_id: "node-a", effect_id: first.effect_id, event_id: `window-create-${i}`, binding_digest: first.digest, journal_seq: String(i + 1), phase, outcome: null, native_session_id: "window-native-session", native_turn_id: null, native_request_id: null, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest(phase), evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: phase === "native_accepted" } }));
    await f.transactions.applyNativeEvidence(fixtureScope(), observations, "node-a");
    const append = await f.transactions.taskPreparation(fixtureScope(), task.id), appendReady = await f.server.requestPrepare("tenant-a", "node-a", append);
    await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "append", appendReady);
    f.server.wake("tenant-a", "node-a");
    await expect.poll(() => frames.some(frame => frame.stream.seq === "2"), { timeout: 3000 }).toBe(true);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, firstAt + 1020 - performance.now())));
    f.server.wake("tenant-a", "node-a");
    await expect.poll(() => frames.filter(frame => frame.stream.seq === "1").length, { timeout: 180, interval: 20 }).toBeGreaterThanOrEqual(2);
    expect(frames.find((frame, i) => i > 0 && frame.stream.seq === "1")).toEqual(first);
    // The newer slot cannot postpone retransmission of the earlier durable hole.
    ws.send(JSON.stringify({ kind: "ack", connection_epoch: epoch, seq: "2" }));
    await expect.poll(() => f.raw.prepare("SELECT durable_ack FROM collaboration_deliveries ORDER BY position").all(), { timeout: 3000 }).toEqual([{ durable_ack: 1 }, { durable_ack: 1 }]);
    const count = frames.length; await new Promise(resolve => setTimeout(resolve, 1400)); expect(frames).toHaveLength(count);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 2 });
  } finally { ws.terminate(); await f.close(); }
}, 15000);

test("A06 cross-hub Host clock cannot extend challenge freshness; expired response and later original authorization create no effect", async () => {
  const f = await executionFixture(); let now = fixtureTime;
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission("causal-prepare-clock")); await f.transactions.reservePlacement(fixtureScope(), task.id, "clock-worker");
    const draft = await f.transactions.taskPreparation(fixtureScope(), task.id), queue = new HostPrepareQueue(f.database, () => now);
    const id = await queue.enqueue("tenant-a", "node-a", draft);
    await queue.respond("tenant-a", "node-a", "0", id, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime + 1000 });
    const ready = (await queue.result("tenant-a", id))!; expect(ready.prepared_at).toBe(draft.issued_at);
    now += 5000;
    expect(await queue.respond("tenant-a", "node-a", "0", id, { ...ready, prepared_at: now + 1000 })).toBe(false);
    await expect(queue.result("tenant-a",id)).rejects.toMatchObject({code:"NODE_UNAVAILABLE"});
    await expect(f.transactions.authorizeAndRecordDelivery(fixtureScope("tenant-a", "alice", fixtureTime + 5001), task.id, "create", ready)).rejects.toMatchObject({ code: "TARGET_CHANGED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { await f.close(); }
});

test("A08 fleet heartbeat witnesses use bounded concurrent original transactions and retain every queued result", async () => {
  const f = await loopFixture(); await f.scheduler.stop(); await f.transport.stop();
  let release!: () => void; const barrier = new Promise<void>(resolve => { release = resolve; });
  const directory = f.server["deps"].directory, original = directory.heartbeatBatch.bind(directory);
  let active = 0, peak = 0, committed = 0;
  try {
    const tenants = Array.from({ length: 20 }, (_, index) => `heartbeat-qos-${index}`);
    for (const tenant of tenants) { f.raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES(?,'authority-a',0)").run(tenant); await seedExecution(f.database,tenant,fixtureTime-1000); }
    directory.heartbeatBatch = async (scope, items) => { active++; peak=Math.max(peak,active); try { await barrier; const result=await original(scope,items); committed++; return result; } finally { active--; } };
    const work = Promise.all(tenants.map(tenant => f.server["queuedHeartbeat"]({ tenant, node: "node-a", generation: "1", certificateThumbprint: "synthetic-certified-witness" },"0")));
    void work.catch(()=>{});
    await expect.poll(()=>active,{timeout:3000}).toBe(4);expect(peak).toBe(4);expect(committed).toBe(0);
    release();await work;expect(committed).toBe(20);expect(peak).toBe(4);
    for (const tenant of tenants) expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE tenant_id=? AND id='node-a'").get(tenant) as {data:string}).data).last_seen_at).toBe(fixtureTime);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({n:0});
  } finally { release(); directory.heartbeatBatch=original; await f.close(); }
},10000);

test("A06 a late local prepare response cannot revive expiry, close the healthy Host or match another tenant", async () => {
  const f=await loopFixture();await f.scheduler.stop();await f.transport.stop();
  const ws=new WebSocket(`${f.origin.replace("https:","wss:")}/v1/execution/host/ws`,{cert:readFileSync(join(f.temporary,"client.crt")),key:readFileSync(join(f.temporary,"client.key")),ca:readFileSync(join(f.temporary,"ca.crt"))});
  const assembler=new HostFrameAssembler();let epoch="",requestId="",draft:ExecutionTicket|undefined,requests=0;
  ws.on("message",bytes=>{const value=assembler.accept(Buffer.from(bytes.toString()),Date.now()) as Record<string,unknown>|null;if(!value)return;if(value.kind==="welcome")epoch=String(value.connection_epoch);else if(value.kind==="prepare"){requests++;requestId=String(value.request_id);draft=value.draft as ExecutionTicket;if(requests>1)ws.send(JSON.stringify({kind:"prepare.result",request_id:requestId,connection_epoch:epoch,result:{attempt_id:draft.attempt_id,binding_digest:hostDigest(draft.target),prepared_at:fixtureTime}}));}});
  try{
    await new Promise<void>((resolve,reject)=>{ws.once("open",resolve);ws.once("error",reject);});ws.send(JSON.stringify({protocol:"anyvia.host/1",node_id:"node-a",tenant_id:"tenant-a",node_generation:"1",boot_id:randomUUID(),host_version:"fixture",manifest_digest:hostDigest("manifest-a"),cursor:"0",stream_id:null,stream_generation:null}));await expect.poll(()=>epoch).not.toBe("");
    const task=await f.transactions.submitTask(fixtureScope(),submission("late-prepare"));await f.transactions.reservePlacement(fixtureScope(),task.id,"late-worker");
    const ticket=await f.transactions.taskPreparation(fixtureScope(),task.id);await expect(f.server.requestPrepare("tenant-a","node-a",ticket)).rejects.toMatchObject({code:"NODE_UNAVAILABLE"});
    const result={attempt_id:draft!.attempt_id!,binding_digest:hostDigest(draft!.target),prepared_at:fixtureTime};
    await expect(f.server["recordPreparation"]({tenant:"tenant-other",node:"node-a",generation:"1",certificateThumbprint:"synthetic"},epoch,requestId,result)).rejects.toMatchObject({code:"FENCE_STALE"});
    ws.send(JSON.stringify({kind:"prepare.result",request_id:requestId,connection_epoch:epoch,result}));
    await expect(f.server.requestPrepare("tenant-a","node-a",ticket)).resolves.toMatchObject({attempt_id:ticket.attempt_id,prepared_at:ticket.issued_at});expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({n:0});
  }finally{ws.terminate();await f.close();}
},15000);
