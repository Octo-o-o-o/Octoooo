import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalMandates} from './personal-mandates.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {PersonalHumanRequests} from './personal-human-requests.js';
import type {PersonalMandateResponseCompiler,MandateResponseCompileInput} from './personal-mandate-response-compiler.js';
import {dispatchEffectDigest} from './personal-dispatch.js';
import {ClientError} from '../../modules/shared/client-error.js';
/** The existing HumanResponseWorker delivers this outbox. It never mints a separate capability. */
export class PersonalMandateResponses {
 constructor(private db:Database.Database,private vault:PersonalVault,private compiler:PersonalMandateResponseCompiler,private mandates:PersonalMandates,private dispatch:PersonalDispatch,private requests:PersonalHumanRequests){if(![vault,compiler,mandates,dispatch,requests].every(v=>v.usesDatabase(db)))throw Error('Mandate response transaction mismatch');}
 compile(input:MandateResponseCompileInput){const d=this.compiler.compile(input);return {id:d.ref,spaceId:d.spaceId,caseId:d.caseId,expiresAt:d.expiresAt,action:{id:'response',kind:d.kind,purpose:d.purpose,compiledActionRef:d.ref,maxCostMicros:0,workUnits:1},effectPresentation:d.effectPresentation,actor:'representative' as const,state:'compiled_not_authorized' as const};}
 submit(input:{compilerRef:string;spaceId:string;mandateId:string;mandateRevision:number;actionId:string;expected:PersonalWriteBoundary}){
  if(!input||Object.keys(input).some(k=>!['compilerRef','spaceId','mandateId','mandateRevision','actionId','expected'].includes(k))||![input.compilerRef,input.mandateId,input.actionId,input.spaceId].every(v=>typeof v==='string'&&v.length>0&&v.length<=128)||!Number.isSafeInteger(input.mandateRevision)||input.mandateRevision<1)throw new ClientError('代表回应派发输入无效',400);
  return this.vault.withObservedTime(time=>{
   const existing=this.db.transaction(()=>{
    this.vault.assertOwnerWriteBoundary(input.expected);const f=this.compiler.frozen(input.compilerRef);if(f.spaceId!==input.spaceId)throw new ClientError('代表回应空间不符',403);
    const found=this.db.prepare('SELECT dispatch_id FROM personal_human_attempts WHERE decision_id=?').get(f.id) as {dispatch_id:string}|undefined;
    if(!found)return null;
    const saved=this.vault.readCaseObject<{id:string;spaceId:string;caseId:string;mandateId:string;mandateRevision:number;actionId:string;requestId:string;inputDigest:string}>(f.spaceId,`mandate-response-submission:${f.id}`);
    if(found.dispatch_id!==f.id||!saved||saved.value.id!==f.id||saved.value.spaceId!==f.spaceId||saved.value.caseId!==f.caseId||saved.value.requestId!==f.requestId||saved.value.inputDigest!==dispatchEffectDigest(input))throw new ClientError('已有代表回应不能更换委托或内容',409);
    return this.dispatch.inspect(f.id);
   }).immediate();
   if(existing)return existing;
   return this.dispatch.createEnqueueAtomic(()=>{
    this.vault.assertOwnerWriteBoundary(input.expected);const f=this.compiler.frozen(input.compilerRef),descriptor=this.compiler.verify(f.id),m=this.mandates.get(input.spaceId,input.mandateId),action=m.proposal.actions.find(a=>a.id===input.actionId),request=this.requests.get(f.spaceId,f.requestId);
    if(f.spaceId!==input.spaceId||m.state!=='active'||m.revision!==input.mandateRevision||m.caseId!==f.caseId||!action||action.compiledActionRef!==f.id||action.kind!==descriptor.kind||request.revision!==f.requestRevision)throw new ClientError('代表回应不属于当前激活委托',409);
    if(this.db.prepare("SELECT 1 FROM personal_human_attempts h JOIN personal_dispatches d ON d.id=h.dispatch_id WHERE h.request_id=? AND d.state IN ('pending','admitted','unknown')").get(f.requestId))throw new ClientError('已有待发送或未知回应，请先处理原尝试',409);
    const expiresAt=Math.min(descriptor.expiresAt,m.proposal.deadline),identity={hostId:descriptor.hostId,connectionId:descriptor.connectionId,sessionId:descriptor.sessionId,nativeRequestId:descriptor.nativeRequestId};
    return {grant:{...identity,spaceId:f.spaceId,purpose:descriptor.purpose,recordIds:[],parameterDigest:descriptor.parameterDigest,expiresAt,maxCalls:1,maxCostMicros:0,costUnit:'native-response-delivery-only',caseBinding:{caseId:f.caseId,spaceId:f.spaceId,controlGeneration:f.controlGeneration,hardConstraintsRevision:f.hardConstraintsRevision},mandateBinding:{mandateId:m.id,mandateRevision:m.revision,actionId:action.id}},
     intent:{id:f.id,...identity,recordRevisions:{},expiresAt,maxCostMicros:0,payload:{nativeRef:f.native.ref,result:f.response}}};
   },()=>{
    // Trusted post-enqueue callback stays in the same outbox transaction. It cannot run before validation.
    const f=this.compiler.frozen(input.compilerRef);
    this.vault.writeCaseObject(f.spaceId,`mandate-response-submission:${f.id}`,1,{id:f.id,caseId:f.caseId,spaceId:f.spaceId,mandateId:input.mandateId,mandateRevision:input.mandateRevision,actionId:input.actionId,requestId:f.requestId,inputDigest:dispatchEffectDigest(input)});
    this.db.prepare('INSERT INTO personal_human_attempts(dispatch_id,request_id,decision_id) VALUES(?,?,?)').run(f.id,f.requestId,f.id);
    this.requests.recordDecision(f.spaceId,f.requestId,f.requestRevision,f.id,f.id,f.response,f.id,time,'representative');
   });
  });
 }

 get(spaceId:string,id:string){
  if(this.db.inTransaction)throw new ClientError('不能读取未提交代表回应',409);
  this.vault.attachmentScope(spaceId);const f=this.compiler.frozen(id);if(f.spaceId!==spaceId)throw new ClientError('代表回应空间不符',403);
  const attempt=this.db.prepare('SELECT dispatch_id FROM personal_human_attempts WHERE decision_id=? AND request_id=?').get(id,f.requestId) as {dispatch_id:string}|undefined;
  return {id,spaceId,caseId:f.caseId,requestId:f.requestId,actor:'representative' as const,dispatch:attempt?this.dispatch.inspect(attempt.dispatch_id):null,source:this.requests.get(spaceId,f.requestId),executionOutcome:'not_inferred' as const};
 }
}
