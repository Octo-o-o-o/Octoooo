import {createHash,timingSafeEqual} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalRecordKind,PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {DataPrincipal,DataPrincipalRegistry} from "./data-access-types.js";
import type {McpAuthHandle,McpIdentityPort} from "../../modules/shared/mcp-identity.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
import {ClientError} from "../../modules/shared/client-error.js";
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const identifier=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(x);
const kinds:readonly PersonalRecordKind[]=["fact","preference","direction","observation","context","case_requirement"];
const equal=(a:unknown,b:unknown)=>dispatchEffectDigest(a)===dispatchEffectDigest(b);
function fail(message:string):never{throw new ClientError(message,409);}
export interface CandidatePermissionInput {
 clientId:string;spaceId:string;caseId:string|null;principalId:string;purpose:string;
 allowedKinds:PersonalRecordKind[];semanticKeys:string[];expiresAt:number;maxCalls:number;maxBytes:number;
 source:{mode:"independent"}|{mode:"derived";contextId:string;payloadDigest:string};
}
export interface CandidatePermission extends CandidatePermissionInput {
 id:string;revision:number;state:"active"|"revoked";principal:DataPrincipal;expected:PersonalWriteBoundary;
 recordRevisions:Record<string,number>;caseControlGeneration:number|null;caseRevision:number|null;
 calls:number;bytes:number;createdAt:number;
}
export interface CandidateProposalInput {spaceId:string;grantId:string;eventId:string;kind:PersonalRecordKind;semanticKey:string;text:string}
export interface SaydoCandidateAuthority {
 usesDatabase(db:Database.Database):boolean;
 withAuthenticated<T>(handle:object,work:()=>T):T;
 assertScope(handle:object):{principal:DataPrincipal;expected:PersonalWriteBoundary};
}
type ProposalResult={id:string;state:ReturnType<PersonalVault["saveRecord"]>["state"];automaticApproval:false};
interface ProposalEvent {id:string;grantId:string;spaceId:string;caseId:string|null;recordId:string;inputDigest:string;principalId:string;createdAt:number}
interface CandidateDataSource {usesDatabase(db:Database.Database):boolean;assertRecipientReport(spaceId:string,contextId:string,principal:Readonly<DataPrincipal>,expected:PersonalWriteBoundary,digest:string):{caseId:string;recordRevisions:Record<string,number>}}
/** Local candidate permission, never an action grant or permission to confirm a record. */
export class PersonalCandidatePermissions {
 private saydo:SaydoCandidateAuthority|null=null;
 attachSaydoAuthority(authority:SaydoCandidateAuthority){if(this.saydo||!authority.usesDatabase(this.db))throw Error("SayDo candidate authority must use this database and attach once");this.saydo=authority;}
 constructor(private db:Database.Database,private vault:PersonalVault,private identity:(McpIdentityPort & {usesDatabase(db:Database.Database):boolean})|null,private principals:DataPrincipalRegistry,private data:CandidateDataSource){if(!vault.usesDatabase(db)||identity!==null&&!identity.usesDatabase(db)||!data.usesDatabase(db))throw new Error("Candidate permissions require one authoritative database");}
 private active(expected:PersonalWriteBoundary){this.vault.assertOwnerWriteBoundary(expected);if(this.vault.status().restoreQuarantined)fail("恢复历史不能恢复候选写入权");}
 get(spaceId:string,id:string):CandidatePermission {
  this.vault.attachmentScope(spaceId);
  const row=this.db.prepare("SELECT * FROM personal_candidate_permissions WHERE id=? AND space_id=?").get(id,spaceId) as {object_id:string;revision:number;state:string;erased:number;quarantined:number}|undefined;
  if(!row||row.erased)throw new ClientError("候选权限不存在或已删除",404);
  const item=this.vault.readCaseObject<CandidatePermission>(spaceId,row.object_id),g=item?.value;
  if(!g||g.id!==id||g.spaceId!==spaceId||g.revision!==row.revision||item!.revision!==g.revision||g.state!==row.state||row.object_id!==`candidate-permission:${id}`)throw new ClientError("候选权限身份损坏",422);
  return g;
 }
 list(spaceId:string,limit=20,cursor?:string){
  if(!Number.isSafeInteger(limit)||limit<1||limit>50||cursor!==undefined&&cursor.length>4096)throw new ClientError("候选权限分页无效",400);
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{
   const status=this.vault.attachmentScope(spaceId),sequence=(this.db.prepare("SELECT sequence FROM personal_data_state WHERE singleton=1").get() as {sequence:number}).sequence;
   const mark=JSON.stringify(["candidate-permissions",spaceId,status.nodeId,status.vaultGeneration,status.authorityEpoch,status.restrictionSequence,sequence]);let after="";
   if(cursor){const [payload,signature,...extra]=cursor.split('.');if(!payload||!signature||extra.length)fail("候选权限分页已变化");const expected=this.vault.attachmentCursor(payload),actual=Buffer.from(signature);if(actual.length!==Buffer.byteLength(expected)||!timingSafeEqual(actual,Buffer.from(expected)))fail("候选权限分页签名无效");let decoded:unknown;try{decoded=JSON.parse(Buffer.from(payload,"base64url").toString());}catch{fail("候选权限分页无效");}if(!Array.isArray(decoded)||decoded.length!==2||decoded[0]!==mark||!uuid(decoded[1]))fail("候选权限分页已变化");after=decoded[1];}
   const rows=this.db.prepare("SELECT id,quarantined FROM personal_candidate_permissions WHERE space_id=? AND id>? AND erased=0 ORDER BY id LIMIT ?").all(spaceId,after,limit+1) as Array<{id:string;quarantined:number}>;
   const grants=rows.slice(0,limit).map(row=>({grant:this.get(spaceId,row.id),quarantined:!!row.quarantined}));let nextCursor:string|null=null;
   if(rows.length>limit){const payload=Buffer.from(JSON.stringify([mark,rows[limit-1]!.id])).toString('base64url');nextCursor=payload+'.'+this.vault.attachmentCursor(payload);}
   return {spaceId,grants,nextCursor};
  })());
 }
 create(input:CandidatePermissionInput,expected:PersonalWriteBoundary):CandidatePermission {
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   this.active(expected);if(wall<time)fail("时钟回拨不能扩大候选权限");
   if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).sort().join(',')!==['clientId','spaceId','caseId','principalId','purpose','allowedKinds','semanticKeys','expiresAt','maxCalls','maxBytes','source'].sort().join(',')||!uuid(input.clientId)||![input.spaceId,input.principalId,input.purpose].every(identifier)||input.caseId!==null&&!identifier(input.caseId)||!Array.isArray(input.allowedKinds)||!input.allowedKinds.length||input.allowedKinds.length>6||new Set(input.allowedKinds).size!==input.allowedKinds.length||input.allowedKinds.some(k=>!kinds.includes(k))||!Array.isArray(input.semanticKeys)||!input.semanticKeys.length||input.semanticKeys.length>20||new Set(input.semanticKeys).size!==input.semanticKeys.length||input.semanticKeys.some(k=>typeof k!=="string"||!k.trim()||k.length>200)||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=time||input.expiresAt>time+30*86400000||!Number.isSafeInteger(input.maxCalls)||input.maxCalls<1||input.maxCalls>100||!Number.isSafeInteger(input.maxBytes)||input.maxBytes<1||input.maxBytes>1048576)throw new ClientError("候选权限范围无效",400);
   const principal=this.principals.resolve(input.principalId);if(principal.id!==input.principalId||!(principal.id.startsWith('mcp:')||this.saydo&&principal.id.startsWith('saydo-source:')))throw new ClientError("候选提交方须为真实登记连接族",422);
   if(!input.source||Object.getPrototypeOf(input.source)!==Object.prototype)throw new ClientError("候选来源无效",400);
   let recordRevisions:Record<string,number>={};
   if(input.source.mode==="derived"){
    if(Object.keys(input.source).sort().join(',')!=="contextId,mode,payloadDigest")throw new ClientError("派生来源字段无效",400);
    const source=this.data.assertRecipientReport(input.spaceId,input.source.contextId,principal,expected,input.source.payloadDigest);
    if(input.caseId!==source.caseId)fail("派生候选须保持原事项");
    recordRevisions=source.recordRevisions;
   }else if(input.source.mode!=="independent"||Object.keys(input.source).length!==1)throw new ClientError("独立来源字段无效",400);
   const c=input.caseId?this.vault.caseDispatchState(input.spaceId,input.caseId):null;
   if(input.caseId&&(!c||!["open","active","waiting"].includes(c.state)))fail("事项不接受新的候选");
   const old=this.db.prepare("SELECT id FROM personal_candidate_permissions WHERE id=?").get(input.clientId);
   if(old){const g=this.get(input.spaceId,input.clientId);if(!equal(Object.fromEntries(Object.keys(input).map(k=>[k,g[k as keyof CandidatePermission]])),input)||!equal(g.expected,expected)||!equal(g.principal,principal)||g.state!=="active")fail("候选权限提交标识已使用");return g;}
   const count=this.db.prepare("SELECT count(*) AS n FROM personal_candidate_permissions WHERE state='active' AND erased=0").get() as {n:number};if(count.n>=256)throw new ClientError("候选权限数量已达上限，请撤销不需要的权限",429);
   const grant:CandidatePermission={...structuredClone(input),id:input.clientId,revision:1,state:"active",principal:structuredClone(principal),expected:structuredClone(expected),recordRevisions,caseControlGeneration:c?.controlGeneration??null,caseRevision:c?.revision??null,calls:0,bytes:0,createdAt:time};
   this.vault.writeCaseObject(input.spaceId,`candidate-permission:${grant.id}`,1,grant);
   this.db.prepare("INSERT INTO personal_candidate_permissions(id,space_id,case_id,object_id,revision,state) VALUES(?,?,?,?,1,'active')").run(grant.id,grant.spaceId,grant.caseId,`candidate-permission:${grant.id}`);
   this.audit("memory.candidate_permission_created",grant.id,1,time);return grant;
  }).immediate());
 }
 revoke(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.active(expected);const g=this.get(spaceId,id);if(g.revision!==revision)fail("候选权限已变化");if(g.state==='revoked')return g;g.state='revoked';g.revision++;this.write(g);this.audit('memory.candidate_permission_revoked',g.id,g.revision,time);return g;}).immediate());}
 private write(g:CandidatePermission){this.vault.writeCaseObject(g.spaceId,`candidate-permission:${g.id}`,g.revision,g);this.db.prepare("UPDATE personal_candidate_permissions SET revision=?,state=? WHERE id=?").run(g.revision,g.state,g.id);}
 private audit(operation:string,id:string,revision:number,time:number){this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run(operation,id,revision,time);}
 propose(handle:McpAuthHandle,input:CandidateProposalInput){
  const identity=this.identity;if(!identity)throw new ClientError("MCP 候选接入尚未启用",503);
  return this.proposeAuthenticated(input,work=>identity.withAuthenticated(handle,work),()=>identity.assertScope(handle,"memory:propose"),"mcp");
 }
 proposeSaydo(handle:object,input:CandidateProposalInput){
  const authority=this.saydo;if(!authority)throw new ClientError("SayDo 候选接入尚未就绪",503);
  return this.proposeAuthenticated(input,work=>authority.withAuthenticated(handle,work),()=>authority.assertScope(handle),"saydo");
 }
 private proposeAuthenticated(input:CandidateProposalInput,authenticated:(work:()=>ProposalResult)=>ProposalResult,scope:()=>{principal:DataPrincipal;expected:PersonalWriteBoundary},source:"mcp"|"saydo"):ProposalResult {
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).sort().join(',')!=='eventId,grantId,kind,semanticKey,spaceId,text'||!uuid(input.eventId)||!uuid(input.grantId)||!identifier(input.spaceId)||typeof input.text!=="string"||!input.text.trim()||Buffer.byteLength(input.text)>16384)throw new ClientError("候选内容或字段无效",400);
  return authenticated(()=>this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   const auth=scope();if(!auth.principal.id.startsWith(source==="mcp"?"mcp:":"saydo-source:"))fail("候选来源协议身份不匹配");this.active(auth.expected);if(wall<time)fail("时钟回拨不能提交候选");
   const g=this.get(input.spaceId,input.grantId),row=this.db.prepare('SELECT quarantined FROM personal_candidate_permissions WHERE id=?').get(g.id) as {quarantined:number};
   if(row.quarantined||g.state!=="active"||g.expiresAt<=time||!equal(g.expected,auth.expected)||!equal(g.principal,auth.principal)||!equal(this.principals.resolve(g.principalId),auth.principal)||!g.allowedKinds.includes(input.kind)||!g.semanticKeys.includes(input.semanticKey))fail("候选提交范围或身份已失效");
   if(g.caseId){const c=this.vault.caseDispatchState(g.spaceId,g.caseId);if(!c||!["open","active","waiting"].includes(c.state)||c.controlGeneration!==g.caseControlGeneration||c.revision!==g.caseRevision)fail("事项要求已变化");}
   const sourceIds=Object.keys(g.recordRevisions),records=this.vault.recordsByIds(g.spaceId,sourceIds);
   if(sourceIds.some(id=>!records.some(r=>r.id===id&&r.revision===g.recordRevisions[id]&&r.state==='confirmed')))fail("派生来源版本已失效");
   const eventId=createHash('sha256').update(JSON.stringify([g.id,input.eventId])).digest('hex'),digest=dispatchEffectDigest(input),old=this.db.prepare('SELECT object_id,erased,quarantined FROM personal_candidate_events WHERE id=?').get(eventId) as {object_id:string;erased:number;quarantined:number}|undefined;
   if(old){const event=this.vault.readCaseObject<ProposalEvent>(g.spaceId,old.object_id);if(old.erased||old.quarantined||!event||event.revision!==1||event.value.id!==eventId||event.value.grantId!==g.id||event.value.spaceId!==g.spaceId||event.value.principalId!==auth.principal.id||event.value.inputDigest!==digest||old.object_id!==`candidate-event:${eventId}`)fail("候选来源已使用或删除");const record=this.vault.recordsByIds(g.spaceId,[event.value.recordId])[0];if(!record)fail("候选来源已删除");return {id:record.id,state:record.state,automaticApproval:false as const};}
   const bytes=Buffer.byteLength(input.text);if(g.calls>=g.maxCalls||g.bytes+bytes>g.maxBytes)throw new ClientError("候选提交预算耗尽",429);
   const record=this.vault.saveRecord({spaceId:g.spaceId,caseId:g.caseId,kind:input.kind,semanticKey:input.semanticKey,text:input.text,purposes:[g.purpose],validUntil:g.expiresAt,source:{namespace:`${source}-candidate:${auth.principal.installationId}`,eventId:input.eventId,revision:1,actor:'external_agent',derivedFrom:sourceIds}});
   if(record.state==='confirmed')throw new Error("External candidate cannot be confirmed");
   const event:ProposalEvent={id:eventId,grantId:g.id,spaceId:g.spaceId,caseId:g.caseId,recordId:record.id,inputDigest:digest,principalId:auth.principal.id,createdAt:time};
   this.vault.writeCaseObject(g.spaceId,`candidate-event:${eventId}`,1,event);this.db.prepare('INSERT INTO personal_candidate_events(id,space_id,grant_id,record_id,object_id) VALUES(?,?,?,?,?)').run(eventId,g.spaceId,g.id,record.id,`candidate-event:${eventId}`);
   g.calls++;g.bytes+=bytes;g.revision++;this.write(g);this.audit('memory.external_candidate_proposed',record.id,record.revision,time);
   return {id:record.id,state:record.state,automaticApproval:false as const};
  }).immediate()));
 }
}
