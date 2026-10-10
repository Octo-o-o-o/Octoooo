import {nativeHumanSourceIdentity,nativeHumanSession,humanBindingSession} from "../../modules/shared/native-human-identity.js";
import {randomUUID,timingSafeEqual} from "node:crypto";
import type Database from "better-sqlite3";
import type {NativeHumanRequest} from "@anyvia/connector-api";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {HumanRequest} from "./human-request-types.js";
import {ClientError} from "../../modules/shared/client-error.js";
/** Only an authenticated managed connector broker can create these bindings; HTTP never accepts them. */
export type HumanSourceBinding = {registrationId:string;spaceId:string;caseId:string;ownerId:string;instanceEpoch:string}&({protocol?:"codex-app-server";threadId:string}|{protocol:"acp-v1";nativeSessionId:string}|{protocol:"claude-agent-sdk";nativeSessionId:string});
export class PersonalHumanRequests {
 constructor(private db:Database.Database,private vault:PersonalVault){if(!vault.usesDatabase(db))throw new Error("HumanRequest and vault must share database");}
 usesDatabase(db:Database.Database){return this.db===db;}
 private boundary(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=="unlocked")throw new ClientError("请先解锁",423);if(!expected||expected.nodeId!==s.nodeId||expected.authorityEpoch!==s.authorityEpoch||expected.vaultGeneration!==s.vaultGeneration||expected.restrictionSequence!==s.restrictionSequence)throw new ClientError("回应权限代次已变化",409);}
 private audit(op:string,id:string,rev:number,time:number){this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(op,id,rev,time);}
 private mark(spaceId:string,id:string){this.vault.attachmentScope(spaceId);const s=this.vault.status(),r=this.db.prepare("SELECT h.revision,h.erased,c.revision AS case_revision,c.state AS case_state FROM personal_human_requests h JOIN personal_cases c ON c.id=h.case_id WHERE h.id=? AND h.space_id=?").get(id,spaceId);const attempts=this.db.prepare("SELECT sequence FROM personal_human_state WHERE singleton=1").get();return JSON.stringify([s.nodeId,s.authorityEpoch,s.vaultGeneration,s.restrictionSequence,r,attempts]);}
 get(spaceId:string,id:string):HumanRequest{const mark=this.mark(spaceId,id),row=this.db.prepare("SELECT revision,object_id,case_id FROM personal_human_requests WHERE id=? AND space_id=? AND erased=0").get(id,spaceId) as {revision:number;object_id:string;case_id:string}|undefined;if(!row)throw new ClientError("本人回应不存在",404);const item=this.vault.readCaseObject<HumanRequest>(spaceId,row.object_id);if(!item||item.revision!==row.revision||item.value.revision!==row.revision||item.value.id!==id||item.value.spaceId!==spaceId||item.value.caseId!==row.case_id||item.value.ownerId!==this.vault.status().ownerId)throw new ClientError("本人回应正文身份损坏",422);for(const attempt of item.value.attempts){const state=this.db.prepare("SELECT state FROM personal_dispatches WHERE id=?").get(attempt.dispatchId) as {state:HumanRequest["attempts"][number]["state"]}|undefined;if(!state)throw new ClientError("回应出站尝试缺失",422);attempt.state=state.state;}if(mark!==this.mark(spaceId,id))throw new ClientError("回应读取期间权限或内容已变化",409);return item.value;}
 private checkHistory(id:string,currentRevision:number):void {
  const counts=this.db.prepare("SELECT count(*) AS n,min(revision) AS lo,max(revision) AS hi FROM personal_human_versions WHERE id=?").get(id) as {n:number;lo:number;hi:number};
  if(counts.n!==currentRevision||counts.lo!==1||counts.hi!==currentRevision)throw new ClientError("本人回应历史不完整",422);
  const broken=this.db.prepare("SELECT 1 FROM personal_human_versions v LEFT JOIN personal_objects o ON o.id=v.object_id WHERE v.id=? AND (o.id IS NULL OR o.kind!='case' OR o.state!='active' OR o.envelope='') LIMIT 1").get(id);
  if(broken)throw new ClientError("本人回应历史正文缺失",422);
 }
 private watermark(spaceId:string){const status=this.vault.attachmentScope(spaceId),sequence=(this.db.prepare("SELECT sequence FROM personal_human_state WHERE singleton=1").get() as {sequence:number}).sequence,caseSequence=(this.db.prepare("SELECT sequence FROM personal_case_state WHERE singleton=1").get() as {sequence:number}).sequence;return [status.nodeId,spaceId,status.authorityEpoch,status.vaultGeneration,status.restrictionSequence,sequence,caseSequence];}
 private limit(limit:number){if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ClientError("分页数量需为1至50",400);if(this.db.inTransaction)throw new ClientError("不能分页读取未提交回应",409);}
 private encode(binding:unknown[],after:string|number){const body=Buffer.from(JSON.stringify([...binding,after])).toString("base64url");return body+"."+this.vault.attachmentCursor(body);}
 private decode(cursor:string|undefined,binding:unknown[],fallback:string|number){if(!cursor)return fallback;if(cursor.length>4096)throw new ClientError("回应游标无效",400);const [body,mac,...rest]=cursor.split(".");if(!body||!mac||rest.length)throw new ClientError("回应游标无效",400);const expected=this.vault.attachmentCursor(body);if(mac.length!==expected.length||!timingSafeEqual(Buffer.from(mac),Buffer.from(expected)))throw new ClientError("回应游标失效",409);let values:unknown;try{values=JSON.parse(Buffer.from(body,"base64url").toString());}catch{throw new ClientError("回应游标无效",400);}if(!Array.isArray(values)||values.length!==binding.length+1||JSON.stringify(values.slice(0,-1))!==JSON.stringify(binding)||typeof values.at(-1)!==typeof fallback)throw new ClientError("回应列表已变化，请重新核对",409);return values.at(-1) as string|number;}
 list(spaceId:string,caseId:string,limit=20,cursor?:string){this.limit(limit);this.vault.caseDispatchState(spaceId,caseId);const binding=["human-list-v1",...this.watermark(spaceId),caseId],after=this.decode(cursor,binding,"");const rows=this.db.prepare("SELECT id FROM personal_human_requests WHERE space_id=? AND case_id=? AND erased=0 AND id>? ORDER BY id LIMIT ?").all(spaceId,caseId,after,limit+1) as Array<{id:string}>;const result={caseId,spaceId,requests:rows.slice(0,limit).map(row=>this.get(spaceId,row.id)),nextCursor:rows.length>limit?this.encode(binding,rows[limit-1]!.id):null};if(JSON.stringify(binding)!==JSON.stringify(["human-list-v1",...this.watermark(spaceId),caseId]))throw new ClientError("回应列表读取期间发生变化",409);return result;}
 history(spaceId:string,id:string,limit=20,cursor?:string){this.limit(limit);const current=this.get(spaceId,id);this.checkHistory(id,current.revision);const binding=["human-history-v1",...this.watermark(spaceId),id,current.revision],before=this.decode(cursor,binding,current.revision+1);const rows=this.db.prepare("SELECT revision FROM personal_human_versions WHERE id=? AND revision<? ORDER BY revision DESC LIMIT ?").all(id,before,limit+1) as Array<{revision:number}>;const result={id,caseId:current.caseId,spaceId,currentRevision:current.revision,entries:rows.slice(0,limit),nextCursor:rows.length>limit?this.encode(binding,rows[limit-1]!.revision):null};if(JSON.stringify(binding)!==JSON.stringify(["human-history-v1",...this.watermark(spaceId),id,this.get(spaceId,id).revision]))throw new ClientError("回应历史已变化",409);return result;}
 version(spaceId:string,id:string,revision:number){this.limit(1);const before=JSON.stringify(this.watermark(spaceId)),current=this.get(spaceId,id);this.checkHistory(id,current.revision);if(!Number.isSafeInteger(revision)||revision<1||revision>current.revision)throw new ClientError("回应版本不存在",404);const row=this.db.prepare("SELECT object_id FROM personal_human_versions WHERE id=? AND revision=?").get(id,revision) as {object_id:string}|undefined;if(!row)throw new ClientError("回应版本不存在",404);const item=this.vault.readCaseObject<HumanRequest>(spaceId,row.object_id);if(!item||item.revision!==1||item.value.id!==id||item.value.caseId!==current.caseId||item.value.spaceId!==spaceId||item.value.revision!==revision||item.value.ownerId!==current.ownerId)throw new ClientError("回应历史身份损坏",422);if(before!==JSON.stringify(this.watermark(spaceId)))throw new ClientError("回应历史读取期间已变化",409);return {historical:true as const,request:item.value};}
 draft(spaceId:string,id:string){const request=this.get(spaceId,id),mark=this.mark(spaceId,id),row=this.db.prepare("SELECT object_id,revision FROM personal_human_drafts WHERE request_id=?").get(id) as {object_id:string;revision:number}|undefined;if(!row)return {draft:null};const item=this.vault.readCaseObject<{requestId:string;spaceId:string;revision:number;requestRevision:number;caseId?:string;nativeRef:HumanRequest["native"]["ref"];answers:Record<string,string[]>;updatedAt:number}>(spaceId,row.object_id);if(!item||item.revision!==row.revision||item.value.revision!==row.revision||item.value.requestId!==id||item.value.spaceId!==spaceId||item.value.caseId!==undefined&&item.value.caseId!==request.caseId)throw new ClientError("回应草稿身份损坏",422);if(mark!==this.mark(spaceId,request.id))throw new ClientError("草稿读取期间权限已变化",409);return {draft:{...item.value,caseId:request.caseId}};}
 saveDraft(spaceId:string,id:string,requestRevision:number,revision:number,answers:Record<string,string[]>,expected:PersonalWriteBoundary){if(!Number.isSafeInteger(revision)||revision<0||!answers||typeof answers!=="object"||Array.isArray(answers)||Object.getPrototypeOf(answers)!==Object.prototype||Object.keys(answers).length>64||Object.entries(answers).some(([k,a])=>k.length>256||!Array.isArray(a)||a.length>32||a.some(v=>typeof v!=="string"||Buffer.byteLength(v)>8192))||Buffer.byteLength(JSON.stringify(answers))>32768)throw new ClientError("回应草稿无效或过大",400);return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.boundary(expected);const request=this.get(spaceId,id);const digest=this.vault.attachmentCursor(JSON.stringify([spaceId,id,requestRevision,answers])),prior=this.db.prepare("SELECT object_id,revision,input_digest FROM personal_human_drafts WHERE request_id=?").get(id) as {object_id:string;revision:number;input_digest:string}|undefined;
 if(prior&&prior.revision===revision+1&&prior.input_digest===digest)return this.draft(spaceId,id);if(request.revision!==requestRevision||revision!==(prior?.revision??0))throw new ClientError("草稿或请求已在另一处变化，请核对后另存",409);const value={requestId:id,spaceId,caseId:request.caseId,revision:revision+1,requestRevision,nativeRef:structuredClone(request.native.ref),answers:structuredClone(answers),updatedAt:time},objectId=`human-draft:${id}`;this.vault.writeCaseObject(spaceId,objectId,value.revision,value);this.db.prepare("INSERT INTO personal_human_drafts VALUES(?,?,?,?) ON CONFLICT(request_id) DO UPDATE SET revision=excluded.revision,input_digest=excluded.input_digest").run(id,objectId,value.revision,digest);this.audit("human.draft_saved",id,value.revision,time);return {draft:value};}).immediate());}
 private write(value:HumanRequest,op:string,time:number){
  if(Buffer.byteLength(JSON.stringify(value))>256*1024)throw new ClientError("本人回应正文超出容量；不能省略原始问题",413);
  this.vault.writeCaseObject(value.spaceId,`human:${value.id}`,value.revision,value);
  this.vault.writeCaseObject(value.spaceId,`case-revision:human:${value.id}:${value.revision}`,1,value);
  this.db.prepare("INSERT INTO personal_human_versions(id,revision,object_id) VALUES(?,?,?)").run(value.id,value.revision,`case-revision:human:${value.id}:${value.revision}`);
  this.db.prepare("UPDATE personal_human_requests SET revision=? WHERE id=?").run(value.revision,value.id);this.audit(op,value.id,value.revision,time);
 }
 /** Called synchronously by trusted source ingestion; arrival never grants permission. */
 observe(binding:HumanSourceBinding,native:NativeHumanRequest):HumanRequest{
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   const status=this.vault.status();this.vault.attachmentScope(binding.spaceId);const c=this.vault.caseDispatchState(binding.spaceId,binding.caseId);
   if(!c||binding.ownerId!==status.ownerId||binding.instanceEpoch!==native.ref.instanceEpoch||humanBindingSession(binding)!==nativeHumanSession(native.ref)||(binding.protocol??"codex-app-server")!==(native.ref.protocol??"codex-app-server")||(native.method==="session/request_permission")!==(native.ref.protocol==="acp-v1")||(native.method==="can_use_tool")!==(native.ref.protocol==="claude-agent-sdk")||!binding.registrationId||binding.registrationId.length>128)throw new ClientError("原生请求登记与事项不一致",409);
   const sourceIdentity=JSON.stringify(nativeHumanSourceIdentity(binding.registrationId,native.ref));this.vault.assertHumanSourceNotErased(binding.registrationId,sourceIdentity);
   const sourceKey=this.vault.attachmentCursor(sourceIdentity);
   const row=this.db.prepare("SELECT id,erased FROM personal_human_requests WHERE source_key=?").get(sourceKey) as {id:string;erased:number}|undefined;
   if(row?.erased)throw new ClientError("原生请求已删除，旧来源不能复活",409);
   if(row){const value=this.get(binding.spaceId,row.id);if(value.caseId!==binding.caseId||value.ownerId!==binding.ownerId)throw new ClientError("原生请求归属冲突",409);
    if(native.sequence<value.native.sequence)return value;
    if(native.sequence===value.native.sequence){if(JSON.stringify(native)!==JSON.stringify(value.native))throw new ClientError("重复来源序列内容冲突",409);return value;}
    if(value.native.state==="cleared"&&native.state!=="cleared")throw new ClientError("原生终局不能回退待答",409);
    if(native.state!=="pending"||native.ref.revision!==value.native.ref.revision){
     this.db.prepare("UPDATE personal_dispatches SET state=CASE WHEN state='pending' THEN 'cancelled' WHEN state='admitted' THEN 'unknown' ELSE state END,revision=revision+1,updated_at=? WHERE id IN(SELECT dispatch_id FROM personal_human_attempts WHERE request_id=?) AND state IN('pending','admitted')").run(time,value.id);
    }
    value.native=structuredClone(native);value.revision++;value.updatedAt=time;value.remoteState={state:native.state==="cleared"?"resolved":native.state==="unknown"?"unknown":"pending",origin:"native",result:native.outcome};
    // Preserve local decision even when another native client wins; cleared alone never confirms consumption.
    this.write(value,"human.source_updated",time);return value;
   }
   const value:HumanRequest={id:randomUUID(),ownerId:binding.ownerId,sourceRegistrationId:binding.registrationId,caseId:binding.caseId,spaceId:binding.spaceId,revision:1,native:structuredClone(native),localDecision:null,attention:{read:false,later:false},attempts:[],remoteState:{state:native.state==="cleared"?"resolved":native.state==="unknown"?"unknown":"pending",origin:"native",result:native.outcome},createdAt:time,updatedAt:time,expiresAt:time+600000,expiryOrigin:"local_cap"};
   this.db.prepare("INSERT INTO personal_human_requests(id,case_id,space_id,source_key,source_registration_id,revision,object_id,erased,source_key_id) VALUES(?,?,?,?,?,1,?,0,?)").run(value.id,value.caseId,value.spaceId,sourceKey,binding.registrationId,`human:${value.id}`,this.vault.attachmentKeyGeneration());this.write(value,"human.observed",time);return value;
  }).immediate());
 }
 attention(spaceId:string,id:string,revision:number,action:"read"|"later",expected:PersonalWriteBoundary):HumanRequest{
  if(!["read","later"].includes(action))throw new ClientError("注意状态无效");return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.boundary(expected);const value=this.get(spaceId,id);if(value.revision!==revision)throw new ClientError("请求已变化",409);value.attention[action]=true;value.revision++;value.updatedAt=time;this.write(value,"human."+action,time);return value;}).immediate());
 }
 /** Dispatch enqueue calls this inside its own atomic outbox/audit transaction. */
 recordDecision(spaceId:string,id:string,revision:number,decisionId:string,presentationId:string,response:unknown,dispatchId:string,time:number):void{
  if(!this.db.inTransaction)throw new ClientError("本人决定必须与出站意图同事务",409);const value=this.get(spaceId,id);if(value.revision!==revision)throw new ClientError("原始呈现已变化",409);
  // A newer explicit local decision supersedes only unsent pending intents. Never settle or release
  // admitted/unknown work, and never describe this as cancellation at the native source.
  const superseded=this.db.prepare("SELECT d.id,d.revision FROM personal_dispatches d JOIN personal_human_attempts h ON h.dispatch_id=d.id WHERE h.request_id=? AND d.id!=? AND d.state='pending'").all(id,dispatchId) as Array<{id:string;revision:number}>;
  for(const prior of superseded){this.db.prepare("UPDATE personal_dispatches SET state='cancelled',revision=revision+1,updated_at=? WHERE id=? AND state='pending'").run(time,prior.id);this.audit("human.pending_superseded",prior.id,prior.revision+1,time);}
  value.localDecision={id:decisionId,actor:"owner",presentationId,presentationRevision:revision,response:structuredClone(response),consumption:"not_confirmed"};
  // Current projection stays bounded; previous attempts remain in encrypted immutable revisions and the durable attempt table.
  value.attempts=[{dispatchId,state:"pending"}];value.revision++;value.updatedAt=time;this.write(value,"human.owner_decided",time);
 }

}

/** Caller must erase within the same Case deletion transaction; metadata suppresses old native source replay. */
export function eraseCaseHumanRequests(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string,time:number):void{
 if(!db.inTransaction||!vault.usesDatabase(db))throw new ClientError("本人回应删除必须同事务",409);
 const ids=db.prepare("SELECT id,object_id FROM personal_human_requests WHERE space_id=? AND case_id=?").all(spaceId,caseId) as Array<{id:string;object_id:string}>;
 const related=new Set<string>();const provenOwners=new Map<string,string>();const proveOwner=(id:string,owner:string)=>{const previous=provenOwners.get(id);if(previous&&previous!==owner)throw new ClientError("回应不可变正文的事项归属冲突",422);provenOwners.set(id,owner);};
 // A prior writer can lose references. Discover only canonical names, then authenticate body ownership.
 // Scanning only this namespace/space bounds disclosure; no LIKE interpolation or prefix ownership inference.
 const names=()=>db.prepare("SELECT id,state,envelope FROM personal_objects WHERE space_id=? AND kind='case' AND (id GLOB 'human:*' OR id GLOB 'case-revision:human:*' OR id GLOB 'human-challenge:*' OR id GLOB 'case-revision:human-presentation:*' OR id GLOB 'human-source:*') ORDER BY id").iterate(spaceId) as Iterable<{id:string;state:string;envelope:string}>;
 const orphanIds=new Set<string>();
 const uuid="[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
 for(const object of names()){
  if(object.envelope===""&&object.state==="deleted")continue;
  const current=new RegExp("^human:("+uuid+")$").exec(object.id),history=new RegExp("^case-revision:human:("+uuid+"):([1-9][0-9]*)$").exec(object.id),presentation=new RegExp("^case-revision:human-presentation:("+uuid+")$").exec(object.id),challenge=new RegExp("^human-challenge:("+uuid+")$").exec(object.id),source=new RegExp("^human-source:("+uuid+")$").exec(object.id);
  if(!current&&!history&&!presentation&&!challenge&&!source)throw new ClientError("本人回应对象命名损坏",422);
  const item=vault.readCaseObject<Record<string,unknown>>(spaceId,object.id);if(!item)throw new ClientError("本人回应残留正文无法核验",422);const value=item.value;
  const identity=(current??history??presentation??challenge??source)![1]!;
  if(value.id!==identity)throw new ClientError("本人回应删除身份不匹配",422);
  if(current||history){if(value.spaceId!==spaceId||typeof value.caseId!=="string"||!Number.isSafeInteger(value.revision)||history&&(item.revision!==1||Number(history[2])!==value.revision||String(value.revision)!==history[2]))throw new ClientError("本人回应历史身份损坏",422);proveOwner(identity,value.caseId);if(value.caseId===caseId){related.add(identity);orphanIds.add(object.id);}}
  else if(presentation){if(item.revision!==1||value.spaceId!==spaceId||typeof value.caseId!=="string"||typeof value.requestId!=="string")throw new ClientError("本人回应呈现身份损坏",422);proveOwner(value.requestId,value.caseId);if(value.caseId===caseId){related.add(value.requestId);orphanIds.add(object.id);}}
  else if(source){if(value.spaceId!==spaceId||typeof value.caseId!=="string")throw new ClientError("本人回应来源身份损坏",422);if(value.caseId===caseId)orphanIds.add(object.id);}
 }
 // Draft refs can be lost independently. New drafts include authenticated Case identity;
 // legacy drafts must have a provable current/history request relation or deletion fails closed.
 const canonicalUuid=new RegExp("^"+uuid+"$");
 const drafts=db.prepare("SELECT id,state,envelope FROM personal_objects WHERE space_id=? AND kind='case' AND id GLOB 'human-draft:*' ORDER BY id").iterate(spaceId) as Iterable<{id:string;state:string;envelope:string}>;
 for(const object of drafts){if(object.envelope===""&&object.state==="deleted")continue;const name=new RegExp("^human-draft:("+uuid+")$").exec(object.id),item=vault.readCaseObject<Record<string,unknown>>(spaceId,object.id);if(!name||!item||item.value.requestId!==name[1]||item.value.spaceId!==spaceId||item.value.revision!==item.revision)throw new ClientError("回应草稿删除身份损坏",422);const value=item.value;
  if(value.caseId!==undefined){if(typeof value.caseId!=="string"||!canonicalUuid.test(value.caseId))throw new ClientError("回应草稿事项身份损坏",422);proveOwner(name[1]!,value.caseId);if(value.caseId===caseId){related.add(name[1]!);orphanIds.add(object.id);}}
  else if(related.has(name[1]!))orphanIds.add(object.id);
  else {const owner=db.prepare("SELECT object_id FROM personal_human_requests WHERE id=? AND space_id=?").get(name[1],spaceId) as {object_id:string}|undefined;const current=owner?vault.readCaseObject<{id:string;spaceId:string;caseId:string}>(spaceId,owner.object_id):null;if(!current||current.value.id!==name[1]||current.value.spaceId!==spaceId||!canonicalUuid.test(current.value.caseId))throw new ClientError("旧回应草稿失去可验证事项归属，不能宣称删除完成",422);if(current.value.caseId===caseId)orphanIds.add(object.id);}
 }
 // Auth bodies live in unified but own a target in the actual Case space. SQL case_id alone
 // is not erasure authority; inspect every canonical AEAD body before changing any reference.
 const authToErase:string[]=[];
 const ceremonies=db.prepare("SELECT id,state,envelope FROM personal_objects WHERE space_id='unified' AND kind='case' AND id GLOB 'human-auth:*' ORDER BY id").iterate() as Iterable<{id:string;state:string;envelope:string}>;
 for(const object of ceremonies){if(object.envelope===""&&object.state==="deleted")continue;const name=new RegExp("^human-auth:("+uuid+")$").exec(object.id),item=vault.readCaseObject<Record<string,unknown>>("unified",object.id);if(!name||!item||item.value.id!==name[1])throw new ClientError("操作认证删除身份损坏",422);const value=item.value;
  if(value.kind==="registration"){if(value.target!==null||value.operationTarget!=null||value.spaceId!==null)throw new ClientError("登记认证混入事项正文",422);continue;}
  const target=value.kind==="decision"?value.target:value.kind==="operation"?value.operationTarget:null;if(!target||typeof target!=="object"||Array.isArray(target)||typeof value.spaceId!=="string")throw new ClientError("操作认证事项归属缺失",422);const claimed=target as Record<string,unknown>;
  if(typeof claimed.caseId!=="string"||!canonicalUuid.test(claimed.caseId)||value.kind==="operation"&&claimed.spaceId!==value.spaceId)throw new ClientError("操作认证事项或空间身份损坏",422);
  const ref=db.prepare("SELECT case_id,object_id FROM personal_auth_ceremonies WHERE id=?").get(name[1]) as {case_id:string|null;object_id:string}|undefined;if(ref&&(ref.case_id!==claimed.caseId||ref.object_id!==object.id))throw new ClientError("操作认证引用与加密归属不一致",422);
  if(claimed.caseId===caseId&&value.spaceId===spaceId)authToErase.push(object.id);
 }
 for(const id of authToErase){vault.eraseCaseObject("unified",id);db.prepare("UPDATE personal_auth_ceremonies SET state='quarantined' WHERE id=?").run(id.slice("human-auth:".length));}

 // Challenge does not duplicate Case identity; only a proven request relation grants local erasure scope.
 for(const object of names())if(object.id.startsWith("human-challenge:")&&object.envelope!==""){const item=vault.readCaseObject<{requestId:string}>(spaceId,object.id);if(!item||typeof item.value.requestId!=="string")throw new ClientError("本人回应挑战身份损坏",422);if(related.has(item.value.requestId))orphanIds.add(object.id);}
 const erase=(id:string)=>{const row=db.prepare("SELECT state,envelope FROM personal_objects WHERE id=? AND space_id=? AND kind='case'").get(id,spaceId) as {state:string;envelope:string}|undefined;if(row?.state==="deleted"&&row.envelope==="")return;if(!row)throw new ClientError("本人回应删除引用缺失",422);vault.eraseCaseObject(spaceId,id);};
 for(const row of ids){const owner=provenOwners.get(row.id);if(owner!==caseId)throw new ClientError("回应删除引用缺少一致的加密事项归属",422);if(row.object_id!==`human:${row.id}`)throw new ClientError("回应删除引用身份损坏",422);}
 for(const id of orphanIds)erase(id);
 for(const row of ids){
  const draft=db.prepare("SELECT object_id FROM personal_human_drafts WHERE request_id=?").get(row.id) as {object_id:string}|undefined;if(draft&&(draft.object_id!==`human-draft:${row.id}`||!orphanIds.has(draft.object_id)&&vault.readCaseObject(spaceId,draft.object_id)))throw new ClientError("回应草稿引用不属于已认证事项",422);
  const refs=db.prepare("SELECT object_id FROM personal_human_versions WHERE id=? UNION SELECT object_id FROM personal_human_presentations WHERE request_id=? UNION SELECT object_id FROM personal_human_challenges WHERE request_id=?").all(row.id,row.id,row.id) as Array<{object_id:string}>;
  for(const ref of [row,...refs]){const object=db.prepare("SELECT state,envelope FROM personal_objects WHERE id=? AND space_id=?").get(ref.object_id,spaceId) as {state:string;envelope:string}|undefined;if(!orphanIds.has(ref.object_id)&&!(object?.state==="deleted"&&object.envelope===""))throw new ClientError("回应派生引用不属于已认证事项",422);erase(ref.object_id);}
  const attempts=db.prepare("SELECT d.id,d.object_id,d.state FROM personal_dispatches d JOIN personal_human_attempts h ON h.dispatch_id=d.id WHERE h.request_id=?").all(row.id) as Array<{id:string;object_id:string;state:string}>;
  for(const d of attempts){const item=vault.readServiceObject<{input:{id:string;grantId:string;payload:unknown};payloadErased:boolean;permit:{consumed:boolean}|null}>("dispatch",d.object_id);if(!item||item.value.input.id!==d.id)throw new ClientError("本人回应派发正文缺失或身份不符",409);const grant=vault.readServiceObject<{id:string;spaceId:string;caseBinding?:{caseId:string;spaceId:string};humanBinding?:{requestId:string}}>("dispatch_grant",item.value.input.grantId);if(!grant||grant.value.id!==item.value.input.grantId||grant.value.spaceId!==spaceId||grant.value.caseBinding?.caseId!==caseId||grant.value.caseBinding.spaceId!==spaceId||grant.value.humanBinding?.requestId!==row.id)throw new ClientError("回应派发引用不属于此事项",422);item.value.input.payload=null;item.value.payloadErased=true;if(item.value.permit)item.value.permit.consumed=true;vault.writeServiceObject("dispatch",d.object_id,item.revision+1,item.value);db.prepare("UPDATE personal_dispatches SET state=CASE WHEN state='pending' THEN 'cancelled' WHEN state='admitted' THEN 'unknown' ELSE state END,revision=revision+1,updated_at=? WHERE id=?").run(time,d.id);}
  db.prepare("UPDATE personal_human_requests SET erased=1,revision=revision+1 WHERE id=? AND erased=0").run(row.id);
 }
 const sourceRefs=db.prepare("SELECT object_id FROM personal_human_sources WHERE case_id=? AND space_id=?").all(caseId,spaceId) as Array<{object_id:string}>;for(const ref of sourceRefs){const source=vault.readCaseObject<{id:string;spaceId:string;caseId:string}>(spaceId,ref.object_id);if(source){if(source.value.caseId!==caseId||source.value.spaceId!==spaceId||ref.object_id!==`human-source:${source.value.id}`)throw new ClientError("来源删除引用不属于此事项",422);vault.eraseCaseObject(spaceId,ref.object_id);}}db.prepare("UPDATE personal_human_sources SET quarantined=1 WHERE case_id=? AND space_id=?").run(caseId,spaceId);
 db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('human.case_erased',?,0,?)").run(caseId,time);
}
