import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PersonalDataAccess } from "../apps/gateway/src/adapters/sqlite/personal-data-access.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalDispatch, dispatchEffectDigest, redactPersonalDispatchRecords, type DispatchInput, type DispatchGrantInput } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { quarantinePersonalWork } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";

const password = "dispatch test recovery password - not production";
const resources: Array<{ vault: PersonalVault; db: Database.Database; directory: string | null; path: string }> = [];
afterEach(() => { for (const r of resources.splice(0)) {
  r.vault.dispose();r.db.close();
  if(r.directory){for(const path of [r.path,`${r.path}-wal`,`${r.path}-shm`])if(existsSync(path))unlinkSync(path);rmdirSync(r.directory);}
} });
async function fixture(patch: Partial<DispatchGrantInput> = {}, onDisk = false) {
  const directory=onDisk?mkdtempSync(join(tmpdir(),"anyvia-dispatch-test-")):null;
  const path=directory?join(directory,"node.sqlite"):"::memory::";
  const db = new Database(directory?path:":memory:"); let now = 1_800_000_000_000;
  const vault = new PersonalVault(db,()=>now); const resource = {vault,db,directory,path}; resources.push(resource);
  await vault.initialize(password);
  const service = new PersonalDispatch(db,vault,()=>now);
  const record = vault.saveRecord({spaceId:"unified",kind:"fact",semanticKey:"private",text:"private context text",
    source:{namespace:"owner",eventId:"secret-source",revision:1,actor:"owner",derivedFrom:[]},purposes:["reply"],validUntil:null,caseId:null});
  const host = {hostId:"host-1",connectionId:"connection-1"};
  const boundary=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  const cases=new PersonalCases(db,vault),caseItem=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Dispatch disclosure fixture",expectations:[],hardConstraints:[]},"owner",boundary());
  const data=new PersonalDataAccess(db,vault,{resolve(id){if(!["anyvia.local.compiler","fixture-recipient"].includes(id))throw new Error("Unknown fixture principal");return {id,revision:1,locality:"local",providerId:"fixture",installationId:"fixture",hostKeyId:"fixture",...host,sessionId:"session-1",audience:"fixture"};}});
  service.attachDataAccess(data);
  const authorize=()=>{
    const revisions={[record.id]:record.revision};
    const common={spaceId:"unified",caseId:caseItem.id,processingPurpose:"reply",recordRevisions:revisions,fields:["text"] as ["text"],expiresAt:now+100_000,maxUses:20,maxBytes:100000};
    const processor=data.create({...common,clientId:randomUUID(),kind:"processor_read",principalId:"anyvia.local.compiler"},boundary());
    const recipient=data.create({...common,clientId:randomUUID(),kind:"recipient_disclosure",principalId:"fixture-recipient"},boundary());
    const context=data.compile({clientId:randomUUID(),spaceId:common.spaceId,caseId:common.caseId,processingPurpose:common.processingPurpose,recordRevisions:common.recordRevisions,fields:common.fields,expiresAt:common.expiresAt,processorGrantId:processor.id,disclosureGrantId:recipient.id,recipientId:"fixture-recipient",maxBytes:10000},boundary());
    const payload={version:1 as const,purpose:"reply",records:[{id:record.id,revision:record.revision,values:{text:record.text}}]};
    const state=vault.caseDispatchState("unified",caseItem.id)!;
    const grantInput:DispatchGrantInput={...host,sessionId:"session-1",nativeRequestId:null,spaceId:"unified",purpose:"reply",recordIds:[record.id],parameterDigest:context.digest,expiresAt:now+100_000,maxCalls:1,maxCostMicros:100,costUnit:"test-microunit",caseBinding:{caseId:caseItem.id,spaceId:"unified",controlGeneration:state.controlGeneration,hardConstraintsRevision:state.hardConstraintsRevision},dataBinding:{contextId:context.id},...patch};
    return {grant:service.createGrant(grantInput),grantInput,payload};
  };
  let authorization=authorize();
  const input = (id="dispatch-1"): DispatchInput => ({id,grantId:authorization.grant.id,grantRevision:authorization.grant.revision,...host,sessionId:"session-1",
    nativeRequestId:null,recordRevisions:{[record.id]:record.revision},expiresAt:now+90_000,maxCostMicros:100,payload:authorization.payload});
  return {db,vault,resource,service,record,payload:authorization.payload,host,grant:authorization.grant,input,grantInput:authorization.grantInput,data,renew:()=>{authorization=authorize();},clock:()=>now,advance:(ms=2000)=>{now+=ms;}};
}

describe("personal durable dispatch foundation",()=>{
  it("restoring cannot launder an old generic grant through a new intent after takeover",async()=>{
    const f=await fixture();
    const base={...f.grantInput};delete base.dataBinding;delete base.caseBinding;
    const payload={instruction:"synthetic local operation"};
    const input={...base,recordIds:[],parameterDigest:dispatchEffectDigest(payload)};
    const old=f.service.createGrant(input);
    quarantinePersonalWork(f.db);
    // Model the eventual takeover gate lifting, with all per-object quarantines retained.
    f.db.exec("UPDATE personal_vault SET restore_quarantined=0,authority_epoch=authority_epoch+1");
    const request={...f.input("after-takeover"),grantId:old.id,recordRevisions:{},payload};
    expect(()=>f.service.enqueue(request)).toThrow("永久隔离");
    const fresh=f.service.createGrant(input);
    expect(f.service.enqueue({...request,grantId:fresh.id}).state).toBe("pending");
    quarantinePersonalWork(f.db);
    expect(f.db.prepare("SELECT grant_id FROM personal_restored_grants WHERE grant_id=?").get(old.id)).toEqual({grant_id:old.id});
  });
  it("SayDo combined delivery checks every original grant and writes once",async()=>{
    const f=await fixture();
    const consume=(id:string)=>{f.service.enqueue(f.input(id));const permit=f.service.admit(id,f.host).permit!;const consumed=f.service.consumePermit(id,f.host,permit.token);return {id,host:f.host,binding:consumed.binding};};
    const first=consume("source-data");f.renew();const second=consume("model-call");let writes=0;
    const budget=f.service.inspectBudget(first.binding.grantId);
    f.service.withConsumedDeliveries([first,second],()=>{writes++;});expect(writes).toBe(1);
    expect(f.service.inspectBudget(first.binding.grantId)).toEqual(budget);
    expect(()=>f.service.withConsumedDeliveries([first,first],()=>{writes++;})).toThrow("distinct");
    expect(()=>f.service.withConsumedDeliveries([first,{...second,binding:{...second.binding,sessionId:"other"}}],()=>{writes++;})).toThrow("changed");
    expect(()=>f.service.withConsumedDeliveries([first,{...second,host:{...f.host,connectionId:"foreign-node"}}],()=>{writes++;})).toThrow();
    f.service.revokeGrant(second.binding.grantId,1);
    expect(()=>f.service.withConsumedDeliveries([first,second],()=>{writes++;})).toThrow();expect(writes).toBe(1);
  });
  it("SayDo combined delivery rejects expired originals and foreign vault dispatches",async()=>{
    const a=await fixture(),b=await fixture();
    const consume=(f:typeof a,id:string)=>{f.service.enqueue(f.input(id));const permit=f.service.admit(id,f.host).permit!;return {id,host:f.host,binding:f.service.consumePermit(id,f.host,permit.token).binding};};
    const first=consume(a,"a-source"),second=consume(b,"foreign-source");let writes=0;
    expect(()=>a.service.withConsumedDeliveries([first,second],()=>{writes++;})).toThrow();
    a.advance(30001);expect(()=>a.service.withConsumedDeliveries([first],()=>{writes++;})).toThrow("expired");expect(writes).toBe(0);
  });

  it("UPGRADE.T05.214 future readonly observation cannot widen action authority after rollback", async () => {
    const f = await fixture(); f.service.enqueue(f.input());
    const before = f.service.inspectBudget(f.grant.id);
    f.advance(20000); f.vault.contextPreview("unified", "reply", null); f.advance(-19000);
    expect(() => f.service.admit("dispatch-1", f.host)).toThrow("时钟回拨");
    expect(() => f.service.createGrant(f.grantInput)).toThrow("时钟回拨");
    expect(f.service.inspectBudget(f.grant.id)).toEqual(before);
    expect(f.service.inspect("dispatch-1").state).toBe("pending");
    expect(f.db.prepare("SELECT high_water FROM personal_dispatch_clock").get()).toEqual({ high_water: f.clock() + 19000 });
  });
  it("UPGRADE.T05.215 rollback still permits local cancellation and revocation without releasing unknown effects", async () => {
    const f = await fixture({ maxCalls: 2, maxCostMicros: 200 });
    f.service.enqueue(f.input("admitted")); const permit = f.service.admit("admitted", f.host).permit!;
    f.service.enqueue(f.input("pending"));
    const budget = f.service.inspectBudget(f.grant.id), epoch = f.vault.status().authorityEpoch;
    f.advance(20000); f.vault.contextPreview("unified", "reply", null); f.advance(-19000);
    expect(f.service.cancel("pending", 1).state).toBe("cancelled");
    expect(f.service.cancel("admitted", 2).state).toBe("unknown");
    expect(f.service.revokeGrant(f.grant.id, 1).active).toBe(false);
    expect(f.vault.status().authorityEpoch).toBeGreaterThan(epoch);
    expect(f.service.inspectBudget(f.grant.id)).toEqual(budget);
    expect(() => f.service.consumePermit("admitted", f.host, permit.token)).toThrow("时钟回拨");
    expect(() => f.service.enqueue(f.input("new"))).toThrow("时钟回拨");
    expect(f.db.prepare("SELECT MAX(created_at) AS time FROM personal_audit").get()).toEqual({ time: f.clock() + 19000 });
  });
  it("UPGRADE.T05.201 persists intent, audit and encrypted body atomically and makes identity retries safe",async()=>{
    const f=await fixture(); const request=f.input(); const first=f.service.enqueue(request);
    expect(f.service.enqueue({...request,payload:{records:f.payload.records,purpose:f.payload.purpose,version:f.payload.version}})).toEqual(first);
    expect(()=>f.service.enqueue({...request,payload:{instruction:"changed"}})).toThrow("内容不同");
    const raw=JSON.stringify(f.db.prepare("SELECT * FROM personal_objects").all());
    expect(raw).not.toContain("private context text"); expect(raw).not.toContain("bound-recipient");
    expect(f.db.prepare("SELECT COUNT(*) AS n FROM personal_dispatches").get()).toEqual({n:1});
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(0);
    f.advance(100_000);expect(f.service.enqueue(request)).toEqual(first);
    expect(f.service.admit(request.id,f.host).view.state).toBe("cancelled");
  });
  it("UPGRADE.T05.202 competing workers can admit only the last available call once",async()=>{
    const f=await fixture(); f.service.enqueue(f.input("one")); f.service.enqueue(f.input("two"));
    const worker2=new PersonalDispatch(f.db,f.vault,f.clock);worker2.attachDataAccess(f.data);
    const results=await Promise.allSettled([Promise.resolve().then(()=>f.service.admit("one",f.host)),Promise.resolve().then(()=>worker2.admit("two",f.host))]);
    expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    expect(f.service.inspectBudget(f.grant.id)).toEqual({callsReserved:1,callsSettled:0,costReservedMicros:100,costSettledMicros:0});
    expect(f.service.admit("one",f.host).permit).toBeNull();
  });
  it("UPGRADE.T05.203 reservation, intent state and audit roll back together on a write failure",async()=>{
    const f=await fixture(); f.service.enqueue(f.input());
    f.db.exec("CREATE TRIGGER fail_admission BEFORE INSERT ON personal_audit WHEN NEW.operation='dispatch.admitted' BEGIN SELECT RAISE(ABORT,'fault admission'); END;");
    expect(()=>f.service.admit("dispatch-1",f.host)).toThrow("fault admission");
    expect(f.service.inspect("dispatch-1").state).toBe("pending");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(0);
    f.db.exec("DROP TRIGGER fail_admission"); expect(f.service.admit("dispatch-1",f.host).permit).not.toBeNull();
  });
  it("UPGRADE.T03.201 revocation before admission prevents native payload release",async()=>{
    const f=await fixture(); f.service.enqueue(f.input()); f.service.revokeGrant(f.grant.id,1);
    expect(f.service.admit("dispatch-1",f.host)).toMatchObject({view:{state:"cancelled"},permit:null});
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(0);
  });
  it("UPGRADE.T03.202 revocation after admission retains unknown budget and requires native reconciliation",async()=>{
    const f=await fixture(); f.service.enqueue(f.input()); const permit=f.service.admit("dispatch-1",f.host).permit!;
    f.service.revokeGrant(f.grant.id,1);
    expect(()=>f.service.consumePermit("dispatch-1",f.host,permit.token)).toThrow("许可已失效");
    expect(f.service.inspect("dispatch-1").state).toBe("unknown");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(1);
    expect(f.service.reconcile("dispatch-1",f.host,{reference:"native-proof-1",outcome:"not_executed",actualCostMicros:0}).state).toBe("failed");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(0);
  });
  it("UPGRADE.T03.203 lock invalidates pending work and never resets admitted work to pending",async()=>{
    const f=await fixture(); f.service.enqueue(f.input()); f.vault.lock();
    expect(()=>f.service.admit("dispatch-1",f.host)).toThrow("解锁"); f.advance(); await f.vault.unlock(password);
    expect(f.service.inspect("dispatch-1").state).toBe("cancelled");
    expect(()=>f.service.enqueue(f.input("stale"))).toThrow();f.renew();
    const next=f.input("next"); f.service.enqueue(next); const permit=f.service.admit("next",f.host).permit!;
    f.vault.lock();f.advance();await f.vault.unlock(password);
    expect(()=>f.service.consumePermit("next",f.host,permit.token)).toThrow("许可已失效");
    expect(f.service.inspect("next").state).toBe("unknown");
  });
  it("UPGRADE.T02.201 deleting referenced memory before admission cancels its queued disclosure",async()=>{
    const f=await fixture(); f.service.enqueue(f.input());f.vault.deleteRecord("unified",f.record.id,1);
    expect(f.service.admit("dispatch-1",f.host).permit).toBeNull();
    expect(f.service.inspect("dispatch-1").state).toBe("cancelled");
  });
  it("UPGRADE.T05.204 only the bound host can consume a permit and it cannot be consumed twice",async()=>{
    const f=await fixture(); f.service.enqueue(f.input());const permit=f.service.admit("dispatch-1",f.host).permit!;
    expect(()=>f.service.consumePermit("dispatch-1",{...f.host,hostId:"other-host"},permit.token)).toThrow("宿主身份");
    expect(()=>f.service.consumePermit("dispatch-1",f.host,"bad-token")).toThrow("许可无效");
    expect(f.service.consumePermit("dispatch-1",f.host,permit.token).payload).toEqual(f.payload);
    expect(()=>f.service.consumePermit("dispatch-1",f.host,permit.token)).toThrow("已消费");
  });
  it("UPGRADE.T05.205 response loss and timeout hold reservations and never recreate a permit",async()=>{
    const f=await fixture(); f.service.enqueue(f.input());const permit=f.service.admit("dispatch-1",f.host).permit!;
    f.service.consumePermit("dispatch-1",f.host,permit.token); f.service.markUnknown("dispatch-1",f.host);f.advance(40_000);
    expect(f.service.admit("dispatch-1",f.host).permit).toBeNull();
    expect(f.service.inspectBudget(f.grant.id).costReservedMicros).toBe(100);
    const receipt={reference:"native-completion",outcome:"completed" as const,actualCostMicros:70};
    const complete=f.service.reconcile("dispatch-1",f.host,receipt);
    expect(f.service.reconcile("dispatch-1",f.host,receipt)).toEqual(complete);
    expect(f.service.inspectBudget(f.grant.id)).toEqual({callsReserved:0,callsSettled:1,costReservedMicros:0,costSettledMicros:70});
    expect(()=>f.service.reconcile("dispatch-1",f.host,{...receipt,actualCostMicros:10})).toThrow("回执冲突");
  });
  it("UPGRADE.T11.201 restart quarantines admitted work without releasing its budget",async()=>{
    const f=await fixture();f.service.enqueue(f.input());const permit=f.service.admit("dispatch-1",f.host).permit!;
    f.vault.dispose();f.advance();const restarted=new PersonalVault(f.db,f.clock);f.resource.vault=restarted;await restarted.unlock(password);
    const service=new PersonalDispatch(f.db,restarted,f.clock);
    expect(service.inspect("dispatch-1").state).toBe("unknown");
    expect(service.admit("dispatch-1",f.host).permit).toBeNull();
    expect(()=>service.consumePermit("dispatch-1",f.host,permit.token)).toThrow("许可无效");
    expect(service.inspectBudget(f.grant.id).callsReserved).toBe(1);
  });
  it("UPGRADE.T11.202 a restored vault may be read but cannot grant or admit old authority",async()=>{
    const f=await fixture();f.service.enqueue(f.input());quarantinePersonalWork(f.db);
    expect(f.vault.records("unified")).toHaveLength(1);
    expect(()=>f.service.createGrant(f.grantInput)).toThrow("隔离");
    expect(()=>f.service.admit("dispatch-1",f.host)).toThrow("隔离");
  });
  it("UPGRADE.T05.206 expiry never frees an admitted reservation",async()=>{
    const f=await fixture();f.service.enqueue(f.input());const permit=f.service.admit("dispatch-1",f.host).permit!;
    f.advance(31_000); expect(()=>f.service.consumePermit("dispatch-1",f.host,permit.token)).toThrow("许可已失效");
    expect(f.service.inspect("dispatch-1").state).toBe("unknown");expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(1);
  });
  it("UPGRADE.T03.204 changed effect, record revision, scope and clock rollback fail closed",async()=>{
    const f=await fixture();
    expect(()=>f.service.enqueue({...f.input(),payload:{recipient:"other"}})).toThrow("效果");
    expect(()=>f.service.enqueue({...f.input(),nativeRequestId:"changed-request"})).toThrow("效果");
    expect(()=>f.service.enqueue({...f.input(),recordRevisions:{[f.record.id]:f.record.revision+1}})).toThrow("资料版本");
    expect(()=>f.service.enqueue({...f.input(),recordRevisions:{foreign:1}})).toThrow("资料版本");
    f.service.enqueue(f.input()); f.advance(-10);
    expect(()=>f.service.admit("dispatch-1",f.host)).toThrow("时钟回拨");
  });
  it("UPGRADE.T05.207 an observed actual overage is recorded truthfully and blocks further admission",async()=>{
    const f=await fixture({maxCalls:2});f.service.enqueue(f.input());const p=f.service.admit("dispatch-1",f.host).permit!;
    f.service.consumePermit("dispatch-1",f.host,p.token);
    f.service.reconcile("dispatch-1",f.host,{reference:"native-overage",outcome:"completed",actualCostMicros:120});
    expect(f.service.inspectBudget(f.grant.id).costSettledMicros).toBe(120);
    f.service.enqueue(f.input("second"));expect(()=>f.service.admit("second",f.host)).toThrow("额度不足");
  });
  it("UPGRADE.T02.202 source deletion erases queued and in-flight bodies while preserving reconciliation evidence",async()=>{
    const f=await fixture({maxCalls:3,maxCostMicros:300});
    for(const id of ["pending","admitted","unknown","completed"])f.service.enqueue(f.input(id));
    const a=f.service.admit("admitted",f.host).permit!;
    const u=f.service.admit("unknown",f.host).permit!;f.service.consumePermit("unknown",f.host,u.token);f.service.markUnknown("unknown",f.host);
    const c=f.service.admit("completed",f.host).permit!;f.service.consumePermit("completed",f.host,c.token);
    f.service.reconcile("completed",f.host,{reference:"completed-native",outcome:"completed",actualCostMicros:70});
    f.vault.withObservedTime(() => f.db.transaction(()=>{
      f.vault.deleteRecord("unified",f.record.id,1);
      redactPersonalDispatchRecords(f.db,f.vault,[f.record.id],f.clock());
    })());
    for(const id of ["pending","admitted","unknown","completed"]){
      const object=f.vault.readServiceObject("dispatch",`dispatch:${id}`);
      expect(JSON.stringify(object)).not.toContain("private context text");
      expect(JSON.stringify(object)).not.toContain("bound-recipient");
    }
    expect(f.service.inspect("pending").state).toBe("cancelled");expect(f.service.inspect("admitted").state).toBe("unknown");
    expect(f.service.inspect("unknown").state).toBe("unknown");expect(f.service.inspect("completed").state).toBe("acknowledged");
    expect(()=>f.service.consumePermit("admitted",f.host,a.token)).toThrow("许可无效");
    expect(f.service.inspectBudget(f.grant.id)).toEqual({callsReserved:2,callsSettled:1,costReservedMicros:200,costSettledMicros:70});
    expect(f.service.reconcile("unknown",f.host,{reference:"late-native-proof",outcome:"completed",actualCostMicros:80}).state).toBe("acknowledged");
    expect(f.service.inspectBudget(f.grant.id)).toEqual({callsReserved:1,callsSettled:2,costReservedMicros:100,costSettledMicros:150});
  });
  it("UPGRADE.T02.203 a redaction audit failure rolls back the source and all dispatch bodies",async()=>{
    const f=await fixture();f.service.enqueue(f.input());
    f.db.exec("CREATE TRIGGER fail_redaction BEFORE INSERT ON personal_audit WHEN NEW.operation='dispatch.payload_erased' BEGIN SELECT RAISE(ABORT,'fault redaction'); END;");
    expect(()=>f.vault.withObservedTime(() => f.db.transaction(()=>{
      f.vault.deleteRecord("unified",f.record.id,1);
      redactPersonalDispatchRecords(f.db,f.vault,[f.record.id],f.clock());
    })())).toThrow("fault redaction");
    expect(f.vault.records("unified")).toHaveLength(1);
    expect(JSON.stringify(f.vault.readServiceObject("dispatch","dispatch:dispatch-1"))).toContain("private context text");
    expect(f.service.inspect("dispatch-1").state).toBe("pending");
  });
  it("UPGRADE.T05.208 local cancellation is explicit about unknown admitted effects",async()=>{
    const f=await fixture(); f.service.enqueue(f.input());expect(f.service.pending()).toHaveLength(1);
    expect(()=>f.service.cancel("dispatch-1",2)).toThrow("版本已变化");
    expect(f.service.cancel("dispatch-1",1).state).toBe("cancelled");expect(f.service.pending()).toEqual([]);
    f.service.enqueue(f.input("second"));f.service.admit("second",f.host);
    expect(f.service.cancel("second",2).state).toBe("unknown");expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(1);
  });
  it("UPGRADE.T02.204 empty or partial record versions cannot bypass an authorized source scope",async()=>{
    const f=await fixture();
    expect(()=>f.service.enqueue({...f.input(),recordRevisions:{}})).toThrow("完整一致");
    const additional=f.vault.saveRecord({spaceId:"unified",kind:"fact",semanticKey:"second-source",text:"additional private record",
      source:{namespace:"owner",eventId:"additional-event",revision:1,actor:"owner",derivedFrom:[]},purposes:["reply"],validUntil:null,caseId:null});
    expect(()=>f.service.createGrant({...f.grantInput,recordIds:[f.record.id,additional.id]})).toThrow("不匹配");
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_dispatches").get()).toEqual({n:0});
  });
  it("UPGRADE.T02.205 deletion scrubs legacy encrypted intents with omitted record versions using the grant scope",async()=>{
    const f=await fixture();f.service.enqueue(f.input());const p=f.service.admit("dispatch-1",f.host).permit!;
    const old=f.vault.readServiceObject<{binding:{recordRevisions:Record<string,number>};input:{recordRevisions:Record<string,number>}}>("dispatch","dispatch:dispatch-1")!;
    old.value.binding.recordRevisions={};old.value.input.recordRevisions={};
    f.vault.writeServiceObject("dispatch","dispatch:dispatch-1",old.revision+1,old.value);
    f.vault.deleteRecord("unified",f.record.id,1);
    const erased=f.vault.readServiceObject<{payloadErased:boolean;input:{payload:unknown}}>("dispatch","dispatch:dispatch-1")!;
    expect(erased.value.payloadErased).toBe(true);expect(erased.value.input.payload).toBeNull();
    expect(JSON.stringify(erased)).not.toContain("private context text");
    expect(f.service.inspect("dispatch-1").state).toBe("unknown");
    expect(()=>f.service.consumePermit("dispatch-1",f.host,p.token)).toThrow("许可无效");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(1);
    expect(f.service.reconcile("dispatch-1",f.host,{reference:"legacy-not-sent-proof",outcome:"not_executed",actualCostMicros:0}).state).toBe("failed");
  });
  it("UPGRADE.T03.205 a failed expired grant attempt persists a time fence across closing and reopening SQLite",async()=>{
    const f=await fixture({},true),original=f.clock();f.advance(200_000);
    expect(()=>f.service.createGrant(f.grantInput)).toThrow("授权范围或额度无效");
    expect(f.db.prepare("SELECT high_water FROM personal_dispatch_clock").get()).toEqual({high_water:original+200_000});
    f.vault.dispose();f.db.close();f.advance(-199_000);
    const db=new Database(f.resource.path),vault=new PersonalVault(db,f.clock);f.resource.db=db;f.resource.vault=vault;
    await vault.unlock(password);const service=new PersonalDispatch(db,vault,f.clock);
    expect(()=>service.createGrant(f.grantInput)).toThrow("时钟回拨");
    expect(()=>service.enqueue(f.input())).toThrow("时钟回拨");
    expect(db.prepare("SELECT high_water FROM personal_dispatch_clock").get()).toEqual({high_water:original+200_000});
    f.advance(200_000);
    const freshGrant={...f.grantInput,recordIds:[],expiresAt:f.clock()+100_000};delete freshGrant.dataBinding;delete freshGrant.caseBinding;
    expect(service.createGrant(freshGrant).active).toBe(true);
  });
  it("UPGRADE.T03.206 failed admission time is durable and outer transactions cannot roll the time fence back",async()=>{
    const f=await fixture();f.service.enqueue(f.input());f.advance(5000);
    expect(()=>f.service.admit("dispatch-1",{...f.host,hostId:"wrong-host"})).toThrow("宿主身份");
    const restarted=new PersonalDispatch(f.db,f.vault,f.clock);restarted.attachDataAccess(f.data);f.advance(-1000);
    expect(()=>restarted.admit("dispatch-1",f.host)).toThrow("时钟回拨");
    f.advance(2000);
    expect(()=>f.db.transaction(()=>restarted.admit("dispatch-1",f.host))()).toThrow("外层事务");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(0);
    expect(restarted.admit("dispatch-1",f.host).permit).not.toBeNull();
  });
  it("UPGRADE.T05.209 rejects sparse/non-JSON payloads and hidden receipt fields",async()=>{
    expect(()=>dispatchEffectDigest(new Array(2))).toThrow("数组无效");
    expect(()=>dispatchEffectDigest({invalid:undefined})).toThrow("有效 JSON");
    const f=await fixture();f.service.enqueue(f.input());f.service.admit("dispatch-1",f.host);
    const receipt={reference:"native-result",outcome:"completed" as const,actualCostMicros:10,hiddenBody:"undeclared content"};
    expect(()=>f.service.reconcile("dispatch-1",f.host,receipt)).toThrow("核对证据无效");
    expect(f.service.inspectBudget(f.grant.id).callsReserved).toBe(1);
  });
});
