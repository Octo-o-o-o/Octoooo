import {join,resolve} from "node:path";
import {inspectPersistentPath} from "./private-fs.js";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";

/** No body, path, owner identifier or credential crosses the native status
 * bridge. An existing corrupt journal is an error, never 'nothing pending'. */
export function pendingManagedUpgrade(home:string):{kind:"preparation"|"operation";id:string;revision:number;phase:string}|null{
 const root=resolve(home);if(!inspectPersistentPath(join(root,"upgrade-maintenance.sqlite")).exists)return null;
 const journal=new UpgradeMaintenanceJournal(root);
 try{
  const pending=journal.blockingOperation();if(!pending)return null;
  if(pending.kind==="preparation"){const preparation=journal.preparation(pending.id);return {...pending,revision:preparation.revision,phase:preparation.stage};}
  const operation=journal.get(pending.id);return {...pending,revision:operation.revision,phase:operation.phase};
 }finally{journal.close();}
}
