import type {RotationPhase,RotationJobRow} from "./personal-key-rotation-types.js";
import {currentRepair,beginAttachmentRepair,repairOneFrame,publishAttachmentRepair,type RepairRow} from "./personal-key-rotation-repair.js";
import {stageErasedHumanSources,publishErasedHumanSources} from "./personal-human-rotation-suppression.js";
import {digestTargets,digestTargetCount,reconstructDigest,verifyDigestStage,type StagedDigest} from "./personal-key-rotation-digests.js";
import {authenticateRetiringBlob,type RetirementLease} from "./personal-key-rotation-retirement.js";
import {removePrivateAttachmentBlob} from "./personal-attachment-gc.js";
import {prepareRotationAttachment,rekeyRotationAttachmentFrame,rotationAttachmentChunkAAD,type RotationAttachmentMetadata} from "./personal-key-rotation-attachments.js";
import {PersonalRotationChunkFiles} from "./personal-key-rotation-files.js";
import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalVaultStatus,PersonalWriteBoundary} from "@anyvia/contracts/types";
import {migratePersonalKeyRotation} from "./personal-key-rotation-schema.js";
import {deriveRotationRecoveryKey,newRotationKeyId,rotationOpen,rotationSeal,rekeyRotationEnvelope,openRotationEnvelope,rotationAAD,sealRotationEnvelope} from "./personal-key-rotation-crypto.js";

export interface RotationVaultPort {
 usesDatabase(database:Database.Database):boolean;
 status():PersonalVaultStatus;
 lock():PersonalVaultStatus;
 withObservedTime<T>(action:(effectiveTime:number,wallTime:number)=>T):T;
 assertOwnerWriteBoundary(expected:PersonalWriteBoundary):void;
 withRotationWriteGuard<T>(keyId:string,action:()=>T):T;
}
export type {RotationPhase,RotationJobRow} from "./personal-key-rotation-types.js";

type RootRow={node_id:string;owner_id:string;salt:string;wrapped_key:string;active_key_id:string};
export type RotationProgress={jobId:string;nodeId:string;ownerId:string;phase:RotationPhase;revision:number;objectsStaged:number;objectsVerified:number;oldKeyId:string;newKeyId:string;maintenance:boolean;legacySuppressionRetention:boolean;errorCode:string|null;readyToActivate:boolean;readyToFinish:boolean;filesStaged:number;filesVerified:number;objectsCompacted:number;retainedManagedBlobs:number;cancelRequested:boolean;repairActive:boolean;repairFramesDone:number;repairFramesTotal:number};
const fingerprint=(value:string)=>createHash("sha256").update(value).digest("hex");
export const rotationJournalAAD=(job:Pick<RotationJobRow,"job_id"|"node_id"|"owner_id"|"old_key_id"|"new_key_id">)=>JSON.stringify(["anyvia-key-rotation-journal-v1",job.job_id,job.node_id,job.owner_id,job.old_key_id,job.new_key_id]);
export const rotationRootAAD=(nodeId:string,ownerId:string,keyId:string)=>keyId==="vault-v1"?`${nodeId}:owner:vault-v1`:JSON.stringify(["anyvia-personal-root-v2",nodeId,ownerId,keyId]);

/** Durable preparation and resumable inventory. Later steps must verify the complete journal before activation. */
export class PersonalKeyRotationJournal {
 private activeOperation=false;
 constructor(private readonly db:Database.Database,private readonly vault:RotationVaultPort){if(!vault.usesDatabase(db))throw new Error("Rotation must share the authoritative vault database");migratePersonalKeyRotation(db);}
 row():RotationJobRow|undefined{return this.db.prepare("SELECT * FROM personal_key_rotation WHERE singleton=1").get() as RotationJobRow|undefined;}
 status():RotationProgress|null{const row=this.row();if(!row)return null;const scalar=(sql:string)=>(this.db.prepare(sql).get(row.job_id) as {n:number}).n;
  const filesStaged=scalar("SELECT count(*) AS n FROM personal_key_rotation_files WHERE job_id=? AND verified=1"),filesVerified=scalar("SELECT count(*) AS n FROM personal_key_rotation_files WHERE job_id=? AND reverified=1"),objectsCompacted=scalar("SELECT count(*) AS n FROM personal_key_rotation_items WHERE job_id=? AND compacted=1");
  return{repairActive:!!currentRepair(this.db,row.job_id),repairFramesDone:scalar("SELECT count(*) n FROM personal_key_rotation_repair_files WHERE job_id=? AND verified=1"),repairFramesTotal:scalar("SELECT count(*) n FROM personal_key_rotation_repair_files WHERE job_id=?"),jobId:row.job_id,nodeId:row.node_id,ownerId:row.owner_id,cancelRequested:row.cancel_requested===1,phase:row.phase,revision:row.revision,objectsStaged:row.item_count,objectsVerified:row.verified_count,oldKeyId:row.old_key_id,newKeyId:row.new_key_id,maintenance:!["complete","aborted"].includes(row.phase),legacySuppressionRetention:row.legacy_suppression_retained===1,errorCode:row.error_code,filesStaged,filesVerified,objectsCompacted,retainedManagedBlobs:scalar("SELECT count(*) AS n FROM personal_key_rotation_blob_outcomes WHERE job_id=? AND state='retained_for_safety'"),
   readyToActivate:row.cancel_requested===0&&row.phase==="verify"&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND verified=0 UNION ALL SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND verified=0 LIMIT 1").get(row.job_id,row.job_id)&&row.verified_count===row.item_count&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_files WHERE job_id=? AND reverified=0 LIMIT 1").get(row.job_id)&&!!this.db.prepare("SELECT 1 FROM personal_key_rotation_source_epochs WHERE job_id=? AND is_current=1").get(row.job_id),
   readyToFinish:row.cancel_requested===0&&row.phase==="retire"&&!this.stagedRetirementPending(row.job_id)&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND compacted=0 LIMIT 1").get(row.job_id)&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND compacted=0 LIMIT 1").get(row.job_id)&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND (compacted=0 OR source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL) LIMIT 1").get(row.job_id)&&!this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? LIMIT 1").get(row.job_id)};
 }
 assertBoundary(expected:PersonalWriteBoundary):void{this.match(expected);}

 /** Allocate the same durable sequence consumed by normal delete/revoke writers. */
 private restrictionStep(jobId:string,phase:string):number{
  if(!this.db.inTransaction)throw new Error("Rotation restriction requires its business transaction");
  const row=this.db.prepare("SELECT authority_epoch,restriction_sequence FROM personal_vault WHERE singleton=1").get() as {authority_epoch:number;restriction_sequence:number};
  const logged=(this.db.prepare("SELECT coalesce(max(sequence),0) n FROM personal_restrictions").get() as {n:number}).n;
  const next=Math.max(row.restriction_sequence,logged)+1;if(!Number.isSafeInteger(next)||!Number.isSafeInteger(row.authority_epoch+1))throw new Error("Restriction sequence is exhausted");
  this.vault.withObservedTime(time=>this.db.prepare("INSERT INTO personal_restrictions(sequence,kind,object_id,authority_epoch,created_at) VALUES(?,?,?,?,?)").run(next,`rotation.${phase}`,jobId,row.authority_epoch+1,time));return next;
 }

 /** Select bounded metadata first: no .all() over an unbounded ciphertext byte total. */
 private batchItems<T>(jobId:string,predicate:"shadow_envelope IS NULL"|"verified=0"|"compacted=0",limit:number):T[]{
  const refs=this.db.prepare(`SELECT rowid,coalesce(length(CAST(source_envelope AS BLOB)),0)+coalesce(length(CAST(shadow_envelope AS BLOB)),0) AS bytes FROM personal_key_rotation_items WHERE job_id=? AND ${predicate} ORDER BY item_type,object_id,object_revision LIMIT ?`).all(jobId,limit) as Array<{rowid:number;bytes:number}>;
  const result:T[]=[];let bytes=0;for(const ref of refs){if(ref.bytes>8*1024*1024)throw new Error("Rotation item exceeds encrypted batch byte bound");if(bytes+ref.bytes>8*1024*1024)break;bytes+=ref.bytes;result.push(this.db.prepare("SELECT * FROM personal_key_rotation_items WHERE rowid=?").get(ref.rowid) as T);}return result;
 }
 private stagedRetirementPending(jobId:string):boolean{return ["personal_key_rotation_repairs","personal_key_rotation_repair_files","personal_key_rotation_discarded","personal_key_rotation_digests","personal_key_rotation_human_tombstones","personal_key_rotation_human_keys","personal_key_rotation_source_epochs"].some(table=>!!this.db.prepare(`SELECT 1 FROM ${table} WHERE job_id=? LIMIT 1`).get(jobId));}
 private match(expected:PersonalWriteBoundary):void{const s=this.vault.status();if(!expected||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)throw new Error("Rotation request boundary changed; explicit review required");}
 async prepare(input:{expected:PersonalWriteBoundary;currentPhrase:string;newPhrase:string;confirmedNewPhrase:string},signal?:AbortSignal):Promise<RotationProgress>{
  if(input.newPhrase!==input.confirmedNewPhrase||input.currentPhrase===input.newPhrase)throw new Error("Confirm a distinct independent recovery phrase");
  this.match(input.expected);const status=this.vault.status();if(status.state!=="unlocked"||status.restoreQuarantined)throw new Error("Rotation requires an explicitly unlocked non-quarantined vault");
  const before=this.db.prepare("SELECT node_id,owner_id,salt,wrapped_key,active_key_id FROM personal_vault WHERE singleton=1").get() as RootRow;
  const oldFingerprint=fingerprint(JSON.stringify(before)),jobId=randomUUID(),newKeyId=newRotationKeyId(),salt=randomBytes(32).toString("base64"),newRoot=randomBytes(32);
  let oldWrapping:Buffer|undefined,newWrapping:Buffer|undefined,oldRoot:Buffer|undefined,journal:Buffer|undefined;
  if(this.activeOperation){newRoot.fill(0);throw new Error("Rotation operation already running");}this.activeOperation=true;
  try{
   oldWrapping=await deriveRotationRecoveryKey(input.currentPhrase,before.salt);oldRoot=rotationOpen(oldWrapping,JSON.parse(before.wrapped_key),rotationRootAAD(before.node_id,before.owner_id,before.active_key_id),32);
   if(oldRoot.length!==32)throw new Error("Invalid old root");newWrapping=await deriveRotationRecoveryKey(input.newPhrase,salt);if(timingSafeEqual(oldRoot,newRoot))throw new Error("Root generation collision");
   const identity={job_id:jobId,node_id:before.node_id,owner_id:before.owner_id,old_key_id:before.active_key_id,new_key_id:newKeyId};
   journal=Buffer.from(JSON.stringify({version:1,oldRoot:oldRoot.toString("base64"),newRoot:newRoot.toString("base64"),oldRootFingerprint:oldFingerprint}));
   const keyRing=JSON.stringify(rotationSeal(newWrapping,journal,rotationJournalAAD(identity))),newRecovery=JSON.stringify(rotationSeal(newWrapping,newRoot,rotationRootAAD(before.node_id,before.owner_id,newKeyId)));
   signal?.throwIfAborted();
   this.vault.withObservedTime(time=>this.db.transaction(()=>{
    signal?.throwIfAborted();this.vault.assertOwnerWriteBoundary(input.expected);this.match(input.expected);
    const current=this.db.prepare("SELECT node_id,owner_id,salt,wrapped_key,active_key_id FROM personal_vault WHERE singleton=1").get() as RootRow;
    if(fingerprint(JSON.stringify(current))!==oldFingerprint)throw new Error("Recovery root changed during preparation");
    const previous=this.row();if(previous&&!['complete','aborted'].includes(previous.phase))throw new Error("A key rotation is already pending");
    if(this.db.prepare("SELECT 1 FROM personal_attachment_pins LIMIT 1").get())throw new Error("A real backup pin is active; finish or reconcile it before rotating");
    if(previous){
     if(previous.key_ring_envelope||this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? LIMIT 1").get(previous.job_id))throw new Error("Previous rotation still retains unreconciled managed key material");
     this.db.prepare("INSERT INTO personal_key_rotation_outcomes(job_id,phase,old_key_id,new_key_id,created_at,finished_at,legacy_suppression_retained) VALUES(?,?,?,?,?,?,?)").run(previous.job_id,previous.phase,previous.old_key_id,previous.new_key_id,previous.created_at,previous.updated_at,previous.legacy_suppression_retained);this.db.prepare("DELETE FROM personal_key_rotation WHERE singleton=1").run();
    }
    this.vault.lock();
    this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1,restriction_sequence=? WHERE singleton=1").run(this.restrictionStep(jobId,"prepared"));
    this.db.prepare("UPDATE personal_local_unlock SET enabled=0,revision=revision+1").run();
    this.db.prepare("UPDATE personal_local_os_registration SET enabled=0,revision=revision+1").run();
    this.db.prepare("UPDATE personal_local_os_materials SET state='revoked',updated_at=? WHERE state IN ('prepared','active')").run(time);
    if(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_human_challenges'").get())this.db.prepare("UPDATE personal_human_challenges SET quarantined=1").run();
    this.db.prepare("UPDATE personal_dispatches SET state='unknown',revision=revision+1 WHERE state IN ('pending','admitted')").run();
    const exists=(table:string)=>!!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    for(const table of ["personal_data_grants","personal_data_contexts","personal_human_sources"])if(exists(table))this.db.prepare(`UPDATE ${table} SET quarantined=1`).run();
    if(exists("personal_closure_witnesses"))this.db.prepare("UPDATE personal_closure_witnesses SET consumed=1 WHERE consumed=0").run();
    if(exists("personal_decision_sessions"))this.db.prepare("DELETE FROM personal_decision_sessions").run();
    if(exists("personal_auth_ceremonies"))this.db.prepare("UPDATE personal_auth_ceremonies SET state='quarantined'").run();
    const final=this.vault.status();
    this.db.prepare(`INSERT INTO personal_key_rotation(singleton,job_id,node_id,owner_id,phase,old_key_id,new_key_id,recovery_salt,key_ring_envelope,new_recovery_envelope,authority_epoch,vault_generation,restriction_sequence,revision,created_at,updated_at,legacy_suppression_retained) VALUES(1,?,?,?,'prepare',?,?,?,?,?,?,?,?,1,?,?,?)`).run(jobId,before.node_id,before.owner_id,before.active_key_id,newKeyId,salt,keyRing,newRecovery,final.authorityEpoch,final.vaultGeneration,final.restrictionSequence,time,time,Number(before.active_key_id==='vault-v1'&&!!this.db.prepare("SELECT 1 FROM personal_sources LIMIT 1").get()));
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.prepared',?,1,?)").run(jobId,time);
   }).immediate());
   return this.status()!;
  }finally{oldWrapping?.fill(0);newWrapping?.fill(0);oldRoot?.fill(0);newRoot.fill(0);journal?.fill(0);this.activeOperation=false;}
 }
 /** Runs one bounded inventory transaction; inventory source is ciphertext only. */
 inventoryBatch(jobId:string,expectedRevision:number,limit=32):RotationProgress {
  if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error("Rotation inventory batch must be 1–32");
  this.db.transaction(()=>{const job=this.row();if(!job||job.job_id!==jobId||job.revision!==expectedRevision||job.phase!=="prepare")throw new Error("Rotation inventory CAS changed");
   const cursor=job.scan_cursor?JSON.parse(job.scan_cursor) as {table:"object"|"history";id:string;revision:number}:{table:"object" as const,id:"",revision:0};
   const refs=(cursor.table==="object"?this.db.prepare("SELECT id,revision,length(CAST(envelope AS BLOB)) AS bytes FROM personal_objects WHERE id>? AND envelope!='' ORDER BY id LIMIT ?").all(cursor.id,limit):this.db.prepare("SELECT record_id AS id,revision,length(CAST(envelope AS BLOB)) AS bytes FROM personal_record_versions WHERE (record_id,revision)>(?,?) AND envelope!='' ORDER BY record_id,revision LIMIT ?").all(cursor.id,cursor.revision,limit)) as Array<{id:string;revision:number;bytes:number}>;
   const rows:Array<{id:string;revision:number;envelope:string}>=[];let bytes=0;
   for(const ref of refs){if(ref.bytes>4*1024*1024)throw new Error("Encrypted object exceeds rotation bound");if(bytes+ref.bytes>8*1024*1024)break;bytes+=ref.bytes;const value=(cursor.table==="object"?this.db.prepare("SELECT envelope FROM personal_objects WHERE id=? AND revision=?"):this.db.prepare("SELECT envelope FROM personal_record_versions WHERE record_id=? AND revision=?")).get(ref.id,ref.revision) as {envelope:string};rows.push({id:ref.id,revision:ref.revision,envelope:value.envelope});}
   for(const row of rows)this.db.prepare("INSERT INTO personal_key_rotation_items(job_id,item_type,object_id,object_revision,source_cipher_sha256,source_envelope) VALUES(?,?,?,?,?,?)").run(jobId,cursor.table,row.id,row.revision,fingerprint(row.envelope),row.envelope);
   const last=rows.at(-1),next=last?JSON.stringify({table:cursor.table,id:last.id,revision:last.revision}):cursor.table==="object"?JSON.stringify({table:"history",id:"",revision:0}):job.scan_cursor;
   this.db.prepare("UPDATE personal_key_rotation SET scan_cursor=?,phase=?,item_count=item_count+?,revision=revision+1 WHERE singleton=1 AND revision=?").run(next,!last&&cursor.table==="history"?"rewrap":"prepare",rows.length,expectedRevision);
  }).immediate();return this.status()!;
 }
 /** Recovery proof and roots stay within one single-flight operation; optional yielding I/O precedes the synchronous commit. */
 private async withKeys<T>(jobId:string,revision:number,phrase:string,phase:RotationPhase,action:(job:RotationJobRow,oldRoot:Buffer,newRoot:Buffer)=>T,signal?:AbortSignal,allowCancelling=false,preflight?:(job:RotationJobRow,oldRoot:Buffer,newRoot:Buffer)=>Promise<void>):Promise<T>{
  const capturedBoundary=this.vault.status(),capturedExpected={nodeId:capturedBoundary.nodeId!,authorityEpoch:capturedBoundary.authorityEpoch,vaultGeneration:capturedBoundary.vaultGeneration,restrictionSequence:capturedBoundary.restrictionSequence};
  const captured=this.row();if(captured?.cancel_requested&&!allowCancelling)throw new Error("Rotation cancellation cleanup must finish before any further operation");if(!captured||captured.job_id!==jobId||captured.revision!==revision||captured.phase!==phase)throw new Error("Rotation job CAS changed");
  let wrapping:Buffer|undefined,clear:Buffer|undefined,oldRoot:Buffer|undefined,newRoot:Buffer|undefined;
  if(this.activeOperation)throw new Error("Rotation operation already running");this.activeOperation=true;
  try{signal?.throwIfAborted();wrapping=await deriveRotationRecoveryKey(phrase,captured.recovery_salt);clear=rotationOpen(wrapping,JSON.parse(captured.key_ring_envelope),rotationJournalAAD(captured),4096);
   const parsed=JSON.parse(clear.toString("utf8")) as Record<string,unknown>;if(parsed.version!==1||typeof parsed.oldRoot!=="string"||typeof parsed.newRoot!=="string"||typeof parsed.oldRootFingerprint!=="string")throw new Error("Invalid rotation key journal");
   oldRoot=Buffer.from(parsed.oldRoot,"base64");newRoot=Buffer.from(parsed.newRoot,"base64");if(oldRoot.length!==32||newRoot.length!==32||oldRoot.equals(newRoot)||oldRoot.toString("base64")!==parsed.oldRoot||newRoot.toString("base64")!==parsed.newRoot)throw new Error("Invalid independent rotation roots");
   signal?.throwIfAborted();this.match(capturedExpected);if(preflight)await preflight(captured,oldRoot,newRoot);
   signal?.throwIfAborted();return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.match(capturedExpected);const current=this.row();if(!current||current.job_id!==jobId||current.revision!==revision||current.phase!==phase||current.key_ring_envelope!==captured.key_ring_envelope)throw new Error("Rotation job changed while proving recovery phrase");
    const root=this.db.prepare("SELECT node_id,owner_id,salt,wrapped_key,active_key_id FROM personal_vault WHERE singleton=1").get();if(phase!=="retire"&&fingerprint(JSON.stringify(root))!==parsed.oldRootFingerprint)throw new Error("Original root changed during rotation");
    if(phase==="retire"){const active=root as RootRow;if(active.active_key_id!==current.new_key_id||active.salt!==current.recovery_salt||active.wrapped_key!==current.new_recovery_envelope)throw new Error("Activated root changed during retirement");}
    const recovery=rotationOpen(wrapping!,JSON.parse(current.new_recovery_envelope),rotationRootAAD(current.node_id,current.owner_id,current.new_key_id),32);try{if(!recovery.equals(newRoot!))throw new Error("New recovery envelope does not recover the staged root");}finally{recovery.fill(0);}signal?.throwIfAborted();const result=action(current,oldRoot!,newRoot!);this.db.prepare("UPDATE personal_key_rotation SET updated_at=? WHERE singleton=1").run(time);return result;
   }).immediate());
  }finally{wrapping?.fill(0);clear?.fill(0);oldRoot?.fill(0);newRoot?.fill(0);this.activeOperation=false;}
 }
 private itemIdentity(item:{item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string},job:RotationJobRow){
  const row=item.item_type==="object"?this.db.prepare("SELECT kind,space_id,envelope FROM personal_objects WHERE id=? AND revision=?").get(item.object_id,item.object_revision) as {kind:string;space_id:string;envelope:string}|undefined:this.db.prepare("SELECT 'record' AS kind,space_id,envelope FROM personal_record_versions WHERE record_id=? AND revision=?").get(item.object_id,item.object_revision) as {kind:string;space_id:string;envelope:string}|undefined;
  if(!row||fingerprint(row.envelope)!==item.source_cipher_sha256)throw new Error("Inventory source changed; rotation cannot advance");
  return {nodeId:job.node_id,ownerId:job.owner_id,id:item.object_id,kind:row.kind,spaceId:row.space_id,revision:item.object_revision};
 }
 async rewrapBatch(jobId:string,revision:number,phrase:string,limit=32,signal?:AbortSignal):Promise<RotationProgress>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error("Rotation batch must be 1–32");
  await this.withKeys(jobId,revision,phrase,"rewrap",(job,oldRoot,newRoot)=>{
   const items=this.batchItems(jobId,"shadow_envelope IS NULL",limit) as Array<{item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string}>;
   for(const item of items){signal?.throwIfAborted();const identity=this.itemIdentity(item,job);
    if(identity.kind==="attachment"&&this.db.prepare("SELECT 1 FROM personal_attachments WHERE id=? AND state='ready'").get(item.object_id))throw new Error("Ready attachment needs nested key and file generation staging before generic rewrap");
    const history=item.item_type==="object"&&identity.kind==="record"?this.db.prepare("SELECT shadow_envelope,verification_tag,source_cipher_sha256 FROM personal_key_rotation_items WHERE job_id=? AND item_type='history' AND object_id=? AND object_revision=?").get(jobId,item.object_id,item.object_revision) as {shadow_envelope:string|null;verification_tag:string|null;source_cipher_sha256:string}|undefined:undefined;
    if(item.item_type==="object"&&identity.kind==="record"&&(!history?.shadow_envelope||!history.verification_tag||history.source_cipher_sha256!==item.source_cipher_sha256))throw new Error("Current record must share its exact version history shadow");
    const changed=history?{envelope:history.shadow_envelope!,verificationTag:history.verification_tag!,sourceCipherSHA256:history.source_cipher_sha256}:rekeyRotationEnvelope(item.source_envelope,oldRoot,job.old_key_id,newRoot,job.new_key_id,identity);if(changed.sourceCipherSHA256!==item.source_cipher_sha256)throw new Error("Inventory ciphertext changed");
    this.db.prepare("UPDATE personal_key_rotation_items SET shadow_envelope=?,verification_tag=? WHERE job_id=? AND item_type=? AND object_id=? AND object_revision=?").run(changed.envelope,changed.verificationTag,jobId,item.item_type,item.object_id,item.object_revision);
   }
   this.db.prepare("UPDATE personal_key_rotation SET phase=?,revision=revision+1 WHERE singleton=1 AND revision=?").run(items.length||this.db.prepare("SELECT 1 FROM personal_key_rotation_files WHERE job_id=? AND verified=0 LIMIT 1").get(jobId)?"rewrap":"verify",revision);
  },signal);return this.status()!;
 }
 async verifyBatch(jobId:string,revision:number,phrase:string,limit=32,signal?:AbortSignal):Promise<RotationProgress>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error("Rotation batch must be 1–32");
  await this.withKeys(jobId,revision,phrase,"verify",(job,oldRoot,newRoot)=>{
   const items=this.batchItems(jobId,"verified=0",limit) as Array<{item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string;shadow_envelope:string;verification_tag:string}>;
   for(const item of items){signal?.throwIfAborted();const identity=this.itemIdentity(item,job);let oldClear:Buffer|undefined,newClear:Buffer|undefined;
    try{oldClear=openRotationEnvelope(item.source_envelope,oldRoot,job.old_key_id,job.old_key_id==="vault-v1"?{...identity,ownerId:"owner"}:identity);newClear=openRotationEnvelope(item.shadow_envelope,newRoot,job.new_key_id,identity);
     const tag=createHmac("sha256",newRoot).update(rotationAAD(identity,2,job.new_key_id)).update(newClear).digest("hex");if(tag!==item.verification_tag)throw new Error("Independent shadow verification tag failed");
     if(identity.kind==="attachment"&&this.db.prepare("SELECT 1 FROM personal_attachments WHERE id=? AND state='ready'").get(item.object_id)){
      const oldMeta=JSON.parse(oldClear.toString("utf8")) as RotationAttachmentMetadata,newMeta=JSON.parse(newClear.toString("utf8")) as RotationAttachmentMetadata;
      const fileCount=(this.db.prepare("SELECT count(*) AS n FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=?").get(jobId,item.object_id) as {n:number}).n;
      if(fileCount!==Math.ceil(oldMeta.info.byteLength/(1024*1024)))throw new Error("Attachment independent verification inventory incomplete");
      if(JSON.stringify({...oldMeta,wrappedKey:null,binding:null})!==JSON.stringify({...newMeta,wrappedKey:null,binding:null})||oldMeta.wrappedKey===newMeta.wrappedKey||oldMeta.binding===newMeta.binding||this.db.prepare("SELECT 1 FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=? AND reverified=0 LIMIT 1").get(jobId,item.object_id))throw new Error("Attachment nested generation is not independently verified");
     }else if(!oldClear.equals(newClear))throw new Error("Independent shadow verification failed");
    }finally{oldClear?.fill(0);newClear?.fill(0);}
    this.db.prepare("UPDATE personal_key_rotation_items SET verified=1 WHERE job_id=? AND item_type=? AND object_id=? AND object_revision=?").run(jobId,item.item_type,item.object_id,item.object_revision);
   }
   // A verified object set alone never activates: nested attachment DEKs, source epochs and pins must also be prepared.
   this.db.prepare("UPDATE personal_key_rotation SET verified_count=verified_count+?,revision=revision+1 WHERE singleton=1 AND revision=?").run(items.length,revision);
  },signal);return this.status()!;
 }
 async abortBeforeActivation(jobId:string,revision:number,phrase:string,signal?:AbortSignal,rootDirectory?:string):Promise<RotationProgress>{
  const row=this.row();if(!row||!["prepare","rewrap","verify"].includes(row.phase))throw new Error("Activated rotation cannot be cancelled or rolled back");
  await this.withKeys(jobId,revision,phrase,row.phase,(job)=>{
   this.db.prepare("UPDATE personal_key_rotation SET cancel_requested=1 WHERE singleton=1").run();
   const bump=()=>this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   const pin=this.db.prepare("SELECT blob_id FROM personal_key_rotation_blob_pins WHERE job_id=? ORDER BY blob_id LIMIT 1").get(jobId) as {blob_id:string}|undefined;
   if(pin){if(!rootDirectory)throw new Error("Cancellation needs the configured attachment directory");if(this.db.prepare("SELECT 1 FROM personal_attachment_pins WHERE blob_id=?").get(pin.blob_id))throw new Error("Backup retains cancellation material");this.db.prepare("DELETE FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?").run(jobId,pin.blob_id);const active=!!this.db.prepare("SELECT 1 FROM personal_attachments WHERE blob_id=? AND state!='deleted'").get(pin.blob_id);this.db.prepare("INSERT INTO personal_key_rotation_blob_outcomes(job_id,blob_id,state) VALUES(?,?,?)").run(jobId,pin.blob_id,active?"active":removePrivateAttachmentBlob(this.db,rootDirectory,pin.blob_id));bump();return;}
   const items=this.db.prepare("SELECT rowid FROM personal_key_rotation_items WHERE job_id=? LIMIT 32").all(jobId) as Array<{rowid:number}>;
   if(items.length){for(const item of items)this.db.prepare("DELETE FROM personal_key_rotation_items WHERE rowid=?").run(item.rowid);bump();return;}
   const files=this.db.prepare("SELECT rowid FROM personal_key_rotation_files WHERE job_id=? LIMIT 32").all(jobId) as Array<{rowid:number}>;
   if(files.length){for(const file of files)this.db.prepare("DELETE FROM personal_key_rotation_files WHERE rowid=?").run(file.rowid);bump();return;}
   for(const table of ["personal_key_rotation_digests","personal_key_rotation_human_tombstones","personal_key_rotation_human_keys"]){const rows=this.db.prepare(`SELECT rowid FROM ${table} WHERE job_id=? LIMIT 32`).all(jobId) as Array<{rowid:number}>;if(rows.length){for(const item of rows)this.db.prepare(`DELETE FROM ${table} WHERE rowid=?`).run(item.rowid);bump();return;}}
   this.db.prepare("DELETE FROM personal_key_rotation_source_epochs WHERE job_id=?").run(jobId);
   this.db.prepare("UPDATE personal_key_rotation SET phase='aborted',key_ring_envelope='',new_recovery_envelope='',recovery_salt='',scan_cursor=NULL,item_count=0,verified_count=0,revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1,vault_generation=vault_generation+1,restriction_sequence=? WHERE singleton=1").run(this.restrictionStep(job.job_id,"aborted"));this.vault.lock();this.vault.withObservedTime(time=>this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.aborted',?,?,?)").run(job.job_id,revision+1,time));
  },signal,true);return this.status()!;
 }

 async stageSourceKeys(jobId:string,revision:number,phrase:string,signal?:AbortSignal):Promise<RotationProgress>{
  await this.withKeys(jobId,revision,phrase,"verify",(job,oldRoot,newRoot)=>{
   if(!job.digest_inventory_complete){
    const candidates=digestTargets(this.db,job.digest_cursor?JSON.parse(job.digest_cursor) as {kind:string;id:string}:null,33),batch=candidates.slice(0,32);
    for(const target of batch){signal?.throwIfAborted();const item=reconstructDigest(this.db,job,target,oldRoot,newRoot);this.db.prepare("INSERT INTO personal_key_rotation_digests(job_id,kind,id,space_id,source_digest,shadow_digest,verification_tag) VALUES(?,?,?,?,?,?,?)").run(jobId,item.kind,item.id,item.space_id,item.source_digest,item.shadow_digest,item.verification_tag);}
    const last=batch.at(-1);this.db.prepare("UPDATE personal_key_rotation SET digest_cursor=?,digest_inventory_complete=? WHERE singleton=1").run(last?JSON.stringify({kind:last.kind,id:last.id}):job.digest_cursor,Number(candidates.length<=32));
    if(candidates.length>32){this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1").run();return;}
   }
   if(!job.human_erased_complete){const batch=stageErasedHumanSources(this.db,job,oldRoot,newRoot,job.human_erased_cursor);this.db.prepare("UPDATE personal_key_rotation SET human_erased_cursor=?,human_erased_complete=?,legacy_suppression_retained=max(legacy_suppression_retained,?) WHERE singleton=1").run(batch.cursor,Number(batch.complete),Number(batch.retained));if(!batch.complete){this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1").run();return;}}
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_source_epochs WHERE job_id=? LIMIT 1").get(jobId))throw new Error("Source key epochs already staged; review current job revision");
   const used=this.db.prepare("SELECT DISTINCT key_id FROM personal_sources ORDER BY key_id LIMIT 130").all() as Array<{key_id:string}>;if(used.length>128)throw new Error("Source suppression key epoch bound reached; cannot discard anti-resurrection state");
   const existing=this.db.prepare("SELECT * FROM personal_source_key_epochs ORDER BY generation LIMIT 130").all() as Array<{key_id:string;envelope:string;role:"source-mac"|"legacy-root-suppression";generation:number;is_current:number}>;
   if(existing.length>129)throw new Error("Invalid source key epoch inventory");
   const aad=(keyId:string,role:string,generation:number,current:number)=>JSON.stringify(["anyvia-source-mac-v2",job.node_id,job.owner_id,keyId,role,generation,current]);let legacy=false;
   const write=(keyId:string,role:string,generation:number,current:number,key:Buffer)=>{if(key.length!==32)throw new Error("Invalid source MAC key");this.db.prepare("INSERT INTO personal_key_rotation_source_epochs(job_id,key_id,envelope,role,generation,is_current) VALUES(?,?,?,?,?,?)").run(jobId,keyId,JSON.stringify(rotationSeal(newRoot,key,aad(keyId,role,generation,current))),role,generation,current);};
   for(const ref of used){signal?.throwIfAborted();const epoch=existing.find(value=>value.key_id===ref.key_id);
    if(epoch){const clear=rotationOpen(oldRoot,JSON.parse(epoch.envelope),aad(epoch.key_id,epoch.role,epoch.generation,epoch.is_current),32);try{write(epoch.key_id,epoch.role,epoch.generation,0,clear);legacy ||= epoch.role==="legacy-root-suppression";}finally{clear.fill(0);}}
    else if(job.old_key_id==="vault-v1"&&ref.key_id==="vault-v1"&&existing.length===0){write("vault-v1","legacy-root-suppression",0,0,oldRoot);legacy=true;}
    else throw new Error("Source digest has no authenticated key epoch; cannot rotate");
   }
   const key=randomBytes(32);try{write(`source-${randomUUID()}`,"source-mac",Math.max(0,...existing.map(value=>value.generation))+1,1,key);}finally{key.fill(0);}
   this.db.prepare("UPDATE personal_key_rotation SET legacy_suppression_retained=max(legacy_suppression_retained,?),revision=revision+1 WHERE singleton=1 AND revision=?").run(Number(legacy),revision);
  },signal);return this.status()!;
 }
 async stageAttachmentGeneration(jobId:string,revision:number,phrase:string,id:string,signal?:AbortSignal):Promise<RotationProgress>{
  await this.withKeys(jobId,revision,phrase,"rewrap",(job,oldRoot,newRoot)=>{
   const row=this.db.prepare("SELECT * FROM personal_attachments WHERE id=? AND state='ready'").get(id) as {id:string;space_id:string;revision:number;blob_id:string;chunk_count:number}|undefined;
   const item=this.db.prepare("SELECT * FROM personal_key_rotation_items WHERE job_id=? AND item_type='object' AND object_id=? AND shadow_envelope IS NULL").get(jobId,id) as {item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string}|undefined;
   if(!row||!item||row.revision!==item.object_revision)throw new Error("Attachment rotation source changed or already staged");const identity=this.itemIdentity(item,job);if(identity.kind!=="attachment")throw new Error("Attachment encrypted object kind mismatch");
   const clear=openRotationEnvelope(item.source_envelope,oldRoot,job.old_key_id,identity);let nextClear:Buffer|undefined;
   try{const metadata=JSON.parse(clear.toString("utf8")) as RotationAttachmentMetadata,prepared=prepareRotationAttachment({nodeId:job.node_id,ownerId:job.owner_id,spaceId:row.space_id,id,revision:row.revision,blobId:row.blob_id,keyId:job.old_key_id},metadata,oldRoot,newRoot,job.new_key_id);
    const files=this.db.prepare("SELECT chunk_index,byte_length,sha256 FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(row.blob_id) as Array<{chunk_index:number;byte_length:number;sha256:string}>;
    if(files.length!==Math.ceil(metadata.info.byteLength/(1024*1024))||files.length!==row.chunk_count)throw new Error("Original attachment manifest incomplete");
    for(const [index,file] of files.entries()){if(file.chunk_index!==index||!Number.isSafeInteger(file.byte_length)||file.byte_length<1||file.byte_length>2*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256))throw new Error("Original attachment manifest invalid");this.db.prepare("INSERT INTO personal_key_rotation_files(job_id,attachment_id,chunk_index,old_blob_id,new_blob_id,old_byte_length,new_byte_length,old_sha256,new_sha256,verified) VALUES(?,?,?,?,?,?,0,?,'',0)").run(jobId,id,index,row.blob_id,prepared.identity.blobId,file.byte_length,file.sha256);}
    for(const blob of [row.blob_id,prepared.identity.blobId])this.db.prepare("INSERT INTO personal_key_rotation_blob_pins(job_id,blob_id) VALUES(?,?)").run(jobId,blob);
    nextClear=Buffer.from(JSON.stringify(prepared.metadata));const shadow=sealRotationEnvelope(nextClear,newRoot,job.new_key_id,identity),tag=createHmac("sha256",newRoot).update(rotationAAD(identity,2,job.new_key_id)).update(nextClear).digest("hex");
    this.db.prepare("UPDATE personal_key_rotation_items SET shadow_envelope=?,old_blob_id=?,new_blob_id=?,verification_tag=? WHERE job_id=? AND item_type='object' AND object_id=? AND object_revision=?").run(shadow,row.blob_id,prepared.identity.blobId,tag,jobId,id,row.revision);
    this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   }finally{clear.fill(0);nextClear?.fill(0);}
  },signal);return this.status()!;
 }
 async rotateAttachmentChunk(jobId:string,revision:number,phrase:string,id:string,index:number,rootDirectory:string,signal?:AbortSignal):Promise<RotationProgress>{
  await this.withKeys(jobId,revision,phrase,"rewrap",(job,oldRoot,newRoot)=>{
   const item=this.db.prepare("SELECT * FROM personal_key_rotation_items WHERE job_id=? AND item_type='object' AND object_id=? AND new_blob_id IS NOT NULL").get(jobId,id) as {item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string;shadow_envelope:string;new_blob_id:string}|undefined;
   const file=this.db.prepare("SELECT old_blob_id,old_sha256,old_byte_length FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=? AND chunk_index=?").get(jobId,id,index) as {old_blob_id:string;old_sha256:string;old_byte_length:number}|undefined;
   if(!item||!file)throw new Error("Attachment chunk has no staged generation");const identity=this.itemIdentity(item,job),oldClear=openRotationEnvelope(item.source_envelope,oldRoot,job.old_key_id,identity);let newClear:Buffer|undefined,original:Buffer|undefined,nextFrame:Buffer|undefined,dek:Buffer|undefined;
   try{newClear=openRotationEnvelope(item.shadow_envelope,newRoot,job.new_key_id,identity);const oldMetadata=JSON.parse(oldClear.toString("utf8")) as RotationAttachmentMetadata,newMetadata=JSON.parse(newClear.toString("utf8")) as RotationAttachmentMetadata,files=new PersonalRotationChunkFiles(this.db,rootDirectory);
    original=files.readOriginal(jobId,id,index,revision);const oldIdentity={nodeId:job.node_id,ownerId:job.owner_id,spaceId:identity.spaceId,id,revision:item.object_revision,blobId:file.old_blob_id,keyId:job.old_key_id},newIdentity={...oldIdentity,blobId:item.new_blob_id,keyId:job.new_key_id};
    nextFrame=rekeyRotationAttachmentFrame({oldIdentity,oldMetadata,newIdentity,newMetadata,oldRoot,newRoot,index,frame:original,expectedCipherHash:file.old_sha256,expectedCipherBytes:file.old_byte_length}).frame;
    dek=rotationOpen(newRoot,JSON.parse(newMetadata.wrappedKey!),JSON.stringify(["attachment-key-v1",job.node_id,job.owner_id,newMetadata.binding]),32);const aad=rotationAttachmentChunkAAD(newMetadata.binding!,index,newMetadata.info.byteLength),expected=rotationOpen(dek,JSON.parse(nextFrame.toString("utf8")),aad,1024*1024);
    try{files.persist(jobId,id,index,revision,nextFrame,persisted=>{const authenticated=rotationOpen(dek!,JSON.parse(persisted.toString("utf8")),aad,1024*1024);try{if(!authenticated.equals(expected))throw new Error("Recovered new chunk differs from original content");}finally{authenticated.fill(0);}});}finally{expected.fill(0);}
    this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   }finally{oldClear.fill(0);newClear?.fill(0);original?.fill(0);nextFrame?.fill(0);dek?.fill(0);}
  },signal);return this.status()!;
 }
 async verifyAttachmentChunk(jobId:string,revision:number,phrase:string,id:string,index:number,rootDirectory:string,signal?:AbortSignal):Promise<RotationProgress>{
  await this.withKeys(jobId,revision,phrase,"verify",(job,oldRoot,newRoot)=>{
   const item=this.db.prepare("SELECT * FROM personal_key_rotation_items WHERE job_id=? AND item_type='object' AND object_id=? AND new_blob_id IS NOT NULL").get(jobId,id) as {item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string;shadow_envelope:string;new_blob_id:string}|undefined;
   const file=this.db.prepare("SELECT old_blob_id,old_sha256,old_byte_length FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=? AND chunk_index=?").get(jobId,id,index) as {old_blob_id:string;old_sha256:string;old_byte_length:number}|undefined;
   if(!item||!file)throw new Error("Attachment verification intent missing");const identity=this.itemIdentity(item,job),oldClear=openRotationEnvelope(item.source_envelope,oldRoot,job.old_key_id,identity);let newClear:Buffer|undefined,original:Buffer|undefined,staged:Buffer|undefined,comparison:Buffer|undefined,dek:Buffer|undefined,a:Buffer|undefined,b:Buffer|undefined;
   try{newClear=openRotationEnvelope(item.shadow_envelope,newRoot,job.new_key_id,identity);const oldMetadata=JSON.parse(oldClear.toString("utf8")) as RotationAttachmentMetadata,newMetadata=JSON.parse(newClear.toString("utf8")) as RotationAttachmentMetadata,files=new PersonalRotationChunkFiles(this.db,rootDirectory);
    original=files.readOriginal(jobId,id,index,revision,"verify");staged=files.readStaged(jobId,id,index,revision);const oldIdentity={nodeId:job.node_id,ownerId:job.owner_id,spaceId:identity.spaceId,id,revision:item.object_revision,blobId:file.old_blob_id,keyId:job.old_key_id};comparison=rekeyRotationAttachmentFrame({oldIdentity,oldMetadata,newIdentity:{...oldIdentity,blobId:item.new_blob_id,keyId:job.new_key_id},newMetadata,oldRoot,newRoot,index,frame:original,expectedCipherHash:file.old_sha256,expectedCipherBytes:file.old_byte_length}).frame;
    dek=rotationOpen(newRoot,JSON.parse(newMetadata.wrappedKey!),JSON.stringify(["attachment-key-v1",job.node_id,job.owner_id,newMetadata.binding]),32);const aad=rotationAttachmentChunkAAD(newMetadata.binding!,index,newMetadata.info.byteLength);a=rotationOpen(dek,JSON.parse(comparison.toString("utf8")),aad,1024*1024);b=rotationOpen(dek,JSON.parse(staged.toString("utf8")),aad,1024*1024);if(!a.equals(b))throw new Error("Independent staged attachment differs from original bytes");
    this.db.prepare("UPDATE personal_key_rotation_files SET reverified=1 WHERE job_id=? AND attachment_id=? AND chunk_index=?").run(jobId,id,index);this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   }finally{oldClear.fill(0);newClear?.fill(0);original?.fill(0);staged?.fill(0);comparison?.fill(0);dek?.fill(0);a?.fill(0);b?.fill(0);}
  },signal);return this.status()!;
 }
 async activate(jobId:string,revision:number,phrase:string,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<RotationProgress>{
  this.match(expected);await this.withKeys(jobId,revision,phrase,"verify",(job,_oldRoot,newRoot)=>{
   this.match(expected);const total=(this.db.prepare("SELECT count(*) AS n FROM personal_key_rotation_items WHERE job_id=?").get(jobId) as {n:number}).n;
   if(total!==job.item_count||job.verified_count!==total||this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND (verified=0 OR shadow_envelope IS NULL) LIMIT 1").get(jobId)||this.db.prepare("SELECT 1 FROM personal_key_rotation_files WHERE job_id=? AND (verified=0 OR reverified=0) LIMIT 1").get(jobId))throw new Error("Full generation is not independently verified");
   if((this.db.prepare("SELECT count(*) AS n FROM personal_key_rotation_source_epochs WHERE job_id=? AND is_current=1").get(jobId) as {n:number}).n!==1)throw new Error("Source suppression epochs are not staged");
   if(this.db.prepare("SELECT 1 FROM personal_attachment_pins LIMIT 1").get())throw new Error("Backup pin prevents activation");
   const sourceCount=(this.db.prepare("SELECT (SELECT count(*) FROM personal_objects WHERE envelope!='')+(SELECT count(*) FROM personal_record_versions WHERE envelope!='') AS n").get() as {n:number}).n;if(sourceCount!==total)throw new Error("Encrypted object inventory changed before activation");
   if(job.human_erased_complete!==1||(this.db.prepare("SELECT count(*) n FROM personal_key_rotation_human_tombstones WHERE job_id=?").get(jobId) as {n:number}).n!==(this.db.prepare("SELECT count(*) n FROM personal_human_requests WHERE erased=1").get() as {n:number}).n)throw new Error("Erased source suppression inventory incomplete");
   if(job.digest_inventory_complete!==1||(this.db.prepare("SELECT count(*) n FROM personal_key_rotation_digests WHERE job_id=?").get(jobId) as {n:number}).n!==digestTargetCount(this.db))throw new Error("Persistent identity inventory is incomplete");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND verified=0 UNION ALL SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND verified=0 LIMIT 1").get(jobId,jobId))throw new Error("Verified persistent identity proof changed before activation");
   const epochs=this.db.prepare("SELECT * FROM personal_key_rotation_source_epochs WHERE job_id=? LIMIT 130").all(jobId) as Array<{key_id:string;role:string;generation:number;is_current:number;envelope:string}>;if(epochs.length>129)throw new Error("Source capability bound exceeded");for(const epoch of epochs){const clear=rotationOpen(newRoot,JSON.parse(epoch.envelope),JSON.stringify(["anyvia-source-mac-v2",job.node_id,job.owner_id,epoch.key_id,epoch.role,epoch.generation,epoch.is_current]),32);clear.fill(0);}
   if(this.db.prepare("SELECT 1 FROM personal_sources s WHERE NOT EXISTS(SELECT 1 FROM personal_key_rotation_source_epochs k WHERE k.job_id=? AND k.key_id=s.key_id) LIMIT 1").get(jobId))throw new Error("Source suppression epoch missing before activation");
   const humanKeys=this.db.prepare("SELECT key_id,envelope FROM personal_key_rotation_human_keys WHERE job_id=? LIMIT 129").all(jobId) as Array<{key_id:string;envelope:string}>;if(humanKeys.length>128)throw new Error("Erased source key bound exceeded");for(const epoch of humanKeys){const clear=rotationOpen(newRoot,JSON.parse(epoch.envelope),JSON.stringify(["anyvia-human-erased-source-reject-only-key-v1",job.node_id,job.owner_id,epoch.key_id]),32);clear.fill(0);}
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_human_tombstones t WHERE t.job_id=? AND NOT EXISTS(SELECT 1 FROM personal_key_rotation_human_keys k WHERE k.job_id=t.job_id AND k.key_id=t.key_id) LIMIT 1").get(jobId))throw new Error("Erased source key missing before activation");
   this.db.prepare("UPDATE personal_vault SET active_key_id=?,salt=?,wrapped_key=?,authority_epoch=authority_epoch+1,vault_generation=vault_generation+1,restriction_sequence=? WHERE singleton=1 AND active_key_id=?").run(job.new_key_id,job.recovery_salt,job.new_recovery_envelope,this.restrictionStep(jobId,"activated"),job.old_key_id);
   // Derived GC graph/seal are not authority and cannot cross a root-key generation.
   // Keep graph rows for the collector's bounded reset, never an unbounded activation delete.
   this.db.prepare("UPDATE personal_auth_gc_state SET phase='reset',sequence=-1,boundary='',cutoff=0,cursor='',error=NULL,seal='' WHERE singleton=1").run();
   this.db.prepare("DELETE FROM personal_human_source_keys").run();this.db.prepare("INSERT INTO personal_human_source_keys(key_id,envelope) SELECT key_id,envelope FROM personal_key_rotation_human_keys WHERE job_id=?").run(jobId);
   this.db.prepare("DELETE FROM personal_source_key_epochs").run();this.db.prepare("INSERT INTO personal_source_key_epochs(key_id,envelope,role,generation,is_current) SELECT key_id,envelope,role,generation,is_current FROM personal_key_rotation_source_epochs WHERE job_id=?").run(jobId);
   this.vault.withObservedTime(time=>{this.db.prepare("UPDATE personal_key_rotation SET phase='retire',activated_at=?,revision=revision+1 WHERE singleton=1 AND revision=?").run(time,revision);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.activated',?,?,?)").run(jobId,revision+1,time);});
   this.vault.lock();
  },signal);return this.status()!;
 }
 async compactBatch(jobId:string,revision:number,phrase:string,limit=32,signal?:AbortSignal):Promise<RotationProgress>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error("Rotation compaction batch must be 1–32");
  await this.withKeys(jobId,revision,phrase,"retire",(job,_oldRoot,newRoot)=>{
   const items=this.batchItems(jobId,"compacted=0",Math.min(limit,16)) as Array<{item_type:string;object_id:string;object_revision:number;source_cipher_sha256:string;source_envelope:string;shadow_envelope:string;verification_tag:string;verified:number;new_blob_id:string|null}>;
   this.vault.withRotationWriteGuard(job.new_key_id,()=>{for(const item of items){signal?.throwIfAborted();if((this.db.prepare("SELECT compacted FROM personal_key_rotation_items WHERE job_id=? AND item_type=? AND object_id=? AND object_revision=?").get(jobId,item.item_type,item.object_id,item.object_revision) as {compacted:number}).compacted)continue;if(item.verified!==1)throw new Error("Unverified item cannot be compacted");const identity=this.itemIdentity(item,job),clear=openRotationEnvelope(item.shadow_envelope,newRoot,job.new_key_id,identity);try{if(createHmac("sha256",newRoot).update(rotationAAD(identity,2,job.new_key_id)).update(clear).digest("hex")!==item.verification_tag)throw new Error("Verified shadow changed before compaction");}finally{clear.fill(0);}
    const result=item.item_type==="history"?this.db.prepare("UPDATE personal_record_versions SET envelope=? WHERE record_id=? AND revision=? AND envelope=?").run(item.shadow_envelope,item.object_id,item.object_revision,item.source_envelope):this.db.prepare("UPDATE personal_objects SET envelope=? WHERE id=? AND revision=? AND envelope=?").run(item.shadow_envelope,item.object_id,item.object_revision,item.source_envelope);if(result.changes!==1)throw new Error("Rotation compaction source CAS changed");
    if(item.item_type==="history"&&this.db.prepare("SELECT 1 FROM personal_objects WHERE id=? AND kind='record' AND revision=? AND state!='deleted'").get(item.object_id,item.object_revision)){
     const projection=this.db.prepare("SELECT source_envelope,shadow_envelope,verified,compacted FROM personal_key_rotation_items WHERE job_id=? AND item_type='object' AND object_id=? AND object_revision=?").get(jobId,item.object_id,item.object_revision) as {source_envelope:string;shadow_envelope:string;verified:number;compacted:number}|undefined;
     if(!projection||projection.verified!==1||projection.compacted!==0||projection.source_envelope!==item.source_envelope||projection.shadow_envelope!==item.shadow_envelope)throw new Error("Current history projection must compact atomically with its version");
     if(this.db.prepare("UPDATE personal_objects SET envelope=? WHERE id=? AND revision=? AND envelope=?").run(projection.shadow_envelope,item.object_id,item.object_revision,projection.source_envelope).changes!==1)throw new Error("Current history projection changed");
     this.db.prepare("UPDATE personal_key_rotation_items SET compacted=1 WHERE job_id=? AND item_type='object' AND object_id=? AND object_revision=?").run(jobId,item.object_id,item.object_revision);
    }
    if(item.new_blob_id){const files=this.db.prepare("SELECT * FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=? ORDER BY chunk_index").all(jobId,item.object_id) as Array<{chunk_index:number;new_byte_length:number;new_sha256:string;verified:number;reverified:number}>;for(const file of files){if(!file.verified||!file.reverified)throw new Error("Attachment not independently verified at compaction");this.db.prepare("INSERT INTO personal_attachment_files(blob_id,chunk_index,byte_length,sha256) VALUES(?,?,?,?)").run(item.new_blob_id,file.chunk_index,file.new_byte_length,file.new_sha256);}if(this.db.prepare("UPDATE personal_attachments SET blob_id=? WHERE id=? AND revision=? AND state='ready'").run(item.new_blob_id,item.object_id,item.object_revision).changes!==1)throw new Error("Attachment pointer changed at compaction");}
    this.db.prepare("UPDATE personal_key_rotation_items SET compacted=1 WHERE job_id=? AND item_type=? AND object_id=? AND object_revision=?").run(jobId,item.item_type,item.object_id,item.object_revision);
   }});
   if(!this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId)){
    publishErasedHumanSources(this.db,job,newRoot);
    const digests=this.db.prepare("SELECT * FROM personal_key_rotation_digests WHERE job_id=? AND compacted=0 ORDER BY kind,id LIMIT 32").all(jobId) as StagedDigest[];
    this.vault.withRotationWriteGuard(job.new_key_id,()=>{for(const digest of digests){verifyDigestStage(job,digest,newRoot);const target={case:["personal_cases","id","input_digest"],obligation:["personal_obligations","id","input_digest"],mandate:["personal_mandates","id","input_digest"],human:["personal_human_requests","id","source_key"],draft:["personal_human_drafts","request_id","input_digest"],trigger:["personal_mandate_triggers","dispatch_id","trigger_digest"]}[digest.kind];if(!target)throw new Error("Unknown persistent identity migration");const [table,key,column]=target;
     if(this.db.prepare(`UPDATE ${table} SET ${column}=?${digest.kind==="human"?",source_key_id=?":""} WHERE ${key}=? AND ${column}=?`).run(...(digest.kind==="human"?[digest.shadow_digest,job.new_key_id,digest.id,digest.source_digest]:[digest.shadow_digest,digest.id,digest.source_digest])).changes!==1)throw new Error("Persistent identity publication CAS changed");this.db.prepare("UPDATE personal_key_rotation_digests SET compacted=1 WHERE job_id=? AND kind=? AND id=? AND compacted=0").run(jobId,digest.kind,digest.id);
    }});
   }
   this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
  },signal);return this.status()!;
 }
 async clearRetiredShadowBatch(jobId:string,revision:number,phrase:string,limit=32,signal?:AbortSignal):Promise<RotationProgress>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error("Rotation cleanup batch must be 1–32");
  await this.withKeys(jobId,revision,phrase,"retire",()=>{
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Every verified object must compact before retiring shadow keys");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? LIMIT 1").get(jobId))throw new Error("Current physical attachments must authenticate before original attachment keys are cleared");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Erased source suppression publication incomplete");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Persistent identities must publish before shadow retirement");
   const rows=this.db.prepare("SELECT item_type,object_id,object_revision FROM personal_key_rotation_items WHERE job_id=? AND (source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL) LIMIT ?").all(jobId,limit) as Array<{item_type:string;object_id:string;object_revision:number}>;
   if(!rows.length){for(const table of ["personal_key_rotation_repairs","personal_key_rotation_repair_files","personal_key_rotation_discarded","personal_key_rotation_digests","personal_key_rotation_human_tombstones","personal_key_rotation_human_keys","personal_key_rotation_source_epochs"]){const refs=this.db.prepare(`SELECT rowid FROM ${table} WHERE job_id=? LIMIT ?`).all(jobId,limit) as Array<{rowid:number}>;if(refs.length){for(const ref of refs)this.db.prepare(`DELETE FROM ${table} WHERE rowid=?`).run(ref.rowid);break;}}}

   for(const row of rows)this.db.prepare("UPDATE personal_key_rotation_items SET source_envelope=NULL,shadow_envelope=NULL,verification_tag=NULL WHERE job_id=? AND item_type=? AND object_id=? AND object_revision=?").run(jobId,row.item_type,row.object_id,row.object_revision);
   this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
  },signal);return this.status()!;
 }
 async beginRepair(jobId:string,revision:number,phrase:string,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<RotationProgress>{
  this.match(expected);await this.withKeys(jobId,revision,phrase,"retire",(job,oldRoot,newRoot)=>{this.match(expected);beginAttachmentRepair(this.db,job,oldRoot,newRoot);const repair=currentRepair(this.db,jobId)!;this.vault.withObservedTime(time=>this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.attachment-repair.started',?,?,?)").run(repair.attachment_id,revision+1,time));this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);},signal);return this.status()!;
 }
 private async advanceRepair(jobId:string,revision:number,phrase:string,directory:string,signal?:AbortSignal):Promise<RotationProgress>{
  const pending=!!this.db.prepare("SELECT 1 FROM personal_key_rotation_repair_files WHERE job_id=? AND verified=0 LIMIT 1").get(jobId);let lease:RetirementLease|undefined,captured:RepairRow|undefined;
  try{await this.withKeys(jobId,revision,phrase,"retire",(job,oldRoot,newRoot)=>{
   if(pending){if(!repairOneFrame(this.db,job,oldRoot,newRoot,directory))throw new Error("Repair frame CAS changed");}
   else{if(!lease||!captured)throw new Error("Physical repair verification required");lease.assertCurrent();this.vault.withRotationWriteGuard(job.new_key_id,()=>publishAttachmentRepair(this.db,job,captured!));this.vault.withObservedTime(time=>this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.attachment-repair.published',?,?,?)").run(captured!.attachment_id,revision+1,time));}
   this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
  },signal,false,pending?undefined:async(job,oldRoot,newRoot)=>{captured=currentRepair(this.db,jobId);if(!captured)throw new Error("Repair journal missing");lease=await authenticateRetiringBlob(this.db,job,captured.new_blob_id,oldRoot,newRoot,directory,signal,true);});return this.status()!;}finally{lease?.release();}
 }
 async retireOneBlob(jobId:string,revision:number,phrase:string,rootDirectory:string,signal?:AbortSignal):Promise<RotationProgress>{
  const nextPin=()=>this.db.prepare("SELECT p.blob_id FROM personal_key_rotation_blob_pins p WHERE p.job_id=? ORDER BY EXISTS(SELECT 1 FROM personal_attachments a WHERE a.blob_id=p.blob_id AND a.state!='deleted'),p.blob_id LIMIT 1").get(jobId) as {blob_id:string}|undefined;
  let authenticated:RetirementLease|undefined,authenticatedBlob:string|undefined;
  try{await this.withKeys(jobId,revision,phrase,"retire",()=>{
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Cannot release blobs while active pointers are incomplete");
   if(currentRepair(this.db,jobId))throw new Error("Explicit attachment repair must finish before retirement");
   const pin=nextPin();if(!pin||pin.blob_id!==authenticatedBlob||!authenticated)throw new Error("Pending rotation blob changed during physical authentication");authenticated.assertCurrent();
   if(this.db.prepare("SELECT 1 FROM personal_attachment_pins WHERE blob_id=?").get(pin.blob_id))throw new Error("Actual backup retains this generation");
   this.db.prepare("DELETE FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?").run(jobId,pin.blob_id);
   const active=!!this.db.prepare("SELECT 1 FROM personal_attachments WHERE blob_id=? AND state!='deleted'").get(pin.blob_id),result=active?"active":removePrivateAttachmentBlob(this.db,rootDirectory,pin.blob_id);
   this.db.prepare("INSERT INTO personal_key_rotation_blob_outcomes(job_id,blob_id,state) VALUES(?,?,?)").run(jobId,pin.blob_id,result);
   this.db.prepare("UPDATE personal_key_rotation SET revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
  },signal,false,async(job,oldRoot,newRoot)=>{const pin=nextPin();if(!pin)throw new Error("No pending rotation blob");authenticatedBlob=pin.blob_id;authenticated=await authenticateRetiringBlob(this.db,job,pin.blob_id,oldRoot,newRoot,rootDirectory,signal);});return this.status()!;
  }finally{authenticated?.release();}
 }
 async finish(jobId:string,revision:number,phrase:string,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<RotationProgress>{
  this.match(expected);await this.withKeys(jobId,revision,phrase,"retire",(job,_oldRoot,newRoot)=>{
   this.match(expected);if(this.stagedRetirementPending(jobId)||this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND (compacted=0 OR source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL) LIMIT 1").get(jobId)||this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? LIMIT 1").get(jobId))throw new Error("Retirement inventory is incomplete");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Erased source suppression publication incomplete");
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))throw new Error("Persistent identity retirement incomplete");
   const count=(this.db.prepare("SELECT (SELECT count(*) FROM personal_objects WHERE envelope!='')+(SELECT count(*) FROM personal_record_versions WHERE envelope!='') AS n").get() as {n:number}).n;if(count!==job.item_count)throw new Error("Final active object inventory changed");
   const epochs=this.db.prepare("SELECT * FROM personal_source_key_epochs ORDER BY generation LIMIT 130").all() as Array<{key_id:string;role:string;envelope:string;is_current:number;generation:number}>;if(epochs.length>129||epochs.filter(row=>row.is_current===1).length!==1)throw new Error("Final source key inventory incomplete");
   for(const epoch of epochs){const bytes=rotationOpen(newRoot,JSON.parse(epoch.envelope),JSON.stringify(["anyvia-source-mac-v2",job.node_id,job.owner_id,epoch.key_id,epoch.role,epoch.generation,epoch.is_current]),32);try{if(bytes.length!==32)throw new Error("Invalid final source capability");}finally{bytes.fill(0);}}
   if(this.db.prepare("SELECT 1 FROM personal_sources s WHERE NOT EXISTS(SELECT 1 FROM personal_source_key_epochs k WHERE k.key_id=s.key_id) LIMIT 1").get())throw new Error("Suppression source epoch missing");
   this.db.prepare("DELETE FROM personal_key_rotation_source_epochs WHERE job_id=?").run(jobId);this.db.prepare("UPDATE personal_key_rotation SET phase='complete',key_ring_envelope='',new_recovery_envelope='',recovery_salt='',scan_cursor=NULL,revision=revision+1 WHERE singleton=1 AND revision=?").run(revision);
   this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1,vault_generation=vault_generation+1,restriction_sequence=? WHERE singleton=1").run(this.restrictionStep(jobId,"completed"));this.vault.lock();this.vault.withObservedTime(time=>this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('vault.rotation.completed',?,?,?)").run(jobId,revision+1,time));
  },signal);return this.status()!;
 }
 /** One explicitly requested bounded work unit. Never auto-activates, auto-finishes or unlocks. */
 async advance(jobId:string,revision:number,phrase:string,expected:PersonalWriteBoundary,rootDirectory:string,signal?:AbortSignal):Promise<RotationProgress>{
  this.match(expected);const job=this.row();if(!job||job.job_id!==jobId||job.revision!==revision)throw new Error("Rotation progress changed; reread before continuing");
  if(job.cancel_requested)return this.abortBeforeActivation(jobId,revision,phrase,signal,rootDirectory);
  if(job.phase==="prepare"){await this.withKeys(jobId,revision,phrase,"prepare",()=>{this.inventoryBatch(jobId,revision,32);},signal);return this.status()!;}
  if(job.phase==="rewrap"){
   const attachment=this.db.prepare("SELECT i.object_id FROM personal_key_rotation_items i JOIN personal_attachments a ON a.id=i.object_id AND a.state='ready' WHERE i.job_id=? AND i.item_type='object' AND i.shadow_envelope IS NULL ORDER BY i.object_id LIMIT 1").get(jobId) as {object_id:string}|undefined;if(attachment)return this.stageAttachmentGeneration(jobId,revision,phrase,attachment.object_id,signal);
   const file=this.db.prepare("SELECT attachment_id,chunk_index FROM personal_key_rotation_files WHERE job_id=? AND verified=0 ORDER BY attachment_id,chunk_index LIMIT 1").get(jobId) as {attachment_id:string;chunk_index:number}|undefined;if(file)return this.rotateAttachmentChunk(jobId,revision,phrase,file.attachment_id,file.chunk_index,rootDirectory,signal);
   return this.rewrapBatch(jobId,revision,phrase,32,signal);
  }
  if(job.phase==="verify"){
   const file=this.db.prepare("SELECT attachment_id,chunk_index FROM personal_key_rotation_files WHERE job_id=? AND reverified=0 ORDER BY attachment_id,chunk_index LIMIT 1").get(jobId) as {attachment_id:string;chunk_index:number}|undefined;if(file)return this.verifyAttachmentChunk(jobId,revision,phrase,file.attachment_id,file.chunk_index,rootDirectory,signal);
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND verified=0 LIMIT 1").get(jobId))return this.verifyBatch(jobId,revision,phrase,32,signal);
   if(!this.db.prepare("SELECT 1 FROM personal_key_rotation_source_epochs WHERE job_id=? LIMIT 1").get(jobId))return this.stageSourceKeys(jobId,revision,phrase,signal);
   throw new Error("Generation verified; explicit activation review required");
  }
  if(job.phase==="retire"){
   if(currentRepair(this.db,jobId))return this.advanceRepair(jobId,revision,phrase,rootDirectory,signal);
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))return this.compactBatch(jobId,revision,phrase,32,signal);
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_digests WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))return this.compactBatch(jobId,revision,phrase,32,signal);
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_human_tombstones WHERE job_id=? AND compacted=0 LIMIT 1").get(jobId))return this.compactBatch(jobId,revision,phrase,32,signal);
   if(this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? LIMIT 1").get(jobId))return this.retireOneBlob(jobId,revision,phrase,rootDirectory,signal);
   if(this.stagedRetirementPending(jobId)||this.db.prepare("SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND (source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL) LIMIT 1").get(jobId))return this.clearRetiredShadowBatch(jobId,revision,phrase,32,signal);
   throw new Error("Retirement reconciled; explicit finish review required");
  }
  throw new Error("Rotation is not awaiting processing");
 }
}
