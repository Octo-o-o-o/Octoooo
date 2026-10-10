import type Database from 'better-sqlite3';
import type {PersonalVault} from './personal-vault.js';
import {ClientError} from '../../modules/shared/client-error.js';
/** Enumerate authenticated bodies too: deleting a projection cannot retain an orphan Case source. */
export function eraseCaseConnectionHumanStarts(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string){
 if(!db.inTransaction)throw new ClientError('本人输入首轮删除需要同一事务',409);
 const rows=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND state='active' AND id LIKE 'connection-trial:%'").all() as Array<{id:string;space_id:string}>;
 if(rows.length>2048)throw new ClientError('本人输入首轮对象超出已登记容量',422);
 for(const row of rows){const id=row.id.slice('connection-trial:'.length);if(!/^[a-f0-9-]{36}$/.test(id))throw new ClientError('首轮对象身份损坏',422);const item=vault.readCaseObject<{id:string;spaceId:string;payload:{operation:string;source?:{caseId:string}}}>(row.space_id,row.id);if(!item||item.value.id!==id||item.value.spaceId!==row.space_id||!item.value.payload)throw new ClientError('首轮对象身份损坏',422);
 if(item.value.payload.operation!=='codex_user_input_start_v1')continue;const source=item.value.payload.source;if(!source||typeof source.caseId!=='string')throw new ClientError('首轮事项绑定损坏',422);if(row.space_id!==spaceId||source.caseId!==caseId)continue;
 vault.eraseCaseObject(spaceId,row.id);db.prepare('DELETE FROM personal_connection_trials WHERE id=?').run(id);
 }
}
