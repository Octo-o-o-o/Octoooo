import type Database from "better-sqlite3";
import type {PersonalMandate,PersonalWriteBoundary,PersonalNativeStatusReceipt as StatusReceipt,PersonalNativeStatusCompilation,PersonalNativeStatusResult} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalDispatch} from "./personal-dispatch.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
import type {PersonalNativeStatusCompiler} from "./personal-native-status-compiler.js";
import {ClientError} from "../../modules/shared/client-error.js";
interface Mandates {usesDatabase(db:Database.Database):boolean;get(spaceId:string,id:string):PersonalMandate}
interface Runtime {inspectOwnedNativeStatus(projectId:string,threadId:string,instanceEpoch:string):Promise<{threadId:string;instanceEpoch:string;status:"notLoaded"|"idle"|"active"|"systemError";operation:"thread/read";includeTurns:false}>}
interface Attempt {host:{hostId:string;connectionId:string};id:string;spaceId:string;caseId:string;compilerRef:string;mandateId:string;mandateRevision:number;actionId:string;inputDigest:string;expected:PersonalWriteBoundary;receipt:StatusReceipt|null}
/** Performs only frozen native status reads after the unique Dispatch has consumed its permit. */
export class PersonalNativeStatus {
 private timer:NodeJS.Timeout|undefined;private running:Promise<void>|undefined;private stopped=false;private after="";
 constructor(private db:Database.Database,private vault:PersonalVault,private compiler:PersonalNativeStatusCompiler,private mandates:Mandates,private dispatch:PersonalDispatch,private runtime:Runtime){if(!vault.usesDatabase(db)||!mandates.usesDatabase(db)||!dispatch.usesDatabase(db))throw new Error("Native status service database mismatch");}
 compile(input:Parameters<PersonalNativeStatusCompiler["compile"]>[0]):PersonalNativeStatusCompilation{const d=this.compiler.compile(input);return {id:d.ref,caseId:d.caseId,spaceId:d.spaceId,expiresAt:d.expiresAt,action:{id:"status",kind:"query_status" as const,purpose:d.purpose,compiledActionRef:d.ref,maxCostMicros:0,workUnits:1},effectPresentation:d.effectPresentation!};}
 private boundary(expected:PersonalWriteBoundary){const s=this.vault.status();if(!expected||s.state!=="unlocked")throw new ClientError("请先解锁并提供原始节点边界",423);if(s.restoreQuarantined||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)throw new ClientError("节点行动权已变化",409);if(this.db.inTransaction)this.vault.assertOwnerWriteBoundary(expected);}
 submit(input:{compilerRef:string;spaceId:string;mandateId:string;mandateRevision:number;actionId:string;expected:PersonalWriteBoundary}){
  if(!input||Object.keys(input).some(k=>!["compilerRef","spaceId","mandateId","mandateRevision","actionId","expected"].includes(k))||![input.compilerRef,input.mandateId].every(x=>typeof x==="string"&&/^[a-f0-9-]{36}$/i.test(x))||typeof input.spaceId!=="string"||!input.spaceId.trim()||input.spaceId.length>128||typeof input.actionId!=="string"||!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(input.actionId)||!Number.isSafeInteger(input.mandateRevision)||input.mandateRevision<1)throw new ClientError("查询派发输入无效",400);
  this.boundary(input.expected);const id=input.compilerRef,digest=dispatchEffectDigest(input);
  const old=this.db.prepare("SELECT object_id,space_id,erased FROM personal_native_status_attempts WHERE id=?").get(id) as {object_id:string;space_id:string;erased:number}|undefined;
  if(old){if(old.erased||old.space_id!==input.spaceId)throw new ClientError("查询尝试已删除或空间不符",409);const found=this.vault.readCaseObject<Attempt>(old.space_id,old.object_id);if(!found||found.value.inputDigest!==digest)throw new ClientError("相同查询标识不能替换委托",409);return this.dispatch.inspect(id);}
  return this.dispatch.createEnqueueAtomic(()=>{
   this.boundary(input.expected);const descriptor=this.compiler.verify(input.compilerRef),source=this.compiler.binding(input.compilerRef),m=this.mandates.get(input.spaceId,input.mandateId),action=m.proposal.actions.find(a=>a.id===input.actionId);
   if(m.revision!==input.mandateRevision||m.state!=="active"||m.caseId!==descriptor.caseId||descriptor.spaceId!==input.spaceId||!action||action.kind!=="query_status"||action.compiledActionRef!==input.compilerRef)throw new ClientError("查询动作不属于当前激活委托",409);
   const payload={threadId:source.threadId,includeTurns:false};if(dispatchEffectDigest(payload)!==descriptor.parameterDigest)throw new ClientError("查询编译参数损坏",422);
   const attempt:Attempt={host:{hostId:descriptor.hostId,connectionId:descriptor.connectionId},id,spaceId:input.spaceId,caseId:descriptor.caseId,compilerRef:input.compilerRef,mandateId:m.id,mandateRevision:m.revision,actionId:action.id,inputDigest:digest,expected:structuredClone(input.expected),receipt:null};
   this.vault.writeCaseObject(input.spaceId,`native-status-attempt:${id}`,1,attempt);
   this.db.prepare("INSERT INTO personal_native_status_attempts(id,space_id,case_id,object_id) VALUES(?,?,?,?)").run(id,input.spaceId,descriptor.caseId,`native-status-attempt:${id}`);
   const identity={hostId:descriptor.hostId,connectionId:descriptor.connectionId,sessionId:descriptor.sessionId,nativeRequestId:null},expiresAt=Math.min(descriptor.expiresAt,m.proposal.deadline);
   return {grant:{...identity,spaceId:input.spaceId,purpose:descriptor.purpose,recordIds:[],parameterDigest:descriptor.parameterDigest,expiresAt,maxCalls:1,maxCostMicros:0,costUnit:"status-rpc-no-inference",caseBinding:{caseId:descriptor.caseId,spaceId:input.spaceId,controlGeneration:source.controlGeneration,hardConstraintsRevision:source.hardConstraintsRevision},mandateBinding:{mandateId:m.id,mandateRevision:m.revision,actionId:action.id}},intent:{id,...identity,recordRevisions:{},expiresAt,maxCostMicros:0,payload}};
  });
 }
 private attempt(spaceId:string,id:string){this.vault.attachmentScope(spaceId);const row=this.db.prepare("SELECT object_id,case_id,erased,quarantined FROM personal_native_status_attempts WHERE id=? AND space_id=?").get(id,spaceId) as {object_id:string;case_id:string;erased:number;quarantined:number}|undefined;if(!row||row.erased||row.object_id!==`native-status-attempt:${id}`)throw new ClientError("查询尝试不存在",404);const value=this.vault.readCaseObject<Attempt>(spaceId,row.object_id);if(!value||value.value.id!==id||value.value.spaceId!==spaceId||value.value.compilerRef!==id||value.value.caseId!==row.case_id||!value.value.host||value.value.host.hostId!=="managed-codex"||typeof value.value.host.connectionId!=="string")throw new ClientError("查询尝试身份损坏",422);return {row,...value};}
 get(spaceId:string,id:string):PersonalNativeStatusResult{
  if(this.db.inTransaction)throw new ClientError("不能释放未提交查询回执",409);
  const mark=()=>{const st=this.vault.status(),row=this.db.prepare("SELECT o.revision,o.state,d.revision AS dispatchRevision,d.state AS dispatchState,c.sequence FROM personal_objects o JOIN personal_native_status_attempts a ON a.object_id=o.id JOIN personal_dispatches d ON d.id=a.id CROSS JOIN personal_case_state c WHERE a.id=? AND a.space_id=? AND a.erased=0").get(id,spaceId);return JSON.stringify([st.nodeId,st.state,st.authorityEpoch,st.vaultGeneration,st.restrictionSequence,row]);};
  const before=mark(),result=this.db.transaction(()=>{const item=this.attempt(spaceId,id),c=this.vault.caseDispatchState(spaceId,item.value.caseId);if(!c)throw new ClientError("事项不存在",404);return {id,caseId:item.value.caseId,spaceId,dispatch:this.dispatch.inspect(id),receipt:structuredClone(item.value.receipt),executionOutcome:"not_reported" as const};})();if(mark()!==before)throw new ClientError("查询结果读取期间边界变化",409);return result;
 }

 reconcileSaved(spaceId:string,id:string,expected:PersonalWriteBoundary){this.boundary(expected);const item=this.attempt(spaceId,id),receipt=item.value.receipt;if(item.row.quarantined||!receipt||receipt.dispatchId!==id||receipt.instanceEpoch!==item.value.host.connectionId||item.value.host.hostId!=="managed-codex"||receipt.operation!=="thread/read")throw new ClientError("没有可核对的真实来源回执，保持未知结果和预算",409);return this.dispatch.reconcile(id,item.value.host,{reference:`status:${id}`,outcome:"completed",actualCostMicros:0},expected,()=>{const current=this.attempt(spaceId,id);if(current.row.quarantined||current.revision!==item.revision||dispatchEffectDigest(current.value)!==dispatchEffectDigest(item.value))throw new ClientError("来源回执在最终核对期间已变化",409);});}
 async deliver(spaceId:string,id:string){
  const item=this.attempt(spaceId,id);if(item.row.quarantined)throw new ClientError("恢复查询仍隔离",409);this.boundary(item.value.expected);
  const descriptor=this.compiler.verify(item.value.compilerRef),source=this.compiler.binding(item.value.compilerRef),host={hostId:descriptor.hostId,connectionId:descriptor.connectionId};
  if(item.value.receipt)return this.reconcileSaved(spaceId,id,item.value.expected);
  const admitted=this.dispatch.admit(id,host);if(!admitted.permit)return admitted.view;
  try{
   const consumed=this.dispatch.consumePermit(id,host,admitted.permit.token);
   if(dispatchEffectDigest(consumed.payload)!==descriptor.parameterDigest)throw new ClientError("已消费查询参数与编译效果不符",409);
   this.compiler.verify(item.value.compilerRef);
   const result=await this.runtime.inspectOwnedNativeStatus(source.projectId,source.threadId,source.instanceEpoch);
   this.vault.withObservedTime(time=>this.db.transaction(()=>{this.boundary(item.value.expected);this.compiler.verify(item.value.compilerRef);const latest=this.attempt(spaceId,id);if(latest.row.quarantined||latest.value.receipt||result.threadId!==source.threadId||result.instanceEpoch!==source.instanceEpoch||result.operation!=="thread/read"||result.includeTurns!==false)throw new ClientError("查询回执或来源已经变化",409);
    latest.value.receipt={dispatchId:id,sourceRegistrationId:source.registrationId,instanceEpoch:source.instanceEpoch,threadId:source.threadId,operation:"thread/read",status:result.status,observedAt:time,executionOutcome:"not_reported"};this.vault.writeCaseObject(spaceId,latest.row.object_id,latest.revision+1,latest.value);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('mandate.status_received',?,?,?)").run(id,latest.revision+1,time);
   }).immediate());
   return this.reconcileSaved(spaceId,id,item.value.expected);
  }catch(error){try{if(this.dispatch.inspect(id).state==="admitted")this.dispatch.markUnknown(id,host);}catch{/* Lock/deletion already removes action authority. Durable admitted work is never automatically replayed. */}throw error;}
 }
 start(){if(this.timer||this.stopped)return;this.timer=setInterval(()=>{if(this.running||this.stopped)return;this.running=this.tick().catch(()=>{/* Durable state remains visible, no unhandled retry. */}).finally(()=>{this.running=undefined;});},500);this.timer.unref();}
 private async tick(){const rows=this.db.prepare("SELECT a.id,a.space_id FROM personal_native_status_attempts a JOIN personal_dispatches d ON d.id=a.id WHERE a.erased=0 AND a.quarantined=0 AND d.state='pending' AND d.id>? ORDER BY d.id LIMIT 4").all(this.after) as Array<{id:string;space_id:string}>;if(!rows.length){this.after="";return;}for(const row of rows){this.after=row.id;if(this.stopped)return;try{await this.deliver(row.space_id,row.id);}catch{/* No admitted/unknown lease replay. */}}}
 async dispose(){this.stopped=true;clearInterval(this.timer);await this.running;}
}
