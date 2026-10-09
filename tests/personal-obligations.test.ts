import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { expect,it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalObligations } from "../apps/gateway/src/adapters/sqlite/personal-obligations.js";
// Formal merge must place schema in unique production migration; test must not execute this draft SQL itself.
it("UPGRADE.T03.430 read later and pause retain unanswered obligations and original due date",async()=>{
 const db=new Database(":memory:"),now=1900000000000,vault=new PersonalVault(db,()=>now);try{
  await vault.initialize("obligation-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!};const cases=new PersonalCases(db,vault),obligations=new PersonalObligations(db,vault,cases);
  const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"question",expectations:[],hardConstraints:[]},"owner",expected);
  const o=obligations.create({clientId:randomUUID(),caseId:c.id,caseRevision:c.revision,spaceId:c.spaceId,kind:"question",statement:"real question still unanswered",sourceText:"Owner reported original question",responsible:{kind:"external",label:"external Agent"},dueAt:now+1000},"owner",expected);
  obligations.change(c.spaceId,c.id,o.id,1,{kind:"read"},"owner",expected);obligations.change(c.spaceId,c.id,o.id,2,{kind:"later",until:now+10000},"owner",expected);cases.control(c.spaceId,c.id,1,"pause","Owner pause","owner",expected);
  expect(obligations.get(c.spaceId,c.id,o.id)).toMatchObject({state:"waiting_other",dueAt:now+1000,resolution:null,source:{verification:"unverified"}});
  await expect(obligations.prepareClosure({caseId:c.id,spaceId:c.spaceId,revision:2,reason:"review",acceptanceText:"satisfied",obligationSequence:obligations.sequence(),acceptedExceptions:[]},"owner",expected)).rejects.toThrow("未结责任");
 }finally{vault.dispose();db.close();}
});
it("UPGRADE.T03.431 explicit judgement and per-version exception acceptance close only human side and reopen preserves history",async()=>{
 const db=new Database(":memory:"),now=1900000000000,vault=new PersonalVault(db,()=>now);try{
  await vault.initialize("obligation-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!};const cases=new PersonalCases(db,vault),obligations=new PersonalObligations(db,vault,cases),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"promise",expectations:[],hardConstraints:[]},"owner",expected);
  const o=obligations.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"promise",statement:"deliver later",sourceText:"Owner reported promise",responsible:{kind:"external",label:"Agent"},dueAt:now+1000},"owner",expected);
  expect(()=>obligations.change(c.spaceId,c.id,o.id,1,{kind:"resolve",reason:"machine summary"},"representative",expected)).toThrow("本人");
  obligations.change(c.spaceId,c.id,o.id,1,{kind:"defer",reason:"Owner explicitly accepts delay",dueAt:now+2000},"owner",expected);
  const input={caseId:c.id,spaceId:c.spaceId,revision:1,reason:"close human review",acceptanceText:"deferred item explicitly accepted",obligationSequence:obligations.sequence(),acceptedExceptions:[{obligationId:o.id,revision:1}]};
  await expect(obligations.prepareClosure(input,"owner",expected)).rejects.toThrow();input.acceptedExceptions[0]!.revision=2;const witness=await obligations.prepareClosure(input,"owner",expected);
  db.exec("CREATE TRIGGER fail_close BEFORE INSERT ON personal_audit WHEN NEW.operation='case.closed' BEGIN SELECT RAISE(ABORT,'close rollback'); END");
  expect(()=>cases.conclude(input,witness.id,"owner",expected)).toThrow("close rollback");expect(cases.get(c.spaceId,c.id).state).toBe("open");db.exec("DROP TRIGGER fail_close");
  const closed=cases.conclude(input,witness.id,"owner",expected);expect(closed).toMatchObject({state:"closed",remote:{state:"unknown"}});
  expect(()=>cases.amend(c.spaceId,c.id,closed.revision,{statement:"new terms after acceptance",expectations:["changed"],hardConstraints:[]},"owner",expected)).toThrow("重开");
  const reopened=cases.reopen(c.spaceId,c.id,closed.revision,"new Owner requirement","owner",expected);expect(reopened.state).toBe("open");expect(obligations.get(c.spaceId,c.id,o.id).state).toBe("deferred");expect(cases.history(c.spaceId,c.id).entries).toHaveLength(3);
 }finally{vault.dispose();db.close();}
});

it("UPGRADE.T03.432 stale write boundary, list watermark and Case deletion fail closed",async()=>{
 const db=new Database(":memory:"),vault=new PersonalVault(db);try{
  await vault.initialize("obligation-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),obligations=cases.obligations();
  const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"bound task",expectations:[],hardConstraints:[]},"owner",expected);
  const input={clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"question" as const,statement:"sensitive obligation",sourceText:"private source evidence",responsible:{kind:"external" as const,label:"Agent"},dueAt:null};
  const o=obligations.create(input,"owner",expected);expect(obligations.create(input,"owner",expected).id).toBe(o.id);obligations.create({...input,clientId:randomUUID()},"owner",expected);
  const page=obligations.list(c.spaceId,c.id,1);expect(page.nextCursor).toBeTruthy();
  obligations.change(c.spaceId,c.id,o.id,1,{kind:"read"},"owner",expected);expect(()=>obligations.list(c.spaceId,c.id,1,page.nextCursor!)).toThrow("游标失效");
  vault.lock();await new Promise(done=>setTimeout(done,1100));await vault.unlock("obligation-synthetic-recovery");expect(()=>obligations.change(c.spaceId,c.id,o.id,2,{kind:"resolve",reason:"stale decision"},"owner",expected)).toThrow("权限代次");
  const current={...vault.status(),nodeId:vault.status().nodeId!};expect(()=>cases.reopen(c.spaceId,c.id,1,"stale reopen","owner",expected)).toThrow("代次");
  db.exec("CREATE TRIGGER fail_delete BEFORE INSERT ON personal_audit WHEN NEW.operation='case.deleted' BEGIN SELECT RAISE(ABORT,'delete rollback'); END");
  expect(()=>cases.delete(c.spaceId,c.id,1,"owner",current)).toThrow("delete rollback");expect(obligations.get(c.spaceId,c.id,o.id).statement).toBe(input.statement);db.exec("DROP TRIGGER fail_delete");
  cases.delete(c.spaceId,c.id,1,"owner",current);expect(()=>obligations.create(input,"owner",current)).toThrow();
  expect(db.prepare("SELECT envelope FROM personal_objects WHERE id=? OR id LIKE ?").all(`case-obligation:${o.id}`,`case-revision:obligation:${o.id}:%`)).toEqual([{envelope:""},{envelope:""},{envelope:""}]);
 }finally{vault.dispose();db.close();}
});
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../apps/gateway/src/store.js";
import { createBackup,prepareRestore,verifyBackup } from "../apps/gateway/src/backup.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import * as windowsFs from "../apps/gateway/src/windows-private-fs.js";
import { PersonalDispatch,dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
it("UPGRADE.T03.434 real disk restart, signed immutable obligation history and close-list race remain safe",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"case-obligation-restart-")),path=join(dir,"node.sqlite");let db=new Database(path),vault=new PersonalVault(db);
 try{
  await vault.initialize("obligation-synthetic-recovery");let expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),service=cases.obligations();const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"restart",expectations:[],hardConstraints:[]},"owner",expected);
  const input={clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"question" as const,statement:"question",sourceText:"reported source",responsible:{kind:"owner" as const,label:"me"},dueAt:null};const o=service.create(input,"owner",expected);service.change(c.spaceId,c.id,o.id,1,{kind:"resolve",reason:"Owner judgement"},"owner",expected);
  const snapshot=service.list(c.spaceId,c.id),history=service.history(c.spaceId,c.id,o.id,1);expect(history.nextCursor).toBeTruthy();expect(service.version(c.spaceId,c.id,o.id,1).obligation.state).toBe("waiting_acceptance");
  const late=service.create({...input,clientId:randomUUID(),statement:"new unresolved question"},"owner",expected);
  await expect(service.prepareClosure({caseId:c.id,spaceId:c.spaceId,revision:1,reason:"close",acceptanceText:"old list",obligationSequence:snapshot.sequence,acceptedExceptions:[]},"owner",expected)).rejects.toThrow("清单已变化");expect(service.get(c.spaceId,c.id,late.id).state).toBe("waiting_acceptance");
  vault.dispose();db.close();db=new Database(path);vault=new PersonalVault(db);cases=new PersonalCases(db,vault);service=cases.obligations();expect(()=>service.get(c.spaceId,c.id,o.id)).toThrow("解锁");await vault.unlock("obligation-synthetic-recovery");
  expect(()=>service.history(c.spaceId,c.id,o.id,1,history.nextCursor!)).toThrow("游标失效");expected={...vault.status(),nodeId:vault.status().nodeId!};expect(service.create(input,"owner",expected).revision).toBe(2);
  expect(service.history(c.spaceId,c.id,o.id).entries.map(x=>x.revision)).toEqual([2,1]);expect(()=>service.version("wrong-space",c.id,o.id,1)).toThrow();
  cases.delete(c.spaceId,c.id,1,"owner",expected);expect(()=>service.version(c.spaceId,c.id,o.id,1)).toThrow();expect(()=>service.create(input,"owner",expected)).toThrow();
 }finally{vault.dispose();db.close();rmSync(dir,{recursive:true,force:true});}
});
it.skipIf(process.platform!=="win32")("UPGRADE.T03.435 real backup restore preserves human acceptance but never settles unknown execution or restores old authority",async()=>{
 const root=windowsFs.mkdtempSync(join(tmpdir(),"obligation-backup-")),path=join(root,"node.sqlite"),store=new Store(path),vault=new PersonalVault(store.database);
 try{
  writePrivateFileExclusive(join(root,".env"),"\n");writePrivateFileExclusive(join(root,"events.jsonl"),"");await vault.initialize("obligation-backup-synthetic-recovery");
  const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(store.database,vault),service=cases.obligations(),dispatch=new PersonalDispatch(store.database,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"backup case",expectations:[],hardConstraints:[]},"owner",expected);
  const o=service.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"acceptance",statement:"human review",sourceText:"Owner observation",responsible:{kind:"owner",label:"me"},dueAt:null},"owner",expected);service.change(c.spaceId,c.id,o.id,1,{kind:"resolve",reason:"本人仅裁决人侧期待满足"},"owner",expected);
  const host={hostId:"host",connectionId:"connection"},payload={text:"bounded effect"},grant=dispatch.createGrant({...host,sessionId:"session",nativeRequestId:null,spaceId:c.spaceId,purpose:"reply",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:Date.now()+120000,maxCalls:1,maxCostMicros:10,costUnit:"test",caseBinding:{caseId:c.id,spaceId:c.spaceId,controlGeneration:1,hardConstraintsRevision:1}});
  dispatch.enqueue({id:"unknown-on-close",grantId:grant.id,grantRevision:1,...host,sessionId:"session",nativeRequestId:null,recordRevisions:{},expiresAt:Date.now()+100000,maxCostMicros:10,payload});dispatch.admit("unknown-on-close",host);
  const acceptance={caseId:c.id,spaceId:c.spaceId,revision:1,reason:"owner closes human work",acceptanceText:"human expectations met",obligationSequence:service.sequence(),acceptedExceptions:[]};const witness=await service.prepareClosure(acceptance,"owner",expected);cases.conclude(acceptance,witness.id,"owner",expected);expect(dispatch.inspect("unknown-on-close").state).toBe("unknown");expect(dispatch.inspectBudget(grant.id).callsReserved).toBe(1);
  const backup=await createBackup({DOTENV_CONFIG_PATH:join(root,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(root,"events.jsonl"),OCTO_BACKUP_DIR:join(root,"backups")},process.cwd());expect(verifyBackup(backup.backup).status).toBe("verified");const destination=join(root,"restored");expect(prepareRestore(backup.backup,destination).status).toBe("prepared");
  const restored=new Store(join(destination,"octoooo.sqlite")),rv=new PersonalVault(restored.database);try{
   expect(rv.status()).toMatchObject({state:"locked",restoreQuarantined:true});await rv.unlock("obligation-backup-synthetic-recovery");const rc=new PersonalCases(restored.database,rv),rd=new PersonalDispatch(restored.database,rv);
   expect(rc.obligations().version(c.spaceId,c.id,o.id,2).obligation.resolution).toMatchObject({actor:"owner",kind:"owner_judgement"});expect(rc.get(c.spaceId,c.id)).toMatchObject({state:"closed",remote:{state:"unknown"}});expect(rd.inspectBudget(grant.id).callsReserved).toBe(1);expect(()=>rd.admit("unknown-on-close",host)).toThrow();expect(()=>rc.reopen(c.spaceId,c.id,2,"stale original node request","owner",expected)).toThrow("代次");
  }finally{rv.dispose();restored.close();}
 }finally{vault.dispose();store.close();rmSync(root,{recursive:true,force:true});}
});
it.each(["lock","delete","change"] as const)("UPGRADE.T03.436 asynchronous closure scan rejects %s between real batches",async fault=>{
 const db=new Database(":memory:"),vault=new PersonalVault(db);try{
  await vault.initialize("closure-race-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),service=cases.obligations(),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"scan",expectations:[],hardConstraints:[]},"owner",expected);
  for(let n=0;n<40;n++){const o=service.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"acceptance",statement:`item ${n}`,sourceText:"Owner report",responsible:{kind:"owner",label:"me"},dueAt:null},"owner",expected);service.change(c.spaceId,c.id,o.id,1,{kind:"resolve",reason:"Owner judgement"},"owner",expected);}
  const input={caseId:c.id,spaceId:c.spaceId,revision:1,reason:"close",acceptanceText:"reviewed",obligationSequence:service.sequence(),acceptedExceptions:[]};
  const pending=service.prepareClosure(input,"owner",expected),rejection=expect(pending).rejects.toThrow();
  if(fault==="lock")vault.lock();else if(fault==="delete")cases.delete(c.spaceId,c.id,1,"owner",expected);else service.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"question",statement:"new unanswered",sourceText:"new source",responsible:{kind:"external",label:"Agent"},dueAt:null},"owner",expected);
  await rejection;expect(db.prepare("SELECT * FROM personal_closure_witnesses").all()).toEqual([]);
 }finally{vault.dispose();db.close();}
});
it("UPGRADE.T03.437 closure proof is short-lived, input-bound and consumed atomically once",async()=>{
 const db=new Database(":memory:");let now=1900000000000;const vault=new PersonalVault(db,()=>now);try{
  await vault.initialize("closure-proof-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),service=cases.obligations(),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"empty case",expectations:[],hardConstraints:[]},"owner",expected);
  const input={caseId:c.id,spaceId:c.spaceId,revision:1,reason:"done",acceptanceText:"explicit human review",obligationSequence:service.sequence(),acceptedExceptions:[]};const witness=await service.prepareClosure(input,"owner",expected);
  expect(()=>cases.conclude({...input,acceptanceText:"different effect"},witness.id,"owner",expected)).toThrow("验收准备");now+=30001;expect(()=>cases.conclude(input,witness.id,"owner",expected)).toThrow("验收准备");
  const fresh=await service.prepareClosure(input,"owner",expected);cases.conclude(input,fresh.id,"owner",expected);expect(db.prepare("SELECT consumed FROM personal_closure_witnesses WHERE id=?").get(fresh.id)).toEqual({consumed:1});expect(()=>cases.conclude(input,fresh.id,"owner",expected)).toThrow();
 }finally{vault.dispose();db.close();}
});
it("UPGRADE.T03.438 real 10000 responsibilities and 20000 encrypted versions yield during closure preparation",{timeout:120000},async()=>{
 const db=new Database(":memory:"),vault=new PersonalVault(db);try{
  await vault.initialize("closure-scale-synthetic-recovery");const expected={...vault.status(),nodeId:vault.status().nodeId!},cases=new PersonalCases(db,vault),service=cases.obligations(),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"10000 actual responsibilities",expectations:[],hardConstraints:[]},"owner",expected);
  for(let n=0;n<10000;n++){const o=service.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:c.spaceId,kind:"acceptance",statement:`实际责任 ${n}`,sourceText:`独立源问题 ${n}`,responsible:{kind:"owner",label:"Owner"},dueAt:null},"owner",expected);service.change(c.spaceId,c.id,o.id,1,{kind:"resolve",reason:"明确本人验收记录"},"owner",expected);}
  expect(db.prepare("SELECT count(*) AS n FROM personal_obligation_versions").get()).toEqual({n:20000});let turns=0,maxGap=0,last=performance.now();const timer=setInterval(()=>{const now=performance.now();maxGap=Math.max(maxGap,now-last);last=now;turns++;},1);const start=performance.now();
  try{const witness=await service.prepareClosure({caseId:c.id,spaceId:c.spaceId,revision:1,reason:"scale review",acceptanceText:"all reviewed",obligationSequence:service.sequence(),acceptedExceptions:[]},"owner",expected);expect(witness.checked).toBe(10000);expect(witness.batches).toBeGreaterThanOrEqual(313);expect(turns).toBeGreaterThan(1);process.stdout.write(JSON.stringify({fixture:"10000 responsibilities/20000 AEAD versions",prepareMs:performance.now()-start,maxEventLoopGapMs:maxGap,turns,batches:witness.batches,rss:process.memoryUsage().rss})+"\n");}finally{clearInterval(timer);}
 }finally{vault.dispose();db.close();}
});
