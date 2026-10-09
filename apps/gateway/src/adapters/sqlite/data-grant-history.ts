import type Database from "better-sqlite3";
import type {DataGrant} from "./data-access-types.js";
import {ClientError} from "../../modules/shared/client-error.js";
export interface DataHistoryVault {usesDatabase(db:Database.Database):boolean;readCaseObject<T>(spaceId:string,id:string):{revision:number;value:T}|null;writeCaseObject(spaceId:string,id:string,revision:number,value:unknown):void;eraseCaseObject(spaceId:string,id:string):void}
function broken():never {throw new ClientError("资料授权历史或删除凭据损坏",422);}
export function assertDataGrantTombstone(db:Database.Database,vault:DataHistoryVault,row:{id:string;space_id:string;object_id:string;revision:number;erased:number}){
 const object=db.prepare("SELECT state,envelope FROM personal_objects WHERE id=? AND space_id=? AND kind='case'").get(row.object_id,row.space_id) as {state:string;envelope:string}|undefined;
 const item=vault.readCaseObject<{id:string;spaceId:string;revision:number;erasedAt:number}>(row.space_id,`data-erased:${row.id}`);
 if(!row.erased||row.object_id!==`data-grant:${row.id}`||object?.state!=="deleted"||object.envelope!==""||!item||item.revision!==1||item.value.id!==row.id||item.value.spaceId!==row.space_id||item.value.revision!==row.revision||!Number.isSafeInteger(item.value.erasedAt))broken();
}
/** Call before replacing the current AEAD, inside the same business transaction. */
export function appendDataGrantHistory(db:Database.Database,vault:DataHistoryVault,next:DataGrant){
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("资料授权历史必须同事务",409);
 const current=vault.readCaseObject<DataGrant>(next.spaceId,`data-grant:${next.id}`);
 if(current&&(current.value.id!==next.id||current.value.spaceId!==next.spaceId||current.value.revision!==current.revision||current.revision+1!==next.revision))broken();
 const head=db.prepare("SELECT first_revision,erased,legacy_baseline FROM personal_data_history_heads WHERE grant_id=?").get(next.id) as {first_revision:number;erased:number;legacy_baseline:number}|undefined;
 if(head?.erased)broken();
 if(current&&head){const rows=db.prepare("SELECT count(*) AS n,min(revision) AS lo,max(revision) AS hi FROM personal_data_grant_versions WHERE grant_id=?").get(next.id) as {n:number;lo:number|null;hi:number|null};if(!(head.legacy_baseline===1&&rows.n===0&&head.first_revision===current.revision)&&(rows.lo!==head.first_revision||rows.hi!==current.revision||rows.n!==current.revision-head.first_revision+1))broken();}
 if(!head)db.prepare("INSERT INTO personal_data_history_heads(grant_id,first_revision,erased) VALUES(?,?,0)").run(next.id,current?.revision??next.revision);
 const put=(grant:DataGrant)=>{const objectId=`case-revision:data-grant:${grant.id}:${grant.revision}`,old=db.prepare("SELECT object_id FROM personal_data_grant_versions WHERE grant_id=? AND revision=?").get(grant.id,grant.revision) as {object_id:string}|undefined;
  if(old){const saved=vault.readCaseObject<DataGrant>(grant.spaceId,old.object_id);if(old.object_id!==objectId||!saved||saved.revision!==1||JSON.stringify(saved.value)!==JSON.stringify(grant))broken();return;}
  vault.writeCaseObject(grant.spaceId,objectId,1,grant);db.prepare("INSERT INTO personal_data_grant_versions VALUES(?,?,?)").run(grant.id,grant.revision,objectId);
 };
 if(current)put(current.value);put(next);db.prepare("UPDATE personal_data_history_heads SET legacy_baseline=0 WHERE grant_id=?").run(next.id);
}
export function eraseDataGrantHistory(db:Database.Database,vault:DataHistoryVault,grant:DataGrant,time:number){
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("资料授权历史擦除必须同事务",409);
 const prefix=`case-revision:data-grant:${grant.id}:`;let after=prefix;
 for(;;){const rows=db.prepare("SELECT id,space_id,state,envelope FROM personal_objects WHERE id>? AND id<? AND kind='case' ORDER BY id LIMIT 32").all(after,prefix+"\uffff") as Array<{id:string;space_id:string;state:string;envelope:string}>;if(!rows.length)break;
  for(const row of rows){after=row.id;if(row.state==="deleted"&&row.envelope==="")continue;const saved=vault.readCaseObject<DataGrant>(row.space_id,row.id),g=saved?.value;if(!g||saved!.revision!==1||row.id!==`case-revision:data-grant:${g.id}:${g.revision}`||g.spaceId!==row.space_id)broken();if(g.id===grant.id){if(g.spaceId!==grant.spaceId)broken();vault.eraseCaseObject(row.space_id,row.id);}}
 }
 const projection=db.prepare("SELECT space_id,kind,revision FROM personal_data_grants WHERE id=?").get(grant.id) as {space_id:string;kind:string;revision:number}|undefined;
 const current=db.prepare("SELECT state,envelope,space_id FROM personal_objects WHERE id=?").get(`data-grant:${grant.id}`) as {state:string;envelope:string;space_id:string}|undefined;if(!current||current.space_id!==grant.spaceId)broken();
 let revision:number;let alreadyErased=false;
 if(current.state==="active"){const item=vault.readCaseObject<DataGrant>(grant.spaceId,`data-grant:${grant.id}`),value=item?.value;if(!item||!value||value.id!==grant.id||value.spaceId!==grant.spaceId||value.kind!==grant.kind||value.revision!==item.revision||item.revision<grant.revision)broken();revision=item.revision;}
 else {const item=vault.readCaseObject<{id:string;spaceId:string;revision:number;erasedAt:number}>(grant.spaceId,`data-erased:${grant.id}`),value=item?.value;if(current.state!=="deleted"||current.envelope!==""||!item||item.revision!==1||!value||value.id!==grant.id||value.spaceId!==grant.spaceId||!Number.isSafeInteger(value.revision)||value.revision<grant.revision||!Number.isSafeInteger(value.erasedAt))broken();revision=value.revision;alreadyErased=true;}
 if(projection&&(projection.space_id!==grant.spaceId||projection.kind!==grant.kind||projection.revision!==revision))broken();
 if(!alreadyErased){vault.writeCaseObject(grant.spaceId,`data-erased:${grant.id}`,1,{id:grant.id,spaceId:grant.spaceId,revision,erasedAt:time});vault.eraseCaseObject(grant.spaceId,`data-grant:${grant.id}`);}
 db.prepare("INSERT OR IGNORE INTO personal_data_grants(id,kind,space_id,object_id,revision,state,erased) VALUES(?,?,?,?,?,'revoked',1)").run(grant.id,grant.kind,grant.spaceId,`data-grant:${grant.id}`,revision);db.prepare("UPDATE personal_data_grants SET erased=1,state='revoked' WHERE id=?").run(grant.id);db.prepare("INSERT OR IGNORE INTO personal_data_history_heads(grant_id,first_revision,erased) VALUES(?,?,1)").run(grant.id,grant.revision);db.prepare("UPDATE personal_data_history_heads SET erased=1 WHERE grant_id=?").run(grant.id);
 db.prepare("DELETE FROM personal_data_grant_versions WHERE grant_id=?").run(grant.id);
}
