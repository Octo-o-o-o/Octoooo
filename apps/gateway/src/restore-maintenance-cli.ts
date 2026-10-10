import {createHash} from "node:crypto";
import {join} from "node:path";
import {loadConfig} from "./config.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {readPrivateFileSync} from "./private-fs.js";
import {RestoreMaintenanceJournal,type RestoreOperation,type RestoreRequest} from "./restore-maintenance-journal.js";
import {PreparedRestoreController} from "./prepared-restore-controller.js";
import {verifyRestoredGateway} from "./verify-restored-gateway.js";
const digest=(text:string)=>createHash("sha256").update(text).digest("hex");
const view=(op:RestoreOperation)=>({id:op.id,revision:op.revision,phase:op.phase});
function configAt(home:string,root:string,envFile:string){const saved=loadRuntimeEnvFile(envFile);if(!saved)throw Error("原配置不存在");return loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(home,"logs","events.jsonl"),OCTO_DEVICES_PATH:saved.OCTO_DEVICES_PATH??join(root,"devices.yaml")},home,{envFile});}
/** Local installer-only commands. No HTTP route imports this module.
 * originalExitObserved is the native host's attestation from its owned process
 * handle. It is never inferred from port availability or lease acquisition. */
export async function restoreMaintenanceCommand(command:string,home:string,root:string,input:unknown):Promise<unknown>{
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("本机恢复请求格式无效");const body=input as Record<string,unknown>;
 const journal=new RestoreMaintenanceJournal(home);
 try{
  if(command==="restore-begin"){
   const fields=["backupDirectory","expectedInstance","originalProcessId","originalExitObserved"];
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
   await verifyRestoredGateway(`http://${config.host}:${config.port}`,config.ownerToken,journal.identity(operation.id));
   return view(journal.verified(operation.id,operation.revision));
  }
  if(hashPrevious(operation)!==operation.previousHash)throw Error("原配置已变化，停止恢复操作");
  const config=configAt(home,root,operation.previousEnv),controller=new PreparedRestoreController(home,config,request.expectedInstance);
  try{
   if(command==="restore-prepare"){
    let op=operation;if(op.phase==="preparing")op=controller.prepare(request.backupDirectory,{id:op.id,revision:op.revision});
    if(op.phase==="prepared")op=controller.select(op.id,op.revision);
    if(op.phase==="selected")op=controller.journal.started(op.id,op.revision);
    if(op.phase!=="started")throw Error("恢复任务不能继续准备");return view(op);
   }
   if(command==="restore-rollback")return view(controller.journal.rollbackBeforeStart(operation.id,operation.revision));
   throw Error("未知本机恢复操作");
  }finally{controller.close();}
 }finally{journal.close();}
}
function hashPrevious(operation:RestoreOperation):string{return digest(readPrivateFileSync(operation.previousEnv));}
