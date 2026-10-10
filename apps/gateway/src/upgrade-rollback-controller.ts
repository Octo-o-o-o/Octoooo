import Database from "better-sqlite3";
import {hashRegularFileNoFollow,assertSafeWritableFile,existingSqliteSidecarIdentities,finalizePrivateSqlite} from "./private-fs.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";
import {inspectUpgradeWrites} from "./upgrade-write-watermark.js";

/** Local owned supervisor only: the native caller separately proves its exact
 * candidate child stopped. A writer lease does not prove legacy writers exited.
 * No HTTP/config caller gets to supply an `unchanged` or `compatible` boolean. */
export function decideStoppedUpgradeRollback(home:string,id:string,revision:number){
  const journal=new UpgradeMaintenanceJournal(home);let source:RuntimeWriterLease|null=null,candidate:RuntimeWriterLease|null=null;
  try{
    const current=journal.get(id);if(current.revision!==revision)throw Error("Upgrade revision changed");
    assertSafeWritableFile(current.sourceDatabase);source=RuntimeWriterLease.acquire(current.sourceDatabase);
    if(!source)throw Error("Persistent original required");source.assertCurrent();
    if(hashRegularFileNoFollow(current.sourceDatabase).sha256!==current.sourceSnapshotHash)throw Error("Original snapshot changed; rollback refused");
    if(current.phase==="prepared")return journal.decideStoppedRollback(id,revision,"unknown");
    let evidence:"unchanged"|"changed"|"unknown"="unknown";
    // A held writer is an operational conflict, not evidence of clean data.
    assertSafeWritableFile(current.candidateDatabase);candidate=RuntimeWriterLease.acquire(current.candidateDatabase);
    if(!candidate)throw Error("Persistent candidate required");candidate.assertCurrent();
    if(current.checkpoint){
      const prior=existingSqliteSidecarIdentities(current.candidateDatabase),db=new Database(current.candidateDatabase,{readonly:true,fileMustExist:true});
      try{try{evidence=inspectUpgradeWrites(db,current.checkpoint);}catch{evidence="unknown";}finalizePrivateSqlite(current.candidateDatabase,prior);}finally{db.close();finalizePrivateSqlite(current.candidateDatabase,prior);}
    }
    source.assertCurrent();candidate.assertCurrent();
    return journal.decideStoppedRollback(id,revision,evidence);
  }finally{candidate?.close();source?.close();journal.close();}
}
