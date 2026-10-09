import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalDispatch } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { PersonalDataAccess } from "../apps/gateway/src/adapters/sqlite/personal-data-access.js";
import { quarantinePersonalWork } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";
import type { DataPrincipal, DataGrantInput, DataCompileInput } from "../apps/gateway/src/adapters/sqlite/data-access-types.js";
import type { PersonalWriteBoundary } from "@anyvia/contracts/types";

// Actual SQLite and AES objects. Identities represent explicit public isolated fixtures, not accounts.
async function fixture() {
  const db=new Database(":memory:");let now=1_900_000_000_000;
  const vault=new PersonalVault(db,()=>now);await vault.initialize("public-data-ledger-fixture");
  const boundary=():PersonalWriteBoundary=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  const cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Public bounded data delivery",expectations:[],hardConstraints:[]},"owner",boundary());
  const candidate=vault.saveRecord({spaceId:"unified",caseId:c.id,kind:"fact",semanticKey:"public-label",text:"PRIVATE calendar text must not leak through label-only grant",purposes:["delivery"],validUntil:null,source:{namespace:"data-fixture",eventId:randomUUID(),revision:1,actor:"owner",derivedFrom:[]}}),record=vault.confirmRecord("unified",candidate.id,1);
  const principal=(id:string,locality:"local"|"remote"):DataPrincipal=>({id,revision:1,locality,providerId:"synthetic-provider",installationId:"synthetic-installation",hostKeyId:"synthetic-key",hostId:"synthetic-host",connectionId:"synthetic-connection",sessionId:"synthetic-session",audience:"personal-data"});
  const identities=new Map([['anyvia.local.compiler',principal('anyvia.local.compiler','local')],['recipient',principal('recipient','remote')],['remote-processor',principal('remote-processor','remote')]]);
  const data=new PersonalDataAccess(db,vault,{resolve(id){const p=identities.get(id);if(!p)throw new Error("unregistered identity");return p;}}),dispatch=new PersonalDispatch(db,vault,()=>now);dispatch.attachDataAccess(data);
  const input=(kind:DataGrantInput['kind'],patch:Partial<DataGrantInput>={}):DataGrantInput=>({clientId:randomUUID(),kind,spaceId:"unified",caseId:c.id,principalId:kind==="processor_read"?"anyvia.local.compiler":"recipient",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:now+60000,maxUses:4,maxBytes:100000,...patch});
  const processor=data.create(input("processor_read"),boundary()),disclosure=data.create(input("recipient_disclosure"),boundary());
  const compile=(patch:Partial<DataCompileInput>={}):DataCompileInput=>({clientId:randomUUID(),spaceId:"unified",caseId:c.id,processorGrantId:processor.id,disclosureGrantId:disclosure.id,recipientId:"recipient",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:now+50000,maxBytes:10000,...patch});
  return {db,vault,cases,c,record,data,dispatch,identities,boundary,input,processor,disclosure,compile,advance:(ms:number)=>{now+=ms;},close:()=>{vault.dispose();db.close();}};
}

it("UPGRADE.T04.600 processor-read never substitutes for recipient-disclosure",async()=>{const f=await fixture();try{
  expect(()=>f.data.compile(f.compile({disclosureGrantId:f.processor.id}),f.boundary())).toThrow();
  expect(()=>f.data.compile(f.compile({processorGrantId:f.disclosure.id}),f.boundary())).toThrow();
  expect(f.db.prepare("SELECT count(*) AS n FROM personal_data_contexts").get()).toEqual({n:0});
}finally{f.close();}});
it("UPGRADE.T04.601 field/purpose/record-revision/recipient are independently enforced",async()=>{const f=await fixture();try{
  for(const patch of [{fields:["text"]},{processingPurpose:"ungranted"},{recordRevisions:{[f.record.id]:1}},{recipientId:"other"},{expiresAt:f.processor.expiresAt+1}] as Partial<DataCompileInput>[])
    expect(()=>f.data.compile(f.compile(patch),f.boundary())).toThrow();
  expect(f.db.prepare("SELECT uses_consumed FROM personal_data_budget WHERE grant_id=?").get(f.processor.id)).toEqual({uses_consumed:0});
}finally{f.close();}});
it("UPGRADE.T04.602 exact deterministic fields leave via only Dispatch once; unknown disclosure budget stays charged",async()=>{const f=await fixture();try{
  const context=f.data.compile(f.compile(),f.boundary());expect(context).not.toHaveProperty("payload");expect(context.disclosure).toBe("not_sent");
  const intent=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary()),host={hostId:"synthetic-host",connectionId:"synthetic-connection"},admitted=f.dispatch.admit(intent.id,host);
  const consumed=f.dispatch.consumePermit(intent.id,host,admitted.permit!.token);
  expect(JSON.stringify(consumed.payload)).not.toContain("PRIVATE");expect(consumed.payload).toMatchObject({records:[{values:{semanticKey:"public-label"}}]});
  expect(()=>f.dispatch.consumePermit(intent.id,host,admitted.permit!.token)).toThrow();f.dispatch.markUnknown(intent.id,host);
  expect(f.db.prepare("SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?").get(f.disclosure.id)).toEqual({uses_reserved:1});
}finally{f.close();}});
it("UPGRADE.T04.603 recipient identity rotation invalidates already compiled plaintext package",async()=>{const f=await fixture();try{
  const context=f.data.compile(f.compile(),f.boundary()),intent=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary());
  f.identities.set("recipient",{...f.identities.get("recipient")!,hostKeyId:"rotated-key",revision:2});
  expect(()=>f.dispatch.admit(intent.id,{hostId:"synthetic-host",connectionId:"synthetic-connection"})).toThrow();
  expect(f.db.prepare("SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?").get(f.disclosure.id)).toEqual({uses_reserved:0});
}finally{f.close();}});
it("UPGRADE.T04.604 two intents competing for one disclosure use admit exactly one",async()=>{const f=await fixture();try{
  const limited=f.data.create(f.input("recipient_disclosure",{maxUses:1}),f.boundary());
  const a=f.data.compile(f.compile({disclosureGrantId:limited.id}),f.boundary()),b=f.data.compile(f.compile({disclosureGrantId:limited.id}),f.boundary());
  const one=f.data.enqueue(f.dispatch,"unified",a.id,f.boundary()),two=f.data.enqueue(f.dispatch,"unified",b.id,f.boundary()),host={hostId:"synthetic-host",connectionId:"synthetic-connection"};
  expect(f.dispatch.admit(one.id,host).permit).not.toBeNull();expect(()=>f.dispatch.admit(two.id,host)).toThrow();
  expect(f.db.prepare("SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?").get(limited.id)).toEqual({uses_reserved:1});
}finally{f.close();}});
it("UPGRADE.T04.605 revocation before final consume prevent plaintext and retain unknown budget",async()=>{const f=await fixture();try{
  const context=f.data.compile(f.compile(),f.boundary()),intent=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary()),host={hostId:"synthetic-host",connectionId:"synthetic-connection"},admitted=f.dispatch.admit(intent.id,host);
  f.data.revoke("unified",f.disclosure.id,1,f.boundary());expect(()=>f.dispatch.consumePermit(intent.id,host,admitted.permit!.token)).toThrow();
  expect(f.dispatch.inspect(intent.id).state).toBe("unknown");expect(f.vault.readServiceObject<{input:{payload:unknown}}>("dispatch",`dispatch:${intent.id}`)?.value.input.payload).toBeNull();expect(f.db.prepare("SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?").get(f.disclosure.id)).toEqual({uses_reserved:1});
  expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`data-context:${context.id}`)).toEqual({envelope:""});
}finally{f.close();}});
it("UPGRADE.T04.606 deletion propagates context erasure and old source cannot restore grant",async()=>{const f=await fixture();try{
  const context=f.data.compile(f.compile(),f.boundary());f.vault.deleteRecord("unified",f.record.id,f.record.revision);
  expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`data-context:${context.id}`)).toEqual({envelope:""});
  expect(()=>f.data.grant("unified",f.processor.id)).toThrow("资料授权范围已随原资料删除");expect(f.db.prepare("SELECT state,erased FROM personal_data_grants WHERE id=?").get(f.processor.id)).toEqual({state:"revoked",erased:1});expect(f.vault.readCaseObject<{id:string;revision:number}>("unified",`data-erased:${f.processor.id}`)?.value).toMatchObject({id:f.processor.id,revision:1});expect(()=>f.data.enqueue(f.dispatch,"unified",context.id,f.boundary())).toThrow();
}finally{f.close();}});
it("UPGRADE.T04.607 restored grants/contexts stay historical and cannot act after unlock",async()=>{const f=await fixture();try{
  const context=f.data.compile(f.compile(),f.boundary());quarantinePersonalWork(f.db);
  expect(()=>f.data.enqueue(f.dispatch,"unified",context.id,f.boundary())).toThrow();
  expect(f.db.prepare("SELECT quarantined FROM personal_data_grants WHERE id=?").get(f.processor.id)).toEqual({quarantined:1});
}finally{f.close();}});
it("UPGRADE.T04.608 metadata budget reset cannot defeat AEAD budget ledger",async()=>{const f=await fixture();try{
  f.data.compile(f.compile(),f.boundary());f.db.prepare("UPDATE personal_data_budget SET uses_consumed=0,bytes_consumed=0 WHERE grant_id=?").run(f.processor.id);
  expect(()=>f.data.compile(f.compile(),f.boundary())).toThrow("投影");
}finally{f.close();}});
it("UPGRADE.T04.609 remote processor cannot receive calendar merely through local processing grant",async()=>{const f=await fixture();try{
  const remote=f.data.create(f.input("processor_read",{principalId:"remote-processor"}),f.boundary());
  expect(()=>f.data.compile(f.compile({processorGrantId:remote.id}),f.boundary())).toThrow("远程处理方");
  expect(f.db.prepare("SELECT uses_consumed FROM personal_data_budget WHERE grant_id=?").get(remote.id)).toEqual({uses_consumed:0});
}finally{f.close();}});
it("UPGRADE.T04.610 source text and grant parameters never enter plaintext metadata",async()=>{const f=await fixture();try{
  f.data.compile(f.compile(),f.boundary());for(const table of ["personal_data_grants","personal_data_grant_records","personal_data_contexts","personal_data_context_records","personal_data_budget","personal_data_reservations"])
    expect(JSON.stringify(f.db.prepare(`SELECT * FROM ${table}`).all())).not.toContain("PRIVATE");
}finally{f.close();}});

it("UPGRADE.T04.611 compiled context and enqueue retries do not create or charge duplicate grants",async()=>{const f=await fixture();try{
 const input=f.compile(),context=f.data.compile(input,f.boundary());expect(f.data.compile(input,f.boundary())).toEqual(context);
 const first=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary());expect(f.data.enqueue(f.dispatch,"unified",context.id,f.boundary())).toEqual(first);
 expect(f.db.prepare("SELECT count(*) AS n FROM personal_objects WHERE kind='dispatch_grant'").get()).toEqual({n:1});
 expect(f.db.prepare("SELECT uses_consumed FROM personal_data_budget WHERE grant_id=?").get(f.processor.id)).toEqual({uses_consumed:1});
}finally{f.close();}});
it("UPGRADE.T04.612 missing or captured stale Owner boundary never creates data authority",async()=>{const f=await fixture();try{
 expect(()=>f.data.create(f.input("processor_read"),undefined as unknown as PersonalWriteBoundary)).toThrow();const old=f.boundary();f.vault.lock();f.advance(1100);await f.vault.unlock("public-data-ledger-fixture");
 expect(()=>f.data.create(f.input("processor_read"),old)).toThrow();expect(f.db.prepare("SELECT count(*) AS n FROM personal_data_grants").get()).toEqual({n:2});
}finally{f.close();}});
it("UPGRADE.T04.613 rollback clock cannot mint a fresh grant after read observation",async()=>{const f=await fixture();try{
 f.advance(2000);f.vault.records("unified");f.advance(-1000);expect(()=>f.data.create(f.input("processor_read"),f.boundary())).toThrow("时钟");
 expect(f.db.prepare("SELECT count(*) AS n FROM personal_data_grants").get()).toEqual({n:2});
}finally{f.close();}});
it("UPGRADE.T04.614 local processing audit failure atomically rolls back context and aggregate budget",async()=>{const f=await fixture();try{
 f.db.exec("CREATE TRIGGER review_data_abort BEFORE INSERT ON personal_audit WHEN NEW.operation='data.local_processed' BEGIN SELECT RAISE(ABORT,'review-audit-failure'); END");
 expect(()=>f.data.compile(f.compile(),f.boundary())).toThrow("review-audit-failure");expect(f.db.prepare("SELECT count(*) AS n FROM personal_data_contexts").get()).toEqual({n:0});
 expect(f.db.prepare("SELECT uses_consumed FROM personal_data_budget WHERE grant_id=?").get(f.processor.id)).toEqual({uses_consumed:0});
}finally{f.close();}});
it("UPGRADE.T04.615 record deletion finds ciphertext even when projection and references were lost",async()=>{const f=await fixture();try{
 const context=f.data.compile(f.compile(),f.boundary());f.db.prepare("DELETE FROM personal_data_context_records WHERE context_id=?").run(context.id);f.db.prepare("DELETE FROM personal_data_contexts WHERE id=?").run(context.id);
 f.vault.deleteRecord("unified",f.record.id,f.record.revision);expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`data-context:${context.id}`)).toEqual({envelope:""});
}finally{f.close();}});
it("UPGRADE.T04.616 lock between admission and host consume releases no data or reservation",async()=>{const f=await fixture();try{
 const context=f.data.compile(f.compile(),f.boundary()),intent=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary()),host={hostId:"synthetic-host",connectionId:"synthetic-connection"},a=f.dispatch.admit(intent.id,host);f.vault.lock();
 expect(()=>f.dispatch.consumePermit(intent.id,host,a.permit!.token)).toThrow();expect(f.db.prepare("SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?").get(f.disclosure.id)).toEqual({uses_reserved:1});
}finally{f.close();}});

it.each(["queued","unknown","consumed"] as const)("UPGRADE.T04.630 repeated compilation reports actual %s handoff state, never a false not-sent receipt",async phase=>{const f=await fixture();try{
 const input=f.compile(),context=f.data.compile(input,f.boundary()),intent=f.data.enqueue(f.dispatch,"unified",context.id,f.boundary()),host={hostId:"synthetic-host",connectionId:"synthetic-connection"};
 if(phase!=="queued"){const admitted=f.dispatch.admit(intent.id,host);if(phase==="consumed")f.dispatch.consumePermit(intent.id,host,admitted.permit!.token);else f.dispatch.markUnknown(intent.id,host);}
 expect(f.data.compile(input,f.boundary()).disclosure).toBe(phase==="consumed"?"unknown":phase);
}finally{f.close();}});

it("UPGRADE.T04.631 failed disclosure audit rolls back queue, grant and receipt relationship together",async()=>{const f=await fixture();try{
 const input=f.compile(),context=f.data.compile(input,f.boundary());
 f.db.exec("CREATE TRIGGER review_enqueue_abort BEFORE INSERT ON personal_audit WHEN NEW.operation='data.disclosure_queued' BEGIN SELECT RAISE(ABORT,'review-enqueue-audit'); END");
 expect(()=>f.data.enqueue(f.dispatch,"unified",context.id,f.boundary())).toThrow("review-enqueue-audit");
 for(const table of ["personal_data_context_dispatches","personal_dispatches"])expect(f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({n:0});
 expect(f.db.prepare("SELECT count(*) AS n FROM personal_objects WHERE kind='dispatch_grant'").get()).toEqual({n:0});
 expect(f.data.compile(input,f.boundary()).disclosure).toBe("not_sent");
 f.db.exec("DROP TRIGGER review_enqueue_abort");f.data.enqueue(f.dispatch,"unified",context.id,f.boundary());
 expect(f.data.compile(input,f.boundary()).disclosure).toBe("queued");
}finally{f.close();}});
