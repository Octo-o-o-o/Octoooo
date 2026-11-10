import type Database from 'better-sqlite3';
import {HostError,closedObject} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OriginalBoundedOwnerGoalVault} from '../../modules/personal/ports/bounded-owner-goal.js';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET,type BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';
import {decodeBoundedOwnerSuccessorPermit,type BoundedOwnerSuccessorPermit} from '../../modules/shared/bounded-owner-successor.js';
import type {IntegrationDraft,IntegrationIntentRecord} from '../../modules/personal/ports/integration.js';
import type {DispatchGrant,DispatchBudget} from './personal-dispatch.js';
import type {PersonalVault} from './personal-vault.js';

interface SuccessorIntent {
  format:'anyvia.original.bounded-owner-successor/1';permit:BoundedOwnerSuccessorPermit;reference:BoundedOwnerTestReference;
  expected:PersonalWriteBoundary;originalSnapshotDigest:string;available:{maxCalls:number;maxCostMicros:number};
}
interface SuccessorState {
  format:'anyvia.original.bounded-owner-successor-state/1';revision:number;intentDigest:string;
  events:Array<{kind:'declared'|'claimed'|'closed';at:number;digest:string}>;
  claim:{operationId:string;inputDigest:string}|null;
}
const same=(a:unknown,b:unknown)=>integrationDigest(a??null)===integrationDigest(b??null);
const definitionId=(connection:string)=>'integration-owner-test-definition:'+integrationDigest(connection).slice(7);
const intentId=(goal:string)=>'integration-owner-test-successor:'+goal.slice(7);
const stateId=(goal:string)=>'integration-owner-test-successor-state:'+goal.slice(7);

function read<T>(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,id:string){
  const value=vault.readServiceObject<T>('integration',id);
  if(!value){if(db.prepare('SELECT 1 FROM personal_recovery_metadata_events WHERE object_id=?').get(id))throw new HostError('RESTORE_QUARANTINED');return null;}
  vault.assertIntegrationMemoryMetadata(id,value.revision,value.value);return value;
}
function originalGoal(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,connectionId:string){
  const d=read<{format:string;connectionId:string;goalDigest:string;bindingsDigest:string}>(db,vault,definitionId(connectionId));
  if(!d){
    const rows=db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-owner-test-successor:*' UNION SELECT object_id AS id FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-test-successor:*'").all() as Array<{id:string}>;
    for(const row of rows){const retained=read<SuccessorIntent>(db,vault,row.id);if(!retained||retained.value.permit?.connectionId===connectionId)throw new HostError('RESTORE_QUARANTINED');}return null;
  }
  if(d.revision!==1||d.value.format!=='anyvia.original.bounded-test-definition/1'||d.value.connectionId!==connectionId||!/^sha256:[a-f0-9]{64}$/.test(d.value.goalDigest))throw new HostError('RESTORE_QUARANTINED');
  const c=read<{format:string;connectionId:string;goalDigest:string;reference:BoundedOwnerTestReference|null;operationId:string;inputDigest:string}>(db,vault,'integration-owner-test-goal:'+d.value.goalDigest.slice(7));
  return{definition:d,claim:c};
}

/** This permanent slot survives stop/default-off. It is not a renewable UUID allowance. */
export function readBoundedOwnerSuccessor(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,connectionId:string){
  const goal=originalGoal(db,vault,connectionId);if(!goal)return null;
  const i=read<SuccessorIntent>(db,vault,intentId(goal.definition.value.goalDigest)),s=read<SuccessorState>(db,vault,stateId(goal.definition.value.goalDigest));
  if(!i&&!s)return null;
  if(!i||!s||i.revision!==1||i.value.format!=='anyvia.original.bounded-owner-successor/1'||s.value.format!=='anyvia.original.bounded-owner-successor-state/1'||s.revision!==s.value.revision||s.value.intentDigest!==integrationDigest(i.value)||!goal.claim||goal.claim.revision!==1)throw new HostError('RESTORE_QUARANTINED');
  const p=decodeBoundedOwnerSuccessorPermit(i.value.permit),c=goal.claim.value,events=s.value.events;
  if(p.connectionId!==connectionId||p.bindingsDigest!==goal.definition.value.bindingsDigest||p.original.goalDigest!==goal.definition.value.goalDigest||p.original.goalClaimDigest!==integrationDigest(c)||p.original.operationId!==c.operationId||p.original.authorizationDigest!==c.reference?.authorizationDigest||!Array.isArray(events)||events.length!==s.revision||events[0]?.kind!=='declared'||events.filter(e=>e.kind==='claimed').length!==(s.value.claim?1:0)||events.filter(e=>e.kind==='closed').length>1||events.some((e,n)=>!['declared','claimed','closed'].includes(e.kind)||n>0&&(e.kind==='declared'||e.at<events[n-1]!.at||events[n-1]!.kind==='closed'))||s.value.claim&&(s.value.claim.operationId!==p.operationId||events.find(e=>e.kind==='claimed')?.digest!==integrationDigest(s.value.claim)))throw new HostError('RESTORE_QUARANTINED');
  return{intent:i.value,state:s.value};
}

/** Read the existing encrypted records, never infer a refund from missing provider history. */
function originalSnapshot(db:Database.Database,vault:PersonalVault,p:BoundedOwnerSuccessorPermit){
  const g=originalGoal(db,vault,p.connectionId),claim=g?.claim?.value;
  if(!g||!claim||g.claim!.revision!==1||claim.format!=='anyvia.original.bounded-test-goal/2'||claim.goalDigest!==p.original.goalDigest||integrationDigest(claim)!==p.original.goalClaimDigest||claim.operationId!==p.original.operationId||claim.reference?.authorizationDigest!==p.original.authorizationDigest||g.definition.value.bindingsDigest!==p.bindingsDigest)throw new HostError('TARGET_CHANGED');
  const row=db.prepare('SELECT id,object_id,state FROM personal_integration_operations WHERE connection_id=? AND operation_id=?').get(p.connectionId,p.original.operationId) as {id:string;object_id:string;state:string}|undefined;
  if(!row)throw new HostError('DELIVERY_UNKNOWN');
  const intent=vault.readServiceObject<IntegrationIntentRecord>('integration',row.object_id),r=intent?.value,c=r?.command;
  if(!r||!c||r.key!==row.id||r.effectId!==p.original.effectId||c.operation!=='task.create'||c.operationId!==p.original.operationId||c.connectionId!==p.connectionId||r.state==='settled'||r.receipt?.accounting==='settled'||r.preExecutionEnd)throw new HostError('TARGET_CHANGED');
  const draft={operationId:c.operationId,connectionId:c.connectionId,workspaceId:c.workspaceId,operation:c.operation,objectId:c.objectId,expectedRevision:c.expectedRevision,payload:c.payload,deadline:c.deadline};
  if(integrationDigest(draft)!==claim.inputDigest)throw new HostError('TARGET_CHANGED');
  const taskGrant=vault.readServiceObject<DispatchGrant>('dispatch_grant',c.grantRef),scopeGrant=vault.readServiceObject<DispatchGrant>('dispatch_grant',p.original.scopeGrantId),budget=vault.readServiceObject<DispatchBudget>('dispatch_budget','budget:'+p.original.scopeGrantId);
  const dispatch=vault.readServiceObject<{reservation:{calls:number;costMicros:number}|null;binding:{grantId:string};input:{id:string}}>('dispatch','dispatch:'+row.id),dispatchRow=db.prepare('SELECT state FROM personal_dispatches WHERE id=?').get(row.id) as {state:string}|undefined;
  const b=budget?.value,scope=scopeGrant?.value.integrationScope;
  if(!taskGrant||!scopeGrant||!scope||!b||!dispatch||!['admitted','unknown'].includes(dispatchRow?.state??'')||!same(scope.boundedTestAuthorization,claim.reference)||taskGrant.value.integrationBinding?.scopeGrantId!==p.original.scopeGrantId||scope.connectionId!==p.connectionId||dispatch.value.binding.grantId!==c.grantRef||dispatch.value.input.id!==row.id||dispatch.value.reservation?.calls!==1||dispatch.value.reservation.costMicros!==20000||Object.values(b).some(v=>!Number.isSafeInteger(v)||v<0)||b.callsReserved<1||b.costReservedMicros<20000)throw new HostError('DELIVERY_UNKNOWN');
  const maxCalls=scopeGrant.value.maxCalls-b.callsReserved-b.callsSettled,maxCostMicros=scopeGrant.value.maxCostMicros-b.costReservedMicros-b.costSettledMicros+Number(p.approval.additionalCostMicros);
  if(maxCalls<1||maxCostMicros<20000)throw new HostError('CAPACITY_EXHAUSTED');
  return{digest:integrationDigest({goal:g,row,intent,taskGrant,scopeGrant,budget,dispatch,dispatchRow}),available:{maxCalls,maxCostMicros:Math.min(maxCostMicros,20000)}};
}

export function declareBoundedOwnerSuccessor(db:Database.Database,vault:PersonalVault,permit:BoundedOwnerSuccessorPermit,reference:BoundedOwnerTestReference,expected:PersonalWriteBoundary,time:number):void{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');vault.assertOwnerWriteBoundary(expected);
  const p=decodeBoundedOwnerSuccessorPermit(permit);if(p.issuedAt>time||p.expiresAt<=time)throw new HostError('AUTH_REVOKED');
  const original=originalSnapshot(db,vault,p),old=readBoundedOwnerSuccessor(db,vault,p.connectionId);
  if(old){if(!same(old.intent.permit,p)||!same(old.intent.reference,reference)||old.state.events.some(e=>e.kind==='closed')||old.intent.originalSnapshotDigest!==original.digest)throw new HostError('IDEMPOTENCY_CONFLICT');return;}
  const intent:SuccessorIntent={format:'anyvia.original.bounded-owner-successor/1',permit:p,reference:structuredClone(reference),expected:structuredClone(expected),originalSnapshotDigest:original.digest,available:original.available};
  const state:SuccessorState={format:'anyvia.original.bounded-owner-successor-state/1',revision:1,intentDigest:integrationDigest(intent),events:[{kind:'declared',at:time,digest:integrationDigest(p)}],claim:null};
  vault.writeServiceObject('integration',intentId(p.original.goalDigest),1,intent);vault.recordIntegrationMemoryMetadata(intentId(p.original.goalDigest),expected);
  vault.writeServiceObject('integration',stateId(p.original.goalDigest),1,state);vault.recordIntegrationMemoryMetadata(stateId(p.original.goalDigest),expected);
}
export function assertBoundedOwnerSuccessorCurrent(db:Database.Database,vault:PersonalVault,connectionId:string,reference:BoundedOwnerTestReference,time:number){
  const r=readBoundedOwnerSuccessor(db,vault,connectionId);
  if(!r||!same(r.intent.reference,reference)||r.state.events.some(e=>e.kind==='closed')||r.intent.permit.issuedAt>time||r.intent.permit.expiresAt<=time)throw new HostError('AUTH_REVOKED');
  vault.assertOwnerWriteBoundary(r.intent.expected);
  if(originalSnapshot(db,vault,r.intent.permit).digest!==r.intent.originalSnapshotDigest)throw new HostError('TARGET_CHANGED');return r;
}
export function claimBoundedOwnerSuccessor(db:Database.Database,vault:PersonalVault,connectionId:string,reference:BoundedOwnerTestReference,draft:IntegrationDraft,time:number):void{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');const r=assertBoundedOwnerSuccessorCurrent(db,vault,connectionId,reference,time),p=r.intent.permit;
  const payload=closedObject(draft.payload,['input','target','budget','continuationOf']);
  if(draft.connectionId!==connectionId||draft.operation!=='task.create'||draft.operationId!==p.operationId||draft.objectId!==null||draft.expectedRevision!==null||draft.deadline>p.expiresAt||draft.deadline<=time||!same(payload.input,{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]})||!same(payload.budget,BOUNDED_OWNER_TEST_BUDGET)||payload.continuationOf!==null)throw new HostError('TARGET_CHANGED');
  const value={operationId:draft.operationId,inputDigest:integrationDigest(draft)};
  if(r.state.claim){if(!same(r.state.claim,value))throw new HostError('IDEMPOTENCY_CONFLICT');return;}
  r.state.revision++;r.state.claim=value;r.state.events.push({kind:'claimed',at:time,digest:integrationDigest(value)});
  vault.writeServiceObject('integration',stateId(p.original.goalDigest),r.state.revision,r.state);vault.recordIntegrationMemoryMetadata(stateId(p.original.goalDigest),r.intent.expected);
}
/** Used by every Original Dispatch, even when the private authority is absent. */
export function assertSuccessorGoalFence(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,scope:PersonalIntegrationScope,input:unknown):boolean{
  const r=readBoundedOwnerSuccessor(db,vault,scope.connectionId);if(!r)return false;
  const c=input as IntegrationDraft|null;
  if(!c||c.operation!=='task.create'||c.operationId!==r.intent.permit.operationId||!same(scope.boundedTestAuthorization,r.intent.reference)||r.state.events.some(e=>e.kind==='closed')||!r.state.claim)throw new HostError('IDEMPOTENCY_CONFLICT');
  const draft={operationId:c.operationId,connectionId:c.connectionId,workspaceId:c.workspaceId,operation:c.operation,objectId:c.objectId,expectedRevision:c.expectedRevision,payload:c.payload,deadline:c.deadline};
  if(r.state.claim.inputDigest!==integrationDigest(draft))throw new HostError('IDEMPOTENCY_CONFLICT');return true;
}
export function closeBoundedOwnerSuccessor(db:Database.Database,vault:PersonalVault,connectionId:string,reference:BoundedOwnerTestReference,reason:string,time:number):void{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');const r=readBoundedOwnerSuccessor(db,vault,connectionId);if(!r)return;
  if(!same(r.intent.reference,reference))throw new HostError('AUTH_REVOKED');if(r.state.events.some(e=>e.kind==='closed'))return;
  r.state.revision++;r.state.events.push({kind:'closed',at:time,digest:integrationDigest(reason)});
  vault.writeServiceObject('integration',stateId(r.intent.permit.original.goalDigest),r.state.revision,r.state);vault.recordIntegrationMemoryMetadata(stateId(r.intent.permit.original.goalDigest),r.intent.expected);
}
