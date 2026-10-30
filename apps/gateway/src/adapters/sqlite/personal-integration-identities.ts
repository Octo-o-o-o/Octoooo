import type Database from 'better-sqlite3';
import { HostError, identifier } from '@anyvia/contracts/host';
import { integrationDigest } from '@anyvia/contracts/integration-digest';
import type { AuthenticatedSession } from '../host-transport/identity.js';
import type { PersonalWriteBoundary } from '@anyvia/contracts/types';
import type { ExecutionDatabase, TxScope,TransactionPlan } from '../../modules/execution/ports/database.js';
import type { IntegrationActor,IntegrationDraft } from '../../modules/personal/ports/integration.js';
import type { IntegrationActorAuthority } from '../../modules/personal/application/integration-commands.js';
import type { PersonalVault } from './personal-vault.js';
import type { PersonalDispatch } from './personal-dispatch.js';
import {captureOriginalIdentityFence,assertOriginalIdentityFence} from './personal-integration-identity-fence.js';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import type {BoundedOwnerTestAuthority} from '../../modules/personal/ports/bounded-owner-test.js';
import type {IntegrationPairingApproval,IntegrationPairingInvite} from '@anyvia/contracts/integration';
import type {IntegrationPairingSetup} from './personal-integration-pairing-types.js';
import {pendingIntegrationProfileApproval,pendingIntegrationProfileAuditId} from '../../modules/execution/domain/integration-pending-profile-approval.js';
type ExecutionIdentityAuthority={authorityId:string;authorityEpoch:string};
export type BoundedOwnerTestActivationStage='checking_original_continuation'|'checking_original_owner_link'|'checking_execution_before_source'|'recovering_before_source'|'checking_execution_after_recovery'|'activating_test_source'|'checking_activated_source_actor';
interface OwnerExecutionLink { tenantId:string;actorId:string;deviceId:string;ownerId:string;ownerAuthenticationFingerprint:string;authorityId:string;authorityEpoch:string;revision:number;state:'active'|'revoked';expected:PersonalWriteBoundary }
/** Identity linkage only. Original Personal Dispatch and Execution grants still authorize each effect. */
export class PersonalIntegrationIdentities implements IntegrationActorAuthority {
  private boundedTestAuthority:BoundedOwnerTestAuthority|null=null;
  private boundedTestAnchor:IntegrationPairingSetup|null=null;
  attachBoundedOwnerTestAuthority(value:BoundedOwnerTestAuthority):void{
    if(this.boundedTestAuthority||!value.usesDatabase(this.db)||value.assertActor.constructor.name==='AsyncFunction'||value.claimTask.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');this.boundedTestAuthority=value;
  }
  private testSource(actor:IntegrationActor){
    const value=this.boundedTestAuthority;if(!actor.boundedTestAuthorization||!value)throw new HostError('AUTH_REVOKED');
    const result:unknown=value.assertActor(structuredClone(actor));if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}return value;
  }
  private testOriginalLink(actor:IntegrationActor,ownerFingerprint:string){
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const id=this.id(actor.scope),old=this.vault.readServiceObject<OwnerExecutionLink>('integration',id),v=old?.value,status=this.vault.status(),expected=v?.expected;
      if(this.ownerAuthenticationFingerprint()!==ownerFingerprint||!old||!v||old.revision!==v.revision||v.state!=='active'||v.ownerId!==status.ownerId||v.ownerAuthenticationFingerprint!==ownerFingerprint||v.tenantId!==actor.scope.tenant||v.actorId!==actor.scope.actor||v.deviceId!==actor.scope.device||expected?.nodeId!==actor.ownerBoundary.nodeId||expected.authorityEpoch!==actor.ownerBoundary.authorityEpoch||expected.restrictionSequence!==actor.ownerBoundary.restrictionSequence||expected.vaultGeneration>actor.ownerBoundary.vaultGeneration)throw new HostError('AUTH_REVOKED');
      // This verifies the retained genuine link, without rewriting it as a
      // fresh human link after a normal Vault-generation change.
      assertOriginalIdentityFence(this.vault,id,old);return old;
    }).immediate());
  }
  private testPlan(actor:IntegrationActor,anchor=this.boundedTestAnchor,incomplete?:IntegrationPairingSetup):TransactionPlan<ExecutionIdentityAuthority>{
    if(!anchor||actor.scope.session||actor.scope.service||!actor.scope.device||!actor.boundedTestAuthorization)throw new HostError('AUTH_REVOKED');
    const s=structuredClone(anchor.scope),host=structuredClone(anchor.host),p=incomplete?.completion,pending=p?.phase==='approval_requested'?pendingIntegrationProfileApproval(p.approval):null;
    return{readOnly:true,reads:[{name:'tenant',table:'tenants',where:{id:s.tenantId}},{name:'member',table:'memberships',where:{id:s.actorId}},{name:'device',table:'devices',where:{id:s.deviceId}},{name:'node',table:'nodes',where:{id:s.hostId}},...(incomplete?[{name:'checkout',table:'checkouts' as const,where:{id:incomplete.selection.checkoutId}},{name:'profile',table:'profiles' as const,where:{id:incomplete.profileId}},{name:'instance',table:'instances' as const,where:{id:s.instanceId}},{name:'profileAudits',table:'audit' as const,where:{operation:'integration.profile_approved'}}]:[]),...(pending?[{name:'pendingApproval',table:'audit' as const,where:{id:pendingIntegrationProfileAuditId(s.actorId,s.hostId,pending)}}]:[])],apply:rows=>{
      const tenant=rows.get('tenant')?.[0],member=rows.get('member')?.[0],device=rows.get('device')?.[0],node=rows.get('node')?.[0];
      if(!tenant||!member||!device||!node||tenant.status!=='active'||tenant.quarantined!==false||tenant.authority_id!==host.authorityId||tenant.authority_epoch!==host.authorityEpoch||member.status!=='active'||member.role!=='owner'||device.user_id!==s.actorId||device.revoked_at!==null||device.credential_generation!==s.deviceGeneration||node.owner_id!==s.actorId||node.revoked_at!==null||node.draining!==false||node.generation!==host.nodeGeneration||node.resource_fence!==host.resourceFence||node.enrollment_public_key!==host.hostPublicKey||node.enrollment_key!==host.hostFingerprint||node.trust_profile!==host.trustProfile)throw new HostError('AUTH_REVOKED');
      if(incomplete){
        const checkout=rows.get('checkout')?.[0],profile=rows.get('profile')?.[0],instance=rows.get('instance')?.[0],registered=(instance?.integration_profiles as Record<string,{binding:unknown;manifestDigest:string}>|undefined)?.[s.connectionId],approval=anchor.completion!.approval,audits=rows.get('profileAudits')!.filter(v=>(v.result as {checkoutId?:string}|undefined)?.checkoutId===anchor.selection.checkoutId),approvalId='ip:'+integrationDigest([s.actorId,s.hostId,approval]).slice(7);
        if(!approval||incomplete.state!=='completing'||!p||!(p.phase==='probe_requested'&&!p.approval&&!p.manifest||pending&&p.manifest&&pending.digest===integrationDigest({selection:incomplete.selection,manifest:p.manifest}))||checkout?.integration_setup_id!==incomplete.id||checkout.integration_setup_digest!==integrationDigest({setupId:incomplete.id,profileId:incomplete.profileId,selection:incomplete.selection,manifest:incomplete.input.manifest})||checkout.provisioned!==true||profile?.integration_setup_id!==incomplete.id||integrationDigest(profile.providers)!==integrationDigest(['octodesk'])||!registered||integrationDigest(registered.binding)!==integrationDigest(anchor.selection.binding)||registered.manifestDigest!==integrationDigest(anchor.completion!.manifest??anchor.input.manifest)||instance?.manifest_approved!==true||instance.capability_verified!==true||audits.length!==1||audits[0]!.id!==approvalId||integrationDigest(audits[0]!.input)!==integrationDigest(approval)||pending&&(rows.get('pendingApproval')!.length||instance.revision!==pending.expectedInstanceRevision||checkout.revision!==pending.expectedCheckoutRevision))throw new HostError('FENCE_STALE');
      }
      return{result:{authorityId:String(tenant.authority_id),authorityEpoch:String(tenant.authority_epoch)},writes:[]};
    }};
  }
  /** Private driver only. Historical real UV remains historical; this actor
   * carries a different explicit source and has no login/session cookie. */
  async boundedTestActor(anchor:IntegrationPairingSetup,approval:IntegrationPairingApproval,predecessorInvite:IntegrationPairingInvite,continuation?:{setup:IntegrationPairingSetup;assertOriginalCurrent():void},observeStage?:(value:BoundedOwnerTestActivationStage)=>void):Promise<IntegrationActor>{
    const authority=this.boundedTestAuthority;if(!authority||anchor.state!=='active'||!anchor.completion||integrationDigest((continuation?.setup??anchor).completion?.file.approval??null)!==integrationDigest(approval)||continuation&&(typeof continuation.assertOriginalCurrent!=='function'||continuation.assertOriginalCurrent.constructor.name==='AsyncFunction'))throw new HostError('AUTH_REVOKED');
    observeStage?.('checking_original_continuation');continuation?.assertOriginalCurrent();
    const status=this.vault.status(),s=anchor.scope,ownerBoundary={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
    const actor:IntegrationActor={scope:{tenant:s.tenantId,actor:s.actorId,device:s.deviceId,service:false,requestId:predecessorInvite.inviteId,observedAt:this.now()},strongAuthAt:s.activatedStrongAuthAt,ownerBoundary,boundedTestAuthorization:structuredClone(authority.reference)};
    observeStage?.('checking_original_owner_link');const ownerFingerprint=this.ownerAuthenticationFingerprint(),original=this.testOriginalLink(actor,ownerFingerprint),digest=integrationDigest(original);
    const check=()=>this.execution.transact({...actor.scope,observedAt:this.time()},this.testPlan(actor,anchor,continuation?.setup));
    observeStage?.('checking_execution_before_source');const before=await check();observeStage?.('recovering_before_source');await this.freshRecovery?.();observeStage?.('checking_execution_after_recovery');const after=await check();
    if(integrationDigest(before)!==integrationDigest(after)||before.authorityId!==original.value.authorityId||before.authorityEpoch!==original.value.authorityEpoch)throw new HostError('AUTH_REVOKED');
    observeStage?.('activating_test_source');authority.activate({actor,anchorScope:s,approval,predecessorInvite,originalLinkDigest:digest,ownerAuthenticationFingerprint:ownerFingerprint,assertOriginalCurrent:()=>{if(integrationDigest(this.testOriginalLink(actor,ownerFingerprint))!==digest)throw new HostError('AUTH_REVOKED');continuation?.assertOriginalCurrent();}});
    this.boundedTestAnchor=structuredClone(anchor);observeStage?.('checking_activated_source_actor');await this.assert(actor,true);return actor;
  }
  claimBoundedTestTask(actor:IntegrationActor,draft:IntegrationDraft):void{
    const authority=this.testSource(actor),result:unknown=authority.claimTask(structuredClone(actor),structuredClone(draft));if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  }
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly execution:ExecutionDatabase,private readonly ownerAuthenticationFingerprint:()=>string,private readonly now:()=>number=Date.now,private readonly dispatch?:PersonalDispatch,private readonly freshRecovery?:()=>Promise<void>){if(!vault.usesDatabase(db)||dispatch&&!dispatch.usesDatabase(db))throw new HostError('TENANT_MISMATCH');}
  private id(scope:Pick<TxScope,'tenant'|'actor'|'device'>){return 'integration-owner-link:'+integrationDigest([scope.tenant,scope.actor,scope.device]).slice(7);}
  private time(){return this.vault.withObservedTime(time=>time,this.now);}
  private interactivePlan(scope:TxScope,strongAuthAt:number,mutation:boolean):TransactionPlan<ExecutionIdentityAuthority>{
    if(scope.service||!scope.device||!scope.session||!Number.isSafeInteger(strongAuthAt))throw new HostError('AUTH_REVOKED');
    scope=structuredClone(scope);
    return{readOnly:true,reads:[{name:'session',table:'auth_sessions',where:{id:scope.session!.id}},{name:'member',table:'memberships',where:{id:scope.actor}},{name:'device',table:'devices',where:{id:scope.device!}},{name:'tenant',table:'tenants',where:{id:scope.tenant}}],apply:(rows,time)=>{
      const session=rows.get('session')![0],member=rows.get('member')![0],device=rows.get('device')![0],tenant=rows.get('tenant')![0];
      if(!session||!member||!device||!tenant||member.status!=='active'||mutation&&member.role==='viewer'||tenant.status!=='active'||tenant.quarantined!==false||session.state!=='active'||session.user_id!==scope.actor||session.device_id!==scope.device||session.refresh_generation!==scope.session!.generation||device.user_id!==scope.actor||device.revoked_at!==null||session.device_generation!==device.credential_generation||Number(session.expires_at)<=time||Number(session.strong_auth_at)!==strongAuthAt||strongAuthAt>time||mutation&&strongAuthAt+300000<=time)throw new HostError('AUTH_REVOKED');
      return{result:{authorityId:String(tenant.authority_id),authorityEpoch:String(tenant.authority_epoch)},writes:[]};
    }};
  }
  private delegatedPlan(s:PersonalIntegrationScope):TransactionPlan<ExecutionIdentityAuthority>{
    s=structuredClone(s);
    return{readOnly:true,reads:[{name:'tenant',table:'tenants',where:{id:s.tenantId}},{name:'member',table:'memberships',where:{id:s.actorId}},{name:'device',table:'devices',where:{id:s.deviceId}}],apply:rows=>{const tenant=rows.get('tenant')![0],member=rows.get('member')![0],device=rows.get('device')![0];if(!tenant||!member||!device||tenant.status!=='active'||tenant.quarantined!==false||member.status!=='active'||member.role==='viewer'||device.user_id!==s.actorId||device.revoked_at!==null||device.credential_generation!==s.deviceGeneration)throw new HostError('AUTH_REVOKED');return{result:{authorityId:String(tenant.authority_id),authorityEpoch:String(tenant.authority_epoch)},writes:[]};}};
  }
  private executionNow(scope:TxScope,plan:TransactionPlan<ExecutionIdentityAuthority>):ExecutionIdentityAuthority{
    const read=this.execution.readCurrent;if(typeof read!=='function'||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    const value:unknown=read.call(this.execution,{...structuredClone(scope),observedAt:this.time()},plan);
    if(!value||typeof value!=='object'||typeof(value as {then?:unknown}).then==='function'||typeof(value as ExecutionIdentityAuthority).authorityId!=='string'||typeof(value as ExecutionIdentityAuthority).authorityEpoch!=='string')throw new HostError('AUTH_REVOKED');
    return value as ExecutionIdentityAuthority;
  }
  private async verified(scope:TxScope,strongAuthAt:number,mutation:boolean){
    scope=structuredClone(scope);
    if(scope.service||!scope.device||!scope.session||!Number.isSafeInteger(strongAuthAt))throw new HostError('AUTH_REVOKED');
    const check=()=>this.execution.transact({...scope,observedAt:this.time()},this.interactivePlan(scope,strongAuthAt,mutation));
    const authority=await check();await this.freshRecovery?.();const current=await check();
    if(integrationDigest(authority)!==integrationDigest(current))throw new HostError('AUTH_REVOKED');return current;
  }
  describe(scope:Pick<TxScope,'tenant'|'actor'|'device'>):{state:'unlinked'|'active'|'revoked'|'stale';revision:number}{
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const id=this.id(scope),old=this.vault.readServiceObject<OwnerExecutionLink>('integration',id);if(!old)return{state:'unlinked' as const,revision:0};
      let anchored=true;try{assertOriginalIdentityFence(this.vault,id,old);}catch(error){if(!(error instanceof HostError)||!['AUTH_REVOKED','RESTORE_QUARANTINED'].includes(error.code))throw error;anchored=false;}
      const value=old.value,status=this.vault.status();return{state:value.state==='revoked'?'revoked' as const:anchored&&value.ownerId===status.ownerId&&value.ownerAuthenticationFingerprint===this.ownerAuthenticationFingerprint()&&value.expected.nodeId===status.nodeId&&value.expected.authorityEpoch===status.authorityEpoch&&value.expected.vaultGeneration===status.vaultGeneration&&value.expected.restrictionSequence===status.restrictionSequence?'active' as const:'stale' as const,revision:old.revision};
    }).immediate());
  }
  /** Called only after both Owner authentication and original passkey/OIDC authentication. */
  async link(session:AuthenticatedSession,expected:PersonalWriteBoundary,confirmed:{tenantId:string;actorId:string;deviceId:string;expectedRevision:number}){
    session=structuredClone(session);expected=structuredClone(expected);confirmed=structuredClone(confirmed);
    const ownerFingerprint=this.ownerAuthenticationFingerprint();
    if(!session.sessionGeneration)throw new HostError('AUTH_REVOKED');
    if(confirmed.tenantId!==session.tenant||confirmed.actorId!==session.actor||confirmed.deviceId!==session.device||!Number.isSafeInteger(confirmed.expectedRevision)||confirmed.expectedRevision<0)throw new HostError('TARGET_CHANGED');
    const scope:TxScope={tenant:session.tenant,actor:session.actor,device:session.device,session:{id:session.sessionId,generation:session.sessionGeneration},requestId:session.sessionId,observedAt:this.now(),service:false};
    const authority=await this.verified(scope,session.strongAuthAt,true);
    const result=this.vault.withObservedTime(()=>this.db.transaction(()=>{
      if(this.ownerAuthenticationFingerprint()!==ownerFingerprint)throw new HostError('AUTH_REVOKED');
      if(integrationDigest(this.executionNow(scope,this.interactivePlan(scope,session.strongAuthAt,true)))!==integrationDigest(authority))throw new HostError('AUTH_REVOKED');
      this.vault.assertOwnerWriteBoundary(expected);const id=this.id(scope),old=this.vault.readServiceObject<OwnerExecutionLink>('integration',id);
      if((old?.revision??0)!==confirmed.expectedRevision)throw new HostError('FENCE_STALE');
      const value:OwnerExecutionLink={tenantId:scope.tenant,actorId:scope.actor,deviceId:scope.device!,ownerId:this.vault.status().ownerId!,ownerAuthenticationFingerprint:ownerFingerprint,authorityId:authority.authorityId,authorityEpoch:authority.authorityEpoch,revision:(old?.revision??0)+1,state:'active',expected:structuredClone(expected)};
      this.vault.writeServiceObject('integration',id,value.revision,value);
      captureOriginalIdentityFence(this.vault,id,{revision:value.revision,value},expected);
      return{tenantId:value.tenantId,actorId:value.actorId,deviceId:value.deviceId,revision:value.revision,state:value.state};
    }).immediate());
    // The mutation is already durable if the independent append/ACK is
    // unknown. Keep its original revision; do not relink under a fresh ID.
    await this.freshRecovery?.();return result;
  }
  async actor(session:AuthenticatedSession,expected:PersonalWriteBoundary,requestId:string):Promise<IntegrationActor>{
    session=structuredClone(session);expected=structuredClone(expected);
    if(!session.sessionGeneration)throw new HostError('AUTH_REVOKED');
    identifier(requestId);const actor:IntegrationActor={scope:{tenant:session.tenant,actor:session.actor,device:session.device,session:{id:session.sessionId,generation:session.sessionGeneration},requestId,observedAt:this.now(),service:false},strongAuthAt:session.strongAuthAt,ownerBoundary:expected};
    await this.assert(actor,false);return actor;
  }
  async assert(actor:IntegrationActor,mutation:boolean):Promise<void>{
    actor=structuredClone(actor);
    const ownerFingerprint=this.ownerAuthenticationFingerprint();
    let authority:ExecutionIdentityAuthority;
    if(actor.boundedTestAuthorization&&!actor.originalScopeGrantId){this.testSource(actor);const check=()=>this.execution.transact({...actor.scope,observedAt:this.time()},this.testPlan(actor));authority=await check();await this.freshRecovery?.();const latest=await check();this.testSource(actor);if(integrationDigest(authority)!==integrationDigest(latest))throw new HostError('AUTH_REVOKED');}
    else authority=actor.originalScopeGrantId?await this.verifiedScope(actor):await this.verified(actor.scope,actor.strongAuthAt,mutation);
    const link=this.originalLink(actor,ownerFingerprint);
    if(link.value.authorityId!==authority.authorityId||link.value.authorityEpoch!==authority.authorityEpoch)throw new HostError('AUTH_REVOKED');
  }
  assertCurrent(actor:IntegrationActor,mutation=false):void {
    actor=structuredClone(actor);const fence=actor.originalScopeGrantId?this.delegatedCommitFence(actor):this.ownerCommitFence(actor);
    const s=actor.originalScopeGrantId?this.dispatch?.inspectGrant(actor.originalScopeGrantId).integrationScope:undefined;
    if(actor.originalScopeGrantId&&!s)throw new HostError('AUTH_REVOKED');
    const current=this.executionNow(actor.scope,actor.boundedTestAuthorization?this.testPlan(actor):s?this.delegatedPlan(s):this.interactivePlan(actor.scope,actor.strongAuthAt,mutation));
    if(current.authorityId!==fence.authorityId||current.authorityEpoch!==fence.authorityEpoch)throw new HostError('AUTH_REVOKED');fence.assertCurrent();
  }
  private originalLink(actor:IntegrationActor,ownerFingerprint:string){
    if(actor.boundedTestAuthorization){this.testSource(actor);return this.testOriginalLink(actor,ownerFingerprint);}
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      if(this.ownerAuthenticationFingerprint()!==ownerFingerprint)throw new HostError('AUTH_REVOKED');
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const link=this.vault.readServiceObject<OwnerExecutionLink>('integration',this.id(actor.scope));
      if(!link||link.revision!==link.value.revision||link.value.state!=='active'||link.value.ownerId!==this.vault.status().ownerId||link.value.ownerAuthenticationFingerprint!==this.ownerAuthenticationFingerprint()||link.value.tenantId!==actor.scope.tenant||link.value.actorId!==actor.scope.actor||link.value.deviceId!==actor.scope.device||integrationDigest(link.value.expected)!==integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
      assertOriginalIdentityFence(this.vault,this.id(actor.scope),link);
      return link;
    }).immediate());
  }
  /** A synchronous committing fence for interactive setup only. It captures
   * the original link, not a second grant; the caller must also compare these
   * exact authority fields with its transaction-consistent Execution Tenant. */
  ownerCommitFence(actorInput:IntegrationActor){
    const actor=structuredClone(actorInput),ownerFingerprint=this.ownerAuthenticationFingerprint();
    if(actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session&&!actor.boundedTestAuthorization)throw new HostError('AUTH_REVOKED');
    const original=this.originalLink(actor,ownerFingerprint),digest=integrationDigest(original);
    const anchor=this.boundedTestAnchor;
    if(actor.boundedTestAuthorization&&!anchor)throw new HostError('AUTH_REVOKED');
    const testAuthorization=actor.boundedTestAuthorization?{kind:'bounded_owner_test' as const,executionIdentity:{deviceGeneration:anchor!.scope.deviceGeneration,host:{id:anchor!.host.hostId,generation:anchor!.host.nodeGeneration,resourceFence:anchor!.host.resourceFence,publicKey:anchor!.host.hostPublicKey,fingerprint:anchor!.host.hostFingerprint,trustProfile:anchor!.host.trustProfile}},assertCurrent:()=>{this.testSource(actor);}}:undefined;
    return{authorityId:original.value.authorityId,authorityEpoch:original.value.authorityEpoch,linkDigest:digest,...(testAuthorization?{testAuthorization}:{}),assertCurrent:()=>{
      if(integrationDigest(this.originalLink(actor,ownerFingerprint))!==digest)throw new HostError('AUTH_REVOKED');
    }};
  }
  /** Synchronous ORIGINAL link/Owner/scope fence for independent work. It
   * requires the existing long-lived Personal grant, never an observing login
   * or a new permit. Execution membership/device and Recovery are still
   * rechecked asynchronously before the final synchronous write boundary. */
  delegatedCommitFence(actorInput:IntegrationActor){
    const actor=structuredClone(actorInput),ownerFingerprint=this.ownerAuthenticationFingerprint();
    if(!actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||actor.scope.session)throw new HostError('AUTH_REVOKED');
    const current=()=>this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time)throw new HostError('AUTH_REVOKED');
      const link=this.originalLink(actor,ownerFingerprint),grant=this.dispatch?.inspectGrant(actor.originalScopeGrantId!),scope=grant?.integrationScope;
      if(scope){this.dispatch!.assertBoundedOwnerTestScope(scope);if(integrationDigest(scope.boundedTestAuthorization??null)!==integrationDigest(actor.boundedTestAuthorization??null))throw new HostError('AUTH_REVOKED');}
      if(!grant||!scope||!grant.active||grant.expiresAt<=time||scope.independentWorkExpiresAt!==grant.expiresAt||scope.activatedStrongAuthAt!==actor.strongAuthAt||scope.tenantId!==actor.scope.tenant||scope.actorId!==actor.scope.actor||scope.deviceId!==actor.scope.device||scope.authorityEpoch!==link.value.authorityEpoch||integrationDigest(scope.expected)!==integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
      return{link,grantId:grant.id,grantRevision:grant.revision,scope};
    }).immediate(),this.now);
    const original=current(),digest=integrationDigest(original);
    return{authorityId:original.link.value.authorityId,authorityEpoch:original.link.value.authorityEpoch,linkDigest:integrationDigest(original.link),executionIdentity:Object.freeze({tenantId:original.scope.tenantId,actorId:original.scope.actorId,deviceId:original.scope.deviceId,deviceGeneration:original.scope.deviceGeneration,authorityId:original.link.value.authorityId,authorityEpoch:original.link.value.authorityEpoch}),assertCurrent:()=>{if(integrationDigest(current())!==digest)throw new HostError('AUTH_REVOKED');}};
  }
  /** A long-lived original Personal grant outlives the observing login. It does
   * not prolong that login or mint an independently grantable execution permit. */
  async delegatedActor(grantId:string,requestId:string):Promise<IntegrationActor>{
    identifier(requestId);const grant=this.dispatch?.inspectGrant(grantId),s=grant?.integrationScope;if(!s)throw new HostError('AUTH_REVOKED');
    const actor:IntegrationActor={scope:{tenant:s.tenantId,actor:s.actorId,device:s.deviceId,requestId,observedAt:this.now(),service:false},strongAuthAt:s.activatedStrongAuthAt,ownerBoundary:structuredClone(s.expected),originalScopeGrantId:grantId,...(s.boundedTestAuthorization?{boundedTestAuthorization:structuredClone(s.boundedTestAuthorization)}:{})};await this.assert(actor,false);return actor;
  }
  private async verifiedScope(actor:IntegrationActor){
    if(actor.scope.service||actor.scope.session||!actor.scope.device)throw new HostError('AUTH_REVOKED');
    const original=()=>this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const grant=this.dispatch?.inspectGrant(actor.originalScopeGrantId!),s=grant?.integrationScope;
      if(s){this.dispatch!.assertBoundedOwnerTestScope(s);if(integrationDigest(s.boundedTestAuthorization??null)!==integrationDigest(actor.boundedTestAuthorization??null))throw new HostError('AUTH_REVOKED');}
      if(!grant||!s||!grant.active||grant.expiresAt<=time||s.independentWorkExpiresAt!==grant.expiresAt||s.activatedStrongAuthAt!==actor.strongAuthAt||s.tenantId!==actor.scope.tenant||s.actorId!==actor.scope.actor||s.deviceId!==actor.scope.device||integrationDigest(s.expected)!==integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
      return{grant,s};
    }).immediate(),this.now);
    const {grant,s}=original(),check=()=>this.execution.transact({...actor.scope,observedAt:this.time()},this.delegatedPlan(s));
    const authority=await check();await this.freshRecovery?.();const current=await check(),latest=original();
    if(integrationDigest(authority)!==integrationDigest(current)||latest.grant.revision!==grant.revision||integrationDigest(latest.s)!==integrationDigest(s))throw new HostError('AUTH_REVOKED');return current;
  }
  async revoke(actor:IntegrationActor,expectedRevision:number){this.vault.withObservedTime(()=>this.db.transaction(()=>{
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const id=this.id(actor.scope),old=this.vault.readServiceObject<OwnerExecutionLink>('integration',id);
    if(!old||old.revision!==expectedRevision)throw new HostError('FENCE_STALE');
    const value:OwnerExecutionLink={...old.value,revision:old.revision+1,state:'revoked'};this.vault.writeServiceObject('integration',id,value.revision,value);
    captureOriginalIdentityFence(this.vault,id,{revision:value.revision,value},actor.ownerBoundary);
  }).immediate());await this.freshRecovery?.();}
}
