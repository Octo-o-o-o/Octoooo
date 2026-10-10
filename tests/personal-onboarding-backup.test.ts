import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {writePrivateFileExclusive} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalOnboarding} from "../apps/gateway/src/adapters/sqlite/personal-onboarding.js";
import {PersonalOnboardingSource} from "../apps/gateway/src/adapters/sqlite/personal-onboarding-source.js";
import {createBackup,prepareRestore,verifyBackup} from "../apps/gateway/src/backup.js";
it("UPGRADE.T07.860 real encrypted backup preserves onboarding checkpoint while restore denies old progress and action authority",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"anyvia-onboarding-backup-")),path=join(dir,"state.sqlite"),store=new Store(path),vault=new PersonalVault(store.database),phrase="public onboarding restore fixture phrase";if(!resolve(dir).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");let stopped=false;
 try{writePrivateFileExclusive(join(dir,".env"),"\n");writePrivateFileExclusive(join(dir,"events.jsonl"),"");await vault.initialize(phrase);const progress=new PersonalOnboarding(store.database,vault,new PersonalOnboardingSource(store.database,null,null,null));const expected=progress.get().expected!;
 progress.change(expected,0,randomUUID(),{kind:"acknowledge_data",dataLocation:true,recoveryPhrase:true});const before=progress.change(expected,1,randomUUID(),{kind:"pause",paused:true});
 const archive=await createBackup({DOTENV_CONFIG_PATH:join(dir,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(dir,"events.jsonl"),OCTO_BACKUP_DIR:join(dir,"backups")},process.cwd());expect(verifyBackup(archive.backup).status).toBe("verified");vault.dispose();store.close();stopped=true;
 const target=join(dir,"restored");expect(prepareRestore(archive.backup,target).status).toBe("prepared");const restored=new Store(join(target,"octoooo.sqlite")),rv=new PersonalVault(restored.database);try{const flow=new PersonalOnboarding(restored.database,rv,new PersonalOnboardingSource(restored.database,null,null,null));expect(flow.get().locked).toBe(true);expect(flow.get().progress).toBeNull();await rv.unlock(phrase);const actual=flow.get();expect(actual.progress).toEqual(before.progress);expect(actual.restoreQuarantined).toBe(true);expect(actual.evidence.state).toBe("quarantined");expect(actual.evidence.currentRoundtrip).toBe(false);expect(actual.expected).not.toEqual(expected);expect(()=>flow.change(expected,2,randomUUID(),{kind:"pause",paused:false})).toThrow();expect(()=>flow.change(actual.expected!,2,randomUUID(),{kind:"finish"})).toThrow(/隔离/);expect(flow.get().progress).toEqual(before.progress);}finally{rv.dispose();restored.close();}
 }finally{if(!stopped){vault.dispose();store.close();}rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);
