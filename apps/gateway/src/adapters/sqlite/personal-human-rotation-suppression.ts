import {createHmac,timingSafeEqual} from 'node:crypto';
import type Database from 'better-sqlite3';
import {rotationOpen,rotationSeal} from './personal-key-rotation-crypto.js';
import type {DigestJob} from './personal-key-rotation-digests.js';
type Identity={nodeId:string;ownerId:string;keyId:string};
type Tombstone={id:string;source_registration_id:string;source_key:string;source_key_id:string;erased:number};
type Staged={job_id:string;request_id:string;registration_id:string;source_key:string;key_id:string;envelope:string;compacted:number;verified:number};
const keyAAD=(node:string,owner:string,keyId:string)=>JSON.stringify(['anyvia-human-erased-source-reject-only-key-v1',node,owner,keyId]);
const rowAAD=(node:string,owner:string,id:string)=>JSON.stringify(['anyvia-human-erased-source-tombstone-v1',node,owner,id]);
const payload=(row:Tombstone)=>({version:1,requestId:row.id,registrationId:row.source_registration_id,sourceKey:row.source_key,keyId:row.source_key_id});
function proveTombstone(root:Buffer,node:string,owner:string,row:Tombstone,envelope:string){const clear=rotationOpen(root,JSON.parse(envelope),rowAAD(node,owner,row.id),4096);try{if(clear.toString('utf8')!==JSON.stringify(payload(row)))throw new Error('Erased source suppression identity mismatch');}finally{clear.fill(0);}}
/** Retention only: this function can throw or return void, never grant authority or identify a live request. */
export function rejectRotatedErasedHumanSource(db:Database.Database,root:Buffer,identity:Identity,registrationId:string,canonical:string):void{
 const values:unknown=JSON.parse(canonical);if(!Array.isArray(values)||values.length!==8||values[0]!=='human-native-v1'||values[1]!==registrationId)throw new Error('Invalid fixed native source suppression input');
 const ids=db.prepare('SELECT DISTINCT source_key_id FROM personal_human_requests WHERE erased=1 AND source_registration_id=? LIMIT 129').all(registrationId) as Array<{source_key_id:string}>;if(ids.length>128)throw new Error('Erased source suppression epochs exceed bounded review');
 for(const {source_key_id:keyId} of ids){let capability:Buffer|undefined;
  try{if(keyId===identity.keyId)continue;const sealed=db.prepare('SELECT envelope FROM personal_human_source_keys WHERE key_id=?').get(keyId) as {envelope:string}|undefined;if(!sealed)throw new Error('Historical erased source capability missing');capability=rotationOpen(root,JSON.parse(sealed.envelope),keyAAD(identity.nodeId,identity.ownerId,keyId),32);
   const digest=createHmac('sha256',capability).update('attachment-cursor-v1:'+canonical).digest('hex');const row=db.prepare('SELECT id,source_registration_id,source_key,source_key_id,erased FROM personal_human_requests WHERE erased=1 AND source_registration_id=? AND source_key_id=? AND source_key=?').get(registrationId,keyId,digest) as Tombstone|undefined;if(!row)continue;
   const protectedRow=db.prepare('SELECT envelope FROM personal_human_source_tombstones WHERE request_id=?').get(row.id) as {envelope:string}|undefined;if(!protectedRow)throw new Error('Authenticated erased source tombstone missing');proveTombstone(root,identity.nodeId,identity.ownerId,row,protectedRow.envelope);throw new Error('原生请求已删除，旧来源不能复活');
  }finally{capability?.fill(0);}
 }
}
/** Bounded scan; original immutable erased metadata is retained, never rewritten into a live identity. */
export function stageErasedHumanSources(db:Database.Database,job:DigestJob,oldRoot:Buffer,newRoot:Buffer,after:string|null):{cursor:string|null;complete:boolean;retained:boolean}{
 const candidates=db.prepare('SELECT id,source_registration_id,source_key,source_key_id,erased FROM personal_human_requests WHERE erased=1 AND id>? ORDER BY id LIMIT 33').all(after??'') as Tombstone[],batch=candidates.slice(0,32);
 for(const row of batch){let key:Buffer|undefined;
  try{if(row.source_key_id===job.old_key_id)key=Buffer.from(oldRoot);else{const saved=db.prepare('SELECT envelope FROM personal_human_source_keys WHERE key_id=?').get(row.source_key_id) as {envelope:string}|undefined,existing=db.prepare('SELECT envelope FROM personal_human_source_tombstones WHERE request_id=?').get(row.id) as {envelope:string}|undefined;if(!saved||!existing)throw new Error('Prior erased source capability is incomplete');key=rotationOpen(oldRoot,JSON.parse(saved.envelope),keyAAD(job.node_id,job.owner_id,row.source_key_id),32);proveTombstone(oldRoot,job.node_id,job.owner_id,row,existing.envelope);}
   const prior=db.prepare('SELECT envelope FROM personal_key_rotation_human_keys WHERE job_id=? AND key_id=?').get(job.job_id,row.source_key_id) as {envelope:string}|undefined;
   if(prior){const checked=rotationOpen(newRoot,JSON.parse(prior.envelope),keyAAD(job.node_id,job.owner_id,row.source_key_id),32);try{if(!timingSafeEqual(key,checked))throw new Error('Suppression capability staging conflict');}finally{checked.fill(0);}}
   else {if((db.prepare('SELECT count(*) n FROM personal_key_rotation_human_keys WHERE job_id=?').get(job.job_id) as {n:number}).n>=128)throw new Error('Too many retained reject-only source epochs');db.prepare('INSERT INTO personal_key_rotation_human_keys VALUES(?,?,?)').run(job.job_id,row.source_key_id,JSON.stringify(rotationSeal(newRoot,key,keyAAD(job.node_id,job.owner_id,row.source_key_id))));}
   const clear=Buffer.from(JSON.stringify(payload(row)));try{const envelope=JSON.stringify(rotationSeal(newRoot,clear,rowAAD(job.node_id,job.owner_id,row.id)));proveTombstone(newRoot,job.node_id,job.owner_id,row,envelope);db.prepare('INSERT INTO personal_key_rotation_human_tombstones(job_id,request_id,registration_id,source_key,key_id,envelope) VALUES(?,?,?,?,?,?)').run(job.job_id,row.id,row.source_registration_id,row.source_key,row.source_key_id,envelope);}finally{clear.fill(0);}
  }finally{key?.fill(0);}
 }
 return{cursor:batch.at(-1)?.id??after,complete:candidates.length<=32,retained:batch.length>0};
}
export function publishErasedHumanSources(db:Database.Database,job:DigestJob,newRoot:Buffer):void{
 const rows=db.prepare('SELECT * FROM personal_key_rotation_human_tombstones WHERE job_id=? AND compacted=0 ORDER BY request_id LIMIT 32').all(job.job_id) as Staged[];
 for(const staged of rows){if(staged.verified!==1)throw new Error('Erased source proof invalidated');const row=db.prepare('SELECT id,source_registration_id,source_key,source_key_id,erased FROM personal_human_requests WHERE id=?').get(staged.request_id) as Tombstone|undefined;if(!row||row.erased!==1||row.source_registration_id!==staged.registration_id||row.source_key!==staged.source_key||row.source_key_id!==staged.key_id)throw new Error('Erased source changed before publication');proveTombstone(newRoot,job.node_id,job.owner_id,row,staged.envelope);db.prepare('INSERT INTO personal_human_source_tombstones(request_id,registration_id,source_key,key_id,envelope) VALUES(?,?,?,?,?) ON CONFLICT(request_id) DO UPDATE SET envelope=excluded.envelope').run(row.id,row.source_registration_id,row.source_key,row.source_key_id,staged.envelope);db.prepare('UPDATE personal_key_rotation_human_tombstones SET compacted=1 WHERE job_id=? AND request_id=?').run(job.job_id,row.id);}
}
