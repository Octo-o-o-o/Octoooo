import {createHash} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep,dirname} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {writePrivateFileExclusive,readPrivateFileSync,ensurePrivateDirectory} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
it("UPGRADE.T11.362 restored settings create immutable CAS versions, survive restart and roll back failed publication",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restored-settings-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");let journal=new RestoreMaintenanceJournal(home);let direct:Database.Database|null=null;
 try{let op=journal.begin();ensurePrivateDirectory(dirname(op.candidateEnv));const original="PUBLIC_RESTORED=2\n";writePrivateFileExclusive(op.candidateEnv,original);op=journal.prepared(op.id,op.revision,"a".repeat(64));op=journal.select(op.id,op.revision);op=journal.started(op.id,op.revision);journal.verified(op.id,op.revision);
 const updated="PUBLIC_SETTINGS=3\n",selected=journal.saveConfiguration(op.candidateEnv,hash(original),updated);expect(selected).not.toBe(op.candidateEnv);expect(readPrivateFileSync(op.candidateEnv)).toBe(original);journal.close();journal=new RestoreMaintenanceJournal(home);expect(journal.selectedEnv()).toBe(selected);expect(readPrivateFileSync(selected)).toBe(updated);
 expect(()=>journal.saveConfiguration(op.candidateEnv,hash(original),"PUBLIC_STALE=4\n")).toThrow(/配置已变化/);expect(journal.selectedEnv()).toBe(selected);
 direct=new Database(journal.path);direct.exec("CREATE TRIGGER public_config_refusal BEFORE INSERT ON restore_config_versions BEGIN SELECT RAISE(ABORT,'PUBLIC config audit refusal'); END;");expect(()=>journal.saveConfiguration(selected,hash(updated),"PUBLIC_FAILED=5\n")).toThrow(/PUBLIC config audit refusal/);expect(journal.selectedEnv()).toBe(selected);expect((direct.prepare("SELECT count(*) AS n FROM restore_config_versions").get() as {n:number}).n).toBe(1);direct.exec("DROP TRIGGER public_config_refusal");direct.close();direct=null;
 const retry=journal.saveConfiguration(selected,hash(updated),"PUBLIC_RETRY=6\n");expect(journal.selectedEnv()).toBe(retry);const next=journal.begin();expect(()=>journal.saveConfiguration(retry,hash("PUBLIC_RETRY=6\n"),"PUBLIC_PENDING=7\n")).toThrow(/尚未完成/);journal.rollbackBeforeStart(next.id,next.revision);expect(journal.selectedEnv()).toBe(retry);
 }finally{direct?.close();journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
