import type Database from 'better-sqlite3';
import type {PersonalVault} from './personal-vault.js';
/** 按真实AEAD主体枚举残留，索引丢失不能遗留正文；同Case删除事务收紧。 */
export function eraseCaseSaydoEvents(db:Database.Database,vault:PersonalVault,space:string,caseId:string,time:number){
 if(!db.inTransaction||!vault.usesDatabase(db))throw Error('saydo_event_erasure_database');
 for(const [prefix,table] of [['saydo-business:','personal_saydo_business_jobs'],['saydo-event-map:','personal_saydo_event_mappings'],['case-revision:saydo-event:','personal_saydo_event_receipts']]){
  const matching=new Set<string>();let after=prefix!;
  while(true){const rows=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND envelope<>'' AND id>? AND id<? ORDER BY id LIMIT 64").all(after,prefix+'\uffff') as Array<{id:string;space_id:string}>;if(!rows.length)break;
   for(const row of rows){const item=vault.readCaseObjectForErasure<{id:string;spaceId:string;caseId:string}>(row.space_id,row.id);if(!item||row.id!==prefix+item.value.id||row.space_id!==item.value.spaceId||typeof item.value.caseId!=='string')throw Error('saydo_event_erasure_identity');if(row.space_id===space&&item.value.caseId===caseId)matching.add(row.id);}after=rows[rows.length-1]!.id;
  }
  const refs=db.prepare(`SELECT id,object_id FROM ${table} WHERE space_id=? AND case_id=?`).all(space,caseId) as Array<{id:string;object_id:string}>;
  for(const ref of refs){if(ref.object_id!==prefix+ref.id)throw Error('saydo_event_erasure_reference');if(!matching.has(ref.object_id)&&!db.prepare("SELECT 1 FROM personal_objects WHERE id=? AND space_id=? AND kind='case' AND envelope='' AND state='deleted'").get(ref.object_id,space))throw Error('saydo_event_erasure_reference');}
  for(const id of matching)vault.eraseCaseObjectResidual(space,id);
  db.prepare(`UPDATE ${table} SET erased=1,quarantined=1 WHERE space_id=? AND case_id=?`).run(space,caseId);
 }
 db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('saydo.event_erased',?,0,?)").run(caseId,time);
}
