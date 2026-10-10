import Database from "better-sqlite3";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";
import {Store} from "./store.js";
import {PersonalVault} from "./adapters/sqlite/personal-vault.js";
import {PersonalExport} from "./adapters/sqlite/personal-export.js";
import {assertSafeWritableFile,ensurePrivateDirectory,ensurePrivateSqlite,existingSqliteSidecarIdentities,finalizePrivateSqlite,PrivateCreationTracker} from "./private-fs.js";

/** Local explicit recovery outlet. Only current records are exported, with the
 * existing explicit non-recovery-package footer. The original is never opened
 * by Store/Vault, no Gateway/action service runs, and unlocking affects a fresh
 * private copy only. Native transport must apply backpressure and show success
 * only after EOF; cancellation must call return()/dispose(). */
export async function openUpgradeReadOnlyRecords(home:string,id:string,revision:number,phrase:string,spaceId:string,format:"json"|"markdown",signal?:AbortSignal){
 const journal=new UpgradeMaintenanceJournal(home),tracker=new PrivateCreationTracker();
 let lease:RuntimeWriterLease|null=null,store:Store|undefined,vault:PersonalVault|undefined,exporter:PersonalExport|undefined;
  let stream:ReturnType<PersonalExport["stream"]>|undefined,closed=false;
 const active=()=>{if(signal?.aborted)throw Error("Read-only export cancelled");};
 let disposal:Promise<void>|undefined;
 const onAbort=()=>{void dispose().catch(()=>undefined);};
 const dispose=():Promise<void>=>disposal??=(async()=>{
  closed=true;signal?.removeEventListener("abort",onAbort);
  try{await stream?.body.return?.();}finally{try{exporter?.dispose();vault?.dispose();store?.close();}finally{lease?.close();journal.close();}}
  // Uses recorded identities; retention on identity change is reported by the
  // tracker, never replaced with recursive pathname deletion.
  tracker.cleanupOwnedFailClosed();
 })();
 try{
  active();const op=journal.get(id);if(op.phase!=="read_only"||op.revision!==revision)throw Error("Read-only recovery decision changed");
  assertSafeWritableFile(op.candidateDatabase);lease=RuntimeWriterLease.acquire(op.candidateDatabase);if(!lease)throw Error("Persistent recovery data required");
  const exports=join(resolve(home),"read-only-exports");ensurePrivateDirectory(exports);
  const directory=join(exports,randomUUID());ensurePrivateDirectory(directory,tracker);const copied=join(directory,"records.sqlite");ensurePrivateSqlite(copied,tracker);
  const prior=existingSqliteSidecarIdentities(op.candidateDatabase),source=new Database(op.candidateDatabase,{readonly:true,fileMustExist:true});
  try{await source.backup(copied,{progress:()=>{active();return 64;}});finalizePrivateSqlite(op.candidateDatabase,prior);}finally{source.close();finalizePrivateSqlite(op.candidateDatabase,prior);}
  active();lease.assertCurrent();if(journal.get(id).revision!==revision)throw Error("Read-only recovery changed during copy");
  store=new Store(copied,tracker);vault=new PersonalVault(store.database);await vault.unlock(phrase);active();
  exporter=new PersonalExport(store.database,vault);stream=exporter.stream(spaceId,format);
  signal?.addEventListener("abort",onAbort,{once:true});active();
  const body:AsyncIterableIterator<Buffer>={
   [Symbol.asyncIterator](){return this;},
   async next(){try{active();if(closed)throw Error("Recovery export closed");lease!.assertCurrent();if(journal.get(id).revision!==revision)throw Error("Read-only recovery changed");const result=await stream!.body.next();if(result.done)await dispose();return result;}catch(error){await dispose();throw error;}},
   async return(){await dispose();return {done:true,value:undefined};},
   async throw(error){await dispose();throw error;},
  };
  return {body,fileName:stream.fileName,recoveryPackage:false as const,retainedCopyDirectory:directory,dispose};
 }catch(error){try{await dispose();}catch(cleanupError){throw new AggregateError([error,cleanupError],"Read-only recovery failed and cleanup retained material",{cause:cleanupError});}throw error;}
}
