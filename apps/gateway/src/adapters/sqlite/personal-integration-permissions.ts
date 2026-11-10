import { createPublicKey, type KeyObject } from 'node:crypto';
import type Database from 'better-sqlite3';
import { HostError } from '@anyvia/contracts/host';
import { decodeIntegrationCapabilities,integrationAllowsNamespaceTarget, type IntegrationPairingInvite, type IntegrationWorkspace } from '@anyvia/contracts/integration';
import { integrationDigest, integrationKeyFingerprint,integrationNamespaceSetDigest, verifyIntegrationPairingInvite, verifyIntegrationPairingApproval } from '@anyvia/contracts/integration-digest';
import type { IntegrationActor,IntegrationConnectionReference,IntegrationDraft } from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import type { PersonalIntegrationScope } from '../../modules/shared/personal-integration-scope.js';
import { type PersonalDispatch, dispatchEffectDigest, type DispatchGrantInput,type DispatchGrant } from './personal-dispatch.js';
import type { PersonalVault } from './personal-vault.js';
import type { IntegrationOriginalPermission } from './personal-integration.js';
import {assertOriginalIntegrationStrongAuthentication,type OriginalIntegrationStrongAuthentication} from '../../modules/personal/ports/integration-strong-auth.js';
export interface IntegrationMemoryGrantCompiler {grant(actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft):Pick<DispatchGrantInput,'recordIds'|'purpose'|'dataBinding'|'caseBinding'>}
/** All authority and shared quotas remain original Personal Dispatch objects. */
export class PersonalIntegrationPermissions implements IntegrationOriginalPermission {
  constructor(private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly actors:IntegrationActorAuthority,private readonly gatewayIssuers:ReadonlyMap<string,KeyObject>,private readonly memory:IntegrationMemoryGrantCompiler,private readonly now:()=>number=Date.now,private strong?:OriginalIntegrationStrongAuthentication){}
  attachStrongAuthentication(authority:OriginalIntegrationStrongAuthentication,db:Database.Database):void{
    if(this.strong||!this.vault.usesDatabase(db)||!this.dispatch.usesDatabase(db)||!authority.usesDatabase(db))throw new HostError('TENANT_MISMATCH');this.strong=authority;
  }
  async createScope(actor:IntegrationActor,scope:PersonalIntegrationScope,limits:{maxCalls:number;maxCostMicros:number}){
    actor=structuredClone(actor);scope=structuredClone(scope);limits=structuredClone(limits);
    return this.createScopeAtomic(actor,()=>({scope,limits}),()=>{});
  }
  /** Only a technical pairing saga can use this internal callback form.
   * Both the grant and proposal remain in ORIGINAL Personal, not Execution. */
  async createScopeAtomic(actor:IntegrationActor,prepare:()=>{scope:PersonalIntegrationScope;limits:{maxCalls:number;maxCostMicros:number}},committed:(grant:DispatchGrant)=>void){
    actor=structuredClone(actor);
    if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
    if(typeof prepare!=='function'||prepare.constructor.name==='AsyncFunction'||typeof committed!=='function'||committed.constructor.name==='AsyncFunction')throw new HostError('INVALID_REQUEST');
    await this.actors.assert(actor,true);
    return this.vault.withObservedTime(time=>{
    const current=()=>{const wall=this.now();if(!Number.isSafeInteger(wall)||wall<time||actor.strongAuthAt>wall||!actor.boundedTestAuthorization&&actor.strongAuthAt+300000<=wall)throw new HostError('AUTH_REVOKED');assertIntegrationActorCurrent(this.actors,actor,true);};
    return this.dispatch.createOwnerGrantAtomic(()=>{
    current();const input=prepare();if(input instanceof Promise){void input.catch(()=>{});throw new HostError('INVALID_REQUEST');}const{scope,limits}=structuredClone(input);
    if(integrationDigest(scope.boundedTestAuthorization??null)!==integrationDigest(actor.boundedTestAuthorization??null)||scope.tenantId!==actor.scope.tenant||scope.actorId!==actor.scope.actor||scope.deviceId!==actor.scope.device||scope.activatedStrongAuthAt!==actor.strongAuthAt||integrationDigest(scope.expected)!==integrationDigest(actor.ownerBoundary)||integrationKeyFingerprint(createPublicKey(scope.hostPublicKey))!==scope.hostFingerprint||integrationKeyFingerprint(createPublicKey(scope.instancePublicKey))!==scope.instanceFingerprint)throw new HostError('TARGET_CHANGED');
    if(scope.namespaceTarget&&(scope.workspaces.length||scope.namespaceTarget.kind!=='native_memory_namespace_set'||scope.namespaceTarget.namespaceSetDigest!==integrationNamespaceSetDigest(scope.namespaces.filter(n=>n.ownerSystem==='octodesk'))||scope.operations.some(op=>!integrationAllowsNamespaceTarget(op))))throw new HostError('TARGET_CHANGED');
    return{integrationScope:structuredClone(scope),hostId:scope.hostId,connectionId:scope.connectionId,sessionId:scope.connectionId,nativeRequestId:null,spaceId:scope.personalSpaceId,purpose:'integration-scope',recordIds:[],parameterDigest:dispatchEffectDigest(scope),expiresAt:scope.independentWorkExpiresAt,maxCalls:limits.maxCalls,maxCostMicros:limits.maxCostMicros,costUnit:'microusd'};
    },actor.ownerBoundary,grant=>{const result:unknown=committed(grant);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('INVALID_REQUEST');}current();});
    },this.now);
  }
  private scope(actor:IntegrationActor,c:IntegrationConnectionReference){
    return this.vault.withObservedTime(time=>{
    if(actor.originalScopeGrantId&&actor.originalScopeGrantId!==c.originalScopeRef)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const grant=this.dispatch.inspectGrant(c.originalScopeRef),s=grant.integrationScope;
    if(s)this.dispatch.assertBoundedOwnerTestScope(s);
    if(s&&integrationDigest(s.boundedTestAuthorization??null)!==integrationDigest(actor.boundedTestAuthorization??null))throw new HostError('AUTH_REVOKED');
    if(!s||!grant.active||grant.expiresAt<=time||s.tenantId!==actor.scope.tenant||s.actorId!==actor.scope.actor||s.deviceId!==actor.scope.device||s.hostId!==c.hostId||s.instanceId!==c.instanceId||s.connectionId!==c.connectionId||s.connectionEpoch!==c.connectionEpoch||s.authorityEpoch!==c.authorityEpoch||s.personalSpaceId!==c.personalSpaceId||s.executionSpaceId!==c.execution.spaceId||integrationDigest(s.expected)!==integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
    if(integrationDigest(s.namespaceTarget??null)!==integrationDigest(c.namespaceTarget??null)||s.namespaceTarget&&s.namespaceTarget.targetId!==c.execution.checkoutId)throw new HostError('TARGET_CHANGED');
    return{grant,s,time};
    },this.now);
  }
  claimBoundedTestTask(actor:IntegrationActor,draft:IntegrationDraft):void{
    if(!actor.boundedTestAuthorization)return;
    const claim=this.actors.claimBoundedTestTask;
    if(typeof claim!=='function'||claim.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    const result:unknown=claim.call(this.actors,actor,draft);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  }
  assertPairing(actor:IntegrationActor,c:IntegrationConnectionReference,input:IntegrationPairingInvite){
    assertIntegrationActorCurrent(this.actors,actor,true);
    if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
    const {grant,s,time}=this.scope(actor,c);
    const approval=verifyIntegrationPairingApproval(c.approval,input,createPublicKey(s.instancePublicKey),grant.expiresAt,time);
    if(approval.approvedAt<s.activatedStrongAuthAt)throw new HostError('AUTH_REVOKED');
    // A previously signed Native decision can arrive after invite expiry.
    // Current Original permission is still required; no invitation is renewed.
    const invite=verifyIntegrationPairingInvite(input,this.gatewayIssuers,createPublicKey(s.hostPublicKey),approval.approvedAt);
    decodeIntegrationCapabilities(c.manifest);
    if(integrationDigest(invite.namespaceTarget??null)!==integrationDigest(s.namespaceTarget??null))throw new HostError('TARGET_CHANGED');
    for(const field of ['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','authorityEpoch']as const)if(invite[field]!==c[field]||invite[field]!==s[field])throw new HostError('TARGET_CHANGED');
    if(invite.grantRef!==grant.id||invite.octodeskInstanceId!==s.instanceId||invite.instanceFingerprint!==s.instanceFingerprint||c.manifest.instanceId!==s.instanceId||c.manifest.instanceFingerprint!==s.instanceFingerprint||approval.schemaDigest!==c.manifest.schemaDigest||approval.fixturesDigest!==c.manifest.fixturesDigest||approval.grantRef!==grant.id)throw new HostError('TARGET_CHANGED');
    for(const field of ['operations','workspaces','namespaces','receivers','purposes']as const){const allowed=new Set(s[field].map(v=>integrationDigest(v)));if(invite[field].some(v=>!allowed.has(integrationDigest(v))))throw new HostError('AUTH_REVOKED');}
  }
  assert(actor:IntegrationActor,c:IntegrationConnectionReference,draft:IntegrationDraft){
    this.inspectTarget(actor,c,draft);
    assertOriginalIntegrationStrongAuthentication(this.strong,'assert',actor,c,draft);
  }
  /** Presentation/preflight only, no data grant, permit or effect. Actual
   * staging/final delivery always uses assert plus the Original UV gate. */
  inspectTarget(actor:IntegrationActor,c:IntegrationConnectionReference,draft:IntegrationDraft):void{
    assertIntegrationActorCurrent(this.actors,actor,true);
    const {s,time}=this.scope(actor,c),approval=c.approval;
    const targetAllowed=draft.workspaceId===null?!!s.namespaceTarget&&integrationAllowsNamespaceTarget(draft.operation)&&!s.workspaces.length&&!approval.workspaces.length&&s.namespaceTarget.namespaceSetDigest===integrationNamespaceSetDigest(approval.namespaces.filter(n=>n.ownerSystem==='octodesk')):!s.namespaceTarget&&s.workspaces.some(w=>w.id===draft.workspaceId)&&approval.workspaces.some(w=>w.id===draft.workspaceId);
    if(c.state!=='active'||approval.grantExpiresAt<=time||!s.operations.includes(draft.operation)||!approval.operations.includes(draft.operation)||!targetAllowed||draft.deadline>approval.grantExpiresAt)throw new HostError('AUTH_REVOKED');
    const inspect=(value:unknown):void=>{if(!value||typeof value!=='object')return;const r=value as Record<string,unknown>;
      if(typeof r.canonicalIdentity==='string'){const target=r as unknown as IntegrationWorkspace;if(!s.workspaces.some(w=>integrationDigest(w)===integrationDigest(target))||!approval.workspaces.some(w=>integrationDigest(w)===integrationDigest(target)))throw new HostError('WORKSPACE_CHANGED');}
      if(typeof r.namespaceId==='string'&&r.ownerSystem&&r.ownerKind&&r.scopeLabel){if(!s.namespaces.some(n=>integrationDigest(n)===integrationDigest(r))||!approval.namespaces.some(n=>integrationDigest(n)===integrationDigest(r)))throw new HostError('AUTH_REVOKED');}
      if(typeof r.recipient==='string'&&(!s.receivers.includes(r.recipient)||!approval.receivers.includes(r.recipient)))throw new HostError('AUTH_REVOKED');
      if(typeof r.purpose==='string'&&(!s.purposes.includes(r.purpose)||!approval.purposes.includes(r.purpose)))throw new HostError('AUTH_REVOKED');
      if(typeof r.scopeGrantRef==='string'&&r.scopeGrantRef!==c.originalScopeRef||typeof r.grantRef==='string'&&r.grantRef!==c.originalScopeRef)throw new HostError('AUTH_REVOKED');
      if(typeof r.scopeGrantRef==='string'&&typeof r.endsAt==='number'&&r.endsAt>approval.grantExpiresAt||typeof r.leaseId==='string'&&typeof r.expiresAt==='number'&&r.expiresAt>approval.grantExpiresAt)throw new HostError('AUTH_REVOKED');
      for(const child of Object.values(r))inspect(child);
    };inspect(draft.payload);
  }
  dataGrant(actor:IntegrationActor,c:IntegrationConnectionReference,draft:IntegrationDraft){
    assertIntegrationActorCurrent(this.actors,actor,true);
    assertOriginalIntegrationStrongAuthentication(this.strong,'assert',actor,c,draft);
    const {grant}=this.scope(actor,c),data=this.memory.grant(actor,c,draft);
    return{...data,integrationBinding:{scopeGrantId:grant.id,scopeGrantRevision:grant.revision,operation:draft.operation,workspaceId:draft.workspaceId,...(c.namespaceTarget?{namespaceTarget:structuredClone(c.namespaceTarget)}:{}),tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,instanceId:c.instanceId,connectionEpoch:c.connectionEpoch,authorityEpoch:c.authorityEpoch}};
  }
  consumeAuthentication(actor:IntegrationActor,c:IntegrationConnectionReference,draft:IntegrationDraft,dispatchId:string):void{
    assertOriginalIntegrationStrongAuthentication(this.strong,'consume',actor,c,draft,dispatchId);
  }
}
