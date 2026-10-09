import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {resolve} from "node:path";
import {expect,test} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import {PersonalHumanDecisions} from "../apps/gateway/src/adapters/sqlite/personal-human-decisions.js";
import {PersonalDispatch} from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import {HumanResponseWorker} from "../apps/gateway/src/adapters/sqlite/human-response-worker.js";
import {AcpTransport} from "../apps/gateway/src/adapters/acp-transport.js";
import {AcpHumanRequests} from "../apps/gateway/src/adapters/acp-human-requests.js";
async function fixture(){
 const db=new Database(":memory:");let now=Date.now();const vault=new PersonalVault(db,()=>now);await vault.initialize("isolated-acp-human-recovery");
 const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Synthetic SDK child permission",expectations:[],hardConstraints:[]},"owner",expected);
 const transport=new AcpTransport({executable:process.execPath,args:[resolve("tests/helpers/acp-software-agent.mjs")],cwd:process.cwd(),env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}});await transport.initialize();const sessionId=await transport.createSession(process.cwd()),channel=new AcpHumanRequests(transport);
 const pending=new Promise<void>(r=>{const off=channel.subscribe(()=>{off();r();});});transport.begin("synthetic-persisted-invocation",sessionId,"question", (write)=>write());await pending;
 const requests=new PersonalHumanRequests(db,vault),source={protocol:"acp-v1" as const,registrationId:"managed-acp",spaceId:"unified",caseId:c.id,ownerId:expected.ownerId!,instanceEpoch:channel.snapshot().instanceEpoch,nativeSessionId:sessionId},request=requests.observe(source,channel.snapshot().requests[0]!);
 // Authenticated session is a labeled software fixture, never hardware UV evidence.
 const auth={requirePrincipal:()=>({ownerId:expected.ownerId!,sessionId:"test-device",installationId:"test-device",sessionRevision:1}),verifySession:()=>undefined,verifyStepUp:()=>{throw new Error("No hardware UV provided");}},registry={channel:()=>channel,executionIdentity:()=>({hostId:"host",connectionId:"connection",sessionId,nativeRequestId:"native-acp-1"})},decisions=new PersonalHumanDecisions(db,vault,requests,auth,registry),dispatch=new PersonalDispatch(db,vault,()=>now,undefined,decisions);
 return {advance:()=>{now+=2000;},db,vault,cases,c,expected,transport,channel,requests,source,request,decisions,dispatch,registry,sessionId,close:async()=>{transport.close();await transport.closed;vault.dispose();db.close();}};
}
test("UPGRADE.T06.907 ACP native identity persists through real AEAD and repeated snapshots stay idempotent",async()=>{const f=await fixture();try{const again=f.requests.observe(f.source,f.channel.snapshot().requests[0]!);expect(again.id).toBe(f.request.id);expect(again.revision).toBe(f.request.revision);expect(again.native.ref.protocol).toBe("acp-v1");expect(again.native.ref).not.toHaveProperty("turnId");expect(()=>f.requests.observe({...f.source,protocol:"codex-app-server",threadId:f.sessionId} as never,f.channel.snapshot().requests[0]!)).toThrow();}finally{await f.close();}});
test("UPGRADE.T06.908 offered reject crosses sole durable Dispatch and actual JSONRPC once while broader approval needs UV",async()=>{const f=await fixture();try{const p=f.decisions.prepare("unified",f.request.id,f.request.revision,f.expected);expect(()=>f.decisions.stage("unified",p.challenge.id,{outcome:{outcome:"selected",optionId:"source-choice-always"}},"",f.expected)).toThrow();const choice=f.decisions.stage("unified",p.challenge.id,{outcome:{outcome:"selected",optionId:"source-choice-no"}},"",f.expected);const grant=f.dispatch.createGrant({hostId:"host",connectionId:"connection",sessionId:f.sessionId,nativeRequestId:"native-acp-1",spaceId:"unified",purpose:"native_response",recordIds:[],parameterDigest:choice.effectDigest,expiresAt:choice.expiresAt,maxCalls:1,maxCostMicros:0,costUnit:"decision-delivery-only",caseBinding:{caseId:f.c.id,spaceId:"unified",controlGeneration:1,hardConstraintsRevision:1},humanBinding:{requestId:f.request.id,challengeId:choice.challengeId}});const intent=f.dispatch.enqueue({id:randomUUID(),grantId:grant.id,grantRevision:1,hostId:"host",connectionId:"connection",sessionId:f.sessionId,nativeRequestId:"native-acp-1",recordRevisions:{},expiresAt:choice.expiresAt,maxCostMicros:0,payload:choice.effect});const worker=new HumanResponseWorker(f.db,f.dispatch,f.requests,f.registry);expect(await worker.deliver("unified",f.request.id,intent.id)).toMatchObject({state:"unknown",sourceConsumption:"not_confirmed"});expect(f.dispatch.inspect(intent.id).state).toBe("unknown");expect(await worker.deliver("unified",f.request.id,intent.id)).toMatchObject({state:"unknown"});await expect.poll(()=>f.transport.inspect("synthetic-persisted-invocation")?.stopReason).toBe("refusal");}finally{await f.close();}});
test("UPGRADE.T06.909 Case deletion erases ACP body and blocks the old source from resurrecting it",async()=>{const f=await fixture();try{f.cases.delete("unified",f.c.id,1,"owner",f.expected);expect(()=>f.requests.get("unified",f.request.id)).toThrow();expect(()=>f.requests.observe(f.source,f.channel.snapshot().requests[0]!)).toThrow();expect((f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'case-revision:human:%' AND envelope!=''").get() as {n:number}).n).toBe(0);}finally{await f.close();}});


test("UPGRADE.T06.919 mixed legacy Codex and ACP identities survive real key rotation while erased ACP sources stay suppressed",async()=>{
 const f=await fixture();try{
  const {CodexHumanRequests}=await import("../apps/gateway/src/adapters/codex-human-requests.js"),{PersonalKeyRotationJournal}=await import("../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js");
  const kept=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Mixed protocol migration fixture",expectations:[],hardConstraints:[]},"owner",f.expected),native=f.channel.snapshot().requests[0]!;
  const liveAcp=structuredClone(native);liveAcp.ref.requestId="another-real-identity-fixture";const source={...f.source,caseId:kept.id},acp=f.requests.observe(source,liveAcp);
  const codex=new CodexHumanRequests((_wire,done)=>done());codex.receive({id:7,method:"item/commandExecution/requestApproval",params:{threadId:"legacy-thread",turnId:"legacy-turn",itemId:"legacy-item",command:"echo public",cwd:"/synthetic",startedAtMs:Date.now()}});
  const legacySource={registrationId:"legacy-codex",spaceId:"unified",caseId:kept.id,ownerId:f.expected.ownerId!,instanceEpoch:codex.instanceEpoch,threadId:"legacy-thread"},legacy=f.requests.observe(legacySource,codex.snapshot().requests[0]!);
  expect(legacy.native.ref).not.toHaveProperty("protocol");f.cases.delete("unified",f.c.id,1,"owner",f.expected);
  const boundary=()=>{const v=f.vault.status();return {nodeId:v.nodeId!,authorityEpoch:v.authorityEpoch,vaultGeneration:v.vaultGeneration,restrictionSequence:v.restrictionSequence};},journal=new PersonalKeyRotationJournal(f.db,f.vault),next="isolated-acp-rotated-recovery";
  let p=await journal.prepare({expected:boundary(),currentPhrase:"isolated-acp-human-recovery",newPhrase:next,confirmedNewPhrase:next});
  while(p.phase==="prepare")p=journal.inventoryBatch(p.jobId,p.revision,32);
  while(p.phase==="rewrap")p=await journal.rewrapBatch(p.jobId,p.revision,next,32);
  while(p.objectsVerified<p.objectsStaged)p=await journal.verifyBatch(p.jobId,p.revision,next,32);
  p=await journal.stageSourceKeys(p.jobId,p.revision,next);p=await journal.activate(p.jobId,p.revision,next,boundary());
  while(f.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE compacted=0 LIMIT 1").get())p=await journal.compactBatch(p.jobId,p.revision,next,32);
  while(f.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL UNION ALL SELECT 1 FROM personal_key_rotation_digests UNION ALL SELECT 1 FROM personal_key_rotation_human_tombstones UNION ALL SELECT 1 FROM personal_key_rotation_human_keys UNION ALL SELECT 1 FROM personal_key_rotation_source_epochs LIMIT 1").get())p=await journal.clearRetiredShadowBatch(p.jobId,p.revision,next,32);
  await journal.finish(p.jobId,p.revision,next,boundary());f.advance();await f.vault.unlock(next);
  expect(f.requests.get("unified",legacy.id).native).toEqual(legacy.native);expect(f.requests.get("unified",acp.id).native).toEqual(acp.native);
  expect(()=>f.requests.observe(f.source,native)).toThrow();expect(f.requests.observe(source,liveAcp).id).toBe(acp.id);expect(f.requests.observe(legacySource,codex.snapshot().requests[0]!).id).toBe(legacy.id);
 }finally{await f.close();}
},90000);
