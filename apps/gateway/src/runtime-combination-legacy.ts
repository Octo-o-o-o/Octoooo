import {createHash,randomUUID} from "node:crypto";
import {join,resolve} from "node:path";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {pendingManagedRestore,resolveManagedRuntimeEnv} from "./restore-runtime-selection.js";
import {pendingManagedUpgrade} from "./upgrade-maintenance-status.js";
import {RuntimeCombinationJournal} from "./runtime-combination-journal.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {loadConfig} from "./config.js";
import {readPrivateFileSync} from "./private-fs.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");

/** Migration of the already-running bootstrap's exact selection, not target
 * installation. Only the installer supplies its own immutable bootstrap path
 * and inventory pin. Never obtain either value from a selected release's JSON
 * or a browser request. This records a new import event; old restore events
 * remain untouched and are not relabeled as completed upgrades. */
export function importLegacyRuntimeCombination(home:string,bootstrapRoot:string,bootstrapManifest:string,sourceObservationManifest?:string){
 const maintenance=acquireHomeMaintenanceLease(home);let journal:RuntimeCombinationJournal|undefined;
 try{
  if(pendingManagedRestore(home)||pendingManagedUpgrade(home))throw Error("Cannot import an unfinished maintenance selection");
  const sourceEnv=resolveManagedRuntimeEnv(home),sourceContent=readPrivateFileSync(sourceEnv),sourceHash=digest(sourceContent);
  const saved=loadRuntimeEnvFile(sourceEnv);if(!saved)throw Error("Original selected configuration missing");
  const root=resolve(home),config=loadConfig({...saved,OCTO_DB_PATH:saved.OCTO_DB_PATH??join(root,"data","gateway.sqlite"),OCTO_EVENT_LOG:saved.OCTO_EVENT_LOG??join(root,"logs","events.jsonl")},root,{envFile:sourceEnv});
  const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
  const verified=verifyUpgradeRuntime(bootstrapRoot,bootstrapManifest,tuple,sourceObservationManifest);
  journal=new RuntimeCombinationJournal(root);
  // An existing unfinished import is never silently recaptured from today's
  // env. It must later be resumed against its original immutable intent.
  if(journal.current()||journal.pending())throw Error("Runtime combination already recorded; do not re-import");
  const intent=journal.stage(null,{env:{path:sourceEnv,sha256:sourceHash},runtime:{kind:"bundled-bootstrap",root:verified.root,manifestSha256:verified.manifestSha256,manifestPath:sourceObservationManifest??join(verified.root,"manifest.json"),tupleDigest:digest(JSON.stringify(tuple))},data:{database:config.databasePath,events:config.eventLogPath,attachments:config.databasePath+".attachments"},origin:{kind:"legacy-restore",operationId:randomUUID(),revision:0},mode:"run"});
  maintenance.assertCurrent();
  if(pendingManagedRestore(root)||pendingManagedUpgrade(root)||resolveManagedRuntimeEnv(root)!==sourceEnv||digest(readPrivateFileSync(sourceEnv))!==sourceHash)throw Error("Legacy selection changed during import");
  // No upstream restore phase is invented: this import is its own origin,
  // justified only by the exact existing selected env re-read above.
  return journal.commitLinked(intent.id,intent.revision,intent.digest);
 }finally{try{journal?.close();}finally{maintenance.close();}}
}
