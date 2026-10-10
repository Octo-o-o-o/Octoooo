import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {dirname,join,resolve} from "node:path";
import {ensurePrivateDirectory,ensurePrivateSqlite,existingSqliteSidecarIdentities,finalizePrivateSqlite,inspectPersistentPath} from "./private-fs.js";
import type {UpgradeWriteCheckpoint} from "./upgrade-write-watermark.js";

export type UpgradePhase="prepared"|"migrating"|"migrated"|"live"|"read_only"|"rolled_back";
export interface UpgradeIdentity {
  sourceManifest:string;targetManifest:string;sourceDatabase:string;candidateDatabase:string;
  sourceSnapshotHash:string;sourceRuntime:string;targetRuntime:string;
}
export interface UpgradeOperation extends UpgradeIdentity {
  id:string;revision:number;phase:UpgradePhase;checkpoint:UpgradeWriteCheckpoint|null;
  reason:"before_migration"|"no_new_writes"|"new_writes_without_verified_inverse"|"coverage_unknown"|null;
}
const digestPattern=/^[a-f0-9]{64}$/u;
const identityPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const phases=new Set<UpgradePhase>(["prepared","migrating","migrated","live","read_only","rolled_back"]);
function validateIdentity(identity:UpgradeIdentity){
 if(![identity.sourceManifest,identity.targetManifest,identity.sourceSnapshotHash].every(value=>typeof value==="string"&&digestPattern.test(value)))throw Error("Upgrade artifact identity missing");
 for(const name of ["sourceDatabase","candidateDatabase","sourceRuntime","targetRuntime"] as const)if(typeof identity[name]!=="string"||identity[name]!==resolve(identity[name]))throw Error("Upgrade path must be exact absolute path");
 if(identity.sourceDatabase===identity.candidateDatabase)throw Error("Upgrade cannot overwrite original database");
}
export interface UpgradePreparationInput {
 activeDatabase:string;sourceRuntime:string;targetRuntime:string;sourceManifest:string;targetManifest:string;
 sourceEnv:string;sourceEnvHash:string;sourceOwnerDigest:string;
 sourceManifestPath?:string;
}
export interface UpgradePreparation extends UpgradePreparationInput {
 id:string;revision:number;stage:"reserved"|"snapshot_ready"|"copying"|"candidate_ready"|"adopted";
 root:string;backup:string|null;snapshotHash:string|null;manifestHash:string|null;
 candidateDirectory:string|null;attempt:number;operationId:string|null;
}
/** Independent FULL synchronous journal. An active upgrade is never silently
 * reconstructed from a filename or reverted because the native process died. */
export class UpgradeMaintenanceJournal {
  private readonly db:Database.Database;
  readonly path:string;
  constructor(home:string){
    const root=resolve(home);ensurePrivateDirectory(root);this.path=join(root,"upgrade-maintenance.sqlite");
    const existed=inspectPersistentPath(this.path).exists;ensurePrivateSqlite(this.path);const prior=existingSqliteSidecarIdentities(this.path);
    this.db=new Database(this.path,{timeout:0});
    try{if(existed&&this.db.pragma("user_version",{simple:true})!==2)throw Error("Upgrade journal version or initialization damaged");this.db.pragma("journal_mode=DELETE");this.db.pragma("synchronous=FULL");
      if(!existed)this.db.transaction(()=>{this.db.exec("CREATE TABLE upgrade_operations(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,phase TEXT NOT NULL,body TEXT NOT NULL); CREATE UNIQUE INDEX one_pending_upgrade ON upgrade_operations((1)) WHERE phase != 'rolled_back'; CREATE TABLE upgrade_events(id TEXT NOT NULL,revision INTEGER NOT NULL,phase TEXT NOT NULL,PRIMARY KEY(id,revision)); CREATE TABLE upgrade_preparations(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,stage TEXT NOT NULL,body TEXT NOT NULL); CREATE UNIQUE INDEX one_preparing_upgrade ON upgrade_preparations((1)) WHERE stage!='adopted'; CREATE TABLE upgrade_preparation_events(id TEXT NOT NULL,revision INTEGER NOT NULL,stage TEXT NOT NULL,PRIMARY KEY(id,revision));");this.db.pragma("user_version=2");}).immediate();
      this.db.prepare("SELECT id FROM upgrade_operations LIMIT 1").get();this.db.prepare("SELECT id FROM upgrade_events LIMIT 1").get();
      this.db.prepare("SELECT id FROM upgrade_preparations LIMIT 1").get();this.db.prepare("SELECT id FROM upgrade_preparation_events LIMIT 1").get();
      finalizePrivateSqlite(this.path,prior);
    }catch(error){this.db.close();throw error;}
  }
  close(){this.db.close();}
  blockingOperation():{kind:"preparation"|"operation";id:string}|null{
   return this.db.transaction(()=>{
    this.validateHeads();
    const preparation=this.db.prepare("SELECT id FROM upgrade_preparations WHERE stage!='adopted' LIMIT 1").get() as {id:string}|undefined;
    if(preparation){this.preparation(preparation.id);return {kind:"preparation" as const,id:preparation.id};}
    const operation=this.db.prepare("SELECT id FROM upgrade_operations WHERE phase!='rolled_back' LIMIT 1").get() as {id:string}|undefined;
    if(operation){this.get(operation.id);return {kind:"operation" as const,id:operation.id};}
    return null;
   })();
  }
  private validateHeads(){
   // 先校验全部终态/活动事实，再按状态挑选；损坏的索引不能隐藏待维护操作。
   for(const table of ["upgrade_operations","upgrade_preparations"] as const){
    const rows=this.db.prepare(`SELECT id FROM ${table} ORDER BY id LIMIT 10001`).all() as Array<{id:string}>;
    if(rows.length>10000)throw Error("Upgrade journal validation capacity exceeded");
    for(const row of rows)if(table==="upgrade_operations")this.get(row.id);else this.preparation(row.id);
   }
   if(this.db.prepare("SELECT 1 FROM upgrade_events e LEFT JOIN upgrade_operations o ON o.id=e.id WHERE o.id IS NULL LIMIT 1").get()||this.db.prepare("SELECT 1 FROM upgrade_preparation_events e LEFT JOIN upgrade_preparations p ON p.id=e.id WHERE p.id IS NULL LIMIT 1").get())throw Error("Upgrade audit has orphaned history");
  }
  reservePreparation(input:UpgradePreparationInput):UpgradePreparation{
   for(const value of [input.sourceManifest,input.targetManifest,input.sourceEnvHash,input.sourceOwnerDigest])if(typeof value!=="string"||!digestPattern.test(value))throw Error("Upgrade release or original instance pin missing");
   for(const name of ["activeDatabase","sourceRuntime","targetRuntime","sourceEnv"] as const)if(typeof input[name]!=="string"||input[name]!==resolve(input[name]))throw Error("Upgrade preparation path must be absolute");
   if(input.sourceManifestPath!==undefined&&(typeof input.sourceManifestPath!=="string"||input.sourceManifestPath!==resolve(input.sourceManifestPath)))throw Error("Source observation path must be absolute");
   return this.write(()=>{
    this.validateHeads();
    if(this.db.prepare("SELECT 1 FROM upgrade_operations WHERE phase!='rolled_back' LIMIT 1").get())throw Error("An upgrade is already active");
    const id=randomUUID(),value:UpgradePreparation={...input,id,revision:0,stage:"reserved",root:join(dirname(this.path),"upgrades",id),backup:null,snapshotHash:null,manifestHash:null,candidateDirectory:null,attempt:0,operationId:null};
    this.db.prepare("INSERT INTO upgrade_preparations VALUES(?,0,'reserved',?)").run(id,JSON.stringify(value));this.preparationEvent(value);return value;
   });
  }
  preparation(id:string):UpgradePreparation{
   if(!identityPattern.test(id))throw Error("Upgrade preparation identity invalid");
   const row=this.db.prepare("SELECT revision,stage,body FROM upgrade_preparations WHERE id=?").get(id) as {revision:number;stage:string;body:string}|undefined;if(!row)throw Error("Upgrade preparation missing");
   const value=JSON.parse(row.body) as UpgradePreparation;
   if(!value||value.id!==id||value.revision!==row.revision||value.stage!==row.stage||!Number.isSafeInteger(value.revision)||value.revision<0||value.root!==join(dirname(this.path),"upgrades",id)||!Number.isSafeInteger(value.attempt)||value.attempt<0||value.attempt>3)throw Error("Upgrade preparation identity damaged");
   if(!["reserved","snapshot_ready","copying","candidate_ready","adopted"].includes(value.stage))throw Error("Upgrade preparation stage damaged");
   for(const path of [value.activeDatabase,value.sourceRuntime,value.targetRuntime,value.sourceEnv])if(typeof path!=="string"||path!==resolve(path))throw Error("Upgrade preparation path damaged");
   if(value.sourceManifestPath!==undefined&&(typeof value.sourceManifestPath!=="string"||value.sourceManifestPath!==resolve(value.sourceManifestPath)))throw Error("Upgrade source observation path damaged");
   for(const hash of [value.sourceManifest,value.targetManifest,value.sourceEnvHash,value.sourceOwnerDigest])if(typeof hash!=="string"||!digestPattern.test(hash))throw Error("Upgrade preparation runtime or instance pin damaged");
   if(value.stage!=="reserved"&&(typeof value.backup!=="string"||value.backup!==resolve(value.backup)||dirname(value.backup)!==join(value.root,"snapshots")||typeof value.snapshotHash!=="string"||!digestPattern.test(value.snapshotHash)||typeof value.manifestHash!=="string"||!digestPattern.test(value.manifestHash)))throw Error("Upgrade preparation snapshot damaged");
   if(["copying","candidate_ready","adopted"].includes(value.stage)&&(value.attempt<1||value.candidateDirectory!==join(value.root,`candidate-${value.attempt}`)))throw Error("Upgrade preparation candidate damaged");
   if(value.stage==="reserved"&&(value.backup!==null||value.snapshotHash!==null||value.manifestHash!==null))throw Error("Upgrade reserved snapshot state damaged");
   if(["reserved","snapshot_ready"].includes(value.stage)&&(value.attempt!==0||value.candidateDirectory!==null))throw Error("Upgrade unstarted candidate state damaged");
   if(value.stage!=="adopted"&&value.operationId!==null)throw Error("Upgrade unadopted operation state damaged");
   if(value.stage==="adopted"){
    if(typeof value.operationId!=="string"||!identityPattern.test(value.operationId))throw Error("Upgrade adopted operation missing");
    const operation=this.get(value.operationId);
    if(operation.sourceManifest!==value.sourceManifest||operation.targetManifest!==value.targetManifest||operation.sourceRuntime!==value.sourceRuntime||operation.targetRuntime!==value.targetRuntime||operation.sourceSnapshotHash!==value.snapshotHash||operation.sourceDatabase!==join(value.backup!,"octoooo.sqlite")||operation.candidateDatabase!==join(value.candidateDirectory!,"octoooo.sqlite"))throw Error("Upgrade adopted operation binding damaged");
   }
   const event=this.db.prepare("SELECT revision,stage FROM upgrade_preparation_events WHERE id=? ORDER BY revision DESC LIMIT 1").get(id) as {revision:number;stage:string}|undefined;if(event?.revision!==value.revision||event.stage!==value.stage)throw Error("Upgrade preparation audit damaged");return value;
  }
  snapshotPrepared(id:string,revision:number,backup:string,snapshotHash:string,manifestHash:string){
   const current=this.preparation(id);if(backup!==resolve(backup)||dirname(backup)!==join(current.root,"snapshots"))throw Error("Upgrade backup escaped reservation");
   if(!digestPattern.test(snapshotHash)||!digestPattern.test(manifestHash))throw Error("Upgrade snapshot evidence missing");
   return this.advancePreparation(id,revision,["reserved"],{stage:"snapshot_ready",backup,snapshotHash,manifestHash});
  }
  copyAttempt(id:string,revision:number){
   const current=this.preparation(id);if(current.attempt>=3)throw Error("Upgrade copy attempt limit reached; retained copies require review");
   return this.advancePreparation(id,revision,["snapshot_ready","copying"],{stage:"copying",attempt:current.attempt+1,candidateDirectory:join(current.root,`candidate-${current.attempt+1}`)});
  }
  candidatePrepared(id:string,revision:number){return this.advancePreparation(id,revision,["copying"],{stage:"candidate_ready"});}
  adoptPreparation(id:string,revision:number){
   return this.write(()=>{const current=this.preparation(id);if(current.revision!==revision||current.stage!=="candidate_ready"||!current.backup||!current.snapshotHash||!current.candidateDirectory)throw Error("Upgrade preparation changed");
    const operation=this.begin({sourceManifest:current.sourceManifest,targetManifest:current.targetManifest,sourceRuntime:current.sourceRuntime,targetRuntime:current.targetRuntime,sourceDatabase:join(current.backup,"octoooo.sqlite"),sourceSnapshotHash:current.snapshotHash,candidateDatabase:join(current.candidateDirectory,"octoooo.sqlite")});
    this.advancePreparation(id,revision,["candidate_ready"],{stage:"adopted",operationId:operation.id});return operation;
   });
  }
  private advancePreparation(id:string,revision:number,allowed:UpgradePreparation["stage"][],changes:Partial<UpgradePreparation>){
   return this.write(()=>{const current=this.preparation(id);if(current.revision!==revision||!allowed.includes(current.stage))throw Error("Upgrade preparation revision changed");const next={...current,...changes,revision:revision+1};
    const changed=this.db.prepare("UPDATE upgrade_preparations SET revision=?,stage=?,body=? WHERE id=? AND revision=?").run(next.revision,next.stage,JSON.stringify(next),id,revision);if(changed.changes!==1)throw Error("Upgrade preparation CAS failed");this.preparationEvent(next);return next;
   });
  }
  private preparationEvent(value:UpgradePreparation){this.db.prepare("INSERT INTO upgrade_preparation_events VALUES(?,?,?)").run(value.id,value.revision,value.stage);}
  get(id:string):UpgradeOperation{
    if(!identityPattern.test(id))throw Error("Upgrade operation identity invalid");
    const row=this.db.prepare("SELECT revision,phase,body FROM upgrade_operations WHERE id=?").get(id) as {revision:number;phase:UpgradePhase;body:string}|undefined;
    if(!row)throw Error("Upgrade operation missing");const value=JSON.parse(row.body) as UpgradeOperation;
    if(!value||value.id!==id||value.revision!==row.revision||value.phase!==row.phase||!Number.isSafeInteger(value.revision)||value.revision<0||!phases.has(value.phase))throw Error("Upgrade journal identity damaged");
    validateIdentity(value);
    if(value.checkpoint!==null){const mark=value.checkpoint;if(!mark||mark.operationId!==id||mark.sequence!==0||!Number.isSafeInteger(mark.schemaVersion)||mark.schemaVersion<0||typeof mark.schemaDigest!=="string"||!digestPattern.test(mark.schemaDigest))throw Error("Upgrade checkpoint damaged");}
    if(["migrated","live"].includes(value.phase)&&value.checkpoint===null)throw Error("Upgrade checkpoint missing");
    if(![null,"before_migration","no_new_writes","new_writes_without_verified_inverse","coverage_unknown"].includes(value.reason))throw Error("Upgrade decision damaged");
    const event=this.db.prepare("SELECT revision,phase FROM upgrade_events WHERE id=? ORDER BY revision DESC LIMIT 1").get(id) as {revision:number;phase:string}|undefined;
    if(event?.revision!==value.revision||event.phase!==value.phase)throw Error("Upgrade audit head damaged");return value;
  }
  begin(identity:UpgradeIdentity):UpgradeOperation{
    validateIdentity(identity);
    const value:UpgradeOperation={...identity,id:randomUUID(),revision:0,phase:"prepared",checkpoint:null,reason:null};
    return this.write(()=>{this.validateHeads();this.db.prepare("INSERT INTO upgrade_operations VALUES(?,0,'prepared',?)").run(value.id,JSON.stringify(value));this.event(value);return value;});
  }
  migrating(id:string,revision:number){return this.advance(id,revision,["prepared"],"migrating");}
  migrated(id:string,revision:number,checkpoint:UpgradeWriteCheckpoint){
    if(checkpoint.operationId!==id||checkpoint.sequence!==0||!digestPattern.test(checkpoint.schemaDigest)||!Number.isSafeInteger(checkpoint.schemaVersion)||checkpoint.schemaVersion<0)throw Error("Upgrade migration checkpoint invalid");
    return this.advance(id,revision,["migrating"],"migrated",{checkpoint});
  }
  live(id:string,revision:number){return this.advance(id,revision,["migrated"],"live");}
  /** No JSON option grants an inverse migration. The supported safe result of
   * dirty/unknown evidence is retained data plus a persistent read-only gate. */
  decideStoppedRollback(id:string,revision:number,evidence:"unchanged"|"changed"|"unknown"){
    const current=this.get(id);if(current.revision!==revision)throw Error("Upgrade revision changed");
    if(current.phase==="prepared")return this.advance(id,revision,["prepared"],"rolled_back",{reason:"before_migration"});
    if(current.phase==="migrating"||evidence==="unknown")return this.advance(id,revision,["migrating","migrated","live","read_only"],"read_only",{reason:"coverage_unknown"});
    if(evidence==="unchanged"&&current.checkpoint)return this.advance(id,revision,["migrated","live"],"rolled_back",{reason:"no_new_writes"});
    return this.advance(id,revision,["migrated","live","read_only"],"read_only",{reason:"new_writes_without_verified_inverse"});
  }
  private advance(id:string,revision:number,allowed:UpgradePhase[],phase:UpgradePhase,changes:Partial<Pick<UpgradeOperation,"checkpoint"|"reason">>={}){
    return this.write(()=>{const current=this.get(id);if(current.revision!==revision||!allowed.includes(current.phase))throw Error("Upgrade phase or revision changed");
      const next={...current,...changes,phase,revision:revision+1};
      const updated=this.db.prepare("UPDATE upgrade_operations SET revision=?,phase=?,body=? WHERE id=? AND revision=?").run(next.revision,phase,JSON.stringify(next),id,revision);
      if(updated.changes!==1)throw Error("Upgrade CAS failed");this.event(next);return next;
    });
  }
  private event(value:UpgradeOperation){this.db.prepare("INSERT INTO upgrade_events VALUES(?,?,?)").run(value.id,value.revision,value.phase);}
  private write<T>(body:()=>T):T{const prior=existingSqliteSidecarIdentities(this.path);try{return this.db.transaction(body).immediate();}finally{finalizePrivateSqlite(this.path,prior);}}
}
