import type Database from "better-sqlite3";
interface ErasureVault {usesDatabase(db:Database.Database):boolean;readCaseObject<T>(spaceId:string,id:string):{revision:number;value:T}|null;eraseCaseObject(spaceId:string,id:string):void}
import {ClientError} from "../../modules/shared/client-error.js";
/** Independently authenticate namespace objects; lost/corrupt SQL references cannot retain or erase another Case body. */
export function eraseCaseNativeStatus(db:Database.Database,vault:ErasureVault,spaceId:string,caseId:string,time:number){
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("原生查询删除须同事务",409);
 for(const [prefix,table] of [["native-status-compiler:","personal_native_status_compilers"],["native-status-attempt:","personal_native_status_attempts"]]){
  const matching=new Set<string>();const objects=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND state='active' AND id>=? AND id<? ORDER BY id").all(prefix,prefix+"\uffff") as Array<{id:string;space_id:string}>;
  for(const object of objects){const item=vault.readCaseObject<{id:string;spaceId:string;caseId:string}>(object.space_id,object.id);if(!item||object.id!==prefix+item.value.id||item.value.spaceId!==object.space_id||typeof item.value.caseId!=="string")throw new ClientError("原生查询密文身份损坏",422);if(item.value.spaceId===spaceId&&item.value.caseId===caseId)matching.add(object.id);}
  const refs=db.prepare(`SELECT id,object_id FROM ${table} WHERE space_id=? AND case_id=?`).all(spaceId,caseId) as Array<{id:string;object_id:string}>;
  for(const ref of refs){if(ref.object_id!==prefix+ref.id)throw new ClientError("原生查询引用身份损坏",422);const erased=db.prepare("SELECT 1 FROM personal_objects WHERE id=? AND space_id=? AND kind='case' AND state='deleted' AND envelope=''").get(ref.object_id,spaceId);if(!erased&&!matching.has(ref.object_id))throw new ClientError("原生查询引用不属于待删除事项",422);}
  for(const id of matching)vault.eraseCaseObject(spaceId,id);
  db.prepare(`UPDATE ${table} SET erased=1,quarantined=1 WHERE space_id=? AND case_id=?`).run(spaceId,caseId);
 }
 db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('mandate.status_erased',?,0,?)").run(caseId,time);
}
