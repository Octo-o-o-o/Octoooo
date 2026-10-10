import type Database from 'better-sqlite3';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDeviceInputPermission} from '../../modules/shared/personal-device-input-types.js';
import type {PersonalDeviceGrant} from '../../modules/shared/personal-device-types.js';
import {ClientError} from '../../modules/shared/client-error.js';
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
/** Existing Case deletion transaction. Source deletion removes complete multi-Case grant, including orphan/deleted-state ciphertext; never grants other Cases extra authority. */
export function eraseCaseDeviceGrants(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string,time:number){
 if(!db.inTransaction||!uuid(caseId))throw new ClientError('设备资料删除需有效事务身份',409);
 eraseCaseDeviceInputs(db,vault,spaceId,caseId,time);
 const rows=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND envelope<>'' AND (id GLOB 'device-grant:*' OR id GLOB 'case-revision:device-grant:*')").all() as Array<{id:string;space_id:string}>;
 if(rows.length>3072)throw new ClientError('设备资料历史超出审查容量',422);
 const authenticated=rows.map(row=>{const item=vault.readCaseObjectForErasure<PersonalDeviceGrant>(row.space_id,row.id),v=item?.value;if(!v||!uuid(v.id)||v.spaceId!==row.space_id||!Number.isSafeInteger(v.revision)||v.revision<1||!Array.isArray(v.cases)||v.cases.length>32||v.cases.some(c=>!uuid(c.caseId))||!['active','revoked'].includes(v.state)||!(row.id==='device-grant:'+v.id&&item!.revision===v.revision||row.id==='case-revision:device-grant:'+v.id+':'+v.revision&&item!.revision===1))throw new ClientError('设备资料删除身份损坏',422);return {row,value:v};});
 const ids=new Set(authenticated.filter(x=>x.value.spaceId===spaceId&&x.value.cases.some(c=>c.caseId===caseId)).map(x=>x.value.id));
 for(const id of ids){const all=authenticated.filter(x=>x.value.id===id);if(all.some(x=>x.value.spaceId!==spaceId))throw new ClientError('设备资料跨空间身份损坏',422);for(const x of all)vault.eraseCaseObjectResidual(spaceId,x.row.id);db.prepare('DELETE FROM personal_device_grant_versions WHERE id=?').run(id);db.prepare('DELETE FROM personal_device_grants WHERE id=?').run(id);db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('device_summary.source_erased',id,Math.max(...all.map(x=>x.value.revision)),time);}
}

/** Keep request-id tombstones so a new draft ID or new permission cannot resurrect the same erased input. */
function eraseCaseDeviceInputs(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string,time:number){
 const rows=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND envelope<>'' AND (id GLOB 'device-input-permission:*' OR id GLOB 'case-revision:device-input-permission:*' OR id GLOB 'device-input-submission:*')").all() as Array<{id:string;space_id:string}>;
 if(rows.length>8192)throw new ClientError('设备输入历史超出删除核验容量',422);
 for(const row of rows){
  const body=vault.readCaseObjectForErasure<Record<string,unknown>>(row.space_id,row.id),v=body?.value;
  if(!v||!uuid(v.id)||v.spaceId!==row.space_id)throw new ClientError('设备输入删除身份损坏',422);
  let sourceCase:string,kind:'permission'|'submission';
  if(row.id.startsWith('device-input-submission:')){
   if(row.id!==`device-input-submission:${v.id}`||!uuid(v.caseId)||!uuid(v.permissionId)||!uuid(v.requestId)||typeof v.deviceId!=='string')throw new ClientError('设备原请求删除身份损坏',422);
   sourceCase=v.caseId;kind='submission';
  }else{
   const permission=v as unknown as PersonalDeviceInputPermission;
   if(!Number.isSafeInteger(permission.revision)||permission.revision<1||!permission.caseScope||!uuid(permission.caseScope.caseId)||!(row.id===`device-input-permission:${permission.id}`&&body!.revision===permission.revision||row.id===`case-revision:device-input-permission:${permission.id}:${permission.revision}`&&body!.revision===1))throw new ClientError('设备输入许可删除身份损坏',422);
   sourceCase=permission.caseScope.caseId;kind='permission';
  }
  if(row.space_id!==spaceId||sourceCase!==caseId)continue;
  vault.eraseCaseObjectResidual(spaceId,row.id);
  const table=kind==='permission'?'personal_device_input_permissions':'personal_device_input_submissions';
  db.prepare(`UPDATE ${table} SET quarantined=1 WHERE id=?`).run(v.id);
  db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('device_input.source_erased',row.id,body!.revision,time);
 }
}
