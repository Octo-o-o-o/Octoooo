import {join,resolve} from "node:path";
import {inspectPersistentPath} from "./private-fs.js";
import {RestoreMaintenanceJournal,type RestoreOperation} from "./restore-maintenance-journal.js";
/** Shared by installer start/describe/token/configuration. A missing journal is
 * the pre-supervisor layout; an existing invalid journal never falls back. */
export function resolveManagedRuntimeEnv(home:string,operationId?:string):string {
 const root=resolve(home);if(!inspectPersistentPath(join(root,"restore-maintenance.sqlite")).exists){if(operationId!==undefined)throw Error("恢复任务不存在");return join(root,"gateway.env");}
 const journal=new RestoreMaintenanceJournal(root);try{return journal.selectedEnv(operationId);}finally{journal.close();}
}
export function pendingManagedRestore(home:string):RestoreOperation|null {
 const root=resolve(home);if(!inspectPersistentPath(join(root,"restore-maintenance.sqlite")).exists)return null;
 const journal=new RestoreMaintenanceJournal(root);try{return journal.current();}finally{journal.close();}
}
