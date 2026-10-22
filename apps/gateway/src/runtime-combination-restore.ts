import {createHash} from "node:crypto";
import {dirname,join} from "node:path";
import {useHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {RuntimeCombinationJournal,type RuntimeSelectionIntent} from "./runtime-combination-journal.js";
import {RestoreMaintenanceJournal,type RestoreOperation} from "./restore-maintenance-journal.js";
import {PreparedRestoreController} from "./prepared-restore-controller.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {pendingManagedUpgrade} from "./upgrade-maintenance-status.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
import {hashRegularFileNoFollow,readPrivateFileSync} from "./private-fs.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {loadConfig} from "./config.js";
import {verifyPreparedRestoreReceipt} from "./prepared-restore-receipt.js";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
export interface CurrentBootstrapEvidence {root:string;manifestSha256:string;manifestPath?:string;}
function config(home:string,path:string){const saved=loadRuntimeEnvFile(path);if(!saved)throw Error("Selected configuration missing");return loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(home,"logs","events.jsonl")},home,{envFile:path});}
function bootstrap(selected:RuntimeSelectionIntent,source:CurrentBootstrapEvidence){
 const runtime=selected.combination.runtime;
 if(runtime.kind!=="bundled-bootstrap"||runtime.root!==source.root||runtime.manifestSha256!==source.manifestSha256||runtime.manifestPath!==(source.manifestPath??join(source.root,"manifest.json")))throw Error("Current owned bootstrap differs; release execution is unavailable");
 const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
 if(runtime.tupleDigest!==hash(JSON.stringify(tuple)))throw Error("Current bootstrap ABI changed");
 verifyUpgradeRuntime(source.root,source.manifestSha256,tuple,source.manifestPath);
}
function original(selected:RuntimeSelectionIntent,op:RestoreOperation){if(selected.combination.mode!=="run"||selected.combination.env.path!==op.previousEnv||selected.combination.env.sha256!==op.previousHash||hash(readPrivateFileSync(op.previousEnv))!==op.previousHash)throw Error("Original runtime selection changed");}
function candidate(home:string,op:RestoreOperation){
 if(!op.candidateHash||hash(readPrivateFileSync(op.candidateEnv))!==op.candidateHash)throw Error("Restored configuration changed");
 const next=config(home,op.candidateEnv),database=join(dirname(op.candidateEnv),"data","octoooo.sqlite");
 if(next.databasePath!==database||next.eventLogPath!==join(dirname(database),"events.jsonl"))throw Error("Restored data paths changed");
 return next;
}
/** Native-supervisor internal metadata bridge. Source evidence must come from
 * the executing bootstrap, never Owner JSON. The existing restore request still
 * requires exact owned-child exit proof. Neither phase returns execution trust.
 * A crash between these calls leaves a durable pending combination. */
export function stageRestoredRuntimeCombination(home:string,operationId:string,revision:number,expectedSelectionId:string,source:CurrentBootstrapEvidence,maintenance?:RuntimeWriterLease){
 const lease=useHomeMaintenanceLease(home,maintenance);let combinations:RuntimeCombinationJournal|undefined,restore:RestoreMaintenanceJournal|undefined,controller:PreparedRestoreController|undefined;
 try{
  if(pendingManagedUpgrade(home))throw Error("Upgrade maintenance pending");
  combinations=new RuntimeCombinationJournal(home);const selected=combinations.selectedForVerification();if(selected.id!==expectedSelectionId)throw Error("Original selection CAS changed");bootstrap(selected,source);
  restore=new RestoreMaintenanceJournal(home);const op=restore.get(operationId);if(op.revision!==revision||op.phase!=="prepared")throw Error("Original restore revision changed");original(selected,op);
  const request=restore.request(op.id);controller=new PreparedRestoreController(home,config(home,op.previousEnv),request.expectedInstance);
  const next=candidate(home,op);lease.assertCurrent();
  return combinations.stage(selected.id,{...selected.combination,env:{path:op.candidateEnv,sha256:op.candidateHash!},data:{database:next.databasePath,events:next.eventLogPath,attachments:next.databasePath+".attachments"},origin:{kind:"restore",operationId:op.id,revision:op.revision+1},mode:"run"});
 }finally{try{controller?.close();}finally{try{restore?.close();}finally{try{combinations?.close();}finally{if(!maintenance)lease.close();}}}}
}
/** Resume only the captured pending intent. Never replace its expected revision
 * with today's state. The source journal link is read from SQLite, not supplied
 * as a claimed digest. Selection does not say native health is verified. */
export function commitRestoredRuntimeCombination(home:string,intentId:string,intentRevision:number,source:CurrentBootstrapEvidence,maintenance?:RuntimeWriterLease){
 const lease=useHomeMaintenanceLease(home,maintenance);let combinations:RuntimeCombinationJournal|undefined,restore:RestoreMaintenanceJournal|undefined,controller:PreparedRestoreController|undefined,staged:RuntimeWriterLease|undefined;
 try{
  if(pendingManagedUpgrade(home))throw Error("Upgrade maintenance pending");
  combinations=new RuntimeCombinationJournal(home);const intent=combinations.get(intentId),previous=combinations.current();
  if(intent.phase!=="pending"||intent.revision!==intentRevision||combinations.pending()?.id!==intent.id||!previous||previous.id!==intent.previousId||intent.combination.origin.kind!=="restore")throw Error("Captured combination intent changed");bootstrap(previous,source);
  restore=new RestoreMaintenanceJournal(home);let op=restore.get(intent.combination.origin.operationId);original(previous,op);
  const request=restore.request(op.id);controller=new PreparedRestoreController(home,config(home,op.previousEnv),request.expectedInstance);
  const next=candidate(home,op);
  const exact={...previous.combination,env:{path:op.candidateEnv,sha256:op.candidateHash!},data:{database:next.databasePath,events:next.eventLogPath,attachments:next.databasePath+".attachments"},origin:{kind:"restore",operationId:op.id,revision:intent.combination.origin.revision},mode:"run"};
  if(JSON.stringify(exact)!==JSON.stringify(intent.combination))throw Error("Captured restore combination differs");
  if(op.phase==="prepared"&&op.revision+1===intent.combination.origin.revision)op=controller.select(op.id,op.revision,{intentId:intent.id,digest:intent.digest});
  if(op.phase!=="selected"||op.revision!==intent.combination.origin.revision)throw Error("Original restore selection phase changed");
  const link=restore.selectionLink(op.id);if(link.intentId!==intent.id||link.digest!==intent.digest||link.operationRevision!==op.revision)throw Error("Original selection linkage changed");
  staged=RuntimeWriterLease.acquire(next.databasePath)??undefined;if(!staged)throw Error("Restored data has no persistent lease");
  if(hashRegularFileNoFollow(next.databasePath).sha256!==op.preparedDatabaseHash)throw Error("Restored data changed before combination publication");
  verifyPreparedRestoreReceipt(dirname(next.databasePath),loadRuntimeEnvFile(op.candidateEnv)?.OCTO_RESTORE_RECEIPT_SHA256);
  staged.assertCurrent();lease.assertCurrent();return combinations.commitLinked(intent.id,intentRevision,link.digest);
 }finally{try{staged?.close();}finally{try{controller?.close();}finally{try{restore?.close();}finally{try{combinations?.close();}finally{if(!maintenance)lease.close();}}}}}
}

/** Explicit pre-start rollback; a persisted source fact precedes final pointer
 * publication. Crashes leave the same pending intent and cannot authorize a
 * different source revision. No restored data or runtime files are removed. */
export function rollbackRestoredRuntimeCombination(home:string,operationId:string,revision:number,source:CurrentBootstrapEvidence,maintenance?:RuntimeWriterLease){
 const lease=useHomeMaintenanceLease(home,maintenance);let combinations:RuntimeCombinationJournal|undefined,restore:RestoreMaintenanceJournal|undefined,controller:PreparedRestoreController|undefined,staged:RuntimeWriterLease|undefined;
 try{
  if(pendingManagedUpgrade(home))throw Error("Upgrade maintenance pending");
  combinations=new RuntimeCombinationJournal(home);restore=new RestoreMaintenanceJournal(home);
  let op=restore.get(operationId);if(op.revision!==revision||!["preparing","prepared","selected","rolled_back"].includes(op.phase))throw Error("Original rollback revision or phase changed; data retained");
  const selected=combinations.current();if(!selected)throw Error("Original runtime selection missing");bootstrap(selected,source);
  const selectedRestore=selected.combination.origin.kind==="restore"&&selected.combination.origin.operationId===op.id;
  const previous=selectedRestore&&selected.previousId?combinations.get(selected.previousId):selected;
  if(previous.phase!=="committed")throw Error("Original runtime selection is not committed");original(previous,op);bootstrap(previous,source);
  if(selectedRestore&&op.phase!=="rolled_back"){const fact=restore.selectionLink(op.id);if(fact.intentId!==selected.id||fact.digest!==selected.digest||fact.operationRevision!==selected.combination.origin.revision)throw Error("Original restore selection linkage changed");}
  const request=restore.request(op.id);controller=new PreparedRestoreController(home,config(home,op.previousEnv),request.expectedInstance);
  let intent=combinations.pending();
  if(!intent){
   if(op.phase==="rolled_back")throw Error("Completed rollback has no captured pending intent");
   intent=combinations.stage(selected.id,{...previous.combination,origin:{kind:"rollback",operationId:op.id,revision:op.revision+1}});
  }
  if(intent.previousId!==selected.id||intent.combination.origin.operationId!==op.id)throw Error("Different runtime transition remains pending");
  const abort=intent.combination.origin.kind==="restore";
  if(abort){
   if(selectedRestore)throw Error("Pending restore does not belong to the original selection");
   const next=candidate(home,op),exact={...previous.combination,env:{path:op.candidateEnv,sha256:op.candidateHash!},data:{database:next.databasePath,events:next.eventLogPath,attachments:next.databasePath+".attachments"},origin:intent.combination.origin,mode:"run"};
   if(JSON.stringify(exact)!==JSON.stringify(intent.combination))throw Error("Pending restore combination changed");
  }else{
   const exact={...previous.combination,origin:{kind:"rollback",operationId:op.id,revision:op.phase==="rolled_back"?op.revision:op.revision+1}};
   if(JSON.stringify(exact)!==JSON.stringify(intent.combination))throw Error("Captured rollback combination changed");
  }
  // A participating new-data writer must also be stopped. This lease does not
  // replace the original native owned-child proof persisted by begin().
  if(op.candidateHash){const next=candidate(home,op);staged=RuntimeWriterLease.acquire(next.databasePath)??undefined;if(!staged)throw Error("Restored data writer is not stopped");}
  lease.assertCurrent();
  if(op.phase!=="rolled_back")op=restore.rollbackBeforeStart(op.id,op.revision,{intentId:intent.id,digest:intent.digest});
  const fact=restore.rollbackLink(op.id);if(fact.intentId!==intent.id||fact.digest!==intent.digest||fact.operationRevision!==op.revision||restore.selectedEnv()!==op.previousEnv)throw Error("Original rollback journal linkage changed");
  if(abort)combinations.abortLinked(intent.id,intent.revision,fact.digest);else combinations.commitLinked(intent.id,intent.revision,fact.digest);
  return op;
 }finally{try{staged?.close();}finally{try{controller?.close();}finally{try{restore?.close();}finally{try{combinations?.close();}finally{if(!maintenance)lease.close();}}}}}
}

/** Read-only discovery for the native maintenance screen. A terminal source
 * operation remains visible while its exact combination publication is pending;
 * this function never supplies a startup or execution permit. */
export function pendingRestoreCombinationPublication(home:string):RestoreOperation|null{
 const lease=useHomeMaintenanceLease(home);let combinations:RuntimeCombinationJournal|undefined,restore:RestoreMaintenanceJournal|undefined;
 try{combinations=new RuntimeCombinationJournal(home);const pending=combinations.pending();if(!pending||!["restore","rollback"].includes(pending.combination.origin.kind))return null;
  restore=new RestoreMaintenanceJournal(home);const op=restore.get(pending.combination.origin.operationId);
  if(op.phase!=="rolled_back")return op;
  const fact=restore.rollbackLink(op.id);if(fact.intentId!==pending.id||fact.digest!==pending.digest||fact.operationRevision!==op.revision)throw Error("Rollback publication source linkage changed");
  lease.assertCurrent();return op;
 }finally{try{restore?.close();}finally{try{combinations?.close();}finally{lease.close();}}}
}
