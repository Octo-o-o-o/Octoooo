import type Database from 'better-sqlite3';
import type {PersonalVault} from './personal-vault.js';
import {ClientError} from '../../modules/shared/client-error.js';
export function eraseCaseMaintenance(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string){
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError('维护删除必须同事务',409);
 const prefix='maintenance-job:';for(const row of db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND envelope<>'' AND id>=? AND id<?").all(prefix,prefix+'\uffff') as Array<{id:string;space_id:string}>){const f=vault.readCaseObjectForErasure<{id:string;spaceId:string;caseId:string}>(row.space_id,row.id)?.value;if(!f||row.id!==prefix+f.id||row.space_id!==f.spaceId||typeof f.caseId!=='string')throw new ClientError('维护删除身份损坏',422);if(f.spaceId===spaceId&&f.caseId===caseId)vault.eraseCaseObjectResidual(spaceId,row.id);}
 db.prepare('UPDATE personal_maintenance_jobs SET erased=1,quarantined=1 WHERE space_id=? AND case_id=?').run(spaceId,caseId);
}
