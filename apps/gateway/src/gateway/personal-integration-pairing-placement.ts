import {createPublicKey} from 'node:crypto';
import {canonicalHost,decimal,HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import type {ExecutionDatabase,TransactionPlan,StoredEntity} from '../modules/execution/ports/database.js';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import {IntegrationHostDirectory} from '../modules/execution/application/integration-host-directory.js';
import {integrationNamespaceBinding} from '../modules/execution/domain/integration-namespace-target.js';
import {hostEnrollmentNeedsReauthorization} from '../modules/execution/domain/host-enrollment.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {IntegrationPairingPlacement} from '../adapters/sqlite/personal-integration-pairing.js';
import type {IntegrationPairingHostFacts,IntegrationPairingSetup} from '../adapters/sqlite/personal-integration-pairing-types.js';
import {personalOwnerExecutionDatabase,type PersonalOwnerCommitFence} from './personal-execution-owner-database.js';
import {boundedTestDirectoryAuthorization} from './personal-integration-test-placement.js';
import {pendingIntegrationProfileAuditId,type IntegrationPendingProfileApproval} from '../modules/execution/domain/integration-pending-profile-approval.js';

/** The personal install's existing SQLite directory is the placement authority.
 * Pending rows are inert typed resources, never an execution permission. */
export class PersonalIntegrationPairingPlacement implements IntegrationPairingPlacement {
  constructor(private readonly database:ExecutionDatabase,private readonly identities:PersonalIntegrationIdentities,private readonly spaceId:string,private readonly now:()=>number=Date.now){identifier(spaceId);}
  private owner(actor:IntegrationActor){const original=this.identities.ownerCommitFence(actor);return{original,database:personalOwnerExecutionDatabase(this.database,actor,original)};}
  private plan(actor:IntegrationActor,id:string,original:PersonalOwnerCommitFence,setup?:IntegrationPairingSetup):TransactionPlan<IntegrationPairingHostFacts>{
    identifier(id);const s=setup?.selection,pending=setup?.approvedIncompleteOf?.pendingProfileApproval;
    return{readOnly:true,reads:[{name:'node',table:'nodes',where:{id}},{name:'tenant',table:'tenants',where:{id:actor.scope.tenant}},{name:'member',table:'memberships',where:{id:actor.scope.actor}},{name:'device',table:'devices',where:{id:actor.scope.device}},{name:'space',table:'spaces',where:{id:this.spaceId}},...(s?[{name:'checkout',table:'checkouts' as const,where:{id:s.checkoutId}},{name:'profile',table:'profiles' as const,where:{id:setup!.profileId}}]:[]),...(pending?[{name:'pendingInstance',table:'instances' as const,where:{id:s!.binding.instanceId}},{name:'pendingApproval',table:'audit' as const,where:{id:pendingIntegrationProfileAuditId(actor.scope.actor,id,pending)}},{name:'renewal',table:'audit' as const,idsFrom:{read:'checkout',field:'integration_renewal_audit_id'}}]:[])],apply:(rows,time)=>{
      const one=(name:string):StoredEntity=>{const row=rows.get(name)?.[0];if(!row)throw new HostError('AUTH_REVOKED');return row;},node=one('node'),tenant=one('tenant'),device=one('device'),member=one('member'),space=one('space'),current=Math.max(time,this.now());
      if(actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session&&!original.testAuthorization||node.owner_id!==actor.scope.actor||node.revoked_at!==null||node.draining!==false||hostEnrollmentNeedsReauthorization(node)||tenant.status!=='active'||tenant.quarantined!==false||tenant.authority_id!==original.authorityId||tenant.authority_epoch!==original.authorityEpoch||member.status!=='active'||member.role!=='owner'||device.user_id!==actor.scope.actor||device.revoked_at!==null||!(space.members as string[]).includes(actor.scope.actor)||actor.strongAuthAt>current||!original.testAuthorization&&actor.strongAuthAt+300000<=current)throw new HostError('AUTH_REVOKED');
      if(typeof node.enrollment_public_key!=='string')throw new HostError('CAPABILITY_UNVERIFIED');
      const key=createPublicKey(node.enrollment_public_key);if(key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==node.enrollment_key)throw new HostError('TARGET_CHANGED');
      const facts:IntegrationPairingHostFacts={hostId:node.id,nodeGeneration:decimal(node.generation),resourceFence:decimal(node.resource_fence),trustProfile:identifier(node.trust_profile),hostPublicKey:node.enrollment_public_key,hostFingerprint:String(node.enrollment_key),deviceGeneration:decimal(device.credential_generation),authorityId:String(tenant.authority_id),authorityEpoch:decimal(tenant.authority_epoch),spaceId:space.id};
      if(setup){
        if(integrationDigest(facts)!==integrationDigest(setup.host))throw new HostError('TARGET_CHANGED');
        const checkout=one('checkout'),profile=one('profile'),selection=setup.selection,b=selection.binding,namespace=integrationNamespaceBinding(b),reserveDigest=integrationDigest({setupId:setup.id,profileId:setup.profileId,selection,manifest:setup.input.manifest});
        if(checkout.integration_setup_id!==setup.id||checkout.integration_setup_digest!==reserveDigest||checkout.provisioned!==!!setup.renewalOf||checkout.node_id!==node.id||checkout.space_id!==this.spaceId||checkout.integration_connection_id!==b.connectionId||checkout.native_workspace_id!==selection.workspaceId||checkout.mode!==(namespace?'native_memory_namespace_set':'native_workspace')||checkout.canonical_identity!==(namespace?namespace.target.namespaceSetDigest:b.workspaceIdentities[selection.workspaceId!])||namespace&&canonicalHost(checkout.namespace_identities)!==canonicalHost(namespace.identities)||profile.integration_setup_id!==setup.id||profile.space_id!==this.spaceId||canonicalHost(profile.members)!==canonicalHost([actor.scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||canonicalHost(profile.providers)!==canonicalHost(setup.renewalOf?['octodesk']:[])||canonicalHost(profile.trust_profiles)!==canonicalHost([facts.trustProfile]))throw new HostError('FENCE_STALE');
        if(pending){
          const receipt=one('renewal'),input=receipt.input as {input?:unknown;previous?:{setupId?:string;pendingProfileApproval?:unknown}}|undefined;
          if(rows.get('pendingApproval')!.length||one('pendingInstance').revision!==pending.expectedInstanceRevision||checkout.revision!==String(BigInt(pending.expectedCheckoutRevision)+1n)||receipt.operation!=='integration.connection_renewal_reserved'||receipt.actor_id!==actor.scope.actor||receipt.object_id!==checkout.id||integrationDigest(input?.input??null)!==reserveDigest||input?.previous?.setupId!==setup.approvedIncompleteOf!.setupId||integrationDigest(input?.previous?.pendingProfileApproval??null)!==integrationDigest(pending))throw new HostError('FENCE_STALE');
        }
      }
      original.assertCurrent();return{result:facts,writes:[]};
    }};
  }
  async host(actorInput:IntegrationActor,id:string):Promise<IntegrationPairingHostFacts>{
    const actor=structuredClone(actorInput);await this.identities.assert(actor,true);const{original,database}=this.owner(actor);return database.transact(actor.scope,this.plan(actor,id,original));
  }
  async reserve(actorInput:IntegrationActor,setupInput:IntegrationPairingSetup,assertOriginal:()=>void,predecessor?:{setupId:string;reservationDigest:string;renewal?:true;pendingProfileApproval?:IntegrationPendingProfileApproval}):Promise<void>{
    const actor=structuredClone(actorInput),setup=structuredClone(setupInput);await this.identities.assert(actor,true);const{original,database}=this.owner(actor);
    const facts=await database.transact(actor.scope,this.plan(actor,setup.host.hostId,original));if(integrationDigest(facts)!==integrationDigest(setup.host))throw new HostError('TARGET_CHANGED');
    if(typeof assertOriginal!=='function'||assertOriginal.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    const fenced=personalOwnerExecutionDatabase(this.database,actor,{...original,assertCurrent:()=>{original.assertCurrent();const value:unknown=assertOriginal();if(value!==undefined){if(value instanceof Promise)void value.catch(()=>{});throw new HostError('AUTH_REVOKED');}}}),input={setupId:setup.id,profileId:setup.profileId,selection:setup.selection,manifest:setup.input.manifest},previous=predecessor?{setupId:predecessor.setupId,reservationDigest:predecessor.reservationDigest,...(predecessor.pendingProfileApproval?{pendingProfileApproval:predecessor.pendingProfileApproval}:{})}:null;
    const directory=new IntegrationHostDirectory(fenced,boundedTestDirectoryAuthorization(actor,original,setup,'renewReservedTarget',{input,previous}));
    if(predecessor?.renewal)await directory.renewReservedTarget(actor.scope,setup.host.hostId,input,previous!,actor.strongAuthAt);
    else if(predecessor){const{nodeGeneration,resourceFence,hostPublicKey,hostFingerprint,trustProfile}=setup.host;await directory.recoverReservedTarget(actor.scope,setup.host.hostId,input,predecessor,{nodeGeneration,resourceFence,hostPublicKey,hostFingerprint,trustProfile},actor.strongAuthAt);}
    else await directory.reserveTarget(actor.scope,setup.host.hostId,input,actor.strongAuthAt);
    this.assertReserved(actor,setup);
  }
  assertReserved(actorInput:IntegrationActor,setupInput:IntegrationPairingSetup):void{
    const actor=structuredClone(actorInput),setup=structuredClone(setupInput);this.identities.assertCurrent(actor,true);const{original}=this.owner(actor),read=this.database.readCurrent;
    if(this.database.engine!=='sqlite'||typeof read!=='function'||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    const result:unknown=read.call(this.database,{...actor.scope,observedAt:this.now()},this.plan(actor,setup.host.hostId,original,setup));
    if(!result||typeof result!=='object'||typeof(result as {then?:unknown}).then==='function'||integrationDigest(result)!==integrationDigest(setup.host))throw new HostError('AUTH_REVOKED');
  }
  assertHostCurrent(actorInput:IntegrationActor,setupInput:IntegrationPairingSetup):void{
    const actor=structuredClone(actorInput),setup=structuredClone(setupInput);this.identities.assertCurrent(actor,true);const{original}=this.owner(actor),read=this.database.readCurrent;
    if(this.database.engine!=='sqlite'||typeof read!=='function'||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    const facts=read.call(this.database,{...actor.scope,observedAt:this.now()},this.plan(actor,setup.host.hostId,original));
    if(integrationDigest(facts)!==integrationDigest(setup.host))throw new HostError('TARGET_CHANGED');
  }
}
