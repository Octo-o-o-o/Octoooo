import {existsSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {pendingManagedUpgrade} from "../apps/gateway/src/upgrade-maintenance-status.js";
it("UPGRADE.T11.394 native upgrade status returns only durable phase metadata and never treats corrupted history as no task",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-upgrade-status-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 try{
  expect(pendingManagedUpgrade(home)).toBeNull();expect(existsSync(join(home,"upgrade-maintenance.sqlite"))).toBe(false);
  const journal=new UpgradeMaintenanceJournal(home);let id="";
  try{const preparation=journal.reservePreparation({activeDatabase:join(home,"PUBLIC-private.sqlite"),sourceRuntime:join(home,"old"),targetRuntime:join(home,"new"),sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64),sourceEnv:join(home,"gateway.env"),sourceEnvHash:"c".repeat(64),sourceOwnerDigest:"d".repeat(64)});id=preparation.id;}finally{journal.close();}
  expect(pendingManagedUpgrade(home)).toEqual({kind:"preparation",id,revision:0,phase:"reserved"});
  const db=new Database(join(home,"upgrade-maintenance.sqlite"));try{db.prepare("DELETE FROM upgrade_preparation_events WHERE id=?").run(id);}finally{db.close();}
  expect(()=>pendingManagedUpgrade(home)).toThrow("audit damaged");
 }finally{rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
