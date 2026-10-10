import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateSqlite,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {migratePreparedUpgrade} from "../apps/gateway/src/upgrade-migration-worker.js";
import {decideStoppedUpgradeRollback} from "../apps/gateway/src/upgrade-rollback-controller.js";
import {openUpgradeReadOnlyRecords} from "../apps/gateway/src/upgrade-read-only-records.js";
const phrase="PUBLIC read only upgrade independent recovery phrase";
async function fixture(){
 const home=mkdtempSync(join(tmpdir(),"anyvia-upgrade-read-only-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const source=join(home,"old.sqlite"),candidate=join(home,"new.sqlite");ensurePrivateSqlite(source);ensurePrivateSqlite(candidate);
 const journal=new UpgradeMaintenanceJournal(home),op=journal.begin({sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64),sourceDatabase:source,candidateDatabase:candidate,sourceSnapshotHash:hashRegularFileNoFollow(source).sha256,sourceRuntime:join(home,"old"),targetRuntime:join(home,"new")});
 const migrated=migratePreparedUpgrade(home,op.id,0),store=new Store(candidate),vault=new PersonalVault(store.database);
 try{await vault.initialize(phrase);vault.saveRecord({spaceId:"unified",text:"PUBLIC newly committed data must survive downgrade refusal",kind:"fact",semanticKey:"PUBLIC recovery outlet",purposes:["reply"],caseId:null,validUntil:null,source:{namespace:"upgrade-fixture",eventId:"new-write",revision:1,actor:"owner",derivedFrom:[]}});}finally{vault.dispose();store.close();}
 const decision=decideStoppedUpgradeRollback(home,op.id,migrated.revision);expect(decision.phase).toBe("read_only");
 return {home,candidate,journal,decision,cleanup(){journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}};
}
it("UPGRADE.T11.384 stopped read-only recovery exports real new records from private copy without mutating preserved candidate",async()=>{
 const f=await fixture();try{const before=hashRegularFileNoFollow(f.candidate).sha256,outlet=await openUpgradeReadOnlyRecords(f.home,f.decision.id,f.decision.revision,phrase,"unified","json");
  const chunks:Buffer[]=[];try{for await(const chunk of outlet.body)chunks.push(chunk);}finally{await outlet.dispose();}
  const result=JSON.parse(Buffer.concat(chunks).toString("utf8")) as {recoveryPackage:boolean;records:Array<{text:string}>};expect(result.recoveryPackage).toBe(false);expect(result.records.map(record=>record.text)).toContain("PUBLIC newly committed data must survive downgrade refusal");
  expect(hashRegularFileNoFollow(f.candidate).sha256).toBe(before);expect(f.journal.get(f.decision.id)).toEqual(f.decision);
 }finally{f.cleanup();}
},30000);
it("UPGRADE.T11.385 changed read-only decision aborts export without EOF or continued authority",async()=>{
 const f=await fixture();try{const outlet=await openUpgradeReadOnlyRecords(f.home,f.decision.id,f.decision.revision,phrase,"unified","json");try{
  expect((await outlet.body.next()).done).toBe(false);f.journal.decideStoppedRollback(f.decision.id,f.decision.revision,"changed");
  await expect(outlet.body.next()).rejects.toThrow("changed");
 }finally{await outlet.dispose();}}finally{f.cleanup();}
},30000);
