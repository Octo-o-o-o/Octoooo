import { randomUUID, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import type { PersonalCase, PersonalObligation, PersonalObligationState, PersonalWriteBoundary, PersonalObligationList, PersonalCaseConclusionInput, PersonalClosureWitness, PersonalObligationHistory, PersonalObligationVersion, PersonalObligationInput } from "@anyvia/contracts/types";
import type { PersonalVault } from "./personal-vault.js";
import { ClientError } from "../../modules/shared/client-error.js";
export type PersonalObligationCreate=PersonalObligationInput;
interface CaseReader { usesDatabase(db: Database.Database): boolean; get(spaceId: string, id: string): PersonalCase; }
type Row={id:string;case_id:string;space_id:string;revision:number;object_id:string;state:PersonalObligationState;input_digest:string};
const activeClosureScans = new WeakMap<PersonalVault, number>();
export class PersonalObligations{
 constructor(private db:Database.Database,private vault:PersonalVault,private cases:CaseReader){if(!vault.usesDatabase(db)||!cases.usesDatabase(db))throw new Error("Obligations must share vault database");}
 usesDatabase(db:Database.Database){return this.db===db;}
 private boundary(expected:PersonalWriteBoundary){
  const current=this.vault.status();if(current.state!=="unlocked")throw new ClientError("请先解锁",423);
  if(!expected||expected.nodeId!==current.nodeId||expected.authorityEpoch!==current.authorityEpoch||expected.vaultGeneration!==current.vaultGeneration||expected.restrictionSequence!==current.restrictionSequence)throw new ClientError("请求的节点或权限代次已变化",409);
 }
 private keys(value:unknown,allowed:string[]){if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw new ClientError("责任项字段无效");}
 private watermark(spaceId:string,caseId:string){const c=this.cases.get(spaceId,caseId),v=this.vault.status();if(this.db.prepare("SELECT 1 FROM personal_obligations WHERE space_id=? AND case_id=? AND erased=1 LIMIT 1").get(spaceId,caseId))throw new ClientError("事项含异常隐藏责任，请先修复或完整删除事项",422);return [v.nodeId,v.authorityEpoch,v.vaultGeneration,v.restrictionSequence,spaceId,caseId,c.revision,this.sequence()];}
 sequence():number{return (this.db.prepare("SELECT sequence FROM personal_obligation_state WHERE singleton=1").get() as {sequence:number}).sequence;}
 list(spaceId:string,caseId:string,limit=20,cursor?:string):PersonalObligationList{
  if(this.db.inTransaction||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ClientError("责任项分页无效");
  const mark=this.watermark(spaceId,caseId);let after="";
  if(cursor!==undefined){if(typeof cursor!=="string"||cursor.length>2048||! /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))throw new ClientError("责任项游标失效",409);
   const [encoded,signature]=cursor.split(".") as [string,string];if(!timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(this.vault.attachmentCursor(encoded),"hex")))throw new ClientError("责任项游标失效",409);
   let data:unknown;try{data=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("责任项游标失效",409);}
   if(!Array.isArray(data)||data.length!==2||JSON.stringify(data[0])!==JSON.stringify(mark)||typeof data[1]!=="string"||data[1].length>36)throw new ClientError("责任项游标失效",409);after=data[1];
  }
  const rows=this.db.prepare("SELECT id FROM personal_obligations WHERE space_id=? AND case_id=? AND erased=0 AND id>? ORDER BY id LIMIT ?").all(spaceId,caseId,after,limit+1) as Array<{id:string}>;
  const obligations=rows.slice(0,limit).map(row=>this.get(spaceId,caseId,row.id));let nextCursor:string|null=null;
  if(rows.length>limit){const encoded=Buffer.from(JSON.stringify([mark,rows[limit-1]!.id])).toString("base64url");nextCursor=encoded+"."+this.vault.attachmentCursor(encoded);}
  if(JSON.stringify(mark)!==JSON.stringify(this.watermark(spaceId,caseId)))throw new ClientError("责任项已变化",409);
  return {caseId,spaceId,sequence:mark.at(-1) as number,obligations,nextCursor};
 }
 history(spaceId:string,caseId:string,id:string,limit=20,cursor?:string):PersonalObligationHistory{
  if(this.db.inTransaction||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ClientError("责任历史分页无效");
  const current=this.get(spaceId,caseId,id),mark=["obligation-history-v1",...this.watermark(spaceId,caseId),id,current.revision];let before=current.revision+1;
  if(cursor!==undefined){if(typeof cursor!=="string"||cursor.length>2048||! /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))throw new ClientError("责任历史游标失效",409);
   const [encoded,sig]=cursor.split(".") as [string,string];if(!timingSafeEqual(Buffer.from(sig,"hex"),Buffer.from(this.vault.attachmentCursor(encoded),"hex")))throw new ClientError("责任历史游标失效",409);
   let data:unknown;try{data=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("责任历史游标失效",409);}
   if(!Array.isArray(data)||data.length!==2||JSON.stringify(data[0])!==JSON.stringify(mark)||!Number.isSafeInteger(data[1])||data[1]<1)throw new ClientError("责任历史游标失效",409);before=data[1];
  }
  const coverage=this.db.prepare("SELECT count(*) AS count,min(revision) AS first,max(revision) AS last FROM personal_obligation_versions WHERE id=?").get(id) as {count:number;first:number;last:number};
  if(coverage.count!==current.revision||coverage.first!==1||coverage.last!==current.revision)throw new ClientError("责任历史不完整，请修复后继续",422);
  const rows=this.db.prepare("SELECT revision,recorded_at FROM personal_obligation_versions WHERE id=? AND revision<? ORDER BY revision DESC LIMIT ?").all(id,before,limit+1) as Array<{revision:number;recorded_at:number}>;
  let nextCursor:string|null=null;if(rows.length>limit){const encoded=Buffer.from(JSON.stringify([mark,rows[limit-1]!.revision])).toString("base64url");nextCursor=encoded+"."+this.vault.attachmentCursor(encoded);}
  if(JSON.stringify(mark)!==JSON.stringify(["obligation-history-v1",...this.watermark(spaceId,caseId),id,this.get(spaceId,caseId,id).revision]))throw new ClientError("责任历史已变化",409);
  return {id,caseId,spaceId,currentRevision:current.revision,entries:rows.slice(0,limit).map(row=>({revision:row.revision,recordedAt:row.recorded_at})),nextCursor};
 }
 version(spaceId:string,caseId:string,id:string,revision:number):PersonalObligationVersion{
  if(this.db.inTransaction)throw new ClientError("不能读取未提交历史",409);const mark=JSON.stringify(this.watermark(spaceId,caseId)),current=this.get(spaceId,caseId,id);
  if(!Number.isSafeInteger(revision)||revision<1||revision>current.revision)throw new ClientError("责任历史版本不存在",404);
  const ref=this.db.prepare("SELECT object_id FROM personal_obligation_versions WHERE id=? AND revision=?").get(id,revision) as {object_id:string}|undefined;
  if(!ref)throw new ClientError("责任历史版本不存在",404);const item=this.vault.readCaseObject<PersonalObligation>(spaceId,ref.object_id);
  if(!item||item.revision!==1||item.value.id!==id||item.value.caseId!==caseId||item.value.spaceId!==spaceId||item.value.revision!==revision)throw new ClientError("责任历史身份损坏",422);
  if(mark!==JSON.stringify(this.watermark(spaceId,caseId)))throw new ClientError("责任历史已变化",409);return {historical:true as const,obligation:item.value};
 }
 private conclusion(input:PersonalCaseConclusionInput){
  this.keys(input,["caseId","spaceId","revision","reason","acceptanceText","obligationSequence","acceptedExceptions"]);this.text(input.reason,2048);this.text(input.acceptanceText,4096);
  if(!Number.isSafeInteger(input.revision)||input.revision<1||!Number.isSafeInteger(input.obligationSequence)||input.obligationSequence<0||!Array.isArray(input.acceptedExceptions)||input.acceptedExceptions.length>1000)throw new ClientError("验收请求容量或版本无效；最多1000项例外，请先逐项处置",413);
  const seen=new Set<string>();for(const x of input.acceptedExceptions){this.keys(x,["obligationId","revision"]);if(typeof x.obligationId!=="string"||! /^[a-f0-9-]{36}$/.test(x.obligationId)||!Number.isSafeInteger(x.revision)||x.revision<1||seen.has(x.obligationId))throw new ClientError("验收例外无效");seen.add(x.obligationId);}
 }
 conclusionDigest(input:PersonalCaseConclusionInput):string{
  this.conclusion(input);return this.vault.attachmentCursor(JSON.stringify(["closure-input-v1",input.caseId,input.spaceId,input.revision,input.reason,input.acceptanceText,input.obligationSequence,[...input.acceptedExceptions].sort((a,b)=>a.obligationId.localeCompare(b.obligationId))]));
 }
 async prepareClosure(input:PersonalCaseConclusionInput,actor:string,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<PersonalClosureWitness>{
  this.owner(actor);
  const active=activeClosureScans.get(this.vault)??0;
  if(active>=2)throw new ClientError("节点同时最多进行两项验收核对，请稍后重试",429);
  activeClosureScans.set(this.vault,active+1);
  try{return await this.prepareClosureWithinSlot(input,actor,expected,signal);}
  finally{const remaining=(activeClosureScans.get(this.vault)??1)-1;if(remaining===0)activeClosureScans.delete(this.vault);else activeClosureScans.set(this.vault,remaining);}
 }
 private async prepareClosureWithinSlot(input:PersonalCaseConclusionInput,actor:string,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<PersonalClosureWitness>{
  this.owner(actor);this.conclusion(input);input=structuredClone(input);const monotonicStart=performance.now();if(this.db.inTransaction)throw new ClientError("不能在外层事务准备验收",409);
  const immutable=structuredClone(input),bound:PersonalWriteBoundary={nodeId:expected?.nodeId,authorityEpoch:expected?.authorityEpoch,vaultGeneration:expected?.vaultGeneration,restrictionSequence:expected?.restrictionSequence},digest=this.conclusionDigest(immutable);
  const started=this.vault.withObservedTime(time=>{this.boundary(bound);const c=this.cases.get(input.spaceId,input.caseId);if(c.revision!==input.revision||["closed","abandoned"].includes(c.state)||this.sequence()!==input.obligationSequence)throw new ClientError("验收清单已变化",409);return {time,mark:JSON.stringify(this.watermark(input.spaceId,input.caseId))};});
  const remaining=new Map(immutable.acceptedExceptions.map(x=>[x.obligationId,x.revision]));let after="",checked=0,batches=0;
  const verify=()=>{if(performance.now()-monotonicStart>=30000)throw new ClientError("验收准备超时，请重新准备",409);if(signal?.aborted)throw new ClientError("验收准备已取消",409);this.boundary(bound);if(started.mark!==JSON.stringify(this.watermark(input.spaceId,input.caseId)))throw new ClientError("验收准备期间责任或权限已变化",409);};
  while(true){verify();const rows=this.db.prepare("SELECT id FROM personal_obligations WHERE case_id=? AND space_id=? AND erased=0 AND id>? ORDER BY id LIMIT 32").all(input.caseId,input.spaceId,after) as Array<{id:string}>;if(!rows.length)break;
   const start=performance.now();let processed=0;
   for(const row of rows){const o=this.get(input.spaceId,input.caseId,row.id);checked++;processed++;after=row.id;
    if(o.state!=="resolved"){if(!["deferred","abandoned"].includes(o.state)||remaining.get(o.id)!==o.revision)throw new ClientError("存在未结责任或未逐项接受的延期/放弃",409);remaining.delete(o.id);}
    if(performance.now()-start>=8)break;
   }
   verify();batches++;await new Promise<void>(resolve=>setImmediate(resolve));if(processed===0)throw new ClientError("责任扫描无进展",409);
  }
  verify();if(remaining.size)throw new ClientError("验收例外已变化或不存在",409);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{verify();if(time>=started.time+30000)throw new ClientError("验收准备超时，请重新准备",409);
   const expired=this.db.prepare("SELECT id,object_id FROM personal_closure_witnesses WHERE case_id=? AND consumed=0 AND expires_at<=? LIMIT 32").all(input.caseId,time) as Array<{id:string;object_id:string}>;
   for(const old of expired){const content=this.vault.readCaseObject<{caseId:string;expiresAt:number}>(input.spaceId,old.object_id);if(!content||content.value.caseId!==input.caseId||content.value.expiresAt>time)throw new ClientError("过期验收准备身份损坏",422);this.vault.eraseCaseObject(input.spaceId,old.object_id);this.db.prepare("UPDATE personal_closure_witnesses SET consumed=1 WHERE id=?").run(old.id);}
   const outstanding=(this.db.prepare("SELECT count(*) AS count FROM personal_closure_witnesses WHERE case_id=? AND consumed=0").get(input.caseId) as {count:number}).count;if(outstanding>=64)throw new ClientError("未消费验收准备过多，请清理或等待过期回收",429);
   const id=randomUUID(),expiresAt=started.time+30000,objectId=`case-closure:${id}`,proof={id,caseId:input.caseId,spaceId:input.spaceId,caseRevision:input.revision,obligationSequence:input.obligationSequence,expected:bound,inputDigest:digest,expiresAt,checked,batches,consumed:false};
   this.vault.writeCaseObject(input.spaceId,objectId,1,proof);this.db.prepare("INSERT INTO personal_closure_witnesses VALUES(?,?,?,?,?)").run(id,input.caseId,objectId,expiresAt,0);
   this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('case.closure_prepared',?,1,?)").run(id,time);
   return {id,caseId:input.caseId,spaceId:input.spaceId,caseRevision:input.revision,obligationSequence:input.obligationSequence,expiresAt,checked,batches};
  }).immediate());
 }
 consumeClosure(input:PersonalCaseConclusionInput,witnessId:string,expected:PersonalWriteBoundary,time:number):void{
  if(!this.db.inTransaction||!this.vault.usesDatabase(this.db))throw new ClientError("验收消费需要同事务",409);this.boundary(expected);const digest=this.conclusionDigest(input);
  const row=this.db.prepare("SELECT * FROM personal_closure_witnesses WHERE id=? AND case_id=?").get(witnessId,input.caseId) as {object_id:string;expires_at:number;consumed:number}|undefined;
  if(!row||row.consumed)throw new ClientError("验收准备已失效或已消费",409);
  const item=this.vault.readCaseObject<{id:string;caseId:string;spaceId:string;caseRevision:number;obligationSequence:number;expected:PersonalWriteBoundary;inputDigest:string;expiresAt:number;consumed:boolean}>(input.spaceId,row.object_id),p=item?.value;
  if(!item||!p||p.id!==witnessId||p.caseId!==input.caseId||p.spaceId!==input.spaceId||p.caseRevision!==input.revision||p.obligationSequence!==input.obligationSequence||p.obligationSequence!==this.sequence()||p.inputDigest!==digest||p.consumed||p.expiresAt!==row.expires_at||p.expiresAt<=time||JSON.stringify([p.expected.nodeId,p.expected.authorityEpoch,p.expected.vaultGeneration,p.expected.restrictionSequence])!==JSON.stringify([expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence]))throw new ClientError("验收准备与原始请求或权限已变化",409);
  this.vault.writeCaseObject(input.spaceId,row.object_id,item.revision+1,{...p,consumed:true});this.db.prepare("UPDATE personal_closure_witnesses SET consumed=1 WHERE id=?").run(witnessId);
 }
 private owner(actor:string){if(actor!=="owner")throw new ClientError("需要本人裁决",403);}
 private text(v:unknown,max=4096):string{if(typeof v!=="string"||!v.trim()||v.includes("\0")||Buffer.byteLength(v)>max)throw new ClientError("责任项文本无效");return v;}
 private audit(v:PersonalObligation,operation:string){this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation,v.id,v.revision,v.updatedAt);}
 private write(v:PersonalObligation,operation:string){
  if(Buffer.byteLength(JSON.stringify(v))>32768)throw new ClientError("责任项正文过大",413);
  const objectId=`case-obligation:${v.id}`;this.vault.writeCaseObject(v.spaceId,objectId,v.revision,v);
  const version=`case-revision:obligation:${v.id}:${v.revision}`;this.vault.writeCaseObject(v.spaceId,version,1,v);
  this.db.prepare("INSERT INTO personal_obligation_versions VALUES(?,?,?,?)").run(v.id,v.revision,version,v.updatedAt);
  this.db.prepare("UPDATE personal_obligations SET revision=?,state=?,updated_at=? WHERE id=?").run(v.revision,v.state,v.updatedAt,v.id);this.audit(v,operation);
 }
 get(spaceId:string,caseId:string,id:string):PersonalObligation{
  const watermark=JSON.stringify(this.watermark(spaceId,caseId));const row=this.db.prepare("SELECT * FROM personal_obligations WHERE id=? AND case_id=? AND space_id=? AND erased=0").get(id,caseId,spaceId) as Row|undefined;
  if(!row)throw new ClientError("责任项不存在",404);const item=this.vault.readCaseObject<PersonalObligation>(spaceId,row.object_id);
  if(!item||item.revision!==row.revision||item.value.id!==id||item.value.caseId!==caseId||item.value.spaceId!==spaceId||item.value.revision!==row.revision||item.value.state!==row.state)throw new ClientError("责任项身份损坏",422);
  const after=this.db.prepare("SELECT revision FROM personal_obligations WHERE id=?").get(id) as {revision:number};if(after.revision!==row.revision)throw new ClientError("责任项已变化",409);if(watermark!==JSON.stringify(this.watermark(spaceId,caseId)))throw new ClientError("责任项读取期间已变化",409);return item.value;
 }
 create(input:PersonalObligationCreate,actor:string,expected:PersonalWriteBoundary):PersonalObligation{
  this.owner(actor);this.keys(input,["clientId","caseId","spaceId","caseRevision","kind","statement","sourceText","responsible","dueAt"]);this.keys(input.responsible,["kind","label"]);if(!input||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.clientId)||!["question","promise","acceptance","external_wait"].includes(input.kind))throw new ClientError("责任项身份无效");
  this.text(input.statement);this.text(input.sourceText);if(!input.responsible||!["owner","external"].includes(input.responsible.kind))throw new ClientError("责任方无效");this.text(input.responsible.label,256);
  if(input.dueAt!==null&&(!Number.isSafeInteger(input.dueAt)||input.dueAt<0))throw new ClientError("期限无效");
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.boundary(expected);
   const c=this.cases.get(input.spaceId,input.caseId);
   const digest=this.vault.attachmentCursor(JSON.stringify(["obligation-create-v1",input.caseId,input.spaceId,input.kind,input.statement,input.sourceText,input.responsible.kind,input.responsible.label,input.dueAt]));const prior=this.db.prepare("SELECT * FROM personal_obligations WHERE id=?").get(input.clientId) as Row|undefined;
   if(prior){if(prior.input_digest!==digest)throw new ClientError("提交内容不同",409);return this.get(input.spaceId,input.caseId,input.clientId);}
   if(c.revision!==input.caseRevision||["closed","abandoned"].includes(c.state))throw new ClientError("事项已变化，请重新核对",409);
   const v:PersonalObligation={id:input.clientId,caseId:c.id,spaceId:c.spaceId,revision:1,kind:input.kind,statement:input.statement,source:{kind:"owner_report",eventId:input.clientId,revision:1,text:input.sourceText,verification:"unverified"},responsible:input.responsible,state:input.responsible.kind==="owner"?"waiting_acceptance":"waiting_other",dueAt:input.dueAt,attention:{readAt:null,laterUntil:null},resolution:null,createdAt:time,updatedAt:time};
   const maximum=Number.MAX_SAFE_INTEGER;
   const reserved={...v,revision:maximum,createdAt:maximum,updatedAt:maximum,dueAt:maximum,attention:{readAt:maximum,laterUntil:maximum},state:"waiting_acceptance",resolution:{actor:"owner",kind:"owner_judgement",text:"\u0001".repeat(4096),sourceRevision:maximum,at:maximum}};
   if(Buffer.byteLength(JSON.stringify(reserved))>32768)throw new ClientError("责任项须预留完整本人裁决空间",413);
   this.db.prepare("INSERT INTO personal_obligations(id,case_id,space_id,revision,object_id,state,input_digest,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run(v.id,v.caseId,v.spaceId,1,`case-obligation:${v.id}`,v.state,digest,time,time);this.write(v,"obligation.created");return v;
  }).immediate());
 }
 change(spaceId:string,caseId:string,id:string,revision:number,action:{kind:"read"}|{kind:"later";until:number}|{kind:"resolve"|"defer"|"abandon"|"dispute"|"reopen";reason:string;dueAt?:number|null},actor:string,expected:PersonalWriteBoundary):PersonalObligation{
  this.owner(actor);if(!action||typeof action!=="object")throw new ClientError("责任项操作无效");this.keys(action,action.kind==="read"?["kind"]:action.kind==="later"?["kind","until"]:action.kind==="defer"?["kind","reason","dueAt"]:["kind","reason"]);if(!["read","later","resolve","defer","abandon","dispute","reopen"].includes(action.kind))throw new ClientError("未知责任项操作");return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.boundary(expected);
   const v=this.get(spaceId,caseId,id);if(!Number.isSafeInteger(revision)||revision!==v.revision)throw new ClientError("责任项已变化",409);
   if(action.kind==="read")v.attention.readAt=time;
   else if(action.kind==="later"){if(!Number.isSafeInteger(action.until)||action.until!<=time)throw new ClientError("稍后时间无效");v.attention.laterUntil=action.until!;}
   else{
    if(["closed","abandoned"].includes(this.cases.get(spaceId,caseId).state))throw new ClientError("请先重开事项",409);
    this.text(action.reason);if(action.kind==="defer"){if(action.dueAt!==null&&(!Number.isSafeInteger(action.dueAt)||action.dueAt!<=time))throw new ClientError("延期需明确新期限或无期限");v.dueAt=action.dueAt!;}
    const state={resolve:"resolved",defer:"deferred",abandon:"abandoned",dispute:"disputed",reopen:"waiting_other"} as const;v.state=action.kind==="reopen"?(v.responsible.kind==="owner"?"waiting_acceptance":"waiting_other"):state[action.kind];
    v.resolution={actor:"owner",kind:"owner_judgement",text:action.reason,sourceRevision:v.source.revision,at:time};
   }
   v.revision++;v.updatedAt=time;this.write(v,`obligation.${action.kind}`);return v;
  }).immediate());
 }
}
export function eraseCaseResponsibilities(db:Database.Database,vault:PersonalVault,spaceId:string,caseId:string):void{
 if(!vault.usesDatabase(db)||!db.inTransaction)throw new ClientError("责任删除需要同事务",409);
 const rows=db.prepare("SELECT object_id FROM personal_obligations WHERE case_id=? AND space_id=? UNION SELECT v.object_id FROM personal_obligation_versions v JOIN personal_obligations o ON o.id=v.id WHERE o.case_id=? AND o.space_id=? UNION SELECT p.id FROM personal_obligations o JOIN personal_objects p ON p.id='case-obligation:'||o.id OR (p.id>='case-revision:obligation:'||o.id||':' AND p.id<'case-revision:obligation:'||o.id||';') WHERE o.case_id=? AND o.space_id=? UNION SELECT object_id FROM personal_case_decisions WHERE case_id=? UNION SELECT w.object_id FROM personal_closure_witnesses w JOIN personal_objects p ON p.id=w.object_id WHERE w.case_id=? AND p.state!='deleted'").all(caseId,spaceId,caseId,spaceId,caseId,spaceId,caseId,caseId) as Array<{object_id:string}>;
 for(const row of rows){
  const erased=db.prepare("SELECT 1 FROM personal_objects WHERE id=? AND space_id=? AND kind='case' AND state='deleted' AND envelope=''").get(row.object_id,spaceId);
  if(erased)continue;
  const object=vault.readCaseObject<{caseId:string}>(spaceId,row.object_id);if(!object||object.value.caseId!==caseId)throw new ClientError("责任或验收对象身份损坏，拒绝漏清或越界删除",422);vault.eraseCaseObject(spaceId,row.object_id);}
 db.prepare("UPDATE personal_obligations SET erased=1 WHERE case_id=? AND space_id=? AND erased=0").run(caseId,spaceId);
 db.prepare("DELETE FROM personal_obligation_versions WHERE id IN(SELECT id FROM personal_obligations WHERE case_id=? AND space_id=?)").run(caseId,spaceId);
 db.prepare("UPDATE personal_closure_witnesses SET consumed=1 WHERE case_id=?").run(caseId);
 db.prepare("DELETE FROM personal_case_decisions WHERE case_id=?").run(caseId);
}
