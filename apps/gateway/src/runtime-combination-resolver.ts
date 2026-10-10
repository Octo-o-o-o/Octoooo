import {createHash} from "node:crypto";
import {join,resolve} from "node:path";
import {inspectPersistentPath,readPrivateFileSync} from "./private-fs.js";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {RestoreMaintenanceJournal} from "./restore-maintenance-journal.js";
import {RuntimeCombinationJournal} from "./runtime-combination-journal.js";
import {pendingManagedRestore,resolveManagedRuntimeEnv} from "./restore-runtime-selection.js";
import {pendingManagedUpgrade} from "./upgrade-maintenance-status.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {loadConfig} from "./config.js";
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");

/** Resolves only an imported selection of the currently executing bootstrap.
 * Caller obtains both bootstrap arguments from its own installed image, never
 * IPC, env or release-provided claims. This does not authorize another runtime.
 * The future W15 release verifier must be independently wired before any
 * `release` selection can execute. A restored bootstrap may be selected only
 * after verification or for the exact native-owned started operation; that
 * narrow path still returns no target-execution trust. Invalid ledgers never fall back
 * to the legacy env pointer. The caller still needs the business writer lease. */
export function resolveImportedBootstrapCombination(home:string,bootstrapRoot:string,bootstrapManifest:string,sourceObservationManifest?:string,restoreOperation?:string){
 const root=resolve(home);if(!inspectPersistentPath(join(root,"runtime-selection.sqlite")).exists)return null;
 const maintenance=acquireHomeMaintenanceLease(root);let journal:RuntimeCombinationJournal|undefined;
 try{
  if(pendingManagedUpgrade(root))throw Error("Runtime maintenance is unfinished");
  const pendingRestore=pendingManagedRestore(root);
  journal=new RuntimeCombinationJournal(root);const selected=journal.selectedForVerification(),combination=selected.combination;
  if(combination.runtime.kind!=="bundled-bootstrap")throw Error("Trusted release verification is unavailable; target execution refused");
  if(combination.origin.kind==="legacy-restore"){
   if(pendingRestore||restoreOperation!==undefined)throw Error("Runtime maintenance is unfinished");
  }else if(combination.origin.kind==="restore"){
   const restore=new RestoreMaintenanceJournal(root);try{
    const op=restore.get(combination.origin.operationId),link=restore.selectionLink(op.id);
    if(link.intentId!==selected.id||link.digest!==selected.digest||link.operationRevision!==combination.origin.revision||op.candidateEnv!==combination.env.path||op.candidateHash!==combination.env.sha256)throw Error("Restored runtime combination linkage changed");
    if(op.phase==="started"){
     if(restoreOperation!==op.id||pendingRestore?.id!==op.id)throw Error("Supervised restored startup requires its original operation");
    }else if(op.phase!=="verified"||pendingRestore||restoreOperation!==undefined)throw Error("Restored runtime has not been verified");
   }finally{restore.close();}
  }else if(combination.origin.kind==="configuration"){
   if(pendingRestore||restoreOperation!==undefined||combination.origin.revision!==0||combination.env.path!==join(root,"configurations",combination.origin.operationId,"gateway.env")||!selected.previousId)throw Error("Configuration selection linkage changed");
   const previous=journal.get(selected.previousId),restore=new RestoreMaintenanceJournal(root);try{
    const fact=restore.configurationLink(selected.id),exact={...previous.combination,env:combination.env,origin:combination.origin};
    if(previous.phase!=="committed"||JSON.stringify(exact)!==JSON.stringify(combination)||fact.digest!==selected.digest||fact.previousEnv!==previous.combination.env.path||fact.previousHash!==previous.combination.env.sha256||fact.candidateEnv!==combination.env.path||fact.candidateHash!==combination.env.sha256)throw Error("Configuration selection linkage changed");
   }finally{restore.close();}
  }else if(combination.origin.kind==="rollback"){
   if(pendingRestore||restoreOperation!==undefined||!selected.previousId)throw Error("Rollback selection linkage changed");
   const restore=new RestoreMaintenanceJournal(root);try{
    const op=restore.get(combination.origin.operationId),fact=restore.rollbackLink(op.id),prior=journal.get(selected.previousId);
    const restored=prior.combination.origin.kind==="restore"&&prior.combination.origin.operationId===op.id;
    const original=restored&&prior.previousId?journal.get(prior.previousId):prior;
    const exact={...original.combination,origin:combination.origin};
    if(original.phase!=="committed"||prior.phase!=="committed"||fact.intentId!==selected.id||fact.digest!==selected.digest||fact.operationRevision!==combination.origin.revision||op.revision!==combination.origin.revision||original.combination.env.path!==op.previousEnv||original.combination.env.sha256!==op.previousHash||JSON.stringify(exact)!==JSON.stringify(combination))throw Error("Rollback source fact changed");
   }finally{restore.close();}
  }else throw Error("Runtime upstream journal linkage is not supported yet");
  if(combination.runtime.root!==resolve(bootstrapRoot)||combination.runtime.manifestSha256!==bootstrapManifest||combination.runtime.manifestPath!==(sourceObservationManifest??join(resolve(bootstrapRoot),"manifest.json")))throw Error("Selected bootstrap does not match the currently executing image");
  const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
  if(combination.runtime.tupleDigest!==digest(JSON.stringify(tuple)))throw Error("Selected bootstrap ABI tuple changed");
  verifyUpgradeRuntime(bootstrapRoot,bootstrapManifest,tuple,sourceObservationManifest);
  if(resolveManagedRuntimeEnv(root,restoreOperation)!==combination.env.path||digest(readPrivateFileSync(combination.env.path))!==combination.env.sha256)throw Error("Imported original configuration changed");
  const saved=loadRuntimeEnvFile(combination.env.path);if(!saved)throw Error("Selected original configuration missing");
  const config=loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(root,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(root,"logs","events.jsonl")},root,{envFile:combination.env.path});
  if(config.databasePath!==combination.data.database||config.eventLogPath!==combination.data.events||config.databasePath+".attachments"!==combination.data.attachments)throw Error("Selected data combination changed");
  maintenance.assertCurrent();
  return {selectionId:selected.id,envFile:combination.env.path,bootstrapRoot:combination.runtime.root,targetExecutionAuthorized:false as const};
 }finally{try{journal?.close();}finally{maintenance.close();}}
}
