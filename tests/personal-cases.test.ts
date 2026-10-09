import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
const phrase = "synthetic-case-recovery-phrase";
async function fixture() {
  const db = new Database(":memory:"), now = 1_900_000_000_000, vault = new PersonalVault(db, () => now); await vault.initialize(phrase);
  const cases = new PersonalCases(db, vault), dispatch = new PersonalDispatch(db, vault, () => now);
  return {db,vault,cases,dispatch,now,close:()=>{vault.dispose();db.close();}};
}
it("UPGRADE.T03.410 encrypted owner Case keeps original, candidate interpretation and every hard rule distinct", async () => {
  const f=await fixture();try {
    const input={clientId:randomUUID(),spaceId:"unified",rawStatement:"private original words",interpretation:"candidate may not authorize",expectations:["expected output"],hardConstraints:["never send externally","do not spend"]};
    expect(()=>f.cases.create(input,"representative")).toThrow("本人");
    const value=f.cases.create(input,"owner");expect(value).toMatchObject({executionConnected:false,remote:{state:"unknown",nativeRef:null},interpretation:{status:"candidate"}});
    expect(f.db.prepare("SELECT * FROM personal_objects WHERE kind='dispatch_grant'").all()).toEqual([]);
    const edit=f.cases.amend("unified",value.id,1,{statement:"change expected output",expectations:["new output"],hardConstraints:input.hardConstraints},"owner");
    expect(edit.rawStatement).toBe(input.rawStatement);expect(edit.hardConstraints).toEqual(input.hardConstraints);expect(edit.interpretation).toBeNull();
    expect(()=>f.cases.amend("unified",value.id,1,{statement:"stale",expectations:[],hardConstraints:[]},"owner")).toThrow("变化");
    expect(JSON.stringify(f.db.prepare("SELECT * FROM personal_objects").all())).not.toContain("private original words");
    const other=f.vault.createSpace("other");expect(()=>f.cases.get(other.id,value.id)).toThrow("不存在");
    f.vault.lock();expect(()=>f.cases.get("unified",value.id)).toThrow("解锁");
  }finally{f.close();}
});
it("UPGRADE.T03.411 pause atomically cancels pending and quarantines admitted with reservation preserved",async()=>{
 const f=await fixture();try {
  const c=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"owner task",expectations:["result"],hardConstraints:[]},"owner");
  const payload={text:"exact effect"},host={hostId:"host",connectionId:"connection"};
  const grant=f.dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:"unified",purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:f.now+10000,maxCalls:2,maxCostMicros:200,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision}});
  const enqueue=(id:string)=>f.dispatch.enqueue({id,grantId:grant.id,grantRevision:1,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:f.now+9000,maxCostMicros:100,payload});
  enqueue("pending");enqueue("admitted");const admitted=f.dispatch.admit("admitted",host);expect(admitted.permit).not.toBeNull();
  f.db.exec("CREATE TRIGGER fail_case_pause BEFORE INSERT ON personal_audit WHEN NEW.operation='case.pause' BEGIN SELECT RAISE(ABORT,'pause rollback'); END");
  expect(()=>f.cases.control(c.spaceId,c.id,1,"pause","owner pause","owner")).toThrow("pause rollback");
  expect(f.cases.get(c.spaceId,c.id).revision).toBe(1);expect(f.dispatch.inspect("pending").state).toBe("pending");expect(f.dispatch.inspect("admitted").state).toBe("admitted");
  f.db.exec("DROP TRIGGER fail_case_pause");const paused=f.cases.control(c.spaceId,c.id,1,"pause","owner pause","owner");
  expect(paused.remote.state).toBe("unknown");expect(f.dispatch.inspect("pending").state).toBe("cancelled");expect(f.dispatch.inspect("admitted").state).toBe("unknown");
  expect(f.dispatch.inspectBudget(grant.id).callsReserved).toBe(1);expect(()=>f.dispatch.consumePermit("admitted",host,admitted.permit!.token)).toThrow();
  f.cases.control(c.spaceId,c.id,2,"resume","explicit resume","owner");expect(()=>enqueue("after-resume")).toThrow();
  f.dispatch.reconcile("admitted",host,{reference:"native-not-executed-proof",outcome:"not_executed",actualCostMicros:0});expect(f.dispatch.inspectBudget(grant.id).callsReserved).toBe(0);
 }finally{f.close();}
});
it("UPGRADE.T03.412 final admission and permit consumption recheck Case constraints without relying on creation",async()=>{
 const f=await fixture();try{
  const c=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"task",expectations:[],hardConstraints:[]},"owner"),payload={text:"effect"},host={hostId:"host",connectionId:"connection"};
  const g=f.dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:"unified",purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:f.now+10000,maxCalls:2,maxCostMicros:100,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1}});
  for(const id of ["before-admit","after-admit"])f.dispatch.enqueue({id,grantId:g.id,grantRevision:1,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:f.now+9000,maxCostMicros:0,payload});
  const admitted=f.dispatch.admit("after-admit",host);
  // Simulate another writer changing authoritative control before this instance can proactively cancel.
  f.db.prepare("UPDATE personal_cases SET control_generation=control_generation+1,hard_constraints_revision=hard_constraints_revision+1 WHERE id=?").run(c.id);
  expect(()=>f.dispatch.admit("before-admit",host)).toThrow("变化");expect(()=>f.dispatch.consumePermit("after-admit",host,admitted.permit!.token)).toThrow();
  expect(f.dispatch.inspect("after-admit").state).toBe("unknown");expect(f.dispatch.inspectBudget(g.id).callsReserved).toBe(1);
 }finally{f.close();}
});
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../apps/gateway/src/store.js";
import { createBackup, prepareRestore, verifyBackup } from "../apps/gateway/src/backup.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import * as windowsFs from "../apps/gateway/src/windows-private-fs.js";
it("UPGRADE.T03.413 disk restart preserves lost ACK identity, cursor generation and deleted submission suppression",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"anyvia-case-restart-")),path=join(dir,"node.sqlite");let db=new Database(path),vault=new PersonalVault(db),cases=new PersonalCases(db,vault);
 const input={clientId:randomUUID(),spaceId:"unified",rawStatement:"private restart task",expectations:[],hardConstraints:["owner only"]};
 try{
  await vault.initialize(phrase);const c=cases.create(input,"owner");cases.create({...input,clientId:randomUUID()},"owner");
  const cursor=cases.list("unified",1).nextCursor!;expect(cursor).not.toBeNull();
  vault.dispose();db.close();db=new Database(path);vault=new PersonalVault(db);cases=new PersonalCases(db,vault);
  expect(()=>cases.list("unified")).toThrow("解锁");await vault.unlock(phrase);
  expect(cases.create(input,"owner").id).toBe(c.id);expect(cases.list("unified").cases).toHaveLength(2);
  expect(()=>cases.create({...input,rawStatement:"changed input"},"owner")).toThrow();expect(()=>cases.list("unified",1,cursor)).toThrow();
  const amended=cases.amend("unified",c.id,1,{statement:"explicit edit",expectations:["new"],hardConstraints:["owner only"]},"owner");
  expect(cases.create(input,"owner").revision).toBe(amended.revision);
  expect(cases.version("unified",c.id,1).case.rawStatement).toBe(input.rawStatement);
  const history=cases.history("unified",c.id,1);expect(history.entries.map(x=>x.revision)).toEqual([2]);
  expect(cases.history("unified",c.id,1,history.nextCursor!).entries.map(x=>x.revision)).toEqual([1]);
  db.exec("CREATE TRIGGER fail_delete BEFORE INSERT ON personal_audit WHEN NEW.operation='case.deleted' BEGIN SELECT RAISE(ABORT,'delete rollback'); END");
  expect(()=>cases.delete("unified",c.id,2,"owner")).toThrow("delete rollback");expect(cases.history("unified",c.id).entries).toHaveLength(2);
  db.exec("DROP TRIGGER fail_delete");cases.delete("unified",c.id,2,"owner");expect(()=>cases.create(input,"owner")).toThrow();expect(()=>cases.version("unified",c.id,1)).toThrow();
  expect(db.prepare("SELECT envelope FROM personal_objects WHERE id=? OR id LIKE ?").all(c.id,`case-revision:${c.id}:%`)).toEqual([{envelope:""},{envelope:""},{envelope:""}]);
  vault.dispose();db.close();db=new Database(path);vault=new PersonalVault(db);cases=new PersonalCases(db,vault);await vault.unlock(phrase);expect(()=>cases.create(input,"owner")).toThrow();
 }finally{vault.dispose();db.close();rmSync(dir,{recursive:true,force:true});}
});
it("UPGRADE.T03.414 UTF8 aggregate budget and audit failure leave no partial Case or immutable history",async()=>{
 const f=await fixture();try{
  const base={clientId:randomUUID(),spaceId:"unified",rawStatement:"bounded",expectations:[],hardConstraints:[]};
  expect(()=>f.cases.create({...base,rawStatement:"汉".repeat(2731)},"owner")).toThrow();
  expect(()=>f.cases.create({...base,hardConstraints:Array(64).fill("x".repeat(2048))},"owner")).toThrow();
  expect(f.cases.list("unified").cases).toEqual([]);
  f.db.exec("CREATE TRIGGER fail_create BEFORE INSERT ON personal_audit WHEN NEW.operation='case.created' BEGIN SELECT RAISE(ABORT,'create rollback'); END");
  expect(()=>f.cases.create(base,"owner")).toThrow("create rollback");expect(f.db.prepare("SELECT * FROM personal_case_revisions").all()).toEqual([]);
  f.db.exec("DROP TRIGGER fail_create");expect(f.cases.create(base,"owner").revision).toBe(1);
  expect(()=>f.cases.list("unified",51)).toThrow();
 }finally{f.close();}
});
it.skipIf(process.platform!=="win32")("UPGRADE.T03.415 real backup restores Case history but never releases old Case grant in quarantine",async()=>{
 const root=windowsFs.mkdtempSync(join(tmpdir(),"anyvia-case-backup-")),path=join(root,"node.sqlite"),store=new Store(path),vault=new PersonalVault(store.database),cases=new PersonalCases(store.database,vault),dispatch=new PersonalDispatch(store.database,vault);
 try{
  writePrivateFileExclusive(join(root,".env"),"\n");writePrivateFileExclusive(join(root,"events.jsonl"),"");await vault.initialize(phrase);
  const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"backup original",expectations:[],hardConstraints:[]},"owner"),payload={text:"bounded effect"},host={hostId:"host",connectionId:"connection"};
  const g=dispatch.createGrant({...host,spaceId:c.spaceId,sessionId:"session",nativeRequestId:null,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:Date.now()+60000,maxCalls:1,maxCostMicros:10,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1}});
  dispatch.enqueue({id:"backup-intent",grantId:g.id,grantRevision:1,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:Date.now()+50000,maxCostMicros:10,payload});
  const backup=await createBackup({DOTENV_CONFIG_PATH:join(root,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(root,"events.jsonl"),OCTO_BACKUP_DIR:join(root,"backups")},process.cwd());expect(verifyBackup(backup.backup).status).toBe("verified");
  const destination=join(root,"restored");expect(prepareRestore(backup.backup,destination).status).toBe("prepared");
  const restored=new Store(join(destination,"octoooo.sqlite")),rv=new PersonalVault(restored.database);try{
   expect(rv.status()).toMatchObject({state:"locked",restoreQuarantined:true});await rv.unlock(phrase);
   const rc=new PersonalCases(restored.database,rv);expect(rc.version(c.spaceId,c.id,1).case.rawStatement).toBe("backup original");
   expect(()=>new PersonalDispatch(restored.database,rv).admit("backup-intent",host)).toThrow();
  }finally{rv.dispose();restored.close();}
 }finally{vault.dispose();store.close();rmSync(root,{recursive:true,force:true});}
});
it("UPGRADE.T03.416 uncompiled hard constraints deny grants and every final outbound boundary",async()=>{
 const f=await fixture();try{
  const host={hostId:"host",connectionId:"connection"},payload={text:"outbound"};
  const constrained=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"never send externally",expectations:[],hardConstraints:["禁止外发"]},"owner");
  const input=(c:typeof constrained)=>({...host,sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:f.now+10000,maxCalls:3,maxCostMicros:30,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision}});
  expect(()=>f.dispatch.createGrant(input(constrained))).toThrow("尚未编译");
  const free=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"explicit limited effect",expectations:[],hardConstraints:[]},"owner"),g=f.dispatch.createGrant(input(free));
  const enqueue=(id:string)=>f.dispatch.enqueue({id,grantId:g.id,grantRevision:1,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:f.now+9000,maxCostMicros:10,payload});
  enqueue("pending-rule");enqueue("admitted-rule");const permit=f.dispatch.admit("admitted-rule",host).permit!;
  // A corrupted metadata projection must disagree with authenticated content at every final boundary.
  f.db.prepare("UPDATE personal_cases SET hard_constraints_count=1 WHERE id=?").run(free.id);
  expect(()=>enqueue("new-rule")).toThrow("正文不一致");expect(()=>f.dispatch.admit("pending-rule",host)).toThrow("正文不一致");
  expect(()=>f.dispatch.consumePermit("admitted-rule",host,permit.token)).toThrow("许可已失效");
  expect(f.dispatch.inspect("admitted-rule").state).toBe("unknown");expect(f.dispatch.inspectBudget(g.id).callsReserved).toBe(1);
 }finally{f.close();}
});
it.each(["pause","takeover"] as const)("UPGRADE.T03.417 accepted UTF8 budget reserves complete worst-case control reason for %s",async(action)=>{
 const f=await fixture();try{
  const input=(length:number)=>({clientId:randomUUID(),spaceId:"unified",rawStatement:"x".repeat(8192),interpretation:"i".repeat(Math.max(1,length)),expectations:Array(4).fill("e".repeat(2048)),hardConstraints:[]});
  let low=1,high=8192;
  while(low<high){const mid=Math.ceil((low+high)/2);try{f.cases.create(input(mid),"owner");low=mid;}catch(error){expect(String(error)).toContain("预留空间");high=mid-1;}}
  expect(low).toBeLessThan(8192);expect(()=>f.cases.create(input(low+1),"owner")).toThrow("预留空间");
  const c=f.cases.create(input(low),"owner"),host={hostId:"host",connectionId:"connection"},payload={text:"bounded effect"};
  const g=f.dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:f.now+10000,maxCalls:1,maxCostMicros:0,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision}});
  const reason="\u0001".repeat(2048);const paused=f.cases.control(c.spaceId,c.id,c.revision,action,reason,"owner");
  expect(paused.lastControlReason).toBe(reason);expect(paused.state).toBe("paused");expect(Buffer.byteLength(JSON.stringify(paused))).toBeLessThanOrEqual(32768);
  expect(f.vault.readServiceObject<{active:boolean}>("dispatch_grant",g.id)?.value.active).toBe(false);
  expect(f.cases.history(c.spaceId,c.id).entries).toHaveLength(2);
 }finally{f.close();}
});

it("UPGRADE.T03.418 cross-connection commit between projection and envelope never returns old Case",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"anyvia-case-read-race-")),path=join(dir,"node.sqlite"),db=new Database(path),other=new Database(path),vault=new PersonalVault(db),otherVault=new PersonalVault(other),cases=new PersonalCases(db,vault);
 try{
  await vault.initialize(phrase);await otherVault.unlock(phrase);const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"race",expectations:[],hardConstraints:[]},"owner");
  const original=vault.readCaseObject.bind(vault);
  const intercept=vi.spyOn(vault,"readCaseObject").mockImplementation((space,id)=>{
   const result=original(space,id);
   other.prepare("UPDATE personal_cases SET control_generation=control_generation+1,state='paused' WHERE id=?").run(c.id);
   return result;
  });
  try{expect(()=>cases.get(c.spaceId,c.id)).toThrow("读取期间已变化");}finally{intercept.mockRestore();}
  expect(()=>cases.get(c.spaceId,c.id)).toThrow("身份或版本损坏");
 }finally{otherVault.dispose();vault.dispose();other.close();db.close();rmSync(dir,{recursive:true,force:true});}
});

it("UPGRADE.T03.420 real metadata count tamper cannot bypass AEAD Case hard constraints",async()=>{
 const f=await fixture();try{
  const c=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"task",expectations:[],hardConstraints:["禁止外发"]},"owner");
  f.db.prepare("UPDATE personal_cases SET hard_constraints_count=0 WHERE id=?").run(c.id);
  expect(()=>f.dispatch.createGrant({hostId:"host",connectionId:"connection",sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest({text:"effect"}),expiresAt:f.now+10000,maxCalls:1,maxCostMicros:0,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1}})).toThrow("正文不一致");
  expect(f.db.prepare("SELECT * FROM personal_case_grants").all()).toEqual([]);
  expect(()=>f.cases.get(c.spaceId,c.id)).toThrow("身份或版本损坏");
 }finally{f.close();}
});
