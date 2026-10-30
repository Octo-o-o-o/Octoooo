import type {IntegrationBudget,IntegrationEntity,IntegrationOperation,IntegrationPayloads,LoopLease} from '@anyvia/contracts/integration';
import type {PersonalIntegrationDraft,PersonalIntegrationLoopCreationDraft,PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';

export interface ExecutionControlFields {text:string;title:string;reason:string;steps:string;stepId:string;conditionTarget:string;conditionExpected:string;maxIterations:number;maxIdleIterations:number;maxDurationMs:number;maxTokens:string;maxCostMicros:string;maxToolCalls:number;hardCostCap:boolean;appendMode:'queued_append'|'safe_checkpoint_continuation'|'native_resume'}
export const initialExecutionControlFields:ExecutionControlFields={text:'',title:'',reason:'',steps:'',stepId:'',conditionTarget:'',conditionExpected:'',maxIterations:1,maxIdleIterations:1,maxDurationMs:60000,maxTokens:'256',maxCostMicros:'1000',maxToolCalls:0,hardCostCap:false,appendMode:'queued_append'};
const controls={task:['task.append','task.steer','task.cancel'],session:['session.bind','session.append','session.steer','session.cancel'],plan:['plan.revise','plan.input','plan.run','plan.pause','plan.resume','plan.cancel'],loop:['loop.reviseGoal','loop.start','loop.stepOnce','loop.renewLease','loop.pause','loop.resume','loop.cancel','loop.reviseBudgets']}as const;
export const creationControls=['task.create','plan.create','loop.create']as const;
export type OwnerControlOperation=typeof controls[keyof typeof controls][number]|typeof creationControls[number];
export const strongControls=new Set<IntegrationOperation>(['session.bind','plan.resume','loop.resume','loop.reviseBudgets']);
export const newBudgetControls=new Set<IntegrationOperation>(['task.create','task.append','session.append','plan.create','plan.revise','plan.run','loop.create','loop.reviseBudgets']);
export const retainedBudgetControls=new Set<IntegrationOperation>(['plan.resume','loop.reviseGoal','loop.start','loop.stepOnce','loop.renewLease','loop.resume']);
export function entityControls(entity:IntegrationEntity,allowed:readonly IntegrationOperation[]):OwnerControlOperation[]{return Object.hasOwn(controls,entity.entityType)?controls[entity.entityType as keyof typeof controls].filter(v=>allowed.includes(v)):[];}
export type OwnerControlCommand={action:'command.submit';draft:PersonalIntegrationDraft}|{action:'loop.create';draft:PersonalIntegrationLoopCreationDraft};
export function buildOwnerControl(connection:PersonalIntegrationPairingStatus,operation:IntegrationOperation,entity:IntegrationEntity|null,fields:ExecutionControlFields,now:number,uuid:()=>string=()=>crypto.randomUUID()):OwnerControlCommand{
 const scope=connection.file?.proposal.body,target=scope?.workspaces.find(v=>v.id===connection.workspaceId);
 if(!scope||!target||connection.state!=='active'||connection.originalGrantState!=='active'||!scope.operations.includes(operation)||connection.grantExpiresAt<=now)throw Error('AUTH_REVOKED');
 const create=(creationControls as readonly string[]).includes(operation);
 if(!create&&(!entity||!entityControls(entity,scope.operations).some(value=>value===operation)))throw Error('TARGET_CHANGED');
 const budget:IntegrationBudget={maxIterations:fields.maxIterations,maxIdleIterations:fields.maxIdleIterations,maxDurationMs:fields.maxDurationMs,maxTokens:fields.maxTokens,maxCostMicros:fields.maxCostMicros,maxToolCalls:fields.maxToolCalls,maxParallel:1,hardCostCap:fields.hardCostCap};
 if(!Number.isSafeInteger(budget.maxIterations)||budget.maxIterations<1||!Number.isSafeInteger(budget.maxIdleIterations)||budget.maxIdleIterations<0||budget.maxIdleIterations>budget.maxIterations||!Number.isSafeInteger(budget.maxDurationMs)||budget.maxDurationMs<1||!Number.isSafeInteger(budget.maxToolCalls)||budget.maxToolCalls<0||!/^\d+$/.test(budget.maxTokens)||!/^\d+$/.test(budget.maxCostMicros)||typeof budget.hardCostCap!=='boolean')throw Error('INVALID_REQUEST');
 const input={text:fields.text,memoryPackets:[],artifactRefs:[]},conditions=()=>{if(!fields.conditionTarget.trim()||!fields.conditionExpected.trim())throw Error('INVALID_REQUEST');return[{kind:'human_confirmation' as const,target:fields.conditionTarget,expected:fields.conditionExpected}];};
 const lease=(rootId:string,revision='1'):LoopLease=>{
  const operations=operation.startsWith('plan.')?['plan.run']:['loop.start','loop.stepOnce'].filter(op=>scope.operations.includes(op as IntegrationOperation));
  if(!operations.length||operation.startsWith('loop.')&&!scope.operations.includes('loop.start')||operations.some(op=>!scope.operations.includes(op as IntegrationOperation))||!scope.receivers.includes(target.modelId))throw Error('AUTH_REVOKED');
  return{leaseId:uuid(),rootId,revision,issuedAt:now,expiresAt:Math.min(now+budget.maxDurationMs,connection.grantExpiresAt),grantRef:scope.grantRef,authorityEpoch:scope.authorityEpoch,workspace:structuredClone(target),operations,allowedTools:[],recipients:[target.modelId],budget,memory:{namespaces:[],purposes:[],recipients:[],processingLocations:[],allowCapture:false,deletionEpoch:'0'},offlinePolicy:'stop_at_safe_point',startNewIterationsWhileDisconnected:false};
 };
 const checkpoint=()=>{if(!entity||!('checkpoint'in entity)||!entity.checkpoint)throw Error('CHECKPOINT_REQUIRED');return structuredClone(entity.checkpoint);};
 const revisedLease=()=>{if(!entity||entity.entityType!=='loop')throw Error('TARGET_CHANGED');const old=entity.lease;return{...structuredClone(old),revision:String(BigInt(old.revision)+1n),issuedAt:now,expiresAt:Math.min(now+old.budget.maxDurationMs,connection.grantExpiresAt)};};
 const plan=()=>{const steps=fields.steps.split('\n').map(s=>s.trim()).filter(Boolean);if(!fields.title.trim()||!steps.length)throw Error('INVALID_REQUEST');return{title:fields.title,input,steps:steps.map((text,index)=>({stepId:'step-'+(index+1),input:{text,memoryPackets:[],artifactRefs:[]},dependsOn:index?['step-'+index]:[],requiresHumanInput:false,conditions:[]})),budget};};
 let payload:IntegrationPayloads[IntegrationOperation];
 switch(operation){
  case'task.create':if(!fields.text.trim())throw Error('INVALID_REQUEST');payload={input,target:structuredClone(target),budget,continuationOf:null};break;
  case'task.append':case'session.append':payload={input,mode:fields.appendMode,checkpoint:fields.appendMode==='queued_append'?null:checkpoint(),budget};break;
  case'task.steer':case'session.steer':if(!entity?.nativeIds.runId)throw Error('TARGET_CHANGED');payload={input,nativeRunId:entity.nativeIds.runId};break;
  case'task.cancel':case'session.cancel':case'plan.pause':case'plan.cancel':case'loop.pause':case'loop.cancel':if(!fields.reason.trim())throw Error('INVALID_REQUEST');payload={reason:fields.reason};break;
  case'session.bind':payload={nativeSessionId:entity!.id,target:structuredClone(target),strongAuthRef:'pending-original-authentication'};break;
  case'plan.create':case'plan.revise':payload=plan();break;
  case'plan.input':if(entity?.entityType!=='plan'||!entity.steps.some(s=>s.stepId===fields.stepId))throw Error('TARGET_CHANGED');payload={stepId:fields.stepId,input};break;
  case'plan.run':payload={lease:lease(entity!.id)};break;
  case'plan.resume':if(entity?.entityType!=='plan'||!entity.lease)throw Error('NATIVE_PLAN_LEASE_REQUIRED');payload={checkpoint:checkpoint(),lease:structuredClone(entity.lease),strongAuthRef:'pending-original-authentication'};break;
  case'loop.create':{const {rootId:_root,leaseId:_lease,...pending}=lease('pending-original-allocation');void _root;void _lease;return{action:'loop.create',draft:{operationId:uuid(),connectionId:connection.connectionId,workspaceId:target.id,operation,objectId:null,expectedRevision:null,payload:{goal:fields.title,conditions:conditions(),lease:pending,input},deadline:Math.min(now+60000,connection.grantExpiresAt)}};}
  case'loop.reviseGoal':if(entity?.entityType!=='loop')throw Error('TARGET_CHANGED');payload={goal:fields.title,conditions:conditions(),lease:structuredClone(entity.lease),input};break;
  case'loop.start':case'loop.stepOnce':if(entity?.entityType!=='loop')throw Error('TARGET_CHANGED');payload={lease:structuredClone(entity.lease)};break;
  case'loop.renewLease':payload={lease:revisedLease()};break;
  case'loop.resume':if(entity?.entityType!=='loop')throw Error('TARGET_CHANGED');payload={checkpoint:checkpoint(),lease:structuredClone(entity.lease),strongAuthRef:'pending-original-authentication'};break;
  case'loop.reviseBudgets':payload={budget,strongAuthRef:'pending-original-authentication'};break;
  default:throw Error('INVALID_REQUEST');
 }
 return{action:'command.submit',draft:{operationId:uuid(),connectionId:connection.connectionId,workspaceId:target.id,operation,objectId:create?null:entity?.id??null,expectedRevision:create?null:entity?.revision??null,payload,deadline:Math.min(now+60000,connection.grantExpiresAt)}};
}
