import type Database from "better-sqlite3";
interface MandateCleanupVault {
 usesDatabase(db:Database.Database):boolean;
 readCaseObject<T>(spaceId:string,id:string):{revision:number;value:T}|null;
 eraseCaseObject(spaceId:string,id:string):void;
}
import type {MandateActivationPreview} from "./mandate-activation-types.js";
import {ClientError} from "../../modules/shared/client-error.js";
/** No ref-row dependency: deletion also visits old writers' orphan AEAD challenge material. */
export function eraseMandateActivationMaterial(db:Database.Database,vault:MandateCleanupVault,scope:{caseId?:string;recordIds?:readonly string[]},time:number){
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("激活呈现清理必须同事务",409);
 const ids=new Set(scope.recordIds??[]);let after="";
 for(;;){const rows=db.prepare("SELECT id,space_id,state,envelope FROM personal_objects WHERE kind='case' AND id>? AND substr(id,1,18)='mandate-challenge:' ORDER BY id LIMIT 32").all(after) as Array<{id:string;space_id:string;state:string;envelope:string}>;if(!rows.length)break;
  for(const row of rows){after=row.id;if(row.state==="deleted"&&row.envelope==="")continue;
   const item=vault.readCaseObject<Omit<MandateActivationPreview,"state">&{consumed:boolean}>(row.space_id,row.id),value=item?.value;
   if(!value||value.target.kind!=="mandate_activation"||row.id!==`mandate-challenge:${value.target.id}`||value.target.spaceId!==row.space_id||value.presentation.mandateId!==value.target.mandateId||!Array.isArray(value.presentation.effects))throw new ClientError("激活呈现归属损坏，删除停止",422);
   if(value.target.caseId!==scope.caseId&&!value.presentation.effects.some(effect=>effect.descriptor.recordIds.some(id=>ids.has(id))))continue;
   vault.eraseCaseObject(row.space_id,row.id);db.prepare("UPDATE personal_mandate_challenges SET quarantined=1 WHERE id=?").run(value.target.id);db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('mandate.presentation_erased',?,?,?)").run(value.target.id,item!.revision,time);
  }
 }
}
