import {createHash,randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,readPrivateFileSync} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
function fixture(){const home=mkdtempSync(join(tmpdir(),"anyvia-config-source-link-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");const env=join(home,"gateway.env");writePrivateFileExclusive(env,"PUBLIC=original\n");return {home,env,journal:new RestoreMaintenanceJournal(home)};}
function file(home:string,content:string){const path=join(home,"configurations",randomUUID(),"gateway.env");ensurePrivateDirectory(dirname(path));writePrivateFileExclusive(path,content);return path;}
it("UPGRADE.T11.410 default configuration linkage is immutable, durable and CAS-bound without inventing a restore operation",()=>{
 const f=fixture();try{const next=file(f.home,"PUBLIC=next\n"),link={intentId:randomUUID(),digest:"a".repeat(64)};
  const saved=f.journal.publishConfigurationLink(f.env,hash(readPrivateFileSync(f.env)),next,hash(readPrivateFileSync(next)),link);
  expect(saved.operationId).toBeNull();expect(f.journal.current()).toBeNull();expect(f.journal.selectedEnv()).toBe(next);expect(readPrivateFileSync(f.env)).toBe("PUBLIC=original\n");
  f.journal.close();f.journal=new RestoreMaintenanceJournal(f.home);expect(f.journal.configurationLink(link.intentId)).toEqual(saved);
  expect(()=>f.journal.publishConfigurationLink(f.env,hash(readPrivateFileSync(f.env)),file(f.home,"PUBLIC=stale\n"),hash("PUBLIC=stale\n"),{intentId:randomUUID(),digest:"b".repeat(64)})).toThrow("配置选择已变化");
 }finally{f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.411 configuration source fact failure rolls back its pointer and preserves the original verified restore event",()=>{
 const f=fixture();let direct:Database.Database|undefined;try{
  let op=f.journal.begin();ensurePrivateDirectory(dirname(op.candidateEnv));writePrivateFileExclusive(op.candidateEnv,"PUBLIC=restored\n");op=f.journal.prepared(op.id,op.revision,"c".repeat(64));op=f.journal.select(op.id,op.revision);op=f.journal.started(op.id,op.revision);op=f.journal.verified(op.id,op.revision);
  const first=file(f.home,"PUBLIC=first\n");f.journal.publishConfigurationLink(op.candidateEnv,op.candidateHash!,first,hash("PUBLIC=first\n"),{intentId:randomUUID(),digest:"d".repeat(64)});
  direct=new Database(f.journal.path);const before=direct.prepare("SELECT * FROM restore_events ORDER BY sequence").all();
  direct.exec("CREATE TRIGGER reject_config BEFORE INSERT ON restore_configuration_links BEGIN SELECT RAISE(ABORT,'PUBLIC config audit refused'); END");
  const second=file(f.home,"PUBLIC=second\n"),link={intentId:randomUUID(),digest:"e".repeat(64)};
  expect(()=>f.journal.publishConfigurationLink(first,hash("PUBLIC=first\n"),second,hash("PUBLIC=second\n"),link)).toThrow("config audit refused");
  expect(f.journal.selectedEnv()).toBe(first);expect(()=>f.journal.configurationLink(link.intentId)).toThrow();expect(f.journal.get(op.id)).toEqual(op);expect(direct.prepare("SELECT * FROM restore_events ORDER BY sequence").all()).toEqual(before);
  direct.exec("DROP TRIGGER reject_config");f.journal.publishConfigurationLink(first,hash("PUBLIC=first\n"),second,hash("PUBLIC=second\n"),link);expect(f.journal.selectedEnv()).toBe(second);expect(f.journal.get(op.id)).toEqual(op);
 }finally{direct?.close();f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

it("UPGRADE.T11.419 rollback source link and pointer remain transactional with the original operation audit",()=>{
 const f=fixture();let direct:Database.Database|undefined;try{
  const op=f.journal.begin(),link={intentId:randomUUID(),digest:"f".repeat(64)};
  direct=new Database(f.journal.path);direct.exec("CREATE TRIGGER deny_rollback_event BEFORE INSERT ON restore_events WHEN NEW.phase='rolled_back' BEGIN SELECT RAISE(ABORT,'PUBLIC rollback audit refusal'); END");
  expect(()=>f.journal.rollbackBeforeStart(op.id,op.revision,link)).toThrow("PUBLIC rollback audit refusal");
  expect(f.journal.get(op.id)).toEqual(op);expect(()=>f.journal.rollbackLink(op.id)).toThrow();
  direct.exec("DROP TRIGGER deny_rollback_event");const done=f.journal.rollbackBeforeStart(op.id,op.revision,link);
  f.journal.close();f.journal=new RestoreMaintenanceJournal(f.home);
  expect(f.journal.get(op.id)).toEqual(done);expect(f.journal.rollbackLink(op.id)).toEqual({...link,operationRevision:done.revision});expect(f.journal.selectedEnv()).toBe(f.env);
 }finally{direct?.close();f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
