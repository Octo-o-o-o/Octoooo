import {join,resolve,sep} from "node:path";
import {realpathSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {loadConfig} from "./config.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {pendingManagedRestore,resolveManagedRuntimeEnv} from "./restore-runtime-selection.js";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {createBackup,prepareUpgradeCopy,verifyBackup} from "./backup.js";
import {UpgradeMaintenanceJournal,type UpgradePreparationInput} from "./upgrade-maintenance-journal.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
import {assertSafeWritableFile,ensurePrivateDirectory,hashRegularFileNoFollow,readPrivateFileSync} from "./private-fs.js";
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");

/** Installer-only reservation, after the native host observed exit of its
 * original retained process handle. Neither a PID nor this helper's successful
 * lease acquisition proves that an older, nonparticipating writer has stopped.
 * No target code executes; release trust remains a separate mandatory gate. */
export function reserveStoppedUpgrade(home:string,input:UpgradePreparationInput){
 const maintenance=acquireHomeMaintenanceLease(home);let journal:UpgradeMaintenanceJournal|undefined,writer:RuntimeWriterLease|null=null;
 try{
  if(pendingManagedRestore(home)!==null||resolveManagedRuntimeEnv(home)!==input.sourceEnv)throw Error("Original runtime selection changed or restoration pending");
  if(digest(readPrivateFileSync(input.sourceEnv))!==input.sourceEnvHash)throw Error("Captured original configuration changed");
  const saved=loadRuntimeEnvFile(input.sourceEnv);if(!saved)throw Error("Captured original configuration missing");
  const config=loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(home,"logs","events.jsonl")},home,{envFile:input.sourceEnv});
  if(resolve(config.databasePath)!==input.activeDatabase||digest(config.ownerToken)!==input.sourceOwnerDigest)throw Error("Captured original instance changed");
  const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
  verifyUpgradeRuntime(input.sourceRuntime,input.sourceManifest,tuple,input.sourceManifestPath);verifyUpgradeRuntime(input.targetRuntime,input.targetManifest,tuple);
  assertSafeWritableFile(input.activeDatabase);writer=RuntimeWriterLease.acquire(input.activeDatabase);if(!writer)throw Error("Persistent original writer identity required");
  journal=new UpgradeMaintenanceJournal(home);if(journal.blockingOperation())throw Error("An upgrade is already active");
  maintenance.assertCurrent();writer.assertCurrent();
  if(digest(readPrivateFileSync(input.sourceEnv))!==input.sourceEnvHash)throw Error("Original configuration changed before reservation");
  return journal.reservePreparation(input);
 }finally{try{writer?.close();}finally{try{journal?.close();}finally{maintenance.close();}}}
}

/** Native-owned stopped-writer continuation. The host must retain its original
 * process handle and prove exit first; the lease alone is not legacy-writer
 * proof. This method only prepares encrypted data. Publisher trust and target
 * execution are separate gates; unsigned bytes are never installed here. */
export async function continueUpgradePreparation(home:string,id:string,revision:number,sourceResources:string){
 const maintenance=acquireHomeMaintenanceLease(home);let journal:UpgradeMaintenanceJournal|undefined,lease:RuntimeWriterLease|null=null;
 try{
  journal=new UpgradeMaintenanceJournal(home);
  let preparation=journal.preparation(id);
  if(preparation.revision!==revision)throw Error("Original upgrade preparation changed");
  if(preparation.stage==="adopted")return journal.get(preparation.operationId!);
  if(pendingManagedRestore(home)!==null||resolveManagedRuntimeEnv(home)!==preparation.sourceEnv)throw Error("Original runtime selection changed or restoration pending");
  if(digest(readPrivateFileSync(preparation.sourceEnv))!==preparation.sourceEnvHash)throw Error("Captured original configuration changed");
  const saved=loadRuntimeEnvFile(preparation.sourceEnv);if(!saved)throw Error("Captured original configuration missing");
  const config=loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(home,"logs","events.jsonl"),OCTO_DEVICES_PATH:saved.OCTO_DEVICES_PATH??join(sourceResources,"devices.yaml")},home,{envFile:preparation.sourceEnv});
  if(resolve(config.databasePath)!==preparation.activeDatabase||digest(config.ownerToken)!==preparation.sourceOwnerDigest)throw Error("Captured original instance changed");
  const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
  verifyUpgradeRuntime(preparation.sourceRuntime,preparation.sourceManifest,tuple,preparation.sourceManifestPath);
  verifyUpgradeRuntime(preparation.targetRuntime,preparation.targetManifest,tuple);
  const resources=resolve(sourceResources);
  if(resources!==realpathSync(resources)||(resources!==preparation.sourceRuntime&&!resources.startsWith(preparation.sourceRuntime+sep)))throw Error("Source backup resources escaped verified runtime");
  assertSafeWritableFile(preparation.activeDatabase);lease=RuntimeWriterLease.acquire(preparation.activeDatabase);if(!lease)throw Error("Upgrade requires persistent original");
  lease.assertCurrent();if(journal.preparation(id).revision!==preparation.revision)throw Error("Preparation changed before source lease");ensurePrivateDirectory(preparation.root);
  if(preparation.stage==="reserved"){
   // Dedicated reservation root: ordinary user backup retention is untouched.
   const snapshots=join(preparation.root,"snapshots");ensurePrivateDirectory(snapshots);
   if(readdirSync(snapshots).length>=3)throw Error("Retained snapshot attempt limit reached; explicit review required");
   const backup=await createBackup({DOTENV_CONFIG_PATH:preparation.sourceEnv,OCTO_DB_PATH:preparation.activeDatabase,OCTO_EVENT_LOG:config.eventLogPath,OCTO_DEVICES_PATH:config.providerInventoryPath,OCTO_BACKUP_DIR:join(preparation.root,"snapshots"),OCTO_BACKUP_KEEP:"365"},resources);
   lease.assertCurrent();verifyBackup(backup.backup);
   preparation=journal.snapshotPrepared(id,preparation.revision,backup.backup,hashRegularFileNoFollow(join(backup.backup,"octoooo.sqlite")).sha256,hashRegularFileNoFollow(join(backup.backup,"manifest.json")).sha256);
  }
  if(preparation.stage==="snapshot_ready"||preparation.stage==="copying"){
   const backup=preparation.backup!;verifyBackup(backup);
   if(hashRegularFileNoFollow(join(backup,"manifest.json")).sha256!==preparation.manifestHash||hashRegularFileNoFollow(join(backup,"octoooo.sqlite")).sha256!==preparation.snapshotHash)throw Error("Captured final snapshot changed");
   preparation=journal.copyAttempt(id,preparation.revision);
   const copied=prepareUpgradeCopy(backup,preparation.candidateDirectory!);
   if(copied.databaseSha256!==preparation.snapshotHash)throw Error("Actual candidate differs from final snapshot");
   lease.assertCurrent();preparation=journal.candidatePrepared(id,preparation.revision);
  }
  lease.assertCurrent();if(digest(readPrivateFileSync(preparation.sourceEnv))!==preparation.sourceEnvHash||pendingManagedRestore(home)!==null||resolveManagedRuntimeEnv(home)!==preparation.sourceEnv)throw Error("Original runtime selection changed during preparation");return journal.adoptPreparation(id,preparation.revision);
 }finally{try{lease?.close();}finally{try{journal?.close();}finally{maintenance.close();}}}
}
