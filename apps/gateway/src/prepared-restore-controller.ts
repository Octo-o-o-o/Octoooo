import Database from "better-sqlite3";
import {createHash,randomBytes} from "node:crypto";
import {dirname,join,resolve} from "node:path";
import {parse as parseEnv} from "dotenv";
import type {GatewayConfig} from "./config.js";
import {prepareRestore,verifyBackup} from "./backup.js";
import {verifyPreparedRestoreReceipt} from "./prepared-restore-receipt.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {RestoreMaintenanceJournal,type RestoreOperation,type RestoredIdentity,type RestoreSelectionLink} from "./restore-maintenance-journal.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,readPrivateFileSync,hashRegularFileNoFollow,assertSafeWritableFile} from "./private-fs.js";
const digest=(text:string)=>createHash("sha256").update(text).digest("hex");
function entry(key:string,value:string):string{
 if(/[\r\n\0]/u.test(value))throw Error("恢复配置包含不支持的换行或空字符");
 for(const text of [`${key}='${value}'`,`${key}=\`${value}\``,`${key}=${value}`])if(parseEnv(text)[key]===value)return text;
 throw Error("恢复配置路径无法安全编码");
}
/** Native supervisor plumbing, not an Owner HTTP capability. The caller must
 * separately prove its exact owned child exited. Acquiring this lease alone
 * cannot rule out a legacy writer that does not implement writer leases. */
export class PreparedRestoreController {
 readonly journal:RestoreMaintenanceJournal;
 private lease:RuntimeWriterLease;
 constructor(readonly home:string,private config:GatewayConfig,expectedInstance:string){
  if(config.host!=="127.0.0.1"||config.port<1||digest(config.ownerToken)!==expectedInstance)throw Error("恢复只允许已核对身份的本机实例");
  const lease=RuntimeWriterLease.acquire(config.databasePath);if(!lease)throw Error("临时资料库不支持本机替换恢复");this.lease=lease;
  try{this.journal=new RestoreMaintenanceJournal(resolve(home));}catch(error){lease.close();throw error;}
 }
 close():void{try{this.journal.close();}finally{this.lease.close();}}
 prepare(backup:string,existing?:{id:string;revision:number}):RestoreOperation{
  this.lease.assertCurrent();verifyBackup(backup);let operation=existing?this.journal.get(existing.id):this.journal.begin();
  if(existing&&(operation.phase!=="preparing"||operation.revision!==existing.revision))throw Error("恢复任务已变化");
  if(existing){const request=this.journal.request(existing.id);if(resolve(request.backupDirectory)!==resolve(backup)||request.expectedInstance!==digest(this.config.ownerToken))throw Error("恢复请求与原实例身份不一致");}
  // Every attempt has a new immutable directory. Failed attempts are retained
  // for diagnosis; they are neither silently reused nor pathname-deleted.
  const root=dirname(operation.candidateEnv),data=join(root,"data");ensurePrivateDirectory(root);
  prepareRestore(backup,data);this.lease.assertCurrent();
  const metadata=JSON.parse(readPrivateFileSync(join(data,"restore.json"))) as {database_sha256?:string;source_database_sha256?:string;requires_pairing?:boolean;requires_native_reconciliation?:boolean};
  if(existing){const expected=this.journal.request(existing.id).expectedBackupDatabaseHash;if(expected&&metadata.source_database_sha256!==expected)throw Error("已验证口令的恢复源已变化；保留原资料，不切换");}
  const database=join(data,"octoooo.sqlite");assertSafeWritableFile(database);const actual=hashRegularFileNoFollow(database);
  if(metadata.database_sha256!==actual.sha256||metadata.requires_pairing!==true||metadata.requires_native_reconciliation!==true)throw Error("实际恢复副本或隔离凭据不一致");
  const values:Record<string,string>={OCTO_HOST:"127.0.0.1",OCTO_PORT:String(this.config.port),OCTO_OWNER_TOKEN:randomBytes(32).toString("hex"),OCTO_SOURCE_TOKEN:randomBytes(32).toString("hex"),OCTO_DB_PATH:database,OCTO_EVENT_LOG:join(data,"events.jsonl"),OCTO_DEVICES_PATH:this.config.providerInventoryPath,OCTO_SESSION_SCAN:"false",OCTO_PERSONAL_LOCAL_UNLOCK:"false"};
  values.OCTO_RESTORE_RECEIPT_SHA256=hashRegularFileNoFollow(join(data,"restore.json")).sha256;
  verifyPreparedRestoreReceipt(data,values.OCTO_RESTORE_RECEIPT_SHA256);
  writePrivateFileExclusive(operation.candidateEnv,Object.entries(values).map(([key,value])=>entry(key,value)).join("\n")+"\n");
  const copied=new Database(database,{readonly:true,fileMustExist:true});let identity:RestoredIdentity;
  try{const row=copied.prepare("SELECT node_id AS nodeId,owner_id AS ownerId,authority_epoch AS authorityEpoch,vault_generation AS vaultGeneration,restriction_sequence AS restrictionSequence FROM personal_vault WHERE singleton=1").get() as RestoredIdentity|undefined;identity=row??{nodeId:null,ownerId:null,authorityEpoch:0,vaultGeneration:0,restrictionSequence:0};}finally{copied.close();}
  operation=this.journal.prepared(operation.id,operation.revision,actual.sha256,identity);return operation;
 }
 select(id:string,revision:number,link?:RestoreSelectionLink):RestoreOperation{
  this.lease.assertCurrent();const operation=this.journal.get(id);if(operation.phase!=="prepared"||operation.revision!==revision)throw Error("恢复副本状态已变化");
  const env=parseEnv(readPrivateFileSync(operation.candidateEnv)),expectedDatabase=join(dirname(operation.candidateEnv),"data","octoooo.sqlite");if(env.OCTO_DB_PATH!==expectedDatabase)throw Error("恢复数据库路径已变化");
  const staged=RuntimeWriterLease.acquire(expectedDatabase);if(!staged)throw Error("恢复数据库无持久身份");
  try{verifyPreparedRestoreReceipt(dirname(expectedDatabase),env.OCTO_RESTORE_RECEIPT_SHA256);}catch(error){staged.close();throw error;}
  try{staged.assertCurrent();assertSafeWritableFile(expectedDatabase);if(hashRegularFileNoFollow(expectedDatabase).sha256!==operation.preparedDatabaseHash)throw Error("准备后恢复数据库已变化；保留原资料，不切换");this.lease.assertCurrent();staged.assertCurrent();return this.journal.select(id,revision,link);}finally{staged.close();}
 }
}
