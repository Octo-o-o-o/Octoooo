import {createHash,randomUUID} from "node:crypto";
import {join,dirname} from "node:path";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {RuntimeCombinationJournal,type RuntimeSelectionIntent} from "./runtime-combination-journal.js";
import {RestoreMaintenanceJournal} from "./restore-maintenance-journal.js";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {pendingManagedUpgrade} from "./upgrade-maintenance-status.js";
import {pendingManagedRestore,resolveManagedRuntimeEnv} from "./restore-runtime-selection.js";
import {ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive} from "./private-fs.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
import {loadRuntimeEnvFile} from "./runtime-env.js";
import {loadConfig} from "./config.js";
import {settingsRegistry,validateSetting} from "./settings-registry.js";
import type {CurrentBootstrapEvidence} from "./runtime-combination-restore.js";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
function bootstrap(selected:RuntimeSelectionIntent,source:CurrentBootstrapEvidence){
 const runtime=selected.combination.runtime,tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
 if(runtime.kind!=="bundled-bootstrap"||runtime.root!==source.root||runtime.manifestSha256!==source.manifestSha256||runtime.manifestPath!==(source.manifestPath??join(source.root,"manifest.json"))||runtime.tupleDigest!==hash(JSON.stringify(tuple)))throw Error("Current configuration bootstrap changed; release execution unavailable");
 verifyUpgradeRuntime(source.root,source.manifestSha256,tuple,source.manifestPath);
}
function validateSettings(home:string,previous:RuntimeSelectionIntent,path:string){
 const old=loadRuntimeEnvFile(previous.combination.env.path),next=loadRuntimeEnvFile(path);if(!old||!next)throw Error("Configuration file missing");
 const allowed=new Set(["OCTO_URL",...settingsRegistry.map(field=>field.key)]);
 for(const key of allowed)if(key!=="OCTO_URL"&&old[key]!==next[key])validateSetting(key,next[key]??null);
 for(const key of new Set([...Object.keys(old),...Object.keys(next)]))if(!allowed.has(key)&&old[key]!==next[key])throw Error("Configuration update exceeds captured settings scope");
 if(old.OCTO_URL!==next.OCTO_URL){if(!old.OCTO_URL||!next.OCTO_URL)throw Error("Configured endpoint identity changed");const before=new URL(old.OCTO_URL),after=new URL(next.OCTO_URL);before.port=after.port;const port=after.port||(after.protocol==="https:"?"443":after.protocol==="http:"?"80":"");if(before.href!==after.href||port!==(next.OCTO_PORT??"8787"))throw Error("Configured endpoint identity changed");}
 const config=loadConfig({...next,OCTO_DB_PATH:next.OCTO_DB_PATH??join(home,"data","gateway.sqlite"),OCTO_EVENT_LOG:next.OCTO_EVENT_LOG??join(home,"logs","events.jsonl")},home,{envFile:path});
 if(config.databasePath!==previous.combination.data.database||config.eventLogPath!==previous.combination.data.events||config.databasePath+".attachments"!==previous.combination.data.attachments)throw Error("Configuration data location changed");
}
/** Internal installer operation. Home + actual data writer leases are required;
 * only registered node settings may change. No target is executed. */
export function stageConfigurationRuntimeCombination(home:string,expectedSelectionId:string,content:string,source:CurrentBootstrapEvidence){
 const maintenance=acquireHomeMaintenanceLease(home);let combinations:RuntimeCombinationJournal|undefined,writer:RuntimeWriterLease|undefined;
 try{
  if(Buffer.byteLength(content)>65536||pendingManagedUpgrade(home)||pendingManagedRestore(home))throw Error("Configuration maintenance is unavailable");
  combinations=new RuntimeCombinationJournal(home);const previous=combinations.selectedForVerification();if(previous.id!==expectedSelectionId)throw Error("Configuration selection CAS changed");bootstrap(previous,source);
  if(resolveManagedRuntimeEnv(home)!==previous.combination.env.path||hash(readPrivateFileSync(previous.combination.env.path))!==previous.combination.env.sha256)throw Error("Original configuration changed");
  writer=RuntimeWriterLease.acquire(previous.combination.data.database)??undefined;if(!writer)throw Error("Configuration requires a persistent writer lease");
  const operationId=randomUUID(),path=join(home,"configurations",operationId,"gateway.env");ensurePrivateDirectory(dirname(path));writePrivateFileExclusive(path,content);validateSettings(home,previous,path);
  writer.assertCurrent();maintenance.assertCurrent();
  return combinations.stage(previous.id,{...previous.combination,env:{path,sha256:hash(content)},origin:{kind:"configuration",operationId,revision:0}});
 }finally{try{writer?.close();}finally{try{combinations?.close();}finally{maintenance.close();}}}
}
/** A partial source commit resumes using the original intent and immutable file.
 * It never regenerates settings or moves expected revisions to current values. */
export function commitConfigurationRuntimeCombination(home:string,intentId:string,intentRevision:number,source:CurrentBootstrapEvidence){
 const maintenance=acquireHomeMaintenanceLease(home);let combinations:RuntimeCombinationJournal|undefined,restore:RestoreMaintenanceJournal|undefined,writer:RuntimeWriterLease|undefined;
 try{
  if(pendingManagedUpgrade(home)||pendingManagedRestore(home))throw Error("Configuration maintenance is unavailable");
  combinations=new RuntimeCombinationJournal(home);const intent=combinations.get(intentId),previous=combinations.current();
  if(!previous||intent.phase!=="pending"||intent.revision!==intentRevision||intent.previousId!==previous.id||combinations.pending()?.id!==intent.id||intent.combination.origin.kind!=="configuration"||intent.combination.origin.revision!==0||intent.combination.env.path!==join(home,"configurations",intent.combination.origin.operationId,"gateway.env"))throw Error("Captured configuration intent changed");
  bootstrap(previous,source);
  const exact={...previous.combination,env:intent.combination.env,origin:intent.combination.origin};if(JSON.stringify(exact)!==JSON.stringify(intent.combination)||hash(readPrivateFileSync(previous.combination.env.path))!==previous.combination.env.sha256||hash(readPrivateFileSync(intent.combination.env.path))!==intent.combination.env.sha256)throw Error("Captured configuration bytes changed");
  validateSettings(home,previous,intent.combination.env.path);writer=RuntimeWriterLease.acquire(previous.combination.data.database)??undefined;if(!writer)throw Error("Configuration requires a persistent writer lease");
  restore=new RestoreMaintenanceJournal(home);
  if(restore.selectedEnv()===previous.combination.env.path)restore.publishConfigurationLink(previous.combination.env.path,previous.combination.env.sha256,intent.combination.env.path,intent.combination.env.sha256,{intentId:intent.id,digest:intent.digest});
  const fact=restore.configurationLink(intent.id);
  if(fact.digest!==intent.digest||fact.previousEnv!==previous.combination.env.path||fact.previousHash!==previous.combination.env.sha256||fact.candidateEnv!==intent.combination.env.path||fact.candidateHash!==intent.combination.env.sha256||restore.selectedEnv()!==fact.candidateEnv)throw Error("Original configuration publication linkage changed");
  writer.assertCurrent();maintenance.assertCurrent();return combinations.commitLinked(intent.id,intentRevision,fact.digest);
 }finally{try{writer?.close();}finally{try{restore?.close();}finally{try{combinations?.close();}finally{maintenance.close();}}}}
}
