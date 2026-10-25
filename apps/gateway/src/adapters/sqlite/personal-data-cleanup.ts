import {eraseArtifactScope} from "./personal-artifacts-erasure.js";
import {validateAttachmentSubjects} from "../../modules/shared/personal-data-media.js";
import {assertDataGrantTombstone,eraseDataGrantHistory} from "./data-grant-history.js";
import type Database from "better-sqlite3";
import type { DataGrant, DataCompiledContext } from "./data-access-types.js";
import { ClientError } from "../../modules/shared/client-error.js";
import {eraseIntegrationMemoryUseContext,type MemoryUseErasureVault} from './personal-integration-memory-use-erasure.js';
interface DataCleanupVault extends MemoryUseErasureVault {
  usesDatabase(db:Database.Database):boolean;
  readCaseObject<T>(spaceId:string,id:string):{revision:number;value:T}|null;
  readCaseObjectForErasure<T>(spaceId:string,id:string):{revision:number;value:T}|null;
  eraseCaseObjectResidual(spaceId:string,id:string):void;
  writeCaseObject(spaceId:string,id:string,revision:number,value:unknown):void;
  eraseCaseObject(spaceId:string,id:string):void;
}
/** Same deletion/restriction transaction, including missing-ref legacy contexts. No network side effects. */
export function erasePersonalDataScope(db:Database.Database,vault:DataCleanupVault,scope:{recordIds?:readonly string[];attachmentIds?:readonly string[];caseId?:string},time:number):void {
  if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("资料授权清理需要同事务",409);
  if(scope.caseId!==undefined||scope.attachmentIds?.length)eraseArtifactScope(db,vault,scope,time);
  const ids=new Set(scope.recordIds??[]),attachmentIds=new Set(scope.attachmentIds??[]);
  const attachmentMatch=(value:Pick<DataGrant,"attachmentSubjects">)=>{if(value.attachmentSubjects===undefined)return false;validateAttachmentSubjects(value.attachmentSubjects);return value.attachmentSubjects.some(s=>attachmentIds.has(s.id));};
  function* rows<T extends {id:string}>(table:"personal_data_contexts"|"personal_data_grants"):Generator<T>{let after="";for(;;){const batch=db.prepare(`SELECT * FROM ${table} WHERE id>? ORDER BY id LIMIT 32`).all(after) as T[];if(!batch.length)return;for(const row of batch){after=row.id;yield row;}}}
  for(const row of rows<{id:string;space_id:string;case_id:string;object_id:string;state:string}>("personal_data_contexts")){
    const object=db.prepare("SELECT envelope,state FROM personal_objects WHERE id=?").get(row.object_id) as {envelope:string;state:string}|undefined;
    if(object?.envelope===""&&object.state==="deleted")continue;
    const item=vault.readCaseObject<DataCompiledContext>(row.space_id,row.object_id),c=item?.value;
    if(!c||c.id!==row.id||c.spaceId!==row.space_id||c.caseId!==row.case_id||row.object_id!==`data-context:${c.id}`)throw new ClientError("资料包删除归属损坏",422);
    if(c.caseId===scope.caseId||Object.keys(c.recordRevisions).some(id=>ids.has(id))||attachmentMatch(c)){eraseIntegrationMemoryUseContext(db,vault,c.id,time);vault.eraseCaseObject(c.spaceId,row.object_id);db.prepare("UPDATE personal_data_contexts SET state='erased' WHERE id=?").run(c.id);db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('data.context_erased',?,1,?)").run(c.id,time);}
  }
  for(const row of rows<{id:string;space_id:string;object_id:string;revision:number;state:string;erased:number}>("personal_data_grants")){

    if(row.erased){assertDataGrantTombstone(db,vault,row);continue;}
    const item=vault.readCaseObject<DataGrant>(row.space_id,row.object_id),g=item?.value;
    if(!g||g.id!==row.id||g.spaceId!==row.space_id||g.revision!==row.revision||g.state!==row.state||row.object_id!==`data-grant:${g.id}`)throw new ClientError("资料授权删除归属损坏",422);
    if(g.caseId===scope.caseId||Object.keys(g.recordRevisions).some(id=>ids.has(id))||attachmentMatch(g)){eraseDataGrantHistory(db,vault,g,time);db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('data.grant_scope_erased',?,?,?)").run(g.id,g.revision,time);}
  }
  // Enumerate AEAD namespace independently: a legacy writer may have removed projection and reference rows.
  let after="";for(;;){const batch=db.prepare("SELECT id,space_id FROM personal_objects WHERE kind='case' AND state='active' AND id>? AND substr(id,1,13)='data-context:' ORDER BY id LIMIT 32").all(after) as Array<{id:string;space_id:string}>;if(!batch.length)break;
    for(const row of batch){after=row.id;const item=vault.readCaseObject<DataCompiledContext>(row.space_id,row.id),c=item?.value;
      if(!c||row.id!==`data-context:${c.id}`||c.spaceId!==row.space_id||!c.recordRevisions||typeof c.recordRevisions!=="object")throw new ClientError("孤立资料包身份损坏，停止删除",422);
      if(c.caseId===scope.caseId||Object.keys(c.recordRevisions).some(id=>ids.has(id))||attachmentMatch(c)){eraseIntegrationMemoryUseContext(db,vault,c.id,time);vault.eraseCaseObject(c.spaceId,row.id);db.prepare("UPDATE personal_data_contexts SET state='erased' WHERE id=?").run(c.id);db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('data.orphan_context_erased',?,1,?)").run(c.id,time);}
    }
  }
  // Grant/history ownership is authenticated independently of mutable references.
  for(const prefix of ["data-grant:","case-revision:data-grant:"]){let cursor=prefix;for(;;){const batch=db.prepare("SELECT id,space_id FROM personal_objects WHERE id>? AND id<? AND kind='case' AND state='active' ORDER BY id LIMIT 32").all(cursor,prefix+"\uffff") as Array<{id:string;space_id:string}>;if(!batch.length)break;for(const row of batch){cursor=row.id;const live=db.prepare("SELECT state,envelope FROM personal_objects WHERE id=?").get(row.id) as {state:string;envelope:string}|undefined;if(live?.state==="deleted"&&live.envelope==="")continue;const item=vault.readCaseObject<DataGrant>(row.space_id,row.id),g=item?.value;if(!g||g.spaceId!==row.space_id||row.id!==(prefix==="data-grant:"?`data-grant:${g.id}`:`case-revision:data-grant:${g.id}:${g.revision}`)||!g.recordRevisions||typeof g.recordRevisions!=="object")throw new ClientError("孤立授权历史归属损坏",422);if(g.caseId===scope.caseId||Object.keys(g.recordRevisions).some(id=>ids.has(id))||attachmentMatch(g))eraseDataGrantHistory(db,vault,g,time);}}}
  // Reports are source-derived metadata. Authenticate orphan bodies independently of mutable references.
  {const prefix="data-recipient-report:";let cursor=prefix;for(;;){const batch=db.prepare("SELECT id,space_id FROM personal_objects WHERE id>? AND id<? AND kind='case' AND state='active' ORDER BY id LIMIT 32").all(cursor,prefix+"\uffff") as Array<{id:string;space_id:string}>;if(!batch.length)break;
   for(const row of batch){cursor=row.id;const item=vault.readCaseObject<{id:string;spaceId:string;caseId:string;recordIds:string[];statement:string}>(row.space_id,row.id),r=item?.value;
    if(!r||item!.revision!==1||!/^[a-f0-9]{64}$/.test(r.id)||row.id!==prefix+r.id||r.spaceId!==row.space_id||r.statement!=="authenticated_principal_report"||!Array.isArray(r.recordIds)||r.recordIds.some(x=>typeof x!=="string"))throw new ClientError("接收方声明来源身份损坏",422);
    if(r.caseId===scope.caseId||r.recordIds.some(id=>ids.has(id))){vault.eraseCaseObject(r.spaceId,row.id);db.prepare("UPDATE personal_data_recipient_reports SET erased=1 WHERE id=?").run(r.id);}
   }
  }}
  for(const prefix of ["candidate-permission:","candidate-event:"]){let cursor=prefix;for(;;){const batch=db.prepare("SELECT id,space_id FROM personal_objects WHERE id>? AND id<? AND kind='case' AND state='active' ORDER BY id LIMIT 32").all(cursor,prefix+"\uffff") as Array<{id:string;space_id:string}>;if(!batch.length)break;
   for(const row of batch){cursor=row.id;const item=vault.readCaseObject<{id:string;spaceId:string;caseId:string|null;recordRevisions?:Record<string,number>;recordId?:string}>(row.space_id,row.id),v=item?.value;
    if(!v||!(prefix==="candidate-permission:"?/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v.id):/^[a-f0-9]{64}$/.test(v.id))||row.id!==prefix+v.id||v.spaceId!==row.space_id||prefix==="candidate-permission:"&&(!v.recordRevisions||Object.getPrototypeOf(v.recordRevisions)!==Object.prototype)||prefix==="candidate-event:"&&typeof v.recordId!=="string")throw new ClientError("候选提交来源归属损坏",422);
    if(v.caseId===scope.caseId||(prefix==="candidate-permission:"?Object.keys(v.recordRevisions!).some(id=>ids.has(id)):ids.has(v.recordId!))){vault.eraseCaseObject(v.spaceId,row.id);const table=prefix==="candidate-permission:"?"personal_candidate_permissions":"personal_candidate_events";db.prepare(`UPDATE ${table} SET erased=1 WHERE id=?`).run(v.id);}
   }
  }}
  // All pending effects are already cancelled by the surrounding vault/Case restriction transaction.
  // admitted/unknown and data reservations remain charged until truthful reconciliation.
}
