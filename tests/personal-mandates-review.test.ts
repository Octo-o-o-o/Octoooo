import Database from "better-sqlite3";
import { createHash,randomUUID } from "node:crypto";
import { expect,it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalMandates } from "../apps/gateway/src/adapters/sqlite/personal-mandates.js";
import { PersonalDispatch,dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import type { CompiledMandateAction,MandateProposal } from "../apps/gateway/src/adapters/sqlite/mandate-types.js";
// Synthetic authenticated compiler facts exercise SQLite policy only. They are not native-provider evidence.
async function fixture(database?:Database.Database,mandateId:string=randomUUID()){
 const db=database??new Database(":memory:");let now=1900000000000;const vault=new PersonalVault(db,()=>now);await vault.initialize("mandate-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"bounded request",expectations:[],hardConstraints:[]},"owner",expected),payload={slot_id:"slot-1"};
 const facts=new Map<string,CompiledMandateAction>();for(const id of ["one","two"])facts.set(id,{ref:id,caseId:c.id,spaceId:c.spaceId,hostRevision:1,hostId:"host",connectionId:"connection",sessionId:"session",nativeRequestId:null,nativeSourceRef:"synthetic-source",kind:"ask_followup",purpose:"reply",parameterDigest:dispatchEffectDigest(payload),recordIds:[],processorReadGrantIds:[],recipientDisclosureGrantIds:[],effectSchemaDigest:"a".repeat(64),expiresAt:now+100000,communicationHostKey:"owner",compilerVersion:"synthetic-fixed-schema-v1",triggerRef:"event-"+id,causalRootRef:"root",workUnits:1});
 const mandates=new PersonalMandates(db,vault,{verify(ref){const value=facts.get(ref);if(!value)throw new Error("no authenticated fact");return structuredClone(value);}}),dispatch=new PersonalDispatch(db,vault,()=>now,mandates);
 const input:MandateProposal={clientId:mandateId,caseId:c.id,spaceId:c.spaceId,caseRevision:1,rawStatement:"ask only bounded questions",interpretation:null,trigger:"new authenticated source facts only",actions:["one","two"].map(id=>({id,kind:"ask_followup" as const,purpose:"reply",compiledActionRef:id,maxCostMicros:5,workUnits:1})),processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:1,maxCostMicros:5,maxWorkUnits:1,deadline:now+90000,cooldownMs:0};
 // Explicit synthetic operation authority for these existing budget/deletion contract tests only.
 for(const fact of facts.values())fact.effectPresentation={operation:"synthetic bounded follow-up",target:"public fixture",recipient:"synthetic host",parameters:{slot_id:"slot-1"}};
 const auth={requirePrincipal:()=>({ownerId:"owner",sessionId:"synthetic-session",installationId:"synthetic-installation",sessionRevision:1}),verifyOperation:(proof:string,target:unknown)=>{if(!db.inTransaction||proof!==createHash("sha256").update(JSON.stringify(target)).digest("hex"))throw new Error("Synthetic operation proof mismatch");}};mandates.attachActivationAuthentication(auth);
 const activateReviewed=(id:string)=>{const preview=mandates.previewActivation(c.spaceId,id,1,expected);return mandates.activate(c.spaceId,id,1,"owner",expected,{challengeId:preview.target.id,presentationDigest:preview.target.presentationDigest,proofRef:createHash("sha256").update(JSON.stringify(preview.target)).digest("hex")});};
 const draft=mandates.propose(input,"owner",expected),active=activateReviewed(draft.id),host={hostId:"host",connectionId:"connection"};
 const grant=(actionId:string)=>dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:now+80000,maxCalls:10,maxCostMicros:100,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1},mandateBinding:{mandateId:active.id,mandateRevision:active.revision,actionId}});
 const enqueue=(id:string,g:ReturnType<typeof grant>)=>dispatch.enqueue({id,grantId:g.id,grantRevision:g.revision,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:now+70000,maxCostMicros:5,payload});
 return {auth,activateReviewed,db,vault,cases,c,expected,facts,mandates,dispatch,input,active,host,grant,enqueue,advance:(n:number)=>{now+=n;},close:()=>{vault.dispose();db.close();}};
}

// Draft integration tests: use production migration only; no test-created business schema.
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("UPGRADE.T03.481 Owner activation freezes effect schema before any Grant exists",async()=>{
 const f=await fixture();try{f.facts.get("one")!.effectSchemaDigest="b".repeat(64);expect(()=>f.grant("one")).toThrow("编译效果");expect(f.db.prepare("SELECT * FROM personal_objects WHERE kind='dispatch_grant'").all()).toEqual([]);}finally{f.close();}
});
it("UPGRADE.T03.482 same-ref compiler, source, trigger and causal changes require fresh Owner activation",async()=>{
 for(const key of ["compilerVersion","nativeSourceRef","triggerRef","causalRootRef"] as const){const f=await fixture();try{f.facts.get("one")![key]="changed-authenticated-fact";expect(()=>f.grant("one")).toThrow("编译效果");}finally{f.close();}}
});
it("UPGRADE.T03.483 frozen effects are checked at admission and final permit consumption",async()=>{
 for(const phase of ["admit","consume"]){const f=await fixture();try{const g=f.grant("one");f.enqueue("review-effect",g);const permit=phase==="consume"?f.dispatch.admit("review-effect",f.host).permit!:null;f.facts.get("one")!.effectSchemaDigest="c".repeat(64);expect(()=>phase==="admit"?f.dispatch.admit("review-effect",f.host):f.dispatch.consumePermit("review-effect",f.host,permit!.token)).toThrow();if(phase==="consume")expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(1);}finally{f.close();}}
});
it("UPGRADE.T03.484 nonempty private-read and recipient authority IDs cannot replace an unwired grant ledger",async()=>{
 const f=await fixture();try{for(const fact of f.facts.values()){fact.processorReadGrantIds=["processor-private"];fact.recipientDisclosureGrantIds=["disclose-slot-only"];}const p=f.mandates.propose({...f.input,clientId:randomUUID(),processorReadGrantIds:["processor-private"],recipientDisclosureGrantIds:["disclose-slot-only"]},"owner",f.expected);expect(()=>f.mandates.previewActivation(f.c.spaceId,p.id,1,f.expected)).toThrow("资料授权账本未接通");expect(f.mandates.get(f.c.spaceId,p.id).state).toBe("draft");expect(f.db.prepare("SELECT * FROM personal_mandate_activations WHERE id=?").all(p.id)).toEqual([]);}finally{f.close();}
});
it("UPGRADE.T03.485 another SQLite connection changing historical ciphertext invalidates pagination",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"mandate-review-")),path=join(directory,"private.sqlite"),f=await fixture(new Database(path)),writer=new Database(path),writerVault=new PersonalVault(writer,()=>1900000000000);
 try{await writerVault.unlock("mandate-synthetic-recovery");const page=f.mandates.history(f.c.spaceId,f.active.id,1);expect(page.nextCursor).not.toBeNull();writer.prepare("UPDATE personal_objects SET envelope='' WHERE id=?").run(`case-revision:mandate:${f.active.id}:1`);expect(()=>f.mandates.history(f.c.spaceId,f.active.id,1,page.nextCursor!)).toThrow();}finally{writerVault.dispose();writer.close();f.close();rmSync(directory,{recursive:true,force:true});}
});
it("UPGRADE.T03.486 anomalous erased flags block fresh reads and authority while full Case deletion still erases",async()=>{
 const f=await fixture();try{f.db.prepare("UPDATE personal_mandates SET erased=1 WHERE id=?").run(f.active.id);expect(()=>f.mandates.list(f.c.spaceId,f.c.id)).toThrow("隐藏委托");expect(()=>f.grant("one")).toThrow();f.cases.delete(f.c.spaceId,f.c.id,1,"owner",f.expected);expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`case-revision:mandate-activation:${f.active.id}:2`)).toEqual({envelope:""});}finally{f.close();}
});
it("UPGRADE.T03.487 orphan deletion distinguishes colon and underscore Mandate IDs across Cases",async()=>{
 const f=await fixture(undefined,"a_b");try{
  const c=f.cases.create({clientId:randomUUID(),spaceId:f.c.spaceId,rawStatement:"keep other Case",expectations:[],hardConstraints:[]},"owner",f.expected);
  const other=f.mandates.propose({...f.input,clientId:"a_b:child",caseId:c.id},"owner",f.expected);
  f.db.prepare("DELETE FROM personal_mandate_versions WHERE id=? AND revision=1").run(f.active.id);
  f.db.prepare("DELETE FROM personal_mandate_activations WHERE id=?").run(f.active.id);
  f.cases.delete(f.c.spaceId,f.c.id,1,"owner",f.expected);
  for(const objectId of [`mandate:${f.active.id}`,`case-revision:mandate:${f.active.id}:1`,`case-revision:mandate:${f.active.id}:2`,`case-revision:mandate-activation:${f.active.id}:2`])expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(objectId)).toEqual({envelope:""});
  expect(f.mandates.get(c.spaceId,other.id).id).toBe("a_b:child");expect(f.mandates.version(c.spaceId,other.id,1).historical).toBe(true);
 }finally{f.close();}
});
it("UPGRADE.T03.488 missing activation reference never authorizes even while its encrypted snapshot remains",async()=>{
 const f=await fixture();try{f.db.prepare("DELETE FROM personal_mandate_activations WHERE id=?").run(f.active.id);expect(()=>f.grant("one")).toThrow("冻结引用");}finally{f.close();}
});
it("UPGRADE.T03.489 failed activation audit rolls encrypted descriptors, references and active state back",async()=>{
 const f=await fixture();try{const p=f.mandates.propose({...f.input,clientId:randomUUID()},"owner",f.expected);f.db.exec("CREATE TRIGGER review_fail_activation BEFORE INSERT ON personal_audit WHEN NEW.operation='mandate.activated' BEGIN SELECT RAISE(ABORT,'activation rollback'); END");expect(()=>f.activateReviewed(p.id)).toThrow("activation rollback");expect(f.mandates.get(f.c.spaceId,p.id)).toMatchObject({state:"draft",revision:1});expect(f.db.prepare("SELECT * FROM personal_mandate_activations WHERE id=?").all(p.id)).toEqual([]);expect(f.db.prepare("SELECT * FROM personal_objects WHERE id=?").all(`case-revision:mandate-activation:${p.id}:2`)).toEqual([]);}finally{f.close();}
});
