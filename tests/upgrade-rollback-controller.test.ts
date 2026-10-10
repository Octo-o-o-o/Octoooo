import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {ensurePrivateDirectory,ensurePrivateSqlite,hashRegularFileNoFollow,existingSqliteSidecarIdentities,finalizePrivateSqlite} from "../apps/gateway/src/private-fs.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {installUpgradeWriteWatermark} from "../apps/gateway/src/upgrade-write-watermark.js";
import {decideStoppedUpgradeRollback} from "../apps/gateway/src/upgrade-rollback-controller.js";
import {migratePreparedUpgrade} from "../apps/gateway/src/upgrade-migration-worker.js";
import {assertUpgradeGatewayStart} from "../apps/gateway/src/upgrade-start-guard.js";
function fixture(){
 const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-decision-")),home=join(root,"private");if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Invalid fixture path");ensurePrivateDirectory(home);
 const source=join(home,"source.sqlite"),candidate=join(home,"candidate.sqlite");
 for(const path of [source,candidate]){ensurePrivateSqlite(path);const db=new Database(path);db.exec("CREATE TABLE records(value TEXT); INSERT INTO records VALUES('PUBLIC original')");db.close();}
 const journal=new UpgradeMaintenanceJournal(home),op=journal.begin({sourceDatabase:source,candidateDatabase:candidate,sourceSnapshotHash:hashRegularFileNoFollow(source).sha256,sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64),sourceRuntime:join(home,"old-runtime"),targetRuntime:join(home,"new-runtime")});
 return {home,source,candidate,journal,op,cleanup(){journal.close();rmSync(root,{recursive:true,force:true});}};
}
it("UPGRADE.T11.374 actual unchanged migrated database permits stopped rollback; dirty database persists read-only refusal across restart",()=>{
 for(const dirty of [false,true]){const f=fixture();try{
  const migrating=f.journal.migrating(f.op.id,0),db=new Database(f.candidate);const checkpoint=installUpgradeWriteWatermark(db,f.op.id);
  const migrated=f.journal.migrated(f.op.id,migrating.revision,checkpoint);if(dirty)db.exec("INSERT INTO records VALUES('PUBLIC new data')");db.close();
  const result=decideStoppedUpgradeRollback(f.home,f.op.id,migrated.revision);expect(result.phase).toBe(dirty?"read_only":"rolled_back");
  const reopened=new UpgradeMaintenanceJournal(f.home);try{expect(reopened.get(f.op.id)).toEqual(result);}finally{reopened.close();}
  const check=new Database(f.candidate,{readonly:true});try{expect(check.prepare("SELECT count(*) AS n FROM records").get()).toEqual({n:dirty?2:1});}finally{check.close();}
 }finally{f.cleanup();}}
});
it("UPGRADE.T11.375 actual incomplete migration is never clean; pre-migration rollback retains original",()=>{
 for(const begun of [false,true]){const f=fixture();try{const op=begun?f.journal.migrating(f.op.id,0):f.op;
  const result=decideStoppedUpgradeRollback(f.home,op.id,op.revision);expect(result.phase).toBe(begun?"read_only":"rolled_back");expect(hashRegularFileNoFollow(f.source).sha256).toBe(op.sourceSnapshotHash);
 }finally{f.cleanup();}}
});
it("UPGRADE.T11.376 independent journal audit rejection rolls back phase and revision atomically",()=>{
 const f=fixture();try{const db=new Database(f.journal.path);try{db.exec("CREATE TRIGGER reject_event BEFORE INSERT ON upgrade_events BEGIN SELECT RAISE(ABORT,'PUBLIC audit unavailable'); END");
  expect(()=>f.journal.migrating(f.op.id,0)).toThrow("PUBLIC audit unavailable");expect(f.journal.get(f.op.id)).toEqual(f.op);
 }finally{db.close();}}finally{f.cleanup();}
});
it("UPGRADE.T11.378 target schema worker performs real Store migrations without opening Gateway or unlocking vault",()=>{
 const f=fixture();try{const result=migratePreparedUpgrade(f.home,f.op.id,0);expect(result.phase).toBe("migrated");expect(result.checkpoint?.sequence).toBe(0);
  const prior=existingSqliteSidecarIdentities(f.candidate),db=new Database(f.candidate,{readonly:true});try{expect(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='personal_vault'").get()).toBeDefined();finalizePrivateSqlite(f.candidate,prior);}finally{db.close();finalizePrivateSqlite(f.candidate,prior);}
  expect(hashRegularFileNoFollow(f.source).sha256).toBe(f.op.sourceSnapshotHash);
  expect(decideStoppedUpgradeRollback(f.home,result.id,result.revision).phase).toBe("rolled_back");
 }finally{f.cleanup();}
});
it("UPGRADE.T11.379 persisted upgrade maintenance guard rejects missing/wrong bindings and dirty read-only startup",()=>{
 const f=fixture();try{const migrated=migratePreparedUpgrade(f.home,f.op.id,0),binding={home:f.home,operationId:f.op.id};
  expect(()=>assertUpgradeGatewayStart(f.candidate)).toThrow("binding required");
  expect(()=>assertUpgradeGatewayStart(f.candidate,{...binding,operationId:"wrong"})).toThrow("binding required");
  expect(()=>assertUpgradeGatewayStart(f.candidate,binding)).toThrow("blocks ordinary");
  const live=f.journal.live(migrated.id,migrated.revision);expect(()=>assertUpgradeGatewayStart(f.candidate,binding)).not.toThrow();
  const prior=existingSqliteSidecarIdentities(f.candidate),db=new Database(f.candidate);try{db.exec("INSERT INTO records VALUES('PUBLIC preserve me')");finalizePrivateSqlite(f.candidate,prior);}finally{db.close();finalizePrivateSqlite(f.candidate,prior);}
  expect(decideStoppedUpgradeRollback(f.home,live.id,live.revision).phase).toBe("read_only");
  expect(()=>assertUpgradeGatewayStart(f.candidate,binding)).toThrow("blocks ordinary");
 }finally{f.cleanup();}
});
it("UPGRADE.T11.382 damaged journal checkpoint or missing audit head cannot authorize runtime startup",()=>{
 const f=fixture();try{const migrated=migratePreparedUpgrade(f.home,f.op.id,0),live=f.journal.live(migrated.id,migrated.revision),binding={home:f.home,operationId:f.op.id};
  const db=new Database(f.journal.path);try{
   db.prepare("UPDATE upgrade_operations SET body=? WHERE id=?").run(JSON.stringify({...live,checkpoint:null}),live.id);
   expect(()=>assertUpgradeGatewayStart(f.candidate,binding)).toThrow("checkpoint missing");
   db.prepare("UPDATE upgrade_operations SET body=? WHERE id=?").run(JSON.stringify(live),live.id);
   db.prepare("DELETE FROM upgrade_events WHERE id=? AND revision=?").run(live.id,live.revision);
   expect(()=>assertUpgradeGatewayStart(f.candidate,binding)).toThrow("audit head damaged");
  }finally{db.close();}
 }finally{f.cleanup();}
});
it("UPGRADE.T11.388 a modified prepared candidate is rejected before migrations or journal transition",()=>{
 const f=fixture();try{
  const db=new Database(f.candidate);try{db.exec("INSERT INTO records VALUES('PUBLIC unapproved candidate mutation')");}finally{db.close();}
  const before=hashRegularFileNoFollow(f.candidate).sha256;
  expect(()=>migratePreparedUpgrade(f.home,f.op.id,0)).toThrow("differs from captured final snapshot");
  expect(f.journal.get(f.op.id)).toEqual(f.op);expect(hashRegularFileNoFollow(f.candidate).sha256).toBe(before);
  const read=new Database(f.candidate,{readonly:true});try{expect(read.prepare("SELECT 1 FROM sqlite_schema WHERE name='personal_vault'").get()).toBeUndefined();}finally{read.close();}
 }finally{f.cleanup();}
});
it("UPGRADE.T11.391 a committed WAL cannot hide new rows behind an unchanged prepared main-file hash",()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-prepared-wal-")),home=join(root,"private");if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");ensurePrivateDirectory(home);
 const candidate=join(home,"candidate.sqlite"),source=join(home,"snapshot.sqlite");ensurePrivateSqlite(candidate);ensurePrivateSqlite(source);
 const prior=existingSqliteSidecarIdentities(candidate),db=new Database(candidate),journal=new UpgradeMaintenanceJournal(home);
 try{
  db.pragma("journal_mode=WAL");db.pragma("wal_autocheckpoint=0");db.exec("CREATE TABLE records(value TEXT); INSERT INTO records VALUES('PUBLIC captured')");db.pragma("wal_checkpoint(TRUNCATE)");finalizePrivateSqlite(candidate,prior);
  writeFileSync(source,readFileSync(candidate));const captured=hashRegularFileNoFollow(candidate).sha256;
  const operation=journal.begin({sourceDatabase:source,candidateDatabase:candidate,sourceSnapshotHash:captured,sourceRuntime:join(home,"old"),targetRuntime:join(home,"new"),sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64)});
  db.exec("INSERT INTO records VALUES('PUBLIC committed in WAL')");finalizePrivateSqlite(candidate,prior);
  expect(hashRegularFileNoFollow(candidate).sha256).toBe(captured);
  expect(()=>migratePreparedUpgrade(home,operation.id,0)).toThrow("pending SQLite sidecar data");
  expect(journal.get(operation.id)).toEqual(operation);expect(db.prepare("SELECT count(*) AS n FROM records").get()).toEqual({n:2});
 }finally{db.close();finalizePrivateSqlite(candidate,prior);journal.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
