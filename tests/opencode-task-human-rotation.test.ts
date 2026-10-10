import Database from "better-sqlite3";import {randomUUID} from "node:crypto";import {test,expect} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import type {NativeHumanRequest} from "@anyvia/connector-api";
async function fixture(){const db=new Database(":memory:");let now=Date.now();const vault=new PersonalVault(db,()=>now);await vault.initialize("isolated-opencode-human-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"OpenCode synthetic protocol identity",expectations:[],hardConstraints:[]},"owner",expected),requests=new PersonalHumanRequests(db,vault),native:NativeHumanRequest={ref:{protocol:"opencode-server",instanceEpoch:"epoch",sessionId:"ses_fixture",requestId:"que_fixture",kind:"question",revision:1},method:"question.v2.asked",params:{id:"que_fixture",sessionID:"ses_fixture",questions:[{question:"Original",header:"Question",options:[]}]},item:null,contextComplete:true,state:"pending",outcome:"unknown",sequence:1,observedAt:now},source={protocol:"opencode-server" as const,registrationId:"managed-opencode",spaceId:"unified",caseId:c.id,ownerId:expected.ownerId!,instanceEpoch:"epoch",nativeSessionId:"ses_fixture"},request=requests.observe(source,native);return{db,vault,cases,c,requests,source,request,expected,channel:{snapshot:()=>({requests:[native]})},advance(){now+=2000;},async close(){vault.dispose();db.close();}};}
test("UPGRADE.T08.926 mixed legacy Codex and OpenCode identities survive real key rotation while erased OpenCode sources stay suppressed",async()=>{
 const f=await fixture();try{
  const {CodexHumanRequests}=await import("../apps/gateway/src/adapters/codex-human-requests.js"),{PersonalKeyRotationJournal}=await import("../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js");
  const kept=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Mixed protocol migration fixture",expectations:[],hardConstraints:[]},"owner",f.expected),native=f.channel.snapshot().requests[0]!;
  const liveAcp=structuredClone(native);liveAcp.ref.requestId="que_other";const source={...f.source,caseId:kept.id},acp=f.requests.observe(source,liveAcp);
  const codex=new CodexHumanRequests((_wire,done)=>done());codex.receive({id:7,method:"item/commandExecution/requestApproval",params:{threadId:"legacy-thread",turnId:"legacy-turn",itemId:"legacy-item",command:"echo public",cwd:"/synthetic",startedAtMs:Date.now()}});
  const legacySource={registrationId:"legacy-codex",spaceId:"unified",caseId:kept.id,ownerId:f.expected.ownerId!,instanceEpoch:codex.instanceEpoch,threadId:"legacy-thread"},legacy=f.requests.observe(legacySource,codex.snapshot().requests[0]!);
  expect(legacy.native.ref).not.toHaveProperty("protocol");f.cases.delete("unified",f.c.id,1,"owner",f.expected);
  const boundary=()=>{const v=f.vault.status();return {nodeId:v.nodeId!,authorityEpoch:v.authorityEpoch,vaultGeneration:v.vaultGeneration,restrictionSequence:v.restrictionSequence};},journal=new PersonalKeyRotationJournal(f.db,f.vault),next="isolated-opencode-rotated-recovery";
  let p=await journal.prepare({expected:boundary(),currentPhrase:"isolated-opencode-human-recovery",newPhrase:next,confirmedNewPhrase:next});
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
