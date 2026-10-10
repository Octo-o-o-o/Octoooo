import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
it("UPGRADE.T11.406 damaged verified phase without its matching durable event cannot authorize ordinary restored startup",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restore-terminal-audit-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");const journal=new RestoreMaintenanceJournal(home),direct=new Database(journal.path);
 try{
  let operation=journal.begin();ensurePrivateDirectory(dirname(operation.candidateEnv));writePrivateFileExclusive(operation.candidateEnv,"PUBLIC_NEW=2\n");
  operation=journal.prepared(operation.id,operation.revision,"a".repeat(64));operation=journal.select(operation.id,operation.revision);operation=journal.started(operation.id,operation.revision);
  direct.prepare("UPDATE restore_operations SET phase='verified' WHERE id=?").run(operation.id);
  expect(()=>journal.selectedEnv(),"ordinary selection must reject a fabricated terminal phase").toThrow();
 }finally{direct.close();journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.407 restored operation cannot rewind to an old valid event after a newer committed phase",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restore-rewind-audit-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");const journal=new RestoreMaintenanceJournal(home),direct=new Database(journal.path);
 try{let op=journal.begin();ensurePrivateDirectory(dirname(op.candidateEnv));writePrivateFileExclusive(op.candidateEnv,"PUBLIC_NEW=2\n");op=journal.prepared(op.id,op.revision,"b".repeat(64));const selected=journal.select(op.id,op.revision);journal.started(selected.id,selected.revision);direct.prepare("UPDATE restore_operations SET revision=?,phase=?,updated_at=? WHERE id=?").run(selected.revision,selected.phase,selected.updatedAt,selected.id);expect(()=>journal.get(selected.id)).toThrow();}finally{direct.close();journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.408 terminal-row filtering cannot hide an unselected preparation whose terminal event never committed",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restore-hidden-audit-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");const journal=new RestoreMaintenanceJournal(home),direct=new Database(journal.path);
 try{const op=journal.begin();direct.prepare("UPDATE restore_operations SET phase='verified' WHERE id=?").run(op.id);expect(()=>journal.current()).toThrow();expect(()=>journal.selectedEnv()).toThrow();}finally{direct.close();journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
