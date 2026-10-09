import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {RotationJobRow} from './personal-key-rotation-types.js';
import {openRotationEnvelope,sealRotationEnvelope,rotationOpen} from './personal-key-rotation-crypto.js';
import {prepareRotationAttachment,rekeyRotationAttachmentFrame,rotationAttachmentChunkAAD,type RotationAttachmentMetadata} from './personal-key-rotation-attachments.js';
import {PersonalRotationChunkFiles} from './personal-key-rotation-files.js';
export type RepairRow={job_id:string;attachment_id:string;attempt_id:string;failed_blob_id:string;new_blob_id:string;envelope:string;current_envelope:string};
type Item={object_id:string;object_revision:number;source_envelope:string;old_blob_id:string;new_blob_id:string;space_id:string;kind:string;current_envelope:string};
export function currentRepair(db:Database.Database,jobId:string):RepairRow|undefined{return db.prepare('SELECT * FROM personal_key_rotation_repairs WHERE job_id=?').get(jobId) as RepairRow|undefined;}
function item(db:Database.Database,jobId:string,id:string):Item{
 const row=db.prepare("SELECT i.*,p.space_id,p.kind,p.envelope current_envelope FROM personal_key_rotation_items i JOIN personal_objects p ON p.id=i.object_id AND p.revision=i.object_revision JOIN personal_attachments a ON a.id=p.id AND a.revision=p.revision AND a.blob_id=i.new_blob_id AND a.state='ready' WHERE i.job_id=? AND i.item_type='object' AND i.object_id=? AND i.compacted=1").get(jobId,id) as Item|undefined;
 if(!row||row.kind!=='attachment'||!row.source_envelope||!row.old_blob_id||!db.prepare('SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?').get(jobId,row.old_blob_id))throw new Error('Retained original is unavailable for explicit repair');return row;
}
function identity(job:RotationJobRow,row:Item){return{nodeId:job.node_id,ownerId:job.owner_id,id:row.object_id,spaceId:row.space_id,revision:row.object_revision,kind:row.kind};}
/** Explicit restart always chooses a fresh blob and DEK. Old failed attempts remain pinned for later retirement. */
export function beginAttachmentRepair(db:Database.Database,job:RotationJobRow,oldRoot:Buffer,newRoot:Buffer):void{
 if(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE job_id=? AND compacted=0 LIMIT 1').get(job.job_id))throw new Error('Complete metadata compaction before repair');
 const prior=currentRepair(db,job.job_id);
 const next=prior?{object_id:prior.attachment_id}:db.prepare("SELECT i.object_id FROM personal_key_rotation_blob_pins p JOIN personal_key_rotation_items i ON i.job_id=p.job_id AND i.item_type='object' AND i.old_blob_id=p.blob_id WHERE p.job_id=? ORDER BY p.blob_id LIMIT 1").get(job.job_id) as {object_id:string}|undefined;
 if(!next)throw new Error('No retained original is awaiting retirement');const row=item(db,job.job_id,next.object_id),id=identity(job,row),clear=openRotationEnvelope(row.source_envelope,oldRoot,job.old_key_id,id);let nextClear:Buffer|undefined,currentClear:Buffer|undefined;
 try{const original=JSON.parse(clear.toString('utf8')) as RotationAttachmentMetadata;currentClear=openRotationEnvelope(row.current_envelope,newRoot,job.new_key_id,id);const current=JSON.parse(currentClear.toString('utf8')) as RotationAttachmentMetadata;
  if(JSON.stringify(original.info)!==JSON.stringify(current.info)||current.binding!==JSON.stringify([job.node_id,job.owner_id,row.space_id,row.object_id,row.object_revision,row.new_blob_id,job.new_key_id]))throw new Error('Current repair target changed');
  const prepared=prepareRotationAttachment({...id,blobId:row.old_blob_id,keyId:job.old_key_id},original,oldRoot,newRoot,job.new_key_id);
  const files=db.prepare('SELECT chunk_index,byte_length,sha256 FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index LIMIT 1025').all(row.old_blob_id) as Array<{chunk_index:number;byte_length:number;sha256:string}>;
  if(files.length!==Math.ceil(original.info.byteLength/(1024*1024)))throw new Error('Original repair manifest is incomplete');
  if(prior)db.prepare('INSERT INTO personal_key_rotation_discarded(job_id,blob_id,attachment_id) VALUES(?,?,?)').run(job.job_id,prior.new_blob_id,prior.attachment_id);
  db.prepare('DELETE FROM personal_key_rotation_repair_files WHERE job_id=?').run(job.job_id);
  for(const [index,file] of files.entries()){if(file.chunk_index!==index||file.byte_length<1||file.byte_length>2*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256))throw new Error('Invalid original repair frame');db.prepare('INSERT INTO personal_key_rotation_repair_files(job_id,attachment_id,chunk_index,old_blob_id,new_blob_id,old_byte_length,old_sha256) VALUES(?,?,?,?,?,?,?)').run(job.job_id,row.object_id,index,row.old_blob_id,prepared.identity.blobId,file.byte_length,file.sha256);}
  nextClear=Buffer.from(JSON.stringify(prepared.metadata));const envelope=sealRotationEnvelope(nextClear,newRoot,job.new_key_id,id);
  db.prepare('INSERT OR REPLACE INTO personal_key_rotation_repairs(job_id,attachment_id,attempt_id,failed_blob_id,new_blob_id,envelope,current_envelope) VALUES(?,?,?,?,?,?,?)').run(job.job_id,row.object_id,randomUUID(),row.new_blob_id,prepared.identity.blobId,envelope,row.current_envelope);
  db.prepare('INSERT INTO personal_key_rotation_blob_pins(job_id,blob_id) VALUES(?,?)').run(job.job_id,prepared.identity.blobId);
 }finally{clear.fill(0);currentClear?.fill(0);nextClear?.fill(0);}
}
/** One frame per durable step; uncheckpointed existing bytes are authenticated, never overwritten. */
export function repairOneFrame(db:Database.Database,job:RotationJobRow,oldRoot:Buffer,newRoot:Buffer,directory:string):boolean{
 const repair=currentRepair(db,job.job_id);if(!repair)throw new Error('Explicit repair intent required');
 const part=db.prepare('SELECT chunk_index,old_byte_length,old_sha256 FROM personal_key_rotation_repair_files WHERE job_id=? AND verified=0 ORDER BY chunk_index LIMIT 1').get(job.job_id) as {chunk_index:number;old_byte_length:number;old_sha256:string}|undefined;if(!part)return false;
 const row=item(db,job.job_id,repair.attachment_id);if(row.current_envelope!==repair.current_envelope||row.new_blob_id!==repair.failed_blob_id)throw new Error('Repair target CAS changed');
 const id=identity(job,row),oldClear=openRotationEnvelope(row.source_envelope,oldRoot,job.old_key_id,id);let newClear:Buffer|undefined,source:Buffer|undefined,frame:Buffer|undefined,key:Buffer|undefined,expected:Buffer|undefined;
 try{newClear=openRotationEnvelope(repair.envelope,newRoot,job.new_key_id,id);const oldMetadata=JSON.parse(oldClear.toString('utf8')) as RotationAttachmentMetadata,newMetadata=JSON.parse(newClear.toString('utf8')) as RotationAttachmentMetadata,files=new PersonalRotationChunkFiles(db,directory,true),oldIdentity={...id,blobId:row.old_blob_id,keyId:job.old_key_id};
  source=files.readOriginal(job.job_id,row.object_id,part.chunk_index,job.revision);
  frame=rekeyRotationAttachmentFrame({oldIdentity,oldMetadata,newIdentity:{...oldIdentity,blobId:repair.new_blob_id,keyId:job.new_key_id},newMetadata,oldRoot,newRoot,index:part.chunk_index,frame:source,expectedCipherBytes:part.old_byte_length,expectedCipherHash:part.old_sha256}).frame;
  key=rotationOpen(newRoot,JSON.parse(newMetadata.wrappedKey!),JSON.stringify(['attachment-key-v1',job.node_id,job.owner_id,newMetadata.binding]),32);const aad=rotationAttachmentChunkAAD(newMetadata.binding!,part.chunk_index,newMetadata.info.byteLength);expected=rotationOpen(key,JSON.parse(frame.toString('utf8')),aad,1024*1024);
  files.persist(job.job_id,row.object_id,part.chunk_index,job.revision,frame,persisted=>{const body=rotationOpen(key!,JSON.parse(persisted.toString('utf8')),aad,1024*1024);try{if(!body.equals(expected!))throw new Error('Interrupted repair differs from original');}finally{body.fill(0);}});return true;
 }finally{oldClear.fill(0);newClear?.fill(0);source?.fill(0);frame?.fill(0);key?.fill(0);expected?.fill(0);}
}
export function publishAttachmentRepair(db:Database.Database,job:RotationJobRow,captured:RepairRow):void{
 const repair=currentRepair(db,job.job_id);if(JSON.stringify(repair)!==JSON.stringify(captured)||!repair)throw new Error('Repair intent changed before publication');const row=item(db,job.job_id,repair.attachment_id);
 if(row.current_envelope!==repair.current_envelope||row.new_blob_id!==repair.failed_blob_id||db.prepare('SELECT 1 FROM personal_key_rotation_repair_files WHERE job_id=? AND verified=0 LIMIT 1').get(job.job_id))throw new Error('Repair publication is incomplete');
 if(db.prepare('UPDATE personal_objects SET envelope=? WHERE id=? AND revision=? AND envelope=?').run(repair.envelope,row.object_id,row.object_revision,repair.current_envelope).changes!==1)throw new Error('Repair object CAS changed');
 if(db.prepare('UPDATE personal_attachments SET blob_id=? WHERE id=? AND revision=? AND blob_id=?').run(repair.new_blob_id,row.object_id,row.object_revision,repair.failed_blob_id).changes!==1)throw new Error('Repair blob CAS changed');
 db.prepare("UPDATE personal_key_rotation_items SET new_blob_id=?,shadow_envelope=? WHERE job_id=? AND item_type='object' AND object_id=?").run(repair.new_blob_id,repair.envelope,job.job_id,row.object_id);
 db.prepare('DELETE FROM personal_key_rotation_files WHERE job_id=? AND attachment_id=?').run(job.job_id,row.object_id);
 db.prepare('INSERT INTO personal_key_rotation_files SELECT job_id,attachment_id,chunk_index,old_blob_id,new_blob_id,old_byte_length,new_byte_length,old_sha256,new_sha256,verified,1 FROM personal_key_rotation_repair_files WHERE job_id=?').run(job.job_id);
 db.prepare('INSERT INTO personal_attachment_files(blob_id,chunk_index,byte_length,sha256) SELECT new_blob_id,chunk_index,new_byte_length,new_sha256 FROM personal_key_rotation_repair_files WHERE job_id=?').run(job.job_id);
 db.prepare('INSERT INTO personal_key_rotation_discarded(job_id,blob_id,attachment_id) VALUES(?,?,?)').run(job.job_id,repair.failed_blob_id,row.object_id);
 db.prepare('DELETE FROM personal_key_rotation_repair_files WHERE job_id=?').run(job.job_id);db.prepare('DELETE FROM personal_key_rotation_repairs WHERE job_id=?').run(job.job_id);
}
