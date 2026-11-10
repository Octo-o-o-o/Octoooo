import type Database from 'better-sqlite3';
import {createPublicKey,randomUUID,type KeyObject} from 'node:crypto';
import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {verifyHostIntegrationPairingDispositionFile} from '@anyvia/contracts/host-integration-pairing-disposition';
import {PersonalIntegrationPairingRecoveries,type PairingRecoveryRecord} from './personal-integration-pairing-recovery.js';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import {assertIntegrationActorCurrent} from '../../modules/personal/application/integration-commands.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {PersonalIntegrationPermissions} from './personal-integration-permissions.js';
import {assertPersonalIntegrationPairingIndex} from './personal-integration-pairing-schema.js';
import {buildIntegrationPairingSetup,integrationPairingInviteBody,type IntegrationPairingHostFacts,type IntegrationPairingInput,type IntegrationPairingSetup} from './personal-integration-pairing-types.js';
import {assertFirstTaskParent,assertFirstTaskInput} from './personal-integration-first-task.js';
import {approvedRenewalInput,approvedRenewalScope,assertApprovedRenewal,renewalContext,pairingConnectionReference} from './personal-integration-renewal.js';
import {assertBoundedOwnerSuccessorCurrent,readBoundedOwnerSuccessor} from './personal-bounded-owner-successor.js';
import type {BoundedOwnerSuccessorPermit} from '../../modules/shared/bounded-owner-successor.js';
import type {BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import {PersonalIntegrationRenewalRequests,type RenewalRequest} from './personal-integration-renewal-requests.js';
import {retainedApprovedIncomplete} from './personal-integration-approved-incomplete.js';
import {pendingIntegrationProfileApproval,type IntegrationPendingProfileApproval} from '../../modules/execution/domain/integration-pending-profile-approval.js';

export interface IntegrationPairingPlacement {
  host(actor:IntegrationActor,id:string):Promise<IntegrationPairingHostFacts>;
  reserve(actor:IntegrationActor,setup:IntegrationPairingSetup,assertOriginal:()=>void,predecessor?:{setupId:string;reservationDigest:string;renewal?:true;pendingProfileApproval?:IntegrationPendingProfileApproval}):Promise<void>;
  /** Current original typed resource, Host key/generation, device/authority
   * and profile from the actual Execution store, synchronous at grant commit. */
  assertReserved(actor:IntegrationActor,setup:IntegrationPairingSetup):void;
}
class ExistingSetup extends Error{constructor(readonly setup:IntegrationPairingSetup){super('existing Original pairing setup');}}
const object=(id:string)=>'integration-pairing-setup:'+integrationDigest(id).slice(7);

/** Technical setup saga in ORIGINAL Personal. Its only granting object is
 * the existing Dispatch scope; Native owner approval/probe are later gates.
 * No private Host key or model credential is stored, exported or requested. */
export class PersonalIntegrationPairingSetups {
  private readonly recoveries:PersonalIntegrationPairingRecoveries;
  private readonly renewalRequests:PersonalIntegrationRenewalRequests;
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly permissions:PersonalIntegrationPermissions,private readonly identities:IntegrationActorAuthority,private readonly placement:IntegrationPairingPlacement,private readonly issuer:{kid:string;key:KeyObject},private readonly now:()=>number=Date.now,private readonly renewalIntents?:PersonalIntegrationIntents){
    if(!vault.usesDatabase(db)||!dispatch.usesDatabase(db)||issuer.key.type!=='private'||issuer.key.asymmetricKeyType!=='ed25519')throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationPairingIndex(db);this.recoveries=new PersonalIntegrationPairingRecoveries(db,vault);this.renewalRequests=new PersonalIntegrationRenewalRequests(db,vault);
  }
  private read(id:string):IntegrationPairingSetup{
    identifier(id);const row=this.db.prepare('SELECT * FROM personal_integration_pairing_setups WHERE id=?').get(id)as {id:string;operation_key:string;input_digest:string;object_id:string;revision:number}|undefined,item=row?this.vault.readServiceObject<IntegrationPairingSetup>('integration',row.object_id):null,v=item?.value;
    if(!row||!item||!v||v.format!=='anyvia.original.integration-pairing-setup/1'||v.id!==id||row.object_id!==object(id)||row.revision!==item.revision||row.revision!==v.revision||row.operation_key!==v.operationKey||row.input_digest!==v.inputDigest||integrationDigest(v.input)!==v.inputDigest||!['intent','proposed','completing','active'].includes(v.state)||(v.state==='intent'?(v.grantId!==null||v.proposal!==null):(v.grantId===null||v.proposal===null)))throw new HostError('RESTORE_QUARANTINED');
    const p=v.completion;
    if(v.recoveryOf){identifier(v.recoveryOf.setupId);if(v.recoveryOf.setupId===v.id||!/^sha256:[0-9a-f]{64}$/.test(v.recoveryOf.dispositionDigest))throw new HostError('RESTORE_QUARANTINED');}
    if(v.renewalOf){identifier(v.renewalOf.setupId);identifier(v.renewalOf.grantId);if(v.renewalOf.setupId===v.id||v.recoveryOf?.setupId===v.renewalOf.setupId||![v.renewalOf.approvalDigest,v.renewalOf.contextDigest].every(x=>/^sha256:[0-9a-f]{64}$/.test(x)))throw new HostError('RESTORE_QUARANTINED');}
    if(v.successorOf&&(!v.renewalOf||v.recoveryOf||v.approvedIncompleteOf||!v.scope.boundedTestAuthorization||typeof v.successorOf.permitId!=='string'||!/^sha256:[a-f0-9]{64}$/.test(v.successorOf.intentDigest)))throw new HostError('RESTORE_QUARANTINED');
    if(v.approvedIncompleteOf){const r=v.approvedIncompleteOf;identifier(r.setupId);if(!v.renewalOf||v.recoveryOf||r.setupId===v.id||r.setupId===v.renewalOf.setupId||![r.setupDigest,r.approvalDigest,r.closedAuditDigest].every(x=>/^sha256:[0-9a-f]{64}$/.test(x)))throw new HostError('RESTORE_QUARANTINED');if(r.pendingProfileApproval)pendingIntegrationProfileApproval(r.pendingProfileApproval);}
    if(v.proposalIssuedAt!==undefined&&(!Number.isSafeInteger(v.proposalIssuedAt)||v.proposalIssuedAt<v.scope.activatedStrongAuthAt||!v.proposal||v.proposal.body.expiresAt!==Math.min(v.proposalIssuedAt+600000,v.input.grantExpiresAt)))throw new HostError('RESTORE_QUARANTINED');
    if(['completing','active'].includes(v.state)!==!!p||p&&(p.fileDigest!==integrationDigest(p.file)||!['imported','probe_requested','approval_requested','profile_approved','activation_requested','registering','active'].includes(p.phase)||(v.state==='active')!==(p.phase==='active')||p.phase!=='imported'&&!p.probe||!['imported','probe_requested'].includes(p.phase)&&(!p.approval||!p.manifest)))throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(row.object_id,item.revision,v);return v;
  }
  private save(v:IntegrationPairingSetup,insert=false){
    this.vault.writeServiceObject('integration',object(v.id),v.revision,v);
    if(insert)this.db.prepare('INSERT INTO personal_integration_pairing_setups VALUES(?,?,?,?,?)').run(v.id,v.operationKey,v.inputDigest,object(v.id),v.revision);
    else if(this.db.prepare('UPDATE personal_integration_pairing_setups SET revision=? WHERE id=? AND revision=?').run(v.revision,v.id,v.revision-1).changes!==1)throw new HostError('FENCE_STALE');
    this.vault.recordIntegrationMemoryMetadata(object(v.id),v.expected);
  }
  private originalActor(actor:IntegrationActor,v:IntegrationPairingSetup){
    if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected))throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
  }
  private actor(actor:IntegrationActor,v:IntegrationPairingSetup,mutation=true){
    this.originalActor(actor,v);assertIntegrationActorCurrent(this.identities,actor,mutation);
  }
  /** A signed negative and its historical parent grant nothing. A normal
   * lock/restart may advance the Vault generation after the SAME Owner has
   * linked the SAME Execution identity again. Other authority/restriction
   * changes do not use this recovery path. Completion stays on strict actor(). */
  private recoveryParentActor(actor:IntegrationActor,v:IntegrationPairingSetup){
    const old=v.expected,current=actor.ownerBoundary;
    if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||old.nodeId!==current.nodeId||old.authorityEpoch!==current.authorityEpoch||old.restrictionSequence!==current.restrictionSequence||!Number.isSafeInteger(old.vaultGeneration)||old.vaultGeneration<0||old.vaultGeneration>current.vaultGeneration)throw new HostError('AUTH_REVOKED');
    // Original-only half: preparationCurrent also runs INSIDE Execution's
    // commit fence, which already checks its own current identity/session.
    this.vault.assertOwnerWriteBoundary(current);
  }
  private recoveryActor(actor:IntegrationActor,v:IntegrationPairingSetup,mutation=true){
    this.recoveryParentActor(actor,v);assertIntegrationActorCurrent(this.identities,actor,mutation);
  }
  private recovery(v:IntegrationPairingSetup):PairingRecoveryRecord|null{
    const r=this.recoveries.read(v.id);
    if(r&&(r.parentInputDigest!==v.inputDigest||r.parentProposalDigest!==integrationDigest(v.proposal)||integrationDigest(r.expected)!==integrationDigest(v.expected)||v.state!=='proposed'||v.completion))throw new HostError('RESTORE_QUARANTINED');return r;
  }
  private unfenced(v:IntegrationPairingSetup):void{if(this.recovery(v))throw new HostError('AUTH_REVOKED');}
  private connectionSetups(connectionId:string):IntegrationPairingSetup[]{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');
    return(this.db.prepare('SELECT id FROM personal_integration_pairing_setups').all()as Array<{id:string}>).map(row=>this.read(row.id)).filter(v=>v.scope.connectionId===connectionId);
  }
  /** Private driver discovery only: stored facts confer no authority. The
   * separate source validates the genuine link and both live databases. */
  boundedTestOriginalConnection(connectionId:string,approvalDigest:string,predecessorInviteId:string,successor?:BoundedOwnerSuccessorPermit){
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const all=this.connectionSetups(connectionId),approved=all.filter(v=>v.completion&&integrationDigest(v.completion.file.approval).slice(7)===approvalDigest);
      if(approved.length!==1)throw new HostError('TARGET_CHANGED');const latest=approved[0]!;
      if(successor){
        if(successor.connectionId!==connectionId||latest.state!=='active'||latest.completion?.phase!=='active'||latest.grantId!==successor.original.scopeGrantId||latest.scope.boundedTestAuthorization?.authorizationDigest!==successor.original.authorizationDigest||latest.id!==predecessorInviteId||this.renewalHead(latest))throw new HostError('TARGET_CHANGED');
        this.assertRegisteredAnchor(latest);return structuredClone({anchor:latest,predecessor:latest,approvedIncomplete:null});
      }
      const anchors=all.filter(v=>v.state==='active'&&!v.scope.boundedTestAuthorization&&v.scope.connectionEpoch==='2'&&v.completion&&(v.id===latest.id||latest.renewalOf?.setupId===v.id));
      if(anchors.length!==1)throw new HostError('TARGET_CHANGED');const anchor=anchors[0]!,predecessor=this.read(predecessorInviteId);
      if(predecessor.scope.connectionId!==connectionId||predecessor.state!=='proposed'||predecessor.completion||predecessor.renewalOf?.setupId!==anchor.id||predecessor.scope.boundedTestAuthorization)throw new HostError('FENCE_STALE');
      if(latest.id===anchor.id){if(this.renewalHead(anchor)?.id!==predecessor.id)throw new HostError('FENCE_STALE');return structuredClone({anchor,predecessor,approvedIncomplete:null});}
      if(this.renewalHead(anchor)?.id!==latest.id||latest.recoveryOf?.setupId!==predecessor.id||this.recovery(predecessor)?.replacement?.setupId!==latest.id)throw new HostError('FENCE_STALE');
      this.incompleteFacts(anchor,latest);this.assertRegisteredAnchor(anchor);return structuredClone({anchor,predecessor,approvedIncomplete:latest});
    }).immediate(),this.now);
  }
  /** Rechecked at activation and every new Source boundary. Discovery itself
   * is historical metadata, never permission to resume an old completion. */
  assertBoundedIncompleteCurrent(anchor:IntegrationPairingSetup,parent:IntegrationPairingSetup,source:BoundedOwnerTestReference):void{
    this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const a=this.read(anchor.id),p=this.read(parent.id);if(integrationDigest(a)!==integrationDigest(anchor)||integrationDigest(p)!==integrationDigest(parent))throw new HostError('FENCE_STALE');this.incompleteFacts(a,p,source);
      const current=this.renewalIntents!.connectionMetadata(a.scope.connectionId);if(integrationDigest(current)===integrationDigest(pairingConnectionReference(a)))return;
      const successors=this.connectionSetups(a.scope.connectionId).filter(v=>v.approvedIncompleteOf?.setupId===p.id&&integrationDigest(v.scope.boundedTestAuthorization??null)===integrationDigest(source)&&['registering','active'].includes(v.completion?.phase??''));
      if(successors.length!==1||integrationDigest(current)!==integrationDigest(pairingConnectionReference(successors[0]!)))throw new HostError('FENCE_STALE');
    }).immediate(),this.now);
  }
  private assertRegisteredAnchor(anchor:IntegrationPairingSetup):void{if(!this.renewalIntents||integrationDigest(this.renewalIntents.connectionMetadata(anchor.scope.connectionId))!==integrationDigest(pairingConnectionReference(anchor)))throw new HostError('FENCE_STALE');}
  private incompleteFacts(anchor:IntegrationPairingSetup,parent:IntegrationPairingSetup,allowedGoalSource?:BoundedOwnerTestReference){
    if(!this.renewalIntents)throw new HostError('CAPABILITY_UNVERIFIED');
    const witness=retainedApprovedIncomplete(this.db,this.vault,anchor,parent,this.issuer,this.now(),allowedGoalSource);
    if(allowedGoalSource)this.renewalIntents.assertBoundedContinuationHistoryClosed(anchor.scope.connectionId,allowedGoalSource);else this.renewalIntents.assertRenewalClosed(anchor.scope.connectionId);
    const ceiling=approvedRenewalInput(anchor,this.dispatch.inspectGrant(anchor.grantId!),this.dispatch.inspectBudget(anchor.grantId!)),grant=this.dispatch.inspectGrant(parent.grantId!),budget=this.dispatch.inspectBudget(parent.grantId!);
    if(integrationDigest(grant.integrationScope)!==integrationDigest(parent.scope)||!grant.active)throw new HostError('AUTH_REVOKED');
    if(Object.values(budget).some(x=>!Number.isSafeInteger(x)||x<0))throw new HostError('RESTORE_QUARANTINED');if(budget.callsReserved||budget.costReservedMicros)throw new HostError('DELIVERY_UNKNOWN');
    const maxCalls=Math.min(ceiling.maxCalls,grant.maxCalls-budget.callsSettled),maxCostMicros=Math.min(ceiling.maxCostMicros,grant.maxCostMicros-budget.costSettledMicros);if(maxCalls<1||maxCostMicros<0)throw new HostError('CAPACITY_EXHAUSTED');
    return{witness,inputTemplate:{...ceiling,maxCalls,maxCostMicros}};
  }
  async continueApprovedIncomplete(actorInput:IntegrationActor,parentId:string,request:RenewalRequest):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),req=structuredClone(request);identifier(req.operationId);await this.identities.assert(actor,true);if(!actor.boundedTestAuthorization||req.dispositionDigest!==undefined)throw new HostError('AUTH_REVOKED');
    const parent=await this.get(actor,parentId),host=await this.placement.host(actor,parent.host.hostId);
    const child=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const p=this.read(parentId),anchor=p.renewalOf?this.read(p.renewalOf.setupId):null;if(!anchor)throw new HostError('AUTH_REVOKED');this.recoveryActor(actor,p);
      this.assertRegisteredAnchor(anchor);
      if(integrationDigest(p.scope.boundedTestAuthorization)===integrationDigest(actor.boundedTestAuthorization)||integrationDigest(host)!==integrationDigest(anchor.host))throw new HostError('AUTH_REVOKED');
      const {witness,inputTemplate}=this.incompleteFacts(anchor,p),operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,req.operationId]),children=this.connectionSetups(p.scope.connectionId).filter(v=>v.approvedIncompleteOf?.setupId===p.id);
      if(req.approvalDigest!==witness.approvalDigest)throw new HostError('TARGET_CHANGED');
      if(children.length){const v=children[0]!;if(children.length!==1||v.operationKey!==operationKey||v.input.grantExpiresAt!==req.grantExpiresAt||v.renewalOf?.contextDigest!==integrationDigest(req.context))throw new HostError('IDEMPOTENCY_CONFLICT');this.actor(actor,v);this.renewalParent(actor,v);return v;}
      if(this.renewalHead(anchor)?.id!==p.id||this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      if(!Number.isSafeInteger(req.grantExpiresAt)||req.grantExpiresAt<=time||req.grantExpiresAt>time+3600000)throw new HostError('AUTH_REVOKED');
      const context=renewalContext(req.context,p,time),v=buildIntegrationPairingSetup(actor,{...inputTemplate,manifest:context.publicManifest,operationId:req.operationId,grantExpiresAt:req.grantExpiresAt},host,{id:randomUUID(),connectionId:p.scope.connectionId,checkoutId:p.selection.checkoutId,profileId:p.profileId},time,p.scope.connectionEpoch,true);
      v.selection=structuredClone(anchor.selection);v.renewalOf={...p.renewalOf!,contextDigest:integrationDigest(req.context)};v.approvedIncompleteOf=witness;assertApprovedRenewal(anchor,v);this.actor(actor,v);this.save(v,true);this.renewalHead(anchor);return v;
    }).immediate(),this.now);
    return this.prepare(actor,child.input);
  }
  /** Derive the unique historical leaf from existing Source16 records. No
   * supersession field, widened recovery child, or second authority is stored. */
  private firstTaskPredecessor(actor:IntegrationActor,v:IntegrationPairingSetup):{setupId:string;reservationDigest:string}{
    if(v.recoveryOf||v.scope.connectionEpoch!=='2')throw new HostError('FENCE_STALE');
    const all=this.connectionSetups(v.scope.connectionId),roots=all.filter(x=>x.scope.connectionEpoch==='2'&&!x.recoveryOf&&!x.renewalOf),leaves=all.filter(x=>x.scope.connectionEpoch==='1'&&!this.recovery(x)?.replacement);
    if(roots.length!==1||roots[0]!.id!==v.id||leaves.length!==1||all.some(x=>!['1','2'].includes(x.scope.connectionEpoch)))throw new HostError('FENCE_STALE');
    const parent=leaves[0]!,r=this.recovery(parent);this.recoveryParentActor(actor,parent);assertFirstTaskInput(parent,v.input,this.now());
    const grant=parent.grantId?this.dispatch.inspectGrant(parent.grantId):null;
    if(!r||r.replacement||!grant||integrationDigest(grant.integrationScope)!==integrationDigest(parent.scope)||grant.active&&grant.expiresAt>this.now()&&integrationDigest(parent.expected)===integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
    if(!r.observations.some(x=>integrationDigest(x.file.publicManifest)===integrationDigest(v.input.manifest))||integrationDigest(v.host)!==integrationDigest(parent.host)||v.profileId!==parent.profileId||v.selection.checkoutId!==parent.selection.checkoutId||integrationDigest(v.scope.workspaces)!==integrationDigest(parent.scope.workspaces)||v.scope.instanceId!==parent.scope.instanceId||v.scope.instanceFingerprint!==parent.scope.instanceFingerprint)throw new HostError('TARGET_CHANGED');
    // A real registered connection is outside this first-approval path.
    if(this.vault.readServiceObject('integration','integration-connection:'+integrationDigest(v.scope.connectionId).slice(7)))throw new HostError('FENCE_STALE');
    return{setupId:parent.id,reservationDigest:integrationDigest({setupId:parent.id,profileId:parent.profileId,selection:parent.selection,manifest:parent.input.manifest})};
  }
  async taskAuthorization(actorInput:IntegrationActor,parentId:string):Promise<IntegrationPairingSetup|null>{
    const actor=structuredClone(actorInput);await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const parent=this.read(parentId);this.recoveryActor(actor,parent,false);
      const candidates=this.connectionSetups(parent.scope.connectionId).filter(v=>v.scope.connectionEpoch==='2'&&!v.recoveryOf&&!v.renewalOf);
      if(candidates.length>1)throw new HostError('RESTORE_QUARANTINED');return structuredClone(candidates[0]??null);
    }).immediate(),this.now);
  }
  async authorizeFirstTask(actorInput:IntegrationActor,parentId:string,inputInput:IntegrationPairingInput,dispositionDigest:string):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),input=structuredClone(inputInput);await this.identities.assert(actor,true);
    const host=await this.placement.host(actor,input.hostId);
    const created=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const parent=this.read(parentId);this.recoveryActor(actor,parent);assertFirstTaskParent(parent);
      const r=this.recovery(parent),observation=r?.observations.at(-1);
      if(!r||r.replacement||!observation||observation.fileDigest!==dispositionDigest)throw new HostError('FENCE_STALE');
      assertFirstTaskInput(parent,input,time);
      if(integrationDigest(input.manifest)!==integrationDigest(observation.file.publicManifest)||integrationDigest(host)!==integrationDigest(parent.host))throw new HostError('TARGET_CHANGED');
      const all=this.connectionSetups(parent.scope.connectionId),higher=all.filter(v=>BigInt(v.scope.connectionEpoch)>1n),operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]),digest=integrationDigest(input);
      if(higher.length){
        const roots=higher.filter(v=>v.scope.connectionEpoch==='2'&&!v.recoveryOf&&!v.renewalOf);
        if(roots.length!==1||roots[0]!.operationKey!==operationKey||roots[0]!.inputDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');
        this.actor(actor,roots[0]!);this.unfenced(roots[0]!);this.firstTaskPredecessor(actor,roots[0]!);return roots[0]!;
      }
      if(this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      const v=buildIntegrationPairingSetup(actor,input,host,{id:randomUUID(),connectionId:parent.scope.connectionId,checkoutId:parent.selection.checkoutId,profileId:parent.profileId},time,'2');
      this.actor(actor,v);this.save(v,true);this.firstTaskPredecessor(actor,v);return v;
    }).immediate(),this.now);
    return this.prepare(actor,created.input);
  }
  /** This synchronous Original half is rechecked inside every queued
   * Execution reservation commit, before a new grant can be issued. */
  private preparationCurrent(actor:IntegrationActor,expected:IntegrationPairingSetup){
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const v=this.read(expected.id);this.originalActor(actor,v);this.unfenced(v);
      if(integrationDigest(v)!==integrationDigest(expected))throw new HostError('FENCE_STALE');
      if(v.renewalOf){this.renewalParent(actor,v);const parent=this.read(v.approvedIncompleteOf?.setupId??v.recoveryOf?.setupId??v.renewalOf.setupId),pendingProfileApproval=v.approvedIncompleteOf?.pendingProfileApproval;return{setupId:parent.id,reservationDigest:integrationDigest({setupId:parent.id,profileId:parent.profileId,selection:parent.selection,manifest:parent.input.manifest}),renewal:true as const,...(pendingProfileApproval?{pendingProfileApproval}:{})};}
      if(!v.recoveryOf)return v.scope.connectionEpoch==='1'?undefined:this.firstTaskPredecessor(actor,v);
      const parent=this.read(v.recoveryOf.setupId),r=this.recovery(parent),p=r?.replacement;
      this.recoveryParentActor(actor,parent);
      if(!p||p.setupId!==v.id||p.operationKey!==v.operationKey||p.inputDigest!==v.inputDigest||p.dispositionDigest!==v.recoveryOf.dispositionDigest||!r!.observations.some(x=>x.fileDigest===p.dispositionDigest))throw new HostError('FENCE_STALE');
      return{setupId:parent.id,reservationDigest:integrationDigest({setupId:parent.id,profileId:parent.profileId,selection:parent.selection,manifest:parent.input.manifest})};
    }).immediate(),this.now);
  }
  private renewalParent(actor:IntegrationActor,v:IntegrationPairingSetup):IntegrationPairingSetup{
    if(!this.renewalIntents||!v.renewalOf)throw new HostError('CAPABILITY_UNVERIFIED');
    const parent=this.read(v.renewalOf.setupId);this.recoveryParentActor(actor,parent);
    let current=v;const visited=new Set<string>();
    for(;;){
      if(visited.has(current.id)||visited.size>=64)throw new HostError('RESTORE_QUARANTINED');visited.add(current.id);
      assertApprovedRenewal(parent,current,current.recoveryOf);
      if(current.approvedIncompleteOf){const predecessor=this.read(current.approvedIncompleteOf.setupId),facts=this.incompleteFacts(parent,predecessor);if(integrationDigest(facts.witness)!==integrationDigest(current.approvedIncompleteOf)||current.input.maxCalls>facts.inputTemplate.maxCalls||current.input.maxCostMicros>facts.inputTemplate.maxCostMicros)throw new HostError('FENCE_STALE');this.recoveryParentActor(actor,predecessor);current=predecessor;continue;}
      if(!current.recoveryOf)break;
      const predecessor=this.read(current.recoveryOf.setupId),recovery=this.recovery(predecessor),replacement=recovery?.replacement;
      this.recoveryParentActor(actor,predecessor);
      if(!predecessor.renewalOf||predecessor.renewalOf.setupId!==parent.id||!replacement||replacement.setupId!==current.id||replacement.operationKey!==current.operationKey||replacement.inputDigest!==current.inputDigest||replacement.dispositionDigest!==current.recoveryOf.dispositionDigest||!recovery!.observations.some(x=>x.fileDigest===replacement.dispositionDigest&&integrationDigest(x.file.publicManifest)===integrationDigest(current.input.manifest)))throw new HostError('FENCE_STALE');
      current=predecessor;
    }
    const successor=this.successorInput(actor,parent);
    if(!!successor!==!!v.successorOf||successor&&integrationDigest(v.successorOf)!==integrationDigest(successor.witness))throw new HostError('TARGET_CHANGED');
    const ceiling=successor?.input??approvedRenewalInput(parent,this.dispatch.inspectGrant(v.renewalOf.grantId),this.dispatch.inspectBudget(v.renewalOf.grantId));
    if(v.input.maxCalls>ceiling.maxCalls||v.input.maxCostMicros>ceiling.maxCostMicros)throw new HostError('AUTH_REVOKED');
    const c=this.renewalIntents.connectionMetadata(parent.scope.connectionId);
    if(c.originalScopeRef!==parent.grantId||integrationDigest(c.approval)!==v.renewalOf.approvalDigest)throw new HostError('FENCE_STALE');
    this.renewalIntents.assertRenewalClosed(parent.scope.connectionId,successor?actor.boundedTestAuthorization:undefined);return parent;
  }
  private successorInput(actor:IntegrationActor,parent:IntegrationPairingSetup){
    if(!actor.boundedTestAuthorization||!readBoundedOwnerSuccessor(this.db,this.vault,parent.scope.connectionId))return null;
    const r=assertBoundedOwnerSuccessorCurrent(this.db,this.vault,parent.scope.connectionId,actor.boundedTestAuthorization,this.now());
    if(r.intent.permit.original.scopeGrantId!==parent.grantId||parent.scope.boundedTestAuthorization?.authorizationDigest!==r.intent.permit.original.authorizationDigest)throw new HostError('TARGET_CHANGED');
    const scope=approvedRenewalScope(parent,this.dispatch.inspectGrant(parent.grantId!));
    return{input:{...scope,...r.intent.available},witness:{permitId:r.intent.permit.permitId,intentDigest:integrationDigest(r.intent)}};
  }
  /** The approval anchor stays immutable; only exact signed-fence replacement
   * edges may advance the reservation head. Request reconciliation keeps the
   * original operation-to-child mapping instead of following this head. */
  private renewalHead(parent:IntegrationPairingSetup):IntegrationPairingSetup|null{
    const children=this.connectionSetups(parent.scope.connectionId).filter(v=>v.renewalOf?.setupId===parent.id);
    if(!children.length)return null;
    const roots=children.filter(v=>!v.recoveryOf&&!v.approvedIncompleteOf);if(roots.length!==1)throw new HostError('RESTORE_QUARANTINED');
    let head=roots[0]!;const visited=new Set<string>();
    for(;;){
      if(visited.has(head.id)||visited.size>=64)throw new HostError('RESTORE_QUARANTINED');visited.add(head.id);
      const positive=children.filter(v=>v.approvedIncompleteOf?.setupId===head.id),next=this.recovery(head)?.replacement;
      if(positive.length){if(positive.length!==1||next||integrationDigest(this.incompleteFacts(parent,head).witness)!==integrationDigest(positive[0]!.approvedIncompleteOf))throw new HostError('RESTORE_QUARANTINED');head=positive[0]!;continue;}if(!next)break;
      const child=children.find(v=>v.id===next.setupId);
      if(!child||child.recoveryOf?.setupId!==head.id||child.recoveryOf.dispositionDigest!==next.dispositionDigest||child.operationKey!==next.operationKey||child.inputDigest!==next.inputDigest)throw new HostError('RESTORE_QUARANTINED');head=child;
    }
    if(visited.size!==children.length)throw new HostError('RESTORE_QUARANTINED');return head;
  }
  private renewalRecoveryInput(actor:IntegrationActor,predecessor:IntegrationPairingSetup){
    if(predecessor.state!=='proposed'||!predecessor.renewalOf||!predecessor.grantId)throw new HostError('AUTH_REVOKED');
    const recovery=this.recovery(predecessor),observation=recovery?.observations.at(-1);
    if(!recovery||!observation)throw new HostError('AUTH_REVOKED');
    const anchor=this.renewalParent(actor,predecessor),grant=this.dispatch.inspectGrant(predecessor.grantId),budget=this.dispatch.inspectBudget(predecessor.grantId);
    if(integrationDigest(grant.integrationScope)!==integrationDigest(predecessor.scope)||grant.active&&grant.expiresAt>this.now()&&integrationDigest(predecessor.expected)===integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
    const ceiling=approvedRenewalInput(anchor,this.dispatch.inspectGrant(anchor.grantId!),this.dispatch.inspectBudget(anchor.grantId!));
    if(Object.values(budget).some(x=>!Number.isSafeInteger(x)||x<0))throw new HostError('RESTORE_QUARANTINED');
    if(budget.callsReserved||budget.costReservedMicros)throw new HostError('DELIVERY_UNKNOWN');
    const maxCalls=Math.min(ceiling.maxCalls,grant.maxCalls-budget.callsSettled),maxCostMicros=Math.min(ceiling.maxCostMicros,grant.maxCostMicros-budget.costSettledMicros);
    if(maxCalls<1||maxCostMicros<0)throw new HostError('CAPACITY_EXHAUSTED');
    return{anchor,recovery,observation,inputTemplate:{...ceiling,manifest:structuredClone(observation.file.publicManifest),maxCalls,maxCostMicros}};
  }
  private async recoverRenewal(actor:IntegrationActor,predecessor:IntegrationPairingSetup,req:RenewalRequest):Promise<IntegrationPairingSetup>{
    const host=await this.placement.host(actor,predecessor.host.hostId);
    const child=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const parent=this.read(predecessor.id);this.recoveryActor(actor,parent);
      const r=this.recovery(parent),operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,req.operationId]);
      if(!parent.renewalOf||!r||!req.dispositionDigest)throw new HostError('AUTH_REVOKED');
      if(r.replacement){
        const old=this.read(r.replacement.setupId);
        if(old.operationKey!==operationKey||old.input.grantExpiresAt!==req.grantExpiresAt||old.renewalOf?.approvalDigest!==req.approvalDigest||old.renewalOf.contextDigest!==integrationDigest(req.context)||old.recoveryOf?.dispositionDigest!==req.dispositionDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
        this.actor(actor,old);if(old.state!=='active')this.preparationCurrent(actor,old);return old;
      }
      this.renewalRequests.assertNotFenced(actor,parent.id,req);
      const {anchor,observation,inputTemplate}=this.renewalRecoveryInput(actor,parent);
      if(req.approvalDigest!==parent.renewalOf.approvalDigest||req.dispositionDigest!==observation.fileDigest||integrationDigest(host)!==integrationDigest(anchor.host))throw new HostError('TARGET_CHANGED');
      if(!Number.isSafeInteger(req.grantExpiresAt)||req.grantExpiresAt<=time||req.grantExpiresAt>time+3600000)throw new HostError('AUTH_REVOKED');
      const context=renewalContext(req.context,anchor,time);
      if(integrationDigest(context.publicManifest)!==integrationDigest(observation.file.publicManifest))throw new HostError('TARGET_CHANGED');
      if(this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      const v=buildIntegrationPairingSetup(actor,{...inputTemplate,operationId:req.operationId,grantExpiresAt:req.grantExpiresAt},host,{id:randomUUID(),connectionId:anchor.scope.connectionId,checkoutId:anchor.selection.checkoutId,profileId:anchor.profileId},time,anchor.scope.connectionEpoch,true);
      v.selection=structuredClone(anchor.selection);v.renewalOf={...parent.renewalOf,contextDigest:integrationDigest(req.context)};v.recoveryOf={setupId:parent.id,dispositionDigest:observation.fileDigest};
      assertApprovedRenewal(anchor,v,v.recoveryOf);this.actor(actor,v);this.save(v,true);
      r.revision++;r.replacement={setupId:v.id,operationKey:v.operationKey,inputDigest:v.inputDigest,dispositionDigest:observation.fileDigest,createdAt:time};this.recoveries.save(r,actor.ownerBoundary);return v;
    }).immediate(),this.now);
    if(child.state==='active')return child;return this.prepare(actor,child.input);
  }
  async renewalStatus(actorInput:IntegrationActor,parentId:string){
    const actor=structuredClone(actorInput);await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const parent=this.read(parentId);this.recoveryActor(actor,parent,false);
      if(parent.state==='proposed'&&parent.renewalOf){
        const r=this.recovery(parent);if(!r)throw new HostError('AUTH_REVOKED');
        let inputTemplate:Omit<IntegrationPairingInput,'operationId'|'grantExpiresAt'>|null=null,blockedReason:string|null=null;
        try{inputTemplate=this.renewalRecoveryInput(actor,parent).inputTemplate;}catch(e){if(!(e instanceof HostError))throw e;blockedReason=e.code;}
        return{kind:'pairing_renewal' as const,setupId:parent.id,connectionId:parent.scope.connectionId,approvalDigest:parent.renewalOf.approvalDigest,successorSetupId:r.replacement?.setupId??null,inputTemplate,blockedReason,dispositionDigest:r.observations.at(-1)!.fileDigest};
      }
      if(!parent.completion||parent.state!=='active'||!parent.grantId||!this.renewalIntents)throw new HostError('AUTH_REVOKED');
      const head=this.renewalHead(parent);
      let inputTemplate:Omit<IntegrationPairingInput,'operationId'|'grantExpiresAt'>|null=null,blockedReason:string|null=null;
      try{this.renewalIntents.assertRenewalClosed(parent.scope.connectionId);const grant=this.dispatch.inspectGrant(parent.grantId);if(grant.expiresAt>this.now())blockedReason='GRANT_NOT_EXPIRED';else inputTemplate=approvedRenewalInput(parent,grant,this.dispatch.inspectBudget(parent.grantId));}catch(e){if(!(e instanceof HostError))throw e;blockedReason=e.code;}
      return{kind:'pairing_renewal' as const,setupId:parent.id,connectionId:parent.scope.connectionId,approvalDigest:integrationDigest(parent.completion.file.approval),successorSetupId:head?.id??null,inputTemplate,blockedReason,dispositionDigest:null};
    }).immediate(),this.now);
  }
  async reconcileRenewalRequest(actorInput:IntegrationActor,parentId:string,request:RenewalRequest){
    const actor=structuredClone(actorInput),req=structuredClone(request);identifier(req.operationId);await this.identities.assert(actor,false);
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const p=this.read(parentId);this.recoveryActor(actor,p,false);
      const recovery=p.state==='proposed'&&p.renewalOf?this.recovery(p):null;
      if(recovery){
        if(req.approvalDigest!==p.renewalOf!.approvalDigest||!req.dispositionDigest||!recovery.observations.some(x=>x.fileDigest===req.dispositionDigest))throw new HostError('TARGET_CHANGED');
        if(recovery.replacement){const v=this.read(recovery.replacement.setupId);if(v.operationKey!==integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,req.operationId])||v.input.grantExpiresAt!==req.grantExpiresAt||v.renewalOf?.contextDigest!==integrationDigest(req.context)||v.recoveryOf?.dispositionDigest!==req.dispositionDigest)throw new HostError('IDEMPOTENCY_CONFLICT');return{kind:'pairing_renewal_request' as const,setupId:p.id,connectionId:p.scope.connectionId,operationId:req.operationId,disposition:'existing' as const,successorSetupId:v.id};}
      }else if(p.state!=='active'||!p.completion||req.dispositionDigest!==undefined||req.approvalDigest!==integrationDigest(p.completion.file.approval))throw new HostError('TARGET_CHANGED');
      const head=recovery?null:this.renewalHead(p);
      const key=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,req.operationId]),old=this.db.prepare('SELECT id FROM personal_integration_pairing_setups WHERE operation_key=?').get(key)as {id:string}|undefined;
      if(head){const v=old?this.read(old.id):null;if(!v||v.recoveryOf||v.renewalOf?.setupId!==p.id||v.renewalOf.contextDigest!==integrationDigest(req.context)||v.input.grantExpiresAt!==req.grantExpiresAt)throw new HostError('IDEMPOTENCY_CONFLICT');return{kind:'pairing_renewal_request' as const,setupId:p.id,connectionId:p.scope.connectionId,operationId:req.operationId,disposition:'existing' as const,successorSetupId:v.id};}
      if(old)throw new HostError('IDEMPOTENCY_CONFLICT');const context=req.context as {expiresAt?:unknown}|null;
      // Expiry is checked inside the SAME immediate transaction as absence
      // and the retained denial. An older in-flight request cannot create an
      // Original intent later: renew checks these deadlines before save.
      if(!Number.isSafeInteger(req.grantExpiresAt)||!context||!Number.isSafeInteger(context.expiresAt)||req.grantExpiresAt>time&&Number(context.expiresAt)>time)throw new HostError('DELIVERY_UNKNOWN');
      this.renewalRequests.fenceUnpublished(actor,p.id,req,time);
      return{kind:'pairing_renewal_request' as const,setupId:p.id,connectionId:p.scope.connectionId,operationId:req.operationId,disposition:'unpublished_expired' as const,successorSetupId:null};
    }).immediate(),this.now);
  }
  async renew(actorInput:IntegrationActor,parentId:string,request:RenewalRequest):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),req=structuredClone(request);identifier(req.operationId);await this.identities.assert(actor,true);
    const parent=await this.get(actor,parentId);
    if(parent.state==='proposed'&&parent.renewalOf)return this.recoverRenewal(actor,parent,req);
    if(req.dispositionDigest!==undefined)throw new HostError('INVALID_REQUEST');
    const host=await this.placement.host(actor,parent.host.hostId);
    const child=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const p=this.read(parentId);this.recoveryActor(actor,p);if(!p.grantId||!p.completion||!this.renewalIntents)throw new HostError('AUTH_REVOKED');
      const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,req.operationId]),children=this.connectionSetups(p.scope.connectionId).filter(v=>v.renewalOf?.setupId===p.id);
      this.renewalHead(p);
      if(children.length){const v=children.find(x=>!x.recoveryOf);if(!v||v.operationKey!==operationKey||v.input.grantExpiresAt!==req.grantExpiresAt||v.renewalOf!.approvalDigest!==req.approvalDigest||v.renewalOf!.contextDigest!==integrationDigest(req.context))throw new HostError('IDEMPOTENCY_CONFLICT');this.actor(actor,v);if(v.state!=='active')this.renewalParent(actor,v);return v;}
      this.renewalRequests.assertNotFenced(actor,p.id,req);
      const successor=this.successorInput(actor,p),template=successor?.input??approvedRenewalInput(p,this.dispatch.inspectGrant(p.grantId),this.dispatch.inspectBudget(p.grantId)),c=this.renewalIntents.connectionMetadata(p.scope.connectionId);
      if(c.originalScopeRef!==p.grantId||integrationDigest(c.approval)!==req.approvalDigest||integrationDigest(host)!==integrationDigest(p.host))throw new HostError('TARGET_CHANGED');
      this.renewalIntents.assertRenewalClosed(p.scope.connectionId,successor?actor.boundedTestAuthorization:undefined);
      if(this.dispatch.inspectGrant(p.grantId).expiresAt>time||!Number.isSafeInteger(req.grantExpiresAt)||req.grantExpiresAt<=time||req.grantExpiresAt>time+3600000)throw new HostError('AUTH_REVOKED');
      if(this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      const context=renewalContext(req.context,p,time);
      const v=buildIntegrationPairingSetup(actor,{...template,manifest:context.publicManifest,operationId:req.operationId,grantExpiresAt:req.grantExpiresAt},host,{id:randomUUID(),connectionId:p.scope.connectionId,checkoutId:p.selection.checkoutId,profileId:p.profileId},time,p.scope.connectionEpoch,true);
      v.selection=structuredClone(p.selection);
      if(successor)v.successorOf=successor.witness;
      v.renewalOf={setupId:p.id,approvalDigest:req.approvalDigest,grantId:p.grantId,contextDigest:integrationDigest(req.context)};assertApprovedRenewal(p,v);this.actor(actor,v);this.save(v,true);return v;
    }).immediate(),this.now);
    if(child.state==='active')return child;return this.prepare(actor,child.input);
  }
  renewalReference(actor:IntegrationActor,v:IntegrationPairingSetup){
    const parent=this.renewalParent(actor,v);return this.renewalIntents!.connectionMetadata(parent.scope.connectionId);
  }
  recoveryStatus(actor:IntegrationActor,v:IntegrationPairingSetup):PairingRecoveryRecord|null{
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId)throw new HostError('AUTH_REVOKED');return this.recovery(v);}).immediate(),this.now);
  }
  /** Recording a negative fact does not require renewing an expired grant
   * or spending a fresh UV window. Original identity and Recovery still hold. */
  async importDisposition(actorInput:IntegrationActor,id:string,input:unknown):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),raw=structuredClone(input);await this.identities.assert(actor,false);
    const result=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const v=this.read(id);this.recoveryActor(actor,v,false);
      if(v.state!=='proposed'||!v.proposal||v.completion)throw new HostError('FENCE_STALE');
      const file=verifyHostIntegrationPairingDispositionFile(raw,{gatewayKeys:new Map([[this.issuer.kid,createPublicKey(this.issuer.key)]]),hostPublicKey:createPublicKey(v.host.hostPublicKey),instancePublicKey:createPublicKey(v.scope.instancePublicKey)},time),{hostProof:_host,...signed}=file.invite;void _host;
      if(integrationDigest(signed)!==integrationDigest({...v.proposal.body,gatewayProof:v.proposal.gatewayProof}))throw new HostError('TARGET_CHANGED');
      let r=this.recovery(v);const fileDigest=integrationDigest(file);
      if(r?.observations.some(x=>x.fileDigest===fileDigest))return structuredClone(v);
      if(r&&r.observations.length>=16)throw new HostError('CAPABILITY_UNVERIFIED');
      if(r){const fixed=(f:typeof file)=>{const{nativeManifestDigest:_manifest,proof:_proof,...rest}=f.disposition;void _manifest;void _proof;return rest;};if(integrationDigest(fixed(file))!==integrationDigest(fixed(r.observations[0]!.file)))throw new HostError('IDEMPOTENCY_CONFLICT');r.revision++;r.observations.push({file,fileDigest,observedAt:time});}
      else r={format:'anyvia.original.integration-pairing-recovery/1',parentId:v.id,revision:1,parentInputDigest:v.inputDigest,parentProposalDigest:integrationDigest(v.proposal),expected:structuredClone(v.expected),observations:[{file,fileDigest,observedAt:time}],replacement:null};
      this.recoveries.save(r,actor.ownerBoundary);this.recoveryActor(actor,v,false);return structuredClone(v);
    }).immediate(),this.now);
    await this.identities.assert(actor,false);return this.get(actor,result.id);
  }
  /** A separately confirmed, current Original grant. Its intent and parent
   * link commit atomically before the first cross-store reservation call. */
  async reprepare(actorInput:IntegrationActor,parentId:string,inputInput:IntegrationPairingInput):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),input=structuredClone(inputInput);await this.identities.assert(actor,true);
    const host=await this.placement.host(actor,input.hostId);
    const child=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const parent=this.read(parentId);this.recoveryActor(actor,parent);if(parent.renewalOf)throw new HostError('AUTH_REVOKED');const r=this.recovery(parent),observation=r?.observations.at(-1),grant=parent.grantId?this.dispatch.inspectGrant(parent.grantId):null;
      // A separately authorized higher epoch owns this inert reservation.
      // It is never another Source16 child of the old read-only invitation.
      if(this.connectionSetups(parent.scope.connectionId).some(v=>BigInt(v.scope.connectionEpoch)>BigInt(parent.scope.connectionEpoch)))throw new HostError('FENCE_STALE');
      // A historically active grant from an older Vault generation cannot
      // execute again. The verified Native fence permits a separately
      // confirmed current grant, never a revival or edit of that old scope.
      if(!r||!observation||!grant||integrationDigest(grant.integrationScope)!==integrationDigest(parent.scope)||grant.active&&grant.expiresAt>time&&integrationDigest(parent.expected)===integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
      const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]),digest=integrationDigest(input);
      if(r.replacement){const p=r.replacement;if(p.operationKey!==operationKey||p.inputDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');const old=this.read(p.setupId);this.actor(actor,old);this.preparationCurrent(actor,old);return old;}
      if(integrationDigest(host)!==integrationDigest(parent.host)||integrationDigest(input.manifest)!==integrationDigest(observation.file.publicManifest)||input.instancePublicKey!==parent.input.instancePublicKey||input.confirmedInstanceFingerprint!==parent.input.confirmedInstanceFingerprint||input.hostId!==parent.input.hostId||input.workspaceId!==parent.input.workspaceId)throw new HostError('TARGET_CHANGED');
      for(const key of ['operations','namespaceIds','receivers','purposes']as const)if(integrationDigest(input[key])!==integrationDigest(parent.input[key]))throw new HostError('TARGET_CHANGED');
      if(input.maxCalls>parent.input.maxCalls||input.maxCostMicros>parent.input.maxCostMicros)throw new HostError('AUTH_REVOKED');
      if(this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      const v=buildIntegrationPairingSetup(actor,input,host,{id:randomUUID(),connectionId:parent.scope.connectionId,checkoutId:parent.selection.checkoutId,profileId:parent.profileId},time,parent.scope.connectionEpoch);
      if(integrationDigest(v.scope.workspaces)!==integrationDigest(parent.scope.workspaces)||integrationDigest(v.scope.namespaces)!==integrationDigest(parent.scope.namespaces)||v.scope.connectionEpoch!==parent.scope.connectionEpoch||v.scope.instanceId!==parent.scope.instanceId||v.scope.instanceFingerprint!==parent.scope.instanceFingerprint)throw new HostError('TARGET_CHANGED');
      v.recoveryOf={setupId:parent.id,dispositionDigest:observation.fileDigest};this.actor(actor,v);this.save(v,true);
      r.revision++;r.replacement={setupId:v.id,operationKey:v.operationKey,inputDigest:v.inputDigest,dispositionDigest:observation.fileDigest,createdAt:time};this.recoveries.save(r,actor.ownerBoundary);return v;
    }).immediate(),this.now);
    return this.prepare(actor,child.input);
  }
  private reserved(actor:IntegrationActor,v:IntegrationPairingSetup){
    const check=this.placement.assertReserved;if(typeof check!=='function'||check.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');const result:unknown=check.call(this.placement,structuredClone(actor),structuredClone(v));if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  }
  /** Internal synchronous completion boundary; never pass HTTP callbacks.
   * Every current Original grant/metadata mutation shares this transaction. */
  withCurrent<T>(actor:IntegrationActor,id:string,action:(value:IntegrationPairingSetup)=>T):T{
    if(action.constructor.name==='AsyncFunction')throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const v=this.read(id);this.actor(actor,v);this.unfenced(v);const grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;
      if(v.renewalOf&&v.state!=='active')this.renewalParent(actor,v);
      if(!grant?.active||grant.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');
      const result=action(v);if(result instanceof Promise){void result.catch(()=>{});throw new HostError('INVALID_REQUEST');}this.actor(actor,v);return result;
    }).immediate(),this.now);
  }
  /** Original-only half of an Execution commit fence. The wrapping Execution
   * transaction checks its own session/identity without a nested DB read. */
  assertOriginalCurrent(actor:IntegrationActor,expected:IntegrationPairingSetup):void{
    this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const v=this.read(expected.id),grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;this.unfenced(v);
      if(v.renewalOf&&v.state!=='active')this.renewalParent(actor,v);
      if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected)||!grant?.active||grant.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');
      if(integrationDigest(v)!==integrationDigest(expected))throw new HostError('FENCE_STALE');
    }).immediate(),this.now);
  }
  persistCurrent(v:IntegrationPairingSetup):void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');const previous=this.read(v.id);this.unfenced(previous);
    const immutable=(value:IntegrationPairingSetup)=>{const{completion:_completion,state:_state,revision:_revision,...fixed}=value;void _completion;void _state;void _revision;return fixed;};
    if(previous.revision!==v.revision||integrationDigest(immutable(previous))!==integrationDigest(immutable(v)))throw new HostError('FENCE_STALE');
    v.state=v.completion?.phase==='active'?'active':'completing';v.revision++;this.save(v);
  }
  async get(actorInput:IntegrationActor,id:string):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput);await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const v=this.read(id);this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);
      if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId)throw new HostError('AUTH_REVOKED');return structuredClone(v);
    }).immediate(),this.now);
  }
  async list(actorInput:IntegrationActor,after:string|null,limit=50):Promise<{items:IntegrationPairingSetup[];next:string|null}>{
    const actor=structuredClone(actorInput);if(after!==null)identifier(after);if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new HostError('INVALID_REQUEST');await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
      const rows=this.db.prepare('SELECT id FROM personal_integration_pairing_setups WHERE id>? ORDER BY id LIMIT ?').all(after??'',limit+1)as Array<{id:string}>;
      const values=rows.slice(0,limit).map(row=>this.read(row.id)),items=values.filter(v=>v.scope.tenantId===actor.scope.tenant&&v.scope.actorId===actor.scope.actor&&v.scope.deviceId===actor.scope.device);
      return{items:structuredClone(items),next:rows.length>limit?rows[limit-1]!.id:null};
    }).immediate(),this.now);
  }
  async prepare(actor:IntegrationActor,input:IntegrationPairingInput):Promise<IntegrationPairingSetup>{
    actor=structuredClone(actor);input=structuredClone(input);if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    const host=structuredClone(await this.placement.host(structuredClone(actor),input.hostId));assertIntegrationActorCurrent(this.identities,actor,true);
    const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]),digest=integrationDigest(input);
    let v=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const old=this.db.prepare('SELECT id,input_digest FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey)as {id:string;input_digest:string}|undefined;
      if(old){if(old.input_digest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');const v=this.read(old.id);this.actor(actor,v);this.unfenced(v);if(integrationDigest(v.host)!==integrationDigest(host))throw new HostError('TARGET_CHANGED');return v;}
      const v=buildIntegrationPairingSetup(actor,input,host,{id:randomUUID(),connectionId:randomUUID(),checkoutId:randomUUID(),profileId:randomUUID()},time);this.actor(actor,v);this.save(v,true);return v;
    }).immediate(),this.now);
    if(v.state==='intent'){
      // Confirm the Original intent watermark before the first cross-store
      // metadata call. A lost ACK keeps the same fixed setup/target IDs.
      await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);const reserved=structuredClone(v),predecessor=this.preparationCurrent(actor,reserved);await this.placement.reserve(structuredClone(actor),reserved,()=>{this.preparationCurrent(actor,reserved);},predecessor);assertIntegrationActorCurrent(this.identities,actor,true);
      try{
        await this.permissions.createScopeAtomic(actor,()=>{
          v=this.read(v.id);this.actor(actor,v);this.unfenced(v);if(v.renewalOf)this.renewalParent(actor,v);this.reserved(actor,v);if(v.state==='proposed')throw new ExistingSetup(v);
          v.scope.activatedStrongAuthAt=actor.strongAuthAt;return{scope:v.scope,limits:{maxCalls:v.input.maxCalls,maxCostMicros:v.input.maxCostMicros}};
        },grant=>{
          const key=createPublicKey(this.issuer.key),time=this.now();v.revision++;v.state='proposed';v.grantId=grant.id;v.proposalIssuedAt=time;
          v.proposal=prepareHostIntegrationPairingProposal(integrationPairingInviteBody(v,grant.id,{kid:this.issuer.kid,publicKey:key.export({type:'spki',format:'pem'}).toString(),fingerprint:integrationKeyFingerprint(key)},actor.scope.session?.id??actor.scope.requestId,time),this.issuer.key);this.save(v);this.actor(actor,v);this.reserved(actor,v);
        });
      }catch(error){if(error instanceof ExistingSetup)v=error.setup;else throw error;}
    }
    // Never export an unconfirmed new grant/metadata watermark. A retry reads
    // the same Original proposal; it does not mint a replacement invitation.
    await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      v=this.read(v.id);this.actor(actor,v);this.unfenced(v);this.reserved(actor,v);const grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;
      if(!grant?.active||grant.expiresAt<=time||!v.proposal||v.proposal.body.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');return structuredClone(v);
    }).immediate(),this.now);
  }
}
