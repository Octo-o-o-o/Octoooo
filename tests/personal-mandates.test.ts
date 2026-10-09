// Review correction: budget fixtures contain no private records or pretend privacy Grant IDs; T03.484 tests those IDs fail closed.
import Database from "better-sqlite3";
import { createHash,randomUUID } from "node:crypto";
import { expect,it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalMandates } from "../apps/gateway/src/adapters/sqlite/personal-mandates.js";
import { PersonalDispatch,dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import type { CompiledMandateAction,MandateProposal } from "../apps/gateway/src/adapters/sqlite/mandate-types.js";
// Synthetic authenticated compiler facts exercise SQLite policy only. They are not native-provider evidence.
async function fixture(database?:Database.Database){
 const db=database??new Database(":memory:");let now=1900000000000;const vault=new PersonalVault(db,()=>now);await vault.initialize("mandate-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"bounded request",expectations:[],hardConstraints:[]},"owner",expected),payload={slot_id:"slot-1"};
 const facts=new Map<string,CompiledMandateAction>();for(const id of ["one","two"])facts.set(id,{ref:id,caseId:c.id,spaceId:c.spaceId,hostRevision:1,hostId:"host",connectionId:"connection",sessionId:"session",nativeRequestId:null,nativeSourceRef:"synthetic-source",kind:"ask_followup",purpose:"reply",parameterDigest:dispatchEffectDigest(payload),recordIds:[],processorReadGrantIds:[],recipientDisclosureGrantIds:[],effectSchemaDigest:"a".repeat(64),expiresAt:now+100000,communicationHostKey:"owner",compilerVersion:"synthetic-fixed-schema-v1",triggerRef:"event-"+id,causalRootRef:"root",workUnits:1});
 const mandates=new PersonalMandates(db,vault,{verify(ref){const value=facts.get(ref);if(!value)throw new Error("no authenticated fact");return structuredClone(value);}}),dispatch=new PersonalDispatch(db,vault,()=>now,mandates);
 const input:MandateProposal={clientId:randomUUID(),caseId:c.id,spaceId:c.spaceId,caseRevision:1,rawStatement:"ask only bounded questions",interpretation:null,trigger:"new authenticated source facts only",actions:["one","two"].map(id=>({id,kind:"ask_followup" as const,purpose:"reply",compiledActionRef:id,maxCostMicros:5,workUnits:1})),processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:1,maxCostMicros:5,maxWorkUnits:1,deadline:now+90000,cooldownMs:0};
 // Explicit synthetic operation authority for these existing budget/deletion contract tests only.
 for(const fact of facts.values())fact.effectPresentation={operation:"synthetic bounded follow-up",target:"public fixture",recipient:"synthetic host",parameters:{slot_id:"slot-1"}};
 const auth={requirePrincipal:()=>({ownerId:"owner",sessionId:"synthetic-session",installationId:"synthetic-installation",sessionRevision:1}),verifyOperation:(proof:string,target:unknown)=>{if(!db.inTransaction||proof!==createHash("sha256").update(JSON.stringify(target)).digest("hex"))throw new Error("Synthetic operation proof mismatch");}};mandates.attachActivationAuthentication(auth);
 const activateReviewed=(id:string)=>{const preview=mandates.previewActivation(c.spaceId,id,1,expected);return mandates.activate(c.spaceId,id,1,"owner",expected,{challengeId:preview.target.id,presentationDigest:preview.target.presentationDigest,proofRef:createHash("sha256").update(JSON.stringify(preview.target)).digest("hex")});};
 const draft=mandates.propose(input,"owner",expected),active=activateReviewed(draft.id),host={hostId:"host",connectionId:"connection"};
 const grant=(actionId:string)=>dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:now+80000,maxCalls:10,maxCostMicros:100,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1},mandateBinding:{mandateId:active.id,mandateRevision:active.revision,actionId}});
 const enqueue=(id:string,g:ReturnType<typeof grant>)=>dispatch.enqueue({id,grantId:g.id,grantRevision:g.revision,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:now+70000,maxCostMicros:5,payload});
 return {auth,activateReviewed,db,vault,cases,c,expected,facts,mandates,dispatch,input,active,host,grant,enqueue,advance:(n:number)=>{now+=n;},close:()=>{vault.dispose();db.close();}};
}
it("UPGRADE.T03.450 all grants compete for one atomic mandate budget and unknown never frees it",async()=>{
 const f=await fixture();try{const a=f.grant("one"),b=f.grant("two");f.enqueue("one",a);f.enqueue("two",b);
  const results=await Promise.allSettled([Promise.resolve().then(()=>f.dispatch.admit("one",f.host)),Promise.resolve().then(()=>f.dispatch.admit("two",f.host))]);expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id)).toMatchObject({actionsReserved:1,followupsReserved:1,costReservedMicros:5,workReserved:1});f.dispatch.markUnknown("one",f.host);expect(()=>f.dispatch.admit("two",f.host)).toThrow("共享委托预算");
  f.dispatch.reconcile("one",f.host,{reference:"synthetic-authenticated-not-executed",outcome:"not_executed",actualCostMicros:0});expect(f.dispatch.admit("two",f.host).permit).not.toBeNull();
 }finally{f.close();}
});
it("UPGRADE.T03.451 audit failure rolls shared and Grant reservations back; revoke stops consumed authority but retains unknown accounting",async()=>{
 const f=await fixture();try{const g=f.grant("one");f.enqueue("effect",g);f.db.exec("CREATE TRIGGER fail_shared BEFORE INSERT ON personal_audit WHEN NEW.operation='mandate.reserved' BEGIN SELECT RAISE(ABORT,'budget rollback'); END");expect(()=>f.dispatch.admit("effect",f.host)).toThrow("budget rollback");expect(f.dispatch.inspectBudget(g.id).callsReserved).toBe(0);expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(0);f.db.exec("DROP TRIGGER fail_shared");const permit=f.dispatch.admit("effect",f.host).permit!;
  f.mandates.revoke(f.c.spaceId,f.active.id,f.active.revision,"owner",f.expected);expect(f.dispatch.inspect("effect").state).toBe("unknown");expect(()=>f.dispatch.consumePermit("effect",f.host,permit.token)).toThrow();expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(1);
  f.dispatch.reconcile("effect",f.host,{reference:"actual-cost-fact",outcome:"completed",actualCostMicros:7});expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id)).toMatchObject({actionsReserved:0,actionsSettled:1,costSettledMicros:7});
 }finally{f.close();}
});
it("UPGRADE.T03.452 missing real compiler and changed native effect never gain representative authority",async()=>{
 const f=await fixture();try{
  const blocked=new PersonalMandates(f.db,f.vault),p=blocked.propose({...f.input,clientId:randomUUID()},"candidate",f.expected);expect(()=>blocked.activate(f.c.spaceId,p.id,1,"candidate",f.expected)).toThrow("本人");blocked.attachActivationAuthentication(f.auth);expect(()=>blocked.previewActivation(f.c.spaceId,p.id,1,f.expected)).toThrow("尚未接通");expect(blocked.get(f.c.spaceId,p.id).state).toBe("draft");
  const g=f.grant("one");f.enqueue("effect",g);const permit=f.dispatch.admit("effect",f.host).permit!;f.facts.get("one")!.parameterDigest="b".repeat(64);expect(()=>f.dispatch.consumePermit("effect",f.host,permit.token)).toThrow();expect(f.dispatch.inspect("effect").state).toBe("unknown");expect(f.mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(1);
 }finally{f.close();}
});
it("UPGRADE.T03.453 old generation and deleted Case never reopen effects; receipt still settles retained reservation",async()=>{
 const f=await fixture();try{const g=f.grant("one");f.enqueue("erase",g);f.dispatch.admit("erase",f.host);f.cases.delete(f.c.spaceId,f.c.id,1,"owner",f.expected);
  expect(()=>f.mandates.get(f.c.spaceId,f.active.id)).toThrow();expect(()=>f.mandates.activate(f.c.spaceId,f.active.id,f.active.revision,"owner",f.expected)).toThrow();expect(f.dispatch.inspect("erase").state).toBe("unknown");
  f.dispatch.reconcile("erase",f.host,{reference:"synthetic-receipt-after-delete",outcome:"not_executed",actualCostMicros:0});
  const budget=f.vault.readCaseObject<{actionsReserved:number}>(f.c.spaceId,`mandate-budget:${f.active.id}`);expect(budget?.value.actionsReserved).toBe(0);
  expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=? OR id LIKE ?").all(`mandate:${f.active.id}`,`case-revision:mandate:${f.active.id}:%`)).toEqual([{envelope:""},{envelope:""},{envelope:""}]);
 }finally{f.close();}
});
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../apps/gateway/src/store.js";
import { createBackup,prepareRestore,verifyBackup } from "../apps/gateway/src/backup.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import * as windowsFs from "../apps/gateway/src/windows-private-fs.js";
it("UPGRADE.T03.454 mandate generation cannot survive real process vault restart",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mandate-restart-")),path=join(dir,"node.sqlite");let db=new Database(path);const f=await fixture(db);let restored:PersonalVault|undefined;
 try{const g=f.grant("one");f.enqueue("restart",g);const permit=f.dispatch.admit("restart",f.host).permit!;f.vault.dispose();db.close();db=new Database(path);restored=new PersonalVault(db,()=>1900000000000);await restored.unlock("mandate-synthetic-recovery");const mandates=new PersonalMandates(db,restored),dispatch=new PersonalDispatch(db,restored,()=>1900000000000,mandates);
  expect(()=>dispatch.consumePermit("restart",f.host,permit.token)).toThrow();expect(mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(1);expect(()=>mandates.revoke(f.c.spaceId,f.active.id,f.active.revision,"owner",f.expected)).toThrow("代次");
 }finally{restored?.dispose();if(db.open)db.close();rmSync(dir,{recursive:true,force:true});}
});
it.skipIf(process.platform!=="win32")("UPGRADE.T03.455 real restored snapshot keeps shared unknown debt but no historical mandate action authority",async()=>{
 const root=windowsFs.mkdtempSync(join(tmpdir(),"mandate-backup-")),path=join(root,"node.sqlite"),store=new Store(path),f=await fixture(store.database);
 try{writePrivateFileExclusive(join(root,".env"),"\n");writePrivateFileExclusive(join(root,"events.jsonl"),"");const g=f.grant("one");f.enqueue("restored",g);f.dispatch.admit("restored",f.host);
  const backup=await createBackup({DOTENV_CONFIG_PATH:join(root,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(root,"events.jsonl"),OCTO_BACKUP_DIR:join(root,"backups")},process.cwd());expect(verifyBackup(backup.backup).status).toBe("verified");const target=join(root,"restored");expect(prepareRestore(backup.backup,target).status).toBe("prepared");
  const recovered=new Store(join(target,"octoooo.sqlite")),vault=new PersonalVault(recovered.database,()=>1900000000000);try{await vault.unlock("mandate-synthetic-recovery");const mandates=new PersonalMandates(recovered.database,vault),dispatch=new PersonalDispatch(recovered.database,vault,()=>1900000000000,mandates);expect(vault.status().restoreQuarantined).toBe(true);expect(mandates.inspectBudget(f.c.spaceId,f.active.id).actionsReserved).toBe(1);expect(()=>dispatch.admit("restored",f.host)).toThrow();expect(()=>mandates.activate(f.c.spaceId,f.active.id,f.active.revision,"owner",f.expected)).toThrow();}finally{vault.dispose();recovered.close();}
 }finally{f.vault.dispose();store.close();rmSync(root,{recursive:true,force:true});}
});
it("UPGRADE.T03.456 Case remains the only communication host authority and old unknown effects block handoff completion",async()=>{
 const f=await fixture();try{const cases=new PersonalCases(f.db,f.vault,{resolve(opaque){if(opaque!=="saydo-registration")throw new Error("not an authenticated registered source");return {kind:"source",registrationId:"saydo-registration",sourcePrincipal:"authenticated-saydo-source",registryRevision:1};}}),g=f.grant("one");f.enqueue("old-host",g);f.dispatch.admit("old-host",f.host);
  const paused=cases.prepareHostHandoff(f.c.spaceId,f.c.id,1,"Owner takes over communication","owner",f.expected);expect(paused.state).toBe("paused");expect(f.dispatch.inspect("old-host").state).toBe("unknown");
  expect(()=>cases.handoffHost(f.c.spaceId,f.c.id,paused.revision,"self-claimed-native-source","switch","owner",f.expected)).toThrow("authenticated");expect(cases.get(f.c.spaceId,f.c.id).state).toBe("paused");
  const pending=cases.handoffHost(f.c.spaceId,f.c.id,paused.revision,"saydo-registration","switch","owner",f.expected);expect(pending.communicationHost).toBe("owner");expect(pending.hostHandoff?.status).toBe("pending_reconciliation");expect(()=>cases.completeHandoff(f.c.spaceId,f.c.id,pending.revision,"owner",f.expected)).toThrow("未知");
  f.dispatch.reconcile("old-host",f.host,{reference:"old-host-real-reconciler-evidence-fixture",outcome:"not_executed",actualCostMicros:0});const completed=cases.completeHandoff(f.c.spaceId,f.c.id,pending.revision,"owner",f.expected);expect(completed).toMatchObject({state:"paused",hostRevision:2,hostHandoff:null,communicationHost:{kind:"source",registrationId:"saydo-registration"}});expect(()=>f.grant("two")).toThrow();
 }finally{f.close();}
});
it("UPGRADE.T03.457 legacy full Case capacity failure cannot roll back phase-one pause or truncate original",async()=>{
 const f=await fixture();try{const cases=new PersonalCases(f.db,f.vault,{resolve(){return {kind:"source",registrationId:"x".repeat(128),sourcePrincipal:"y".repeat(128),registryRevision:1};}});const c=structuredClone(f.c);c.revision=2;c.expectations=Array(16).fill("x".repeat(1800));c.rawStatement="x";const target=32700;c.rawStatement="r".repeat(target-Buffer.byteLength(JSON.stringify(c))+1);expect(Buffer.byteLength(JSON.stringify(c))).toBe(target);
  f.vault.withObservedTime(time=>f.db.transaction(()=>{f.vault.writeCaseObject(c.spaceId,c.id,2,c);f.vault.writeCaseObject(c.spaceId,`case-revision:${c.id}:2`,1,c);f.db.prepare("INSERT INTO personal_case_revisions VALUES(?,?,?,?)").run(c.id,2,`case-revision:${c.id}:2`,time);f.db.prepare("UPDATE personal_cases SET revision=2 WHERE id=?").run(c.id);}).immediate());
  const paused=cases.prepareHostHandoff(c.spaceId,c.id,2,"pause","owner",f.expected);expect(paused.state).toBe("paused");expect(()=>cases.handoffHost(c.spaceId,c.id,paused.revision,"x".repeat(128),"\u0001".repeat(512),"owner",f.expected)).toThrow("32KiB");const retained=cases.get(c.spaceId,c.id);expect(retained.state).toBe("paused");expect(retained.rawStatement).toBe(c.rawStatement);expect(retained.expectations).toEqual(c.expectations);expect(retained.communicationHost).toBe("owner");
 }finally{f.close();}
});

it("UPGRADE.T03.458 proposal retries are key-order independent and malformed actions fail safely",async()=>{
 const f=await fixture();try{
  const retry=Object.fromEntries(Object.entries(f.input).reverse()) as unknown as MandateProposal;
  expect(f.mandates.propose(retry,"owner",f.expected).id).toBe(f.active.id);
  expect(()=>f.mandates.propose({...f.input,clientId:randomUUID(),actions:[null] as unknown as MandateProposal["actions"]},"owner",f.expected)).toThrow("动作集合");
  const g=f.grant("one");f.enqueue("privacy",g);f.dispatch.admit("privacy",f.host);
  const row=f.db.prepare("SELECT trigger_digest FROM personal_mandate_triggers").get() as {trigger_digest:string};
  expect(row.trigger_digest).not.toContain("event-one");expect(row.trigger_digest).not.toContain("root");
 }finally{f.close();}
});

it("UPGRADE.T03.480 mandate pages and history bind scope, revision and authority",async()=>{
 const f=await fixture();try{
  for(let i=0;i<3;i++)f.mandates.propose({...f.input,clientId:randomUUID()},"owner",f.expected);
  const first=f.mandates.list(f.c.spaceId,f.c.id,2);expect(first.mandates).toHaveLength(2);expect(first.nextCursor).toBeTruthy();
  const next=f.mandates.list(f.c.spaceId,f.c.id,2,first.nextCursor!);expect(new Set([...first.mandates,...next.mandates].map(m=>m.id)).size).toBe(4);
  const history=f.mandates.history(f.c.spaceId,f.active.id,1);expect(history.entries).toEqual([{revision:2}]);expect(f.mandates.version(f.c.spaceId,f.active.id,1)).toMatchObject({historical:true,mandate:{state:"draft"}});
  f.mandates.revoke(f.c.spaceId,f.active.id,2,"owner",f.expected);
  expect(()=>f.mandates.list(f.c.spaceId,f.c.id,2,first.nextCursor!)).toThrow("游标");expect(()=>f.mandates.history(f.c.spaceId,f.active.id,1,history.nextCursor!)).toThrow("游标");
  f.vault.lock();expect(()=>f.mandates.version(f.c.spaceId,f.active.id,1)).toThrow();
 }finally{f.close();}
});
