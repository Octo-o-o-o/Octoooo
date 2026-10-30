import type Database from 'better-sqlite3';
import {createPublicKey,randomUUID} from 'node:crypto';
import {HostError,closedObject} from '@anyvia/contracts/host';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import type {IntegrationActor,IntegrationDraft} from '../../modules/personal/ports/integration.js';
import type {BoundedOwnerTestActivation,BoundedOwnerTestAuthority} from '../../modules/personal/ports/bounded-owner-test.js';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import {BOUNDED_OWNER_TEST_BUDGET,BOUNDED_OWNER_TEST_OPERATIONS,BOUNDED_OWNER_TEST_TEXT,type BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';
import type {PersonalVault} from './personal-vault.js';
import type {BoundedOwnerTestWindow} from '../bounded-owner-test-window.js';
import {declareBoundedOwnerGoal,claimBoundedOwnerGoal,readBoundedOwnerGoal} from './personal-bounded-owner-goal.js';
import {declareBoundedOwnerSuccessor,assertBoundedOwnerSuccessorCurrent,claimBoundedOwnerSuccessor,closeBoundedOwnerSuccessor,readBoundedOwnerSuccessor} from './personal-bounded-owner-successor.js';
import type {BoundedOwnerSuccessorPermit} from '../../modules/shared/bounded-owner-successor.js';

export interface BoundedOwnerTestAudit {
  format:'anyvia.original.bounded-owner-test/1';revision:number;reference:BoundedOwnerTestReference;
  ownerBoundary:IntegrationActor['ownerBoundary'];realStrongAuthAt:number;anchorScopeDigest:string;approvalDigest:string;originalLinkDigest:string;ownerAuthenticationFingerprint:string;
  events:Array<{kind:'activated'|'scope_granted'|'task_claimed'|'closed';at:number;digest:string}>;
  scopeGrant:{id:string;scopeDigest:string}|null;task:{operationId:string;inputDigest:string}|null;
}
type TestAudit=BoundedOwnerTestAudit;
const same=(a:unknown,b:unknown)=>integrationDigest(a??null)===integrationDigest(b??null);
const sameSet=(a:readonly string[],b:readonly string[])=>same([...a].sort(),[...b].sort());

/** Explicit local test authorization, stored in Original's existing encrypted
 * service-object journal. No session, strong_auth_at, M140 or presence row is
 * created. Every derived scope retains this discriminator after mode shutdown. */
export class PersonalBoundedOwnerTestAuthority implements BoundedOwnerTestAuthority {
  readonly reference:BoundedOwnerTestReference;
  private readonly objectId:string;private readonly goalDigest:string;private activation:BoundedOwnerTestActivation|null=null;private closed=false;
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,readonly window:BoundedOwnerTestWindow,private readonly now=Date.now,private readonly verifySuccessorCandidate?:(candidate:BoundedOwnerSuccessorPermit['candidate'])=>void){
    if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');
    this.reference=Object.freeze({kind:'bounded_owner_test',authorityId:'owner-test-'+window.spec.windowId,windowId:window.spec.windowId,windowSha256:window.sha256,authorizationDigest:integrationDigest(window.spec.boundedTestAuthorization),runtimeId:randomUUID()});
    this.objectId='integration-owner-test:'+integrationDigest(window.spec.windowId).slice(7);
    this.goalDigest=integrationDigest([window.spec.boundedTestAuthorization.bindings.connectionId,window.spec.boundedTestAuthorization.limits.validationCampaignId,BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET]);
  }
  usesDatabase(value:unknown):boolean{return value===this.db;}
  private goal(){
    const value=readBoundedOwnerGoal(this.db,this.vault,this.window.spec.boundedTestAuthorization.bindings.connectionId);if(value&&value.goalDigest!==this.goalDigest)throw new HostError('TARGET_CHANGED');return value;
  }
  private read():TestAudit|null{
    const stored=this.vault.readServiceObject<TestAudit>('integration',this.objectId);if(!stored)return null;
    const v=stored.value;this.vault.assertIntegrationMemoryMetadata(this.objectId,stored.revision,v);
    if(v.format!=='anyvia.original.bounded-owner-test/1'||v.revision!==stored.revision||!same(v.reference,this.reference)||!Array.isArray(v.events)||v.events[0]?.kind!=='activated')throw new HostError('AUTH_REVOKED');return v;
  }
  private save(value:TestAudit,previous:TestAudit|null):void{
    if(!this.db.inTransaction||value.revision!==(previous?.revision??0)+1||previous&&(!same({...value,revision:0,events:[],scopeGrant:null,task:null},{...previous,revision:0,events:[],scopeGrant:null,task:null})||value.events.length<previous.events.length||!same(value.events.slice(0,previous.events.length),previous.events)||previous.scopeGrant&&!same(value.scopeGrant,previous.scopeGrant)||previous.task&&!same(value.task,previous.task)))throw new HostError('FENCE_STALE');
    this.vault.writeServiceObject('integration',this.objectId,value.revision,value);this.vault.recordIntegrationMemoryMetadata(this.objectId,value.ownerBoundary);
  }
  activate(input:BoundedOwnerTestActivation):void{
    this.window.assertCurrent();if(this.closed||typeof input.assertOriginalCurrent!=='function'||input.assertOriginalCurrent.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    const {actor,anchorScope:s,approval:a,predecessorInvite:p}=input,b=this.window.spec.boundedTestAuthorization.bindings;
    const successor=this.window.spec.boundedTestAuthorization.successor;
    if(s.boundedTestAuthorization&&(!successor||s.boundedTestAuthorization.authorizationDigest!==successor.original.authorizationDigest))throw new HostError('AUTH_REVOKED');
    if(successor){if(!this.verifySuccessorCandidate||this.verifySuccessorCandidate.constructor.name==='AsyncFunction'||this.verifySuccessorCandidate(successor.candidate)!==undefined)throw new HostError('AUTH_REVOKED');this.window.assertCurrent();}
    if(actor.originalScopeGrantId||actor.scope.session||actor.scope.service||!actor.scope.device||!same(actor.boundedTestAuthorization,this.reference)||actor.scope.tenant!==b.tenantId||actor.scope.actor!==b.actorId||actor.scope.device!==b.deviceId||actor.strongAuthAt!==s.activatedStrongAuthAt||s.connectionId!==b.connectionId||s.connectionEpoch!==b.connectionEpoch||s.tenantId!==b.tenantId||s.actorId!==b.actorId||s.deviceId!==b.deviceId||s.hostId!==b.hostId||s.hostFingerprint!==b.hostFingerprint||s.instanceId!==b.nativeInstanceId||s.instanceFingerprint!==b.nativeFingerprint||a.connectionId!==b.connectionId||a.connectionEpoch!==b.connectionEpoch||a.hostId!==b.hostId||a.hostFingerprint!==b.hostFingerprint||a.octodeskInstanceId!==b.nativeInstanceId||a.instanceFingerprint!==b.nativeFingerprint||integrationDigest(a).slice(7)!==this.window.spec.boundedTestAuthorization.previousApprovalDigest||p.inviteId!==this.window.spec.boundedTestAuthorization.predecessorInvite.inviteId||integrationDigest(p)!==this.window.spec.boundedTestAuthorization.predecessorInvite.inviteDigest||p.connectionId!==b.connectionId||p.connectionEpoch!==b.connectionEpoch||!sameSet(a.operations,BOUNDED_OWNER_TEST_OPERATIONS)||a.namespaces.length||a.purposes.length||a.workspaces.length!==1||a.workspaces[0]!.id!==b.workspaceId||a.workspaces[0]!.agentId!==b.agentId||a.workspaces[0]!.modelId!==b.modelId)throw new HostError('TARGET_CHANGED');
    if(integrationKeyFingerprint(createPublicKey(s.hostPublicKey))!==b.hostFingerprint||integrationKeyFingerprint(createPublicKey(s.instancePublicKey))!==b.nativeFingerprint)throw new HostError('TARGET_CHANGED');
    input.assertOriginalCurrent();
    this.vault.withObservedTime(time=>this.db.transaction(()=>{
      input.assertOriginalCurrent();this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      declareBoundedOwnerGoal(this.db,this.vault,{connectionId:b.connectionId,validationCampaignId:this.window.spec.boundedTestAuthorization.limits.validationCampaignId,bindingsDigest:integrationDigest(b),approvalDigest:integrationDigest(a)},actor.ownerBoundary,time);
      if(successor)declareBoundedOwnerSuccessor(this.db,this.vault,successor,this.reference,actor.ownerBoundary,time);
      const old=this.read();if(old){if(old.events.some(x=>x.kind==='closed')||old.anchorScopeDigest!==integrationDigest(s)||old.approvalDigest!==integrationDigest(a)||old.originalLinkDigest!==input.originalLinkDigest||old.ownerAuthenticationFingerprint!==input.ownerAuthenticationFingerprint||!same(old.ownerBoundary,actor.ownerBoundary))throw new HostError('AUTH_REVOKED');return;}
      const value:TestAudit={format:'anyvia.original.bounded-owner-test/1',revision:1,reference:structuredClone(this.reference),ownerBoundary:structuredClone(actor.ownerBoundary),realStrongAuthAt:actor.strongAuthAt,anchorScopeDigest:integrationDigest(s),approvalDigest:integrationDigest(a),originalLinkDigest:input.originalLinkDigest,ownerAuthenticationFingerprint:input.ownerAuthenticationFingerprint,events:[{kind:'activated',at:time,digest:this.reference.authorizationDigest}],scopeGrant:null,task:null};this.save(value,null);
    }).immediate(),this.now);
    this.activation={...input,actor:structuredClone(actor),anchorScope:structuredClone(s),approval:structuredClone(a),predecessorInvite:structuredClone(p)};
  }
  private current():TestAudit{
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      if(this.closed||!this.activation)throw new HostError('AUTH_REVOKED');this.window.assertCurrent();this.activation.assertOriginalCurrent();
      const record=this.read();if(!record||record.events.some(x=>x.kind==='closed'))throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(record.ownerBoundary);return record;
    }).immediate(),this.now);
  }
  assertActor(actor:IntegrationActor):void{
    const r=this.current(),b=this.window.spec.boundedTestAuthorization.bindings;
    this.assertSuccessorCurrent();
    if(actor.scope.session||actor.scope.service||actor.scope.tenant!==b.tenantId||actor.scope.actor!==b.actorId||actor.scope.device!==b.deviceId||actor.strongAuthAt!==r.realStrongAuthAt||!same(actor.ownerBoundary,r.ownerBoundary)||!same(actor.boundedTestAuthorization,this.reference))throw new HostError('AUTH_REVOKED');
    if(actor.originalScopeGrantId&&r.scopeGrant?.id!==actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
  }
  assertScope(scope:PersonalIntegrationScope,limits?:{maxCalls:number;maxCostMicros:number}):void{
    const r=this.current(),p=this.window.spec.boundedTestAuthorization,b=p.bindings,a=this.activation!.approval,anchor=this.activation!.anchorScope;
    const successor=this.assertSuccessorCurrent();
    if(successor&&limits&&(limits.maxCalls>successor.intent.available.maxCalls||limits.maxCostMicros>successor.intent.available.maxCostMicros))throw new HostError('CAPACITY_EXHAUSTED');
    if(!same(scope.boundedTestAuthorization,this.reference)||scope.connectionId!==b.connectionId||scope.connectionEpoch!==b.connectionEpoch||scope.tenantId!==b.tenantId||scope.actorId!==b.actorId||scope.deviceId!==b.deviceId||scope.hostId!==b.hostId||scope.hostFingerprint!==b.hostFingerprint||scope.hostPublicKey!==anchor.hostPublicKey||scope.instanceId!==b.nativeInstanceId||scope.instanceFingerprint!==b.nativeFingerprint||scope.instancePublicKey!==anchor.instancePublicKey||scope.deviceGeneration!==anchor.deviceGeneration||scope.authorityEpoch!==anchor.authorityEpoch||scope.personalSpaceId!==anchor.personalSpaceId||scope.executionSpaceId!==anchor.executionSpaceId||scope.namespaceTarget||scope.namespaces.length||scope.purposes.length||!sameSet(scope.operations,BOUNDED_OWNER_TEST_OPERATIONS)||!same(scope.workspaces,a.workspaces)||!same(scope.receivers,a.receivers)||!same(scope.expected,r.ownerBoundary)||scope.activatedStrongAuthAt!==r.realStrongAuthAt||scope.independentWorkExpiresAt>this.window.spec.hardStopAtMs||scope.independentWorkExpiresAt<=this.now())throw new HostError('AUTH_REVOKED');
    if(limits&&(!Number.isSafeInteger(limits.maxCalls)||limits.maxCalls<1||limits.maxCalls>p.limits.maximumControlCalls||!Number.isSafeInteger(limits.maxCostMicros)||limits.maxCostMicros<0||limits.maxCostMicros>Number(p.limits.maximumCostMicros)))throw new HostError('AUTH_REVOKED');
    if(r.scopeGrant?r.scopeGrant.scopeDigest!==integrationDigest(scope):!limits)throw new HostError('AUTH_REVOKED');
  }
  recordScopeGrant(grant:{id:string;integrationScope?:PersonalIntegrationScope;maxCalls:number;maxCostMicros:number}):void{
    if(!this.db.inTransaction||!grant.integrationScope)throw new HostError('AUTH_REVOKED');this.assertScope(grant.integrationScope,grant);
    const r=this.current(),value={id:grant.id,scopeDigest:integrationDigest(grant.integrationScope)};
    if(r.scopeGrant){if(!same(r.scopeGrant,value))throw new HostError('IDEMPOTENCY_CONFLICT');return;}
    const next=structuredClone(r);next.revision++;next.scopeGrant=value;next.events.push({kind:'scope_granted',at:this.now(),digest:integrationDigest(value)});this.save(next,r);
  }
  claimTask(actor:IntegrationActor,draft:IntegrationDraft):void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');this.assertActor(actor);
    const p=this.window.spec.boundedTestAuthorization,b=p.bindings;
    if(draft.connectionId!==b.connectionId||draft.workspaceId!==b.workspaceId||!BOUNDED_OWNER_TEST_OPERATIONS.some(x=>x===draft.operation))throw new HostError('AUTH_REVOKED');
    if(draft.operation==='task.cancel')throw new HostError('AUTH_REVOKED');
    if(draft.operation!=='task.create')return;
    const payload=closedObject(draft.payload,['input','target','budget','continuationOf']);
    if(!same(payload.input,{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]})||!same(payload.target,this.activation!.approval.workspaces[0])||!same(payload.budget,BOUNDED_OWNER_TEST_BUDGET)||payload.continuationOf!==null||!Number.isSafeInteger(draft.deadline)||draft.deadline<=this.now()||draft.deadline>this.window.spec.hardStopAtMs)throw new HostError('TARGET_CHANGED');
    const r=this.current(),value={operationId:draft.operationId,inputDigest:integrationDigest(draft)};
    const successor=this.assertSuccessorCurrent(),goal=this.goal();
    if(!successor&&goal&&(!same(goal.reference,this.reference)||goal.operationId!==value.operationId||goal.inputDigest!==value.inputDigest))throw new HostError('IDEMPOTENCY_CONFLICT');
    if(r.task){if(!same(r.task,value))throw new HostError('IDEMPOTENCY_CONFLICT');return;}
    if(!r.scopeGrant||this.window.workStopAtMs-this.now()<480000)throw new HostError('AUTH_REVOKED');
    if(successor)claimBoundedOwnerSuccessor(this.db,this.vault,b.connectionId,this.reference,draft,this.now());
    else {const claim=claimBoundedOwnerGoal(this.db,this.vault,{connectionId:b.connectionId,expected:r.ownerBoundary,reference:this.reference},draft,this.now());if(!claim||claim.goalDigest!==this.goalDigest)throw new HostError('AUTH_REVOKED');}
    const next=structuredClone(r);next.revision++;next.task=value;next.events.push({kind:'task_claimed',at:this.now(),digest:integrationDigest(value)});this.save(next,r);
  }
  assertTaskClaim(scope:PersonalIntegrationScope,command?:unknown):void{
    this.assertScope(scope);const r=this.current(),successor=this.assertSuccessorCurrent(),goal=this.goal(),claim=successor?.state.claim??goal;
    if(!r.task||!claim||!successor&&!same(goal?.reference,this.reference)||claim.operationId!==r.task.operationId||claim.inputDigest!==r.task.inputDigest)throw new HostError('AUTH_REVOKED');
    if(command!==undefined){
      if(!command||typeof command!=='object'||Array.isArray(command))throw new HostError('AUTH_REVOKED');
      const c=command as IntegrationDraft,draft:IntegrationDraft={operationId:c.operationId,connectionId:c.connectionId,workspaceId:c.workspaceId,operation:c.operation,objectId:c.objectId,expectedRevision:c.expectedRevision,payload:c.payload,deadline:c.deadline};
      if(draft.operation!=='task.create'||draft.operationId!==r.task.operationId||integrationDigest(draft)!==r.task.inputDigest)throw new HostError('TARGET_CHANGED');
    }
  }
  close(reason:string):void{
    if(this.closed)return;this.closed=true;this.window.close();
    if(!this.activation)return;
    this.vault.withObservedTime(time=>this.db.transaction(()=>{const old=this.read();if(!old||old.events.some(x=>x.kind==='closed'))return;if(this.window.spec.boundedTestAuthorization.successor)closeBoundedOwnerSuccessor(this.db,this.vault,this.window.spec.boundedTestAuthorization.bindings.connectionId,this.reference,reason,time);const next=structuredClone(old);next.revision++;next.events.push({kind:'closed',at:time,digest:integrationDigest(reason)});this.save(next,old);}).immediate(),this.now);
  }
  private assertSuccessorCurrent(){const p=this.window.spec.boundedTestAuthorization.successor;if(!p)return null;if(!this.verifySuccessorCandidate||this.verifySuccessorCandidate(p.candidate)!==undefined)throw new HostError('AUTH_REVOKED');this.window.assertCurrent();return this.vault.withObservedTime(time=>this.db.transaction(()=>assertBoundedOwnerSuccessorCurrent(this.db,this.vault,p.connectionId,this.reference,time)).immediate(),this.now);}
  status(){const record=this.read(),goal=this.window.spec.boundedTestAuthorization.successor?readBoundedOwnerSuccessor(this.db,this.vault,this.window.spec.boundedTestAuthorization.bindings.connectionId)?.state.claim:this.goal();let enabled=false;try{this.current();this.assertSuccessorCurrent();enabled=true;}catch{/* A status read never reactivates an expired or closed source. */}return{kind:'bounded_owner_test' as const,enabled,windowId:this.window.spec.windowId,hardStopAtMs:this.window.spec.hardStopAtMs,reference:structuredClone(this.reference),scopeGranted:!!record?.scopeGrant,taskClaimed:!!goal,claimedTaskOperationId:goal?.operationId??null,finalRequestReview:'native_human_90s_with_5s_admission' as const};}
}
