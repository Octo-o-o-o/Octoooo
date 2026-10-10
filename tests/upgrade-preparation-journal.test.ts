import {existsSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import Database from "better-sqlite3";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
it("UPGRADE.T11.387 journal records reservation before copy and uses bounded fresh attempt paths with exact CAS",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-upgrade-preparation-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");const journal=new UpgradeMaintenanceJournal(home);
 try{const reserved=journal.reservePreparation({sourceEnv:join(home,"gateway.env"),sourceEnvHash:"e".repeat(64),sourceOwnerDigest:"f".repeat(64),activeDatabase:join(home,"active.sqlite"),sourceRuntime:join(home,"old"),targetRuntime:join(home,"new"),sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64)});
  expect(existsSync(reserved.root)).toBe(false);expect(journal.preparation(reserved.id)).toEqual(reserved);
  expect(()=>journal.snapshotPrepared(reserved.id,0,join(reserved.root,"escape"),"c".repeat(64),"d".repeat(64))).toThrow("escaped");
  const snapshot=journal.snapshotPrepared(reserved.id,0,join(reserved.root,"snapshots","PUBLIC-snapshot"),"c".repeat(64),"d".repeat(64));
  const first=journal.copyAttempt(snapshot.id,snapshot.revision);expect(first.candidateDirectory).toBe(join(reserved.root,"candidate-1"));
  expect(()=>journal.copyAttempt(snapshot.id,snapshot.revision)).toThrow("revision changed");
  const second=journal.copyAttempt(first.id,first.revision),third=journal.copyAttempt(second.id,second.revision);
  expect(second.candidateDirectory).not.toBe(first.candidateDirectory);expect(()=>journal.copyAttempt(third.id,third.revision)).toThrow("attempt limit");
  const prepared=journal.candidatePrepared(third.id,third.revision),operation=journal.adoptPreparation(prepared.id,prepared.revision);
  expect(operation.sourceDatabase).toBe(join(snapshot.backup!,"octoooo.sqlite"));expect(operation.candidateDatabase).toBe(join(third.candidateDirectory!,"octoooo.sqlite"));expect(journal.preparation(reserved.id).operationId).toBe(operation.id);
 }finally{journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.389 adopted preparation cannot redirect its operation to another candidate",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-upgrade-adopted-binding-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");const journal=new UpgradeMaintenanceJournal(home);
 try{
  const reserved=journal.reservePreparation({sourceEnv:join(home,"gateway.env"),sourceEnvHash:"e".repeat(64),sourceOwnerDigest:"f".repeat(64),activeDatabase:join(home,"active.sqlite"),sourceRuntime:join(home,"old"),targetRuntime:join(home,"new"),sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64)});
  const snapshot=journal.snapshotPrepared(reserved.id,0,join(reserved.root,"snapshots","PUBLIC-snapshot"),"c".repeat(64),"d".repeat(64));
  const copying=journal.copyAttempt(snapshot.id,snapshot.revision),prepared=journal.candidatePrepared(copying.id,copying.revision),operation=journal.adoptPreparation(prepared.id,prepared.revision);
  expect(journal.preparation(prepared.id).operationId).toBe(operation.id);
  const db=new Database(journal.path);try{
   db.prepare("UPDATE upgrade_operations SET body=? WHERE id=?").run(JSON.stringify({...operation,candidateDatabase:join(home,"different.sqlite")}),operation.id);
   expect(()=>journal.preparation(prepared.id)).toThrow("adopted operation binding damaged");
  }finally{db.close();}
 }finally{journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
