import {createHash} from 'node:crypto';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import type Database from 'better-sqlite3';
import {PersonalRotationChunkFiles} from './personal-key-rotation-files.js';
import {openRotationEnvelope,rotationOpen} from './personal-key-rotation-crypto.js';
import {rotationAttachmentChunkAAD,type RotationAttachmentMetadata} from './personal-key-rotation-attachments.js';
export interface RetirementLease {assertCurrent():void;release():void}
type Job={job_id:string;node_id:string;owner_id:string;old_key_id:string;new_key_id:string};
type Row={id:string;space_id:string;revision:number;blob_id:string;old_blob_id:string;source_envelope:string;envelope:string;kind:string};
type Frame={chunk_index:number;old_blob_id:string;new_blob_id:string;new_byte_length:number;new_sha256:string;old_byte_length:number;old_sha256:string};
/** Current bytes are authenticated outside SQLite transactions; live descriptors pin file identity until commit. */
export async function authenticateRetiringBlob(db:Database.Database,job:Job,pin:string,oldRoot:Buffer,root:Buffer,directory:string,signal?:AbortSignal,repair=false):Promise<RetirementLease>{
 const find=()=>repair?db.prepare("SELECT p.id,p.space_id,p.revision,r.new_blob_id blob_id,i.old_blob_id,i.source_envelope,r.envelope,p.envelope live_envelope,p.kind FROM personal_key_rotation_repairs r JOIN personal_key_rotation_items i ON i.job_id=r.job_id AND i.item_type='object' AND i.object_id=r.attachment_id JOIN personal_attachments a ON a.id=i.object_id AND a.revision=i.object_revision AND a.blob_id=r.failed_blob_id JOIN personal_objects p ON p.id=a.id AND p.revision=a.revision AND p.envelope=r.current_envelope WHERE r.job_id=? AND r.new_blob_id=? AND a.state='ready'").all(job.job_id,pin) as Row[]:db.prepare("SELECT p.id,p.space_id,p.revision,p.envelope,p.kind,a.blob_id,i.old_blob_id,i.source_envelope FROM personal_key_rotation_items i JOIN personal_attachments a ON a.id=i.object_id AND a.revision=i.object_revision AND a.blob_id=i.new_blob_id JOIN personal_objects p ON p.id=a.id AND p.revision=a.revision WHERE i.job_id=? AND i.item_type='object' AND a.state='ready' AND (i.old_blob_id=? OR i.new_blob_id=? OR EXISTS(SELECT 1 FROM personal_key_rotation_discarded d WHERE d.job_id=i.job_id AND d.attachment_id=i.object_id AND d.blob_id=?))").all(job.job_id,pin,pin,pin) as Row[];
 const rows=find();if(rows.length!==1)throw new Error('Missing or ambiguous retiring blob generation');
 const frames=(id:string)=>db.prepare(`SELECT chunk_index,old_blob_id,new_blob_id,new_byte_length,new_sha256,old_byte_length,old_sha256 FROM ${repair?'personal_key_rotation_repair_files':'personal_key_rotation_files'} WHERE job_id=? AND attachment_id=? ORDER BY chunk_index LIMIT 1025`).all(job.job_id,id) as Frame[];
 const capture=JSON.stringify(rows),leases:RetirementLease[]=[],manifests:Array<{id:string;json:string}>=[];let returned=false;
 try{for(const row of rows){signal?.throwIfAborted();if(!db.prepare('SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?').get(job.job_id,row.blob_id))throw new Error('Current attachment generation must stay pinned during retirement');
   const identity={nodeId:job.node_id,ownerId:job.owner_id,id:row.id,spaceId:row.space_id,revision:row.revision,kind:row.kind};const clear=openRotationEnvelope(row.envelope,root,job.new_key_id,identity);let key:Buffer|undefined,original:Buffer|undefined,oldKey:Buffer|undefined;
   try{original=openRotationEnvelope(row.source_envelope,oldRoot,job.old_key_id,identity);const oldMeta=JSON.parse(original.toString('utf8')) as RotationAttachmentMetadata,oldBinding=[job.node_id,job.owner_id,row.space_id,row.id,row.revision,row.old_blob_id];if(job.old_key_id!=='vault-v1')oldBinding.push(job.old_key_id);
    const meta=JSON.parse(clear.toString('utf8')) as RotationAttachmentMetadata,expectedBinding=JSON.stringify([job.node_id,job.owner_id,row.space_id,row.id,row.revision,row.blob_id,job.new_key_id]);
    if(oldMeta.binding!==JSON.stringify(oldBinding)||!row.old_blob_id||row.old_blob_id===row.blob_id||JSON.stringify(oldMeta.info)!==JSON.stringify(meta.info))throw new Error('Original and current attachment mappings do not authenticate the same content');
    if(meta.binding!==expectedBinding||!meta.wrappedKey||meta.info.id!==row.id||meta.info.spaceId!==row.space_id||meta.info.revision!==row.revision||meta.info.state!=='ready'||!Number.isSafeInteger(meta.info.byteLength)||meta.info.byteLength<0||meta.info.byteLength>1024*1024*1024)throw new Error('Current attachment retirement binding is invalid');
    key=rotationOpen(root,JSON.parse(meta.wrappedKey),JSON.stringify(['attachment-key-v1',job.node_id,job.owner_id,meta.binding]),32);
    if(repair)oldKey=rotationOpen(oldRoot,JSON.parse(oldMeta.wrappedKey!),JSON.stringify(["attachment-key-v1",job.node_id,job.owner_id,oldMeta.binding]),32);
    const parts=frames(row.id);if(parts.length!==Math.ceil(meta.info.byteLength/(1024*1024)))throw new Error('Current attachment retirement manifest is incomplete');manifests.push({id:row.id,json:JSON.stringify(parts)});
    const digest=createHash('sha256'),files=new PersonalRotationChunkFiles(db,directory);let size=0;
    for(let index=0;index<parts.length;index++){signal?.throwIfAborted();const part=parts[index]!;if(part.chunk_index!==index||part.old_blob_id!==row.old_blob_id||part.new_blob_id!==row.blob_id)throw new Error('Current retirement chunk order or generation changed');const opened=files.openCurrent(row.blob_id,index,part.new_byte_length,part.new_sha256);leases.push(opened.lease);let body:Buffer|undefined;
     try{body=rotationOpen(key,JSON.parse(opened.frame.toString('utf8')),rotationAttachmentChunkAAD(meta.binding,index,meta.info.byteLength),1024*1024);if(body.length!==Math.min(1024*1024,meta.info.byteLength-index*1024*1024))throw new Error('Current retirement clear length changed');if(repair){const source=files.openCurrent(row.old_blob_id,index,part.old_byte_length,part.old_sha256);leases.push(source.lease);let sourceClear:Buffer|undefined;try{sourceClear=rotationOpen(oldKey!,JSON.parse(source.frame.toString('utf8')),rotationAttachmentChunkAAD(oldMeta.binding!,index,oldMeta.info.byteLength),1024*1024);if(!sourceClear.equals(body))throw new Error('Repair differs from retained original content');}finally{sourceClear?.fill(0);source.frame.fill(0);}}
     digest.update(body);size+=body.length;}finally{body?.fill(0);opened.frame.fill(0);}await yieldTurn();
    }
    if(size!==meta.info.byteLength||digest.digest('hex')!==meta.info.sha256)throw new Error('Current attachment plaintext digest changed before retirement');
   }finally{key?.fill(0);oldKey?.fill(0);clear.fill(0);original?.fill(0);}
  }
  const result={assertCurrent(){signal?.throwIfAborted();if(JSON.stringify(find())!==capture||manifests.some(m=>JSON.stringify(frames(m.id))!==m.json))throw new Error('Retirement metadata changed after physical authentication');for(const lease of leases)lease.assertCurrent();},release(){for(const lease of leases)lease.release();}};result.assertCurrent();returned=true;return result;
 }finally{if(!returned)for(const lease of leases)lease.release();}
}
