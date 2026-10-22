import {fstatSync} from "./windows-private-fs.js";
import {BackupFileWork,backupWorkUsage,cleanBackupWork} from "./backup-file-work.js";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {pendingManagedRestore} from "./restore-runtime-selection.js";
import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {isAbsolute,join,resolve} from "node:path";
import type {GatewayConfig} from "./config.js";
import {createBackup,verifyBackup} from "./backup.js";
import {openBackup,sealBackup} from "./backup-cloud/envelope.js";
import {verifySnapshotRecoveryPhrase} from "./adapters/sqlite/personal-vault.js";
import {assertSafeReadableFile,copyRegularFileNoFollow,ensurePrivateDirectory,hashRegularFileNoFollow,writePrivateFileExclusive} from "./private-fs.js";

const maxBytes=1024*1024*1024;
function text(value:unknown,max=4096):string{if(typeof value!=="string"||!value||value.length>max||/[\r\n\0]/.test(value))throw Error("备份文件参数无效");return value;}
/** Local installer command, never an Owner HTTP filesystem capability. Input
 * arrives through stdin; phrases must never be accepted as argv or env. */
export async function backupFileCommand(home:string,config:GatewayConfig,input:unknown){
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("备份文件请求无效");
 const body=input as Record<string,unknown>,action=body.action;
 const allowed=action==="export"?["action","path","phrase","confirmation"]:action==="import"?["action","path","phrase","vaultPhrase"]:action==="inspect"?["action","path","vaultPhrase"]:[];
 if(!allowed.length||Object.keys(body).some(k=>!allowed.includes(k)))throw Error("未知备份文件操作");
 const path=text(body.path);if(!isAbsolute(path)||resolve(path)!==path)throw Error("请选择完整的本机文件路径");
 const signal=AbortSignal.timeout(15*60*1000),guard=()=>signal.throwIfAborted();
 const settings=config.personalBackupRuntime;if(!settings)throw Error("备份资源路径未配置");
 const jobs=join(home,"backup-file-jobs");const lease=acquireHomeMaintenanceLease(home);
 let tracker:BackupFileWork|undefined,keep:string|undefined;let completed=false;let failure:{error:unknown}|undefined;
 try {
 const usage=backupWorkUsage(jobs);if(usage.bytes>6*1024**3)throw Error("备份暂存不足，请先清理已完成任务");
 const work=join(jobs,randomUUID());ensurePrivateDirectory(work);tracker=new BackupFileWork(work);
 const io={temporaryTracker:tracker,verificationRoot:work,onRename:(from:string,to:string)=>tracker!.rename(from,to)};
 const envelope={verify:(path:string)=>{verifyBackup(path,io);},created:(path:string,fd:number)=>tracker!.recordFile(path,fstatSync(fd)),tracker};
 if(action==="export"){
  const phrase=text(body.phrase,1024);if(phrase!==body.confirmation)throw Error("两次备份文件口令不一致");
  const snapshot=await createBackup({DOTENV_CONFIG_PATH:settings.envFile,OCTO_DB_PATH:config.databasePath,OCTO_EVENT_LOG:config.eventLogPath,OCTO_DEVICES_PATH:config.providerInventoryPath,OCTO_BACKUP_DIR:join(work,"snapshots"),OCTO_BACKUP_KEEP:"365"},settings.resourcesRoot,io);
  // Publish only after a full decrypt/verify rehearsal. An existing user file is never overwritten.
  const sealed=await sealBackup(snapshot.backup,join(work,"export.avb"),phrase,maxBytes,signal,guard,envelope);
  await openBackup(sealed.path,join(work,"verification"),phrase,maxBytes,signal,guard,envelope);guard();
  copyRegularFileNoFollow(sealed.path,path);
  if(hashRegularFileNoFollow(path).sha256!==sealed.sha256)throw Error("保存后的备份文件校验失败");
  completed=true;return {status:"exported" as const,path,bytes:sealed.bytes,sha256:sealed.sha256,scope:"full-data-snapshot",credentials:"encrypted-historical-data-quarantined-on-restore",dataSnapshotAt:snapshot.dataSnapshotAt};
 }
 let source=path;
 if(action==="import"){
  if(assertSafeReadableFile(path).size>maxBytes)throw Error("备份文件超过 1 GiB 上限");
  const archive=join(work,"import.avb");copyRegularFileNoFollow(path,archive,{tracker});
  source=join(work,"snapshot");await openBackup(archive,source,text(body.phrase,1024),maxBytes,signal,guard,envelope);
 }
 verifyBackup(source,io);const database=join(source,"octoooo.sqlite"),before=hashRegularFileNoFollow(database).sha256;
 // Even a read-only SQLite open may create WAL sidecars. Never open the
 // authenticated source directly; phrase checking uses a separate private copy.
 const check=join(work,"phrase-check.sqlite");copyRegularFileNoFollow(database,check,{tracker});
 if(hashRegularFileNoFollow(check).sha256!==before)throw Error("口令检查副本与已验证恢复源不一致");
 const db=new Database(check,{readonly:true,fileMustExist:true});let vaultPresent:boolean;
 try{vaultPresent=await verifySnapshotRecoveryPhrase(db,typeof body.vaultPhrase==="string"?body.vaultPhrase:"");}finally{db.close();}
 guard();if(hashRegularFileNoFollow(database).sha256!==before)throw Error("验证期间恢复源已变化");verifyBackup(source,io);
 const receipt={status:"verified" as const,activationSourceDirectory:source,databaseSha256:before,vaultPhraseVerified:vaultPresent,sourceFreshness:"unknown",mode:"replace",oldAuthorizations:"quarantined"};
 writePrivateFileExclusive(join(work,"receipt.json"),JSON.stringify(receipt));keep=action==="import"?source:undefined;completed=true;return receipt;
 } catch(error) {failure={error};throw error;} finally {try{if(tracker)finishBackupWork(tracker,keep,completed,failure);}finally{try{tracker?.close();}finally{lease.close();}}}
}
export function cleanupBackupFile(home:string,id:string){if(!/^[a-f0-9-]{36}$/.test(id))throw Error("任务标识无效");const lease=acquireHomeMaintenanceLease(home);try{if(pendingManagedRestore(home))throw Error("恢复任务仍在使用暂存，请先完成或回退");return cleanBackupWork(join(home,"backup-file-jobs",id));}finally{lease.close();}}

function finishBackupWork(tracker:BackupFileWork,keep:string|undefined,completed:boolean,failure:{error:unknown}|undefined):void{
 let cleanupFailure:{error:unknown}|undefined;
 try{const cleanup=tracker.release(keep);writePrivateFileExclusive(join(tracker.directory,"cleanup.json"),JSON.stringify({...cleanup,completed,retainedSource:keep??null}));if(cleanup.pending.length)throw Error("备份操作结束，部分临时内容未能释放，请检查本机 backup-file-jobs 清理记录");}
 catch(error){cleanupFailure={error};}
 if(cleanupFailure){if(failure)throw new AggregateError([failure.error,cleanupFailure.error],"备份操作与暂存清理均未完成",{cause:failure.error});throw cleanupFailure.error;}
}
