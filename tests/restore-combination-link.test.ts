import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {dirname,join,resolve,sep} from "node:path";
import {tmpdir} from "node:os";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
function fixture(){const home=mkdtempSync(join(tmpdir(),"anyvia-restore-link-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");const journal=new RestoreMaintenanceJournal(home);let op=journal.begin();ensurePrivateDirectory(dirname(op.candidateEnv));writePrivateFileExclusive(op.candidateEnv,"PUBLIC_NEW=2\n");op=journal.prepared(op.id,op.revision,"a".repeat(64));return {home,journal,op};}
it("UPGRADE.T11.403 original restore selection link and actual audit commit in one transaction, surviving cold reopen",()=>{
 const f=fixture();let journal=f.journal;const direct=new Database(journal.path);try{
  const link={intentId:randomUUID(),digest:"b".repeat(64)};
  direct.exec("CREATE TRIGGER deny_selection_audit BEFORE INSERT ON restore_events WHEN NEW.phase='selected' BEGIN SELECT RAISE(ABORT,'PUBLIC audit failure'); END");
  expect(()=>journal.select(f.op.id,f.op.revision,link)).toThrow("PUBLIC audit failure");expect(journal.get(f.op.id)).toEqual(f.op);expect(journal.selectedEnv(f.op.id)).toBe(f.op.previousEnv);expect(()=>journal.selectionLink(f.op.id)).toThrow();
  expect(direct.pragma("user_version",{simple:true})).toBe(2);expect(direct.prepare("SELECT name FROM sqlite_master WHERE name='restore_combination_links'").get()).toBeUndefined();direct.exec("DROP TRIGGER deny_selection_audit");
  let selected=journal.select(f.op.id,f.op.revision,link);const originalRevision=selected.revision;selected=journal.started(selected.id,selected.revision);selected=journal.verified(selected.id,selected.revision);
  journal.close();journal=new RestoreMaintenanceJournal(f.home);expect(journal.selectionLink(selected.id)).toEqual({...link,operationRevision:originalRevision});expect(journal.selectedEnv()).toBe(selected.candidateEnv);
 }finally{direct.close();journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.404 a missing original selection event or prestart rollback invalidates linkage without inventing completion",()=>{
 const f=fixture();const direct=new Database(f.journal.path);try{
  const selected=f.journal.select(f.op.id,f.op.revision,{intentId:randomUUID(),digest:"c".repeat(64)});
  const event=direct.prepare("SELECT phase,at FROM restore_events WHERE operation_id=? AND revision=?").get(selected.id,selected.revision) as {phase:string;at:string};
  direct.prepare("DELETE FROM restore_events WHERE operation_id=? AND revision=?").run(selected.id,selected.revision);expect(()=>f.journal.selectionLink(selected.id)).toThrow(/无法核实/);
  // Restore this exact fixture event before separately exercising rollback;
  // production has no automatic audit repair path.
  direct.prepare("INSERT INTO restore_events(operation_id,revision,phase,at) VALUES(?,?,?,?)").run(selected.id,selected.revision,event.phase,event.at);
  f.journal.rollbackBeforeStart(selected.id,selected.revision);expect(()=>f.journal.selectionLink(selected.id)).toThrow("关联缺失或已变化");expect(f.journal.selectedEnv()).toBe(selected.previousEnv);
 }finally{direct.close();f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.406 damaged verified phase without its matching durable event cannot authorize ordinary restored startup",()=>{
 const f=fixture();const direct=new Database(f.journal.path);try{
  let operation=f.journal.select(f.op.id,f.op.revision,{intentId:randomUUID(),digest:"d".repeat(64)});operation=f.journal.started(operation.id,operation.revision);
  direct.prepare("UPDATE restore_operations SET phase='verified' WHERE id=?").run(operation.id);
  expect(()=>f.journal.selectedEnv(),"ordinary selection must reject a fabricated terminal phase").toThrow();
 }finally{direct.close();f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
