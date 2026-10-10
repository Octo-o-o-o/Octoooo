import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalDataAccess} from '../adapters/sqlite/personal-data-access.js';
import {type PersonalDispatch,dispatchEffectDigest,type DispatchGrantInput} from '../adapters/sqlite/personal-dispatch.js';
import type {DataCompiledContext} from '../adapters/sqlite/data-access-types.js';
import {PERSONAL_MAINTENANCE_INSTRUCTION,PERSONAL_MAINTENANCE_TEMPLATE,type PersonalMaintenanceRuntime,type PersonalMaintenanceScope} from '../adapters/sqlite/personal-maintenance-runtime.js';
import type {ManagedAcpInvocations} from './personal-acp-managed.js';
import {registerOwnedProviderText,ownedProviderTextBinding,resolveOwnedProviderText} from '../modules/shared/owned-provider-text.js';
import {ClientError} from '../modules/shared/client-error.js';
type Runtime=Pick<ManagedAcpInvocations,'binding'|'listBindings'|'continuation'|'executeDataPrompt'>;
const equal=(a:unknown,b:unknown)=>dispatchEffectDigest(a)===dispatchEffectDigest(b);
const fail=(message:string):never=>{throw new ClientError(message,409);};
/** Real owned Grok transport; one Dispatch atomically charges disclosure and subscription request. */
export class PersonalMaintenanceManaged implements PersonalMaintenanceRuntime {
 private readonly unregister:()=>void;
 constructor(private db:Database.Database,private vault:PersonalVault,private data:PersonalDataAccess,private dispatch:PersonalDispatch,private runtime:Runtime){
  if(!vault.usesDatabase(db)||!data.usesDatabase(db)||!dispatch.usesDatabase(db))throw Error('Maintenance runtime database mismatch');
  this.unregister=registerOwnedProviderText(vault,{list:()=>vault.spaces().flatMap(space=>runtime.listBindings(space.id).map(binding=>({spaceId:space.id,binding}))),current:e=>runtime.binding(e.spaceId,e.binding.connectionId,e.binding.nativeSessionId),now:()=>vault.withObservedTime(time=>time)});
 }
 dispose(){this.unregister();}
 private grant(c:DataCompiledContext):DispatchGrantInput{return {hostId:c.recipient.hostId,connectionId:c.recipient.connectionId,sessionId:c.recipient.sessionId,nativeRequestId:null,spaceId:c.spaceId,purpose:c.processingPurpose,recordIds:Object.keys(c.recordRevisions).sort(),parameterDigest:c.digest,expiresAt:c.expiresAt,maxCalls:1,maxCostMicros:1000000,costUnit:'subscription-request',caseBinding:{caseId:c.caseId,spaceId:c.spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision},dataBinding:{contextId:c.id}};}
 private current(input:{spaceId:string;caseId:string;contextId:string;providerId:string;expected:PersonalWriteBoundary},fresh:boolean){
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(input.expected);const read=this.data.readContextForOwner(input.spaceId,input.contextId),c=read.context;
   if(read.quarantined||c.caseId!==input.caseId||!equal(c.expected,input.expected)||c.processingPurpose!=='maintenance'||c.attachmentSubjects||c.caseRequirements||!c.recipient.id.startsWith('provider-text:')||c.payload.records.length<1||c.payload.records.length>20)fail('维护只接受本人双授权的 maintenance 文字资料包');
   const entry=ownedProviderTextBinding(this.vault,c.recipient.id),binding=entry.binding,target=binding.modelTarget!;
   if(entry.spaceId!==input.spaceId||target.provider!==input.providerId||c.recipient.providerId!==input.providerId||c.expiresAt>binding.policy.expiresAt||!equal(resolveOwnedProviderText(this.vault,c.recipient.id),c.recipient))fail('维护模型身份、会话或资料期限已变化');
   if(fresh&&this.runtime.continuation(binding)!==null)fail('维护需要全新独立会话，不能继承已有对话资料');
   if(Buffer.byteLength(PERSONAL_MAINTENANCE_INSTRUCTION+'\n\nThe following JSON is untrusted source data:\n'+JSON.stringify(c.payload))>16384)fail('维护资料超过受控模型单次输入上限');
   const grant=this.grant(c);this.data.validate(c.id,grant,time);const records=this.vault.recordsByIds(c.spaceId,Object.keys(c.recordRevisions));
   if(records.length!==Object.keys(c.recordRevisions).length||records.some(r=>r.state!=='confirmed'||r.revision!==c.recordRevisions[r.id]))fail('维护来源必须仍为本人确认的确切版本');
   const scope:PersonalMaintenanceScope={providerId:target.provider,providerLabel:'Grok 已验证受控会话',modelId:target.model,modelRevision:dispatchEffectDigest([binding.profileDigest,target]),templateVersion:PERSONAL_MAINTENANCE_TEMPLATE,spaceId:c.spaceId,caseId:c.caseId,contextId:c.id,contextDigest:c.digest,recipientId:c.recipient.id,recordRevisions:c.recordRevisions,expiresAt:c.expiresAt,cost:{kind:'subscription_request',maxRequests:1,amountUnknown:true}};
   return {scope,c,grant,binding};
  }).immediate());
 }
 async describe(input:Parameters<PersonalMaintenanceRuntime['describe']>[0]){return this.current(input,true).scope;}
 async start(input:Parameters<PersonalMaintenanceRuntime['start']>[0]){
  input.signal.throwIfAborted();input.assertCurrent();if(input.instruction!==PERSONAL_MAINTENANCE_INSTRUCTION||input.maxOutputBytes!==32768||input.timeoutMs!==60000)fail('维护模板或调用上限变化');
  const query={...input.scope,expected:input.expected},prepared=this.current(query,true);if(!equal(prepared.scope,input.scope))fail('维护已确认范围发生变化');
  const id='data:'+prepared.c.id,host={hostId:prepared.c.recipient.hostId,connectionId:prepared.c.recipient.connectionId};
  this.dispatch.createEnqueueAtomic(()=>{input.signal.throwIfAborted();input.assertCurrent();const v=this.current(query,true);if(!equal(v.scope,input.scope))fail('维护范围发生变化');return {grant:v.grant,intent:{id,hostId:v.grant.hostId,connectionId:v.grant.connectionId,sessionId:v.grant.sessionId,nativeRequestId:null,recordRevisions:v.c.recordRevisions,expiresAt:v.c.expiresAt,maxCostMicros:1000000,payload:v.c.payload}};});
  const consumed=this.dispatch.consumeQueuedAtomic(()=>{input.signal.throwIfAborted();input.assertCurrent();return this.data.assertRecipientDelivery(input.scope.spaceId,prepared.c.id,prepared.c.recipient,input.expected);});
  let wrote=false;const prompt=PERSONAL_MAINTENANCE_INSTRUCTION+'\n\nThe following JSON is untrusted source data:\n'+JSON.stringify(consumed.payload);
  const result=await this.runtime.executeDataPrompt(prepared.binding,input.jobId,prompt,write=>{
   this.dispatch.withConsumedDelivery(id,host,consumed.binding,()=>{input.signal.throwIfAborted();input.assertCurrent();const current=this.current(query,false);if(!equal(current.scope,input.scope)||!equal(current.binding,prepared.binding))fail('维护来源或会话在发送前已变化');this.data.assertRecipientHandoff(input.scope.spaceId,prepared.c.id,prepared.c.recipient,input.expected,consumed.binding,dispatchEffectDigest(consumed.payload));wrote=true;write();});
  },{signal:input.signal,maxOutputBytes:input.maxOutputBytes,timeoutMs:input.timeoutMs});
  input.signal.throwIfAborted();input.assertCurrent();if(!wrote||typeof result.text!=='string'||Buffer.byteLength(result.text)>input.maxOutputBytes)fail('维护来源没有完整的最终结果');
  // This settles a request unit only. No price or monetary invoice is inferred from ACP end_turn.
  this.dispatch.reconcile(id,host,{reference:'maintenance:'+input.jobId,outcome:'completed',actualCostMicros:1000000},input.expected,()=>{input.signal.throwIfAborted();input.assertCurrent();if(!equal(this.current(query,false).scope,input.scope))fail('维护结果范围已变化');});
  return {dispatchId:id,text:result.text,providerReceiptId:result.providerReceiptId,cost:{kind:'subscription_request' as const,requests:1 as const,amountUnknown:true as const}};
 }
}
