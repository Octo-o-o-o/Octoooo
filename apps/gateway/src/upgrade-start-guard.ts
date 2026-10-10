import Database from "better-sqlite3";
import {resolve} from "node:path";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";
import {existingSqliteSidecarIdentities,finalizePrivateSqlite} from "./private-fs.js";

/** Call under the database writer lease, BEFORE Store construction/migrations.
 * The native supervisor supplies this captured local binding; it never grants
 * authority through an HTTP request. Migration/export workers do not start a
 * Gateway and therefore have separate, narrower entry points. */
export function assertUpgradeGatewayStart(databasePath:string,binding?:{home:string;operationId:string}){
 if(databasePath===":memory:"){if(binding)throw Error("Upgrade requires persistent database");return;}
 const path=resolve(databasePath),prior=existingSqliteSidecarIdentities(path),db=new Database(path,{readonly:true,fileMustExist:true});
 let operationId:string|undefined;
 try{
  const table=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='anyvia_upgrade_write_watermark'").get();
  if(table){const row=db.prepare("SELECT operation_id FROM anyvia_upgrade_write_watermark WHERE singleton=1").get() as {operation_id:string}|undefined;if(!row)throw Error("Upgrade marker damaged");operationId=row.operation_id;}
  finalizePrivateSqlite(path,prior);
 }finally{db.close();finalizePrivateSqlite(path,prior);}
 if(!operationId&&!binding)return;
 if(!binding||operationId!==binding.operationId)throw Error("Upgrade runtime binding required");
 const journal=new UpgradeMaintenanceJournal(binding.home);
 try{const op=journal.get(binding.operationId);
  if(op.phase!=="live"||op.candidateDatabase!==path||!op.checkpoint||op.checkpoint.operationId!==operationId)throw Error("Upgrade maintenance blocks ordinary Gateway startup");
 }finally{journal.close();}
}
