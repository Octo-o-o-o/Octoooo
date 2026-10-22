import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {UpgradeMaintenanceJournal} from "./upgrade-maintenance-journal.js";
import {inspectPersistentPath} from "./private-fs.js";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {loadConfig} from "./config.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {readPrivateFileSync} from "./private-fs.js";
import {RestoreMaintenanceJournal,type RestoreOperation,type RestoreRequest} from "./restore-maintenance-journal.js";
import {PreparedRestoreController} from "./prepared-restore-controller.js";
import {verifyRestoredGateway} from "./verify-restored-gateway.js";
import {RuntimeCombinationJournal} from "./runtime-combination-journal.js";
import {stageRestoredRuntimeCombination,commitRestoredRuntimeCombination,rollbackRestoredRuntimeCombination,type CurrentBootstrapEvidence} from "./runtime-combination-restore.js";
import type {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {loadDesktopTls} from "./desktop-tls.js";
const digest=(text:string)=>createHash("sha256").update(text).digest("hex");
const view=(op:RestoreOperation)=>({id:op.id,revision:op.revision,phase:op.phase});
function configAt(home:string,root:string,envFile:string){const saved=loadRuntimeEnvFile(envFile);if(!saved)throw Error("原配置不存在");return loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(home,"logs","events.jsonl"),OCTO_DEVICES_PATH:saved.OCTO_DEVICES_PATH??join(root,"devices.yaml")},home,{envFile});}
/** Local installer-only commands. No HTTP route imports this module.
 * originalExitObserved is the native host's attestation from its owned process
 * handle. It is never inferred from port availability or lease acquisition. */
async function restoreMaintenanceCommandUnderLease(command:string,home:string,root:string,input:unknown,maintenance:RuntimeWriterLease,source?:CurrentBootstrapEvidence):Promise<unknown>{
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("本机恢复请求格式无效");const body=input as Record<string,unknown>;
 const journal=new RestoreMaintenanceJournal(home);
 try{
  if(command==="restore-begin"){
   if(source){const combinations=new RuntimeCombinationJournal(home);try{combinations.selectedForVerification();}finally{combinations.close();}}
   const fields=["backupDirectory","expectedInstance","originalProcessId","originalExitObserved","expectedBackupDatabaseHash"];
   if(Object.keys(body).some(key=>!fields.includes(key))||typeof body.backupDirectory!=="string"||typeof body.expectedInstance!=="string"||typeof body.originalProcessId!=="number"||body.originalExitObserved!==true)throw Error("需要原本机监督器明确记录退出的子进程");
   const config=configAt(home,root,journal.selectedEnv());if(digest(config.ownerToken)!==body.expectedInstance)throw Error("原实例凭据身份已变化");
   // This checks participating writers in addition to the native exit proof.
   const controller=new PreparedRestoreController(home,config,body.expectedInstance);try{return view(controller.journal.begin(body as unknown as RestoreRequest));}finally{controller.close();}
  }
  if(Object.keys(body).some(key=>!["id","revision"].includes(key))||typeof body.id!=="string"||!Number.isSafeInteger(body.revision)||Number(body.revision)<0)throw Error("恢复任务版本无效");
  const operation=journal.get(body.id);if(operation.revision!==body.revision)throw Error("恢复任务已变化，请重读核对");
  const request=journal.request(operation.id);
  if(command==="restore-verify"){
   if(operation.phase!=="started")throw Error("恢复尚未进入受监督启动阶段");const config=configAt(home,root,journal.selectedEnv(operation.id));
   const tls=loadDesktopTls(home);
   await verifyRestoredGateway(`${tls?"https":"http"}://${config.host}:${config.port}`,config.ownerToken,journal.identity(operation.id),undefined,tls);
   return view(journal.verified(operation.id,operation.revision));
  }
  if(hashPrevious(operation)!==operation.previousHash)throw Error("原配置已变化，停止恢复操作");
  const config=configAt(home,root,operation.previousEnv),controller=new PreparedRestoreController(home,config,request.expectedInstance);let controllerClosed=false;
  try{
   if(command==="restore-prepare"){
    let op=operation;if(op.phase==="preparing")op=controller.prepare(request.backupDirectory,{id:op.id,revision:op.revision});
    if(source&&(op.phase==="prepared"||op.phase==="selected")){
     controller.close();controllerClosed=true;
     const combinations=new RuntimeCombinationJournal(home);let intent;try{
      intent=combinations.pending();const previous=combinations.current();if(!previous)throw Error("Original runtime combination missing");
      if(intent&&(intent.combination.origin.kind!=="restore"||intent.combination.origin.operationId!==op.id))throw Error("Different runtime transition remains pending");
      if(!intent&&op.phase==="prepared")intent=stageRestoredRuntimeCombination(home,op.id,op.revision,previous.id,source,maintenance);
      if(intent)commitRestoredRuntimeCombination(home,intent.id,intent.revision,source,maintenance);
      const selected=combinations.selectedForVerification();if(selected.combination.origin.kind!=="restore"||selected.combination.origin.operationId!==op.id||selected.combination.env.path!==op.candidateEnv)throw Error("Restored runtime combination was not selected");
     }finally{combinations.close();}
     op=journal.get(op.id);
    }else if(op.phase==="prepared")op=controller.select(op.id,op.revision);
    if(op.phase==="selected")op=journal.started(op.id,op.revision);
    if(op.phase!=="started")throw Error("恢复任务不能继续准备");return view(op);
   }
   if(command==="restore-rollback"){
    if(source){controller.close();controllerClosed=true;return view(rollbackRestoredRuntimeCombination(home,operation.id,operation.revision,source,maintenance));}
    return view(controller.journal.rollbackBeforeStart(operation.id,operation.revision));
   }
   throw Error("未知本机恢复操作");
  }finally{if(!controllerClosed)controller.close();}
 }finally{journal.close();}
}
function hashPrevious(operation:RestoreOperation):string{return digest(readPrivateFileSync(operation.previousEnv));}

/** Both restoration and upgrade commands use the same independent home lease.
 * It serializes selection decisions, not the business database transaction. */
export async function restoreMaintenanceCommand(command:string,home:string,root:string,input:unknown,source?:CurrentBootstrapEvidence):Promise<unknown>{
 const maintenance=acquireHomeMaintenanceLease(home);
 try{
  if(inspectPersistentPath(join(home,"upgrade-maintenance.sqlite")).exists){
   const upgrade=new UpgradeMaintenanceJournal(home);
   try{if(upgrade.blockingOperation())throw Error("升级维护尚未完成；不能同时选择恢复资料库");}finally{upgrade.close();}
  }
  if(inspectPersistentPath(join(home,"runtime-selection.sqlite")).exists&&!source)throw Error("Current native runtime combination evidence is required");
  maintenance.assertCurrent();return await restoreMaintenanceCommandUnderLease(command,home,root,input,maintenance,source);
 }finally{maintenance.close();}
}
