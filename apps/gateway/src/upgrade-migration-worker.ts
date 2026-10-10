import {Store} from "./store.js";
import {PersonalVault} from "./adapters/sqlite/personal-vault.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";
import {installUpgradeWriteWatermark} from "./upgrade-write-watermark.js";
import {assertSafeWritableFile,hashRegularFileNoFollow,inspectPersistentPath} from "./private-fs.js";
import {lstatSync} from "node:fs";
/** Runs inside the captured target runtime only. No Gateway, listeners,
 * connectors, outbox or vault unlock are started by schema migration. The
 * controller must verify the target package before launching this worker. */
export function migratePreparedUpgrade(home:string,id:string,revision:number){
 const journal=new UpgradeMaintenanceJournal(home);let lease:RuntimeWriterLease|null=null,sourceLease:RuntimeWriterLease|null=null,store:Store|undefined;
 try{
  const current=journal.get(id);if(current.revision!==revision||current.phase!=="prepared")throw Error("Upgrade migration state changed");
  assertSafeWritableFile(current.candidateDatabase);lease=RuntimeWriterLease.acquire(current.candidateDatabase);if(!lease)throw Error("Persistent migration database required");
  assertSafeWritableFile(current.sourceDatabase);sourceLease=RuntimeWriterLease.acquire(current.sourceDatabase);if(!sourceLease)throw Error("Persistent final snapshot required");
  // The prepared candidate must still be the exact, standalone final snapshot.
  // Hashing only a main database with committed WAL would certify stale bytes.
  // Never open Store (which writes migrations) before this evidence is checked.
  for(const path of [current.sourceDatabase,current.candidateDatabase]){
   for(const suffix of ["-wal","-journal"]){const sidecar=path+suffix;if(inspectPersistentPath(sidecar).exists){assertSafeWritableFile(sidecar);if(lstatSync(sidecar).size!==0)throw Error("Prepared upgrade has pending SQLite sidecar data");}}
   if(hashRegularFileNoFollow(path).sha256!==current.sourceSnapshotHash)throw Error("Prepared upgrade differs from captured final snapshot");
  }
  lease.assertCurrent();sourceLease.assertCurrent();
  const pending=journal.migrating(id,revision);
  store=new Store(current.candidateDatabase);lease.assertCurrent();
  // Personal domain migrations live in the Vault constructor, outside Store.
  // Its startup boundary invalidation is completed before capturing the zero
  // write checkpoint. No phrase, unlock or external service is involved.
  const vault=new PersonalVault(store.database);vault.dispose();
  const checkpoint=installUpgradeWriteWatermark(store.database,id);
  store.close();store=undefined;lease.assertCurrent();
  return journal.migrated(id,pending.revision,checkpoint);
 }finally{try{store?.close();}finally{try{lease?.close();}finally{try{sourceLease?.close();}finally{journal.close();}}}}
}
