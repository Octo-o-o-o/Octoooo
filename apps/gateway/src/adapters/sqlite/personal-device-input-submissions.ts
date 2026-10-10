import type {PersonalDeviceInputMedia} from "./personal-device-input-media.js";
import type Database from "better-sqlite3";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalDeviceInputPermissions} from "./personal-device-input-permissions.js";
import type {PersonalDeviceInputAdmission,PersonalDeviceInputAdmissionPort,PersonalDeviceInputBinding,PersonalDeviceInputCompiled} from "../../modules/shared/personal-device-input-types.js";
import {dispatchEffectDigest,type DispatchGrantInput,type DispatchInput} from "./personal-dispatch.js";
import {ClientError} from "../../modules/shared/client-error.js";
type Submission={media?:ReturnType<PersonalDeviceInputMedia["resolve"]>;id:string;deviceId:string;permissionId:string;permissionRevision:number;requestId:string;draftId:string;draftRevision:number;spaceId:string;caseId:string;expected:PersonalWriteBoundary;text:string;route:{hostId:string;connectionId:string};routeDigest:string;payloadDigest:string;expiresAt:number;state:"prepared"|"queued";compiled:PersonalDeviceInputCompiled|null};
type Row={id:string;permission_id:string;device_id:string;request_id:string;space_id:string;case_id:string;object_id:string;state:string;quarantined:number};
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const same=(a:unknown,b:unknown)=>dispatchEffectDigest(a)===dispatchEffectDigest(b);
/** Request idempotency + explicit local-input allowance. No provider effect or monetary reservation is performed here. */
export class PersonalDeviceInputSubmissions implements PersonalDeviceInputAdmissionPort {
 private readonly admissions=new WeakMap<PersonalDeviceInputAdmission,{id:string;deviceId:string}>();
 constructor(private db:Database.Database,private vault:PersonalVault,private permissions:PersonalDeviceInputPermissions,private media?:PersonalDeviceInputMedia){if(!vault.usesDatabase(db)||!permissions.usesDatabase(db)||media&&!media.usesDatabase(db))throw Error("Device input submissions require same database");}
 usesDatabase(db:unknown){return db===this.db;}
 attachMedia(media:PersonalDeviceInputMedia){if(this.media||!media.usesDatabase(this.db))throw Error("Device media compiler already attached or wrong database");this.media=media;}
 mediaOptions(deviceId:string,input:{permissionId:string;draftId:string;draftRevision:number;sessionIds:readonly string[];after?:string},expected:PersonalWriteBoundary){if(!input||Object.keys(input).filter(k=>k!=="after").sort().join(",")!=="draftId,draftRevision,permissionId,sessionIds"||!uuid(input.permissionId)||!uuid(input.draftId))throw new ClientError("媒体原草稿选择无效",400);return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);const permission=this.permissions.assertCurrent(input.permissionId,deviceId,time);if(!this.media)throw new ClientError("媒体未装配",422);return this.media.options(deviceId,permission,input.draftId,input.draftRevision,input.sessionIds,expected,input.after);}).immediate());}
 expiresAt(admission:PersonalDeviceInputAdmission){const ticket=this.admissions.get(admission);if(!ticket)throw new ClientError("设备输入准入不存在",403);return this.vault.withObservedTime(time=>this.db.transaction(()=>this.current(ticket.id,ticket.deviceId,time).value.expiresAt).immediate());}
 private read(id:string){const row=this.db.prepare("SELECT * FROM personal_device_input_submissions WHERE id=?").get(id) as Row|undefined;if(!row)throw new ClientError("设备输入请求不存在",404);const object=this.vault.readCaseObject<Submission>(row.space_id,row.object_id),v=object?.value;if(!v||row.object_id!==`device-input-submission:${id}`||v.id!==id||v.deviceId!==row.device_id||v.permissionId!==row.permission_id||v.requestId!==row.request_id||v.spaceId!==row.space_id||v.caseId!==row.case_id||v.state!==row.state)throw new ClientError("设备输入请求身份损坏",422);return{row,value:v,revision:object!.revision};}
 private current(id:string,deviceId:string,time:number){const item=this.read(id),v=item.value;if(item.row.quarantined||v.deviceId!==deviceId||v.expiresAt<=time)throw new ClientError("原设备输入请求失效",409);this.vault.assertOwnerWriteBoundary(v.expected);const permission=this.permissions.assertCurrent(v.permissionId,deviceId,time);if(permission.revision!==v.permissionRevision||permission.spaceId!==v.spaceId||permission.caseScope.caseId!==v.caseId||!same(v.route,{hostId:permission.target.hostId,connectionId:permission.target.connectionId}))throw new ClientError("设备输入原范围已变化",409);if(v.media){if(!this.media||!same(this.media.resolve(deviceId,permission,v.draftId,v.draftRevision,{contextId:v.media.contextId,sessionIds:v.media.sessionIds},v.expected),v.media))throw new ClientError("原媒体选择或双授权已变化",409);}return{...item,permission};}
 private binding(v:Submission):PersonalDeviceInputBinding{return{permissionId:v.permissionId,permissionRevision:v.permissionRevision,submissionId:v.id,draftId:v.draftId,draftRevision:v.draftRevision,requestId:v.requestId,payloadDigest:v.payloadDigest,routeDigest:v.routeDigest,attachmentHashes:v.media?.subjects.map(s=>s.sha256)??[]};}
 prepare(deviceId:string,input:{id:string;permissionId:string;requestId:string;draftId:string;draftRevision:number;text:string;media?:{contextId:string;sessionIds:readonly string[]};route:{hostId:string;connectionId:string}},expected:PersonalWriteBoundary){
  if(!input||Object.keys(input).filter(k=>k!=="media").sort().join(',')!=="draftId,draftRevision,id,permissionId,requestId,route,text"||![input.id,input.permissionId,input.requestId,input.draftId].every(uuid)||!Number.isSafeInteger(input.draftRevision)||input.draftRevision<1||typeof input.text!=="string"||!input.text.trim()||Buffer.byteLength(input.text)>16384||!input.route||Object.keys(input.route).sort().join(',')!=="connectionId,hostId"||typeof input.route.hostId!=="string"||!uuid(input.route.connectionId))throw new ClientError("设备输入请求格式无效",400);
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(expected);if(wall<time)throw new ClientError("时钟回拨不能创建输入请求",409);
   const permission=this.permissions.assertCurrent(input.permissionId,deviceId,time);
   if(!same(input.route,{hostId:permission.target.hostId,connectionId:permission.target.connectionId}))throw new ClientError("原目标意图不匹配",409);
   if(input.media&&!this.media)throw new ClientError("媒体任务编译未装配",422);const media=input.media?this.media!.resolve(deviceId,permission,input.draftId,input.draftRevision,input.media,expected):undefined;
   const payloadDigest=dispatchEffectDigest({...(media?{media}:{}),text:input.text,draftId:input.draftId,draftRevision:input.draftRevision,requestId:input.requestId,route:input.route,expected});
   const old=this.db.prepare("SELECT id FROM personal_device_input_submissions WHERE device_id=? AND request_id=?").get(deviceId,input.requestId) as {id:string}|undefined;
   let value:Submission;
   if(old){const item=this.current(old.id,deviceId,time);if(item.value.id!==input.id||item.value.permissionId!==input.permissionId||item.value.payloadDigest!==payloadDigest)throw new ClientError("同一原请求不能改草稿、权限或重新派发",409);value=item.value;}
   else {
    if((this.db.prepare("SELECT count(*) n FROM personal_device_input_submissions").get() as {n:number}).n>=4096)throw new ClientError("设备输入请求历史容量已满",429);
    if((this.db.prepare("SELECT count(*) n FROM personal_device_input_submissions WHERE permission_id=?").get(permission.id) as {n:number}).n>=permission.maxSubmissions+16)throw new ClientError("此许可的原请求历史容量已满，请由本人核对",429);
    if((this.db.prepare("SELECT count(*) n FROM personal_device_input_submissions WHERE device_id=?").get(deviceId) as {n:number}).n>=256)throw new ClientError("此设备的原请求历史容量已满，请由本人核对",429);
    value={...(media?{media}:{}),id:input.id,deviceId,permissionId:permission.id,permissionRevision:permission.revision,requestId:input.requestId,draftId:input.draftId,draftRevision:input.draftRevision,spaceId:permission.spaceId,caseId:permission.caseScope.caseId,expected:structuredClone(expected),text:input.text,route:structuredClone(input.route),routeDigest:dispatchEffectDigest(input.route),payloadDigest,expiresAt:Math.min(time+120000,permission.expiresAt,media?.expiresAt??Infinity),state:"prepared",compiled:null};
    this.vault.writeCaseObject(value.spaceId,`device-input-submission:${value.id}`,1,value);
    this.db.prepare("INSERT INTO personal_device_input_submissions VALUES(?,?,?,?,?,?,?,'prepared',0)").run(value.id,value.permissionId,deviceId,value.requestId,value.spaceId,value.caseId,`device-input-submission:${value.id}`);
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('device_input.prepared',?,1,?)").run(value.id,time);
   }
   const admission=Object.freeze({}) as PersonalDeviceInputAdmission;this.admissions.set(admission,{id:value.id,deviceId});return{value:structuredClone(value),admission};
  }).immediate());
 }
 status(deviceId:string,requestId:string,expected:PersonalWriteBoundary){return this.vault.withObservedTime(()=>this.db.transaction(()=>{const row=this.db.prepare("SELECT id FROM personal_device_input_submissions WHERE device_id=? AND request_id=?").get(deviceId,requestId) as {id:string}|undefined;if(!row)throw new ClientError("原请求不存在",404);const item=this.read(row.id);if(item.row.quarantined)throw new ClientError("恢复后的原请求仅供本人核对",409);this.permissions.assertOriginalIdentity(item.value.permissionId,deviceId,expected);return{id:item.value.id,requestId:item.value.requestId,permissionId:item.value.permissionId,state:item.value.state};}).immediate());}
 bind(admission:PersonalDeviceInputAdmission,input:{spaceId:string;caseId:string;connectionId:string;invocationId:string;payloadDigest:string;payload:unknown;compiled:PersonalDeviceInputCompiled}):PersonalDeviceInputBinding {
  if(!this.db.inTransaction)throw Error("Device input binding requires compiler transaction");const ticket=this.admissions.get(admission);if(!ticket)throw new ClientError("设备输入准入不存在",403);
  // Inherits the enclosing compiler's fixed durable clock; no asynchronous ticket use or secondary clock sampling.
  return this.vault.withObservedTime(time=>{const item=this.current(ticket.id,ticket.deviceId,time),v=item.value,g=input.compiled,p=item.permission;
   const payload=input.payload as Record<string,unknown>|null;
   const expectedOperation=p.target.provider==="opencode"?"opencode_prompt_v1":"claude_prompt_v1";
   const keys=p.target.provider==="opencode"?"maxRequests,operation,prompt,requestedMessageId,requestedSessionId":"maxRequests,operation,prompt";
   if(!payload||typeof payload!=="object"||Object.keys(payload).filter(k=>v.media&&k==="media"?false:true).sort().join(',')!==keys||payload.operation!==expectedOperation||payload.prompt!==v.text||payload.maxRequests!==1||dispatchEffectDigest(payload)!==input.payloadDigest)throw new ClientError("原草稿与真实原生效果不一致",409);
   if(v.media&&!same(payload.media,{contextId:v.media.contextId,subjects:v.media.subjects,recipientId:v.media.recipientId,instanceEpoch:v.media.instanceEpoch}))throw new ClientError("原媒体与原生效果不一致",409);
   if(p.target.provider==="opencode"&&(payload.requestedSessionId!=="ses_"+v.id.replaceAll("-","")||payload.requestedMessageId!=="msg_"+v.id.replaceAll("-","")))throw new ClientError("原生请求身份不一致",409);
   if(v.id!==input.invocationId||v.spaceId!==input.spaceId||v.caseId!==input.caseId||v.route.connectionId!==input.connectionId||g.parameterDigest!==input.payloadDigest||g.spaceId!==v.spaceId||g.caseBinding.spaceId!==v.spaceId||g.sessionId!==v.id||g.purpose!==(p.target.provider==="opencode"?"opencode_prompt":"claude_prompt")||g.hostId!==v.route.hostId||g.nativeRequestId!==null||g.maxCalls!==1||g.maxCostMicros!==p.perSubmission.maxCostMicros||g.costUnit!==p.perSubmission.costUnit||g.expiresAt>v.expiresAt||g.caseBinding.caseId!==v.caseId||g.caseBinding.controlGeneration!==p.caseScope.controlGeneration||g.caseBinding.hardConstraintsRevision!==p.caseScope.hardConstraintsRevision)throw new ClientError("编译后的设备输入效果越出原范围",409);
   if(v.compiled&&!same(v.compiled,g))throw new ClientError("设备输入已绑定不同编译效果",409);
   if(!v.compiled){v.compiled=structuredClone(g);this.vault.writeCaseObject(v.spaceId,item.row.object_id,item.revision+1,v);}
   return this.binding(v);
  });
 }
 validate(grant:DispatchGrantInput,time:number,dispatchId?:string):void {
  if(!this.db.inTransaction||!grant.deviceInputBinding)throw new ClientError("设备输入派发须在同一事务核验",409);
  const b=grant.deviceInputBinding,item=this.read(b.submissionId),current=this.current(b.submissionId,item.value.deviceId,time),v=current.value;
  if(v.media&&(grant.dataBinding?.kind!=="provider_media_v1"||grant.dataBinding.contextId!==v.media.contextId||grant.dataBinding.attachmentDigest!==dispatchEffectDigest(v.media.subjects)))throw new ClientError("原媒体派发缺双授权绑定",409);
  if(!same(b,this.binding(v))||!v.compiled||(dispatchId!==undefined&&dispatchId!==v.id))throw new ClientError("设备输入派发绑定变化",409);
  for(const key of Object.keys(v.compiled) as Array<keyof PersonalDeviceInputCompiled>)if(!same(grant[key],v.compiled[key]))throw new ClientError("设备输入编译效果变化",409);
 }
 commitEnqueue(grant:DispatchGrantInput,input:DispatchInput,time:number):void {
  const dispatchId=input.id;
  this.validate(grant,time,dispatchId);const item=this.read(dispatchId),v=item.value;if(v.state!=="prepared")throw new ClientError("原设备请求已经派发，不可重试",409);
  const permission=this.permissions.assertCurrent(v.permissionId,v.deviceId,time),count=(this.db.prepare("SELECT count(*) n FROM personal_device_input_submissions WHERE permission_id=? AND state='queued'").get(v.permissionId) as {n:number}).n;
  if(count>=permission.maxSubmissions)throw new ClientError("设备输入许可次数已用完",409);
  v.state="queued";this.vault.writeCaseObject(v.spaceId,item.row.object_id,item.revision+1,v);this.db.prepare("UPDATE personal_device_input_submissions SET state='queued' WHERE id=? AND state='prepared'").run(v.id);
  this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('device_input.queued',?,?,?)").run(v.id,item.revision+1,time);
 }
}
