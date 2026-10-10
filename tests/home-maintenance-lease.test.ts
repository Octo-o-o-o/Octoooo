import {existsSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {acquireHomeMaintenanceLease} from "../apps/gateway/src/home-maintenance-lease.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {restoreMaintenanceCommand} from "../apps/gateway/src/restore-maintenance-cli.js";
it("UPGRADE.T11.392 restore selection cannot enter while the independent upgrade home lease is held",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-maintenance-exclusion-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const lease=acquireHomeMaintenanceLease(home);
 try{await expect(restoreMaintenanceCommand("restore-begin",home,process.cwd(),{})).rejects.toThrow("维护锁不可验证");expect(existsSync(join(home,"restore-maintenance.sqlite"))).toBe(false);lease.assertCurrent();}
 finally{lease.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.393 cold durable upgrade reservation blocks restoration even after the preparer exits",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-maintenance-reservation-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const journal=new UpgradeMaintenanceJournal(home);
 try{journal.reservePreparation({activeDatabase:join(home,"active.sqlite"),sourceRuntime:join(home,"old"),targetRuntime:join(home,"new"),sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64),sourceEnv:join(home,"gateway.env"),sourceEnvHash:"c".repeat(64),sourceOwnerDigest:"d".repeat(64)});}finally{journal.close();}
 try{await expect(restoreMaintenanceCommand("restore-begin",home,process.cwd(),{})).rejects.toThrow("升级维护尚未完成");expect(existsSync(join(home,"restore-maintenance.sqlite"))).toBe(false);const lease=acquireHomeMaintenanceLease(home);lease.close();}
 finally{rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
