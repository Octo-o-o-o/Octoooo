import type {IntegrationPairingCompletionPlacement} from '../adapters/sqlite/personal-integration-pairing-completion-port.js';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationCapabilityManifest} from '@anyvia/contracts/integration';
import type {ExecutionDatabase,TransactionPlan,StoredEntity} from '../modules/execution/ports/database.js';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {IntegrationRegisteredProfile} from '../modules/execution/ports/integration.js';
import {IntegrationHostDirectory} from '../modules/execution/application/integration-host-directory.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {IntegrationPairingSetup} from '../adapters/sqlite/personal-integration-pairing-types.js';
import type {PairingApprovalIntent,PairingProbeIntent,PairingDirectoryEvidence} from '../adapters/sqlite/personal-integration-pairing-completion-types.js';
import type {PersonalIntegrationPairingPlacement} from './personal-integration-pairing-placement.js';
import {personalOwnerExecutionDatabase} from './personal-execution-owner-database.js';
import {boundedTestDirectoryAuthorization} from './personal-integration-test-placement.js';

/** Original scope is checked again at the actual Execution commit, after
 * any queued transaction. Directory facts do not grant Native execution. */
export class PersonalIntegrationPairingCompletionPlacement implements IntegrationPairingCompletionPlacement {
  constructor(private readonly database:ExecutionDatabase,private readonly identities:PersonalIntegrationIdentities,private readonly reserved:PersonalIntegrationPairingPlacement,private readonly assertOriginal:(actor:IntegrationActor,setup:IntegrationPairingSetup)=>void,private readonly now:()=>number=Date.now){}
  private owner(actor:IntegrationActor,setup:IntegrationPairingSetup){
    const fence=this.identities.ownerCommitFence(actor);
    return personalOwnerExecutionDatabase(this.database,actor,{...fence,assertCurrent:()=>{fence.assertCurrent();this.assertOriginal(actor,setup);}});
  }
  private plan(actor:IntegrationActor,setup:IntegrationPairingSetup):TransactionPlan<PairingDirectoryEvidence>{
    const s=setup.selection,b=s.binding,approval=setup.completion?.approval,approvalId=approval?'ip:'+integrationDigest([actor.scope.actor,setup.host.hostId,approval]).slice(7):null;
    return{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:setup.host.hostId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}},{name:'profile',table:'profiles',where:{id:setup.profileId}},{name:'instance',table:'instances',where:{id:b.instanceId}},...(approvalId?[{name:'approval',table:'audit' as const,where:{id:approvalId}}]:[])],apply:rows=>{
      const one=(name:string):StoredEntity=>{const v=rows.get(name)?.[0];if(!v)throw new HostError('FENCE_STALE');return v;},node=one('node'),checkout=one('checkout'),profile=one('profile'),instance=rows.get('instance')?.[0],registered=(instance?.integration_profiles as Record<string,IntegrationRegisteredProfile>|undefined)?.[b.connectionId];
      const reserveDigest=integrationDigest({setupId:setup.id,profileId:setup.profileId,selection:s,manifest:setup.input.manifest});
      if(checkout.integration_setup_id!==setup.id||checkout.integration_setup_digest!==reserveDigest||checkout.node_id!==node.id||checkout.space_id!==s.spaceId||checkout.integration_connection_id!==b.connectionId||checkout.native_workspace_id!==s.workspaceId||checkout.mode!==(s.workspaceId===null?'native_memory_namespace_set':'native_workspace')||checkout.canonical_identity!==(s.workspaceId===null?b.namespaceTarget!.namespaceSetDigest:b.workspaceIdentities[s.workspaceId])||s.workspaceId===null&&canonicalHost(checkout.namespace_identities)!==canonicalHost(b.namespaceIdentities)||profile.integration_setup_id!==setup.id||profile.space_id!==s.spaceId||canonicalHost(profile.members)!==canonicalHost([actor.scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||canonicalHost(profile.trust_profiles)!==canonicalHost([setup.host.trustProfile])||!Array.isArray(profile.providers)||![canonicalHost([]),canonicalHost(['octodesk'])].includes(canonicalHost(profile.providers)))throw new HostError('TARGET_CHANGED');
      if(registered&&(canonicalHost(registered.binding)!==canonicalHost(b)||registered.connectorRevision!==s.connectorRevision||registered.nodeGeneration!==setup.host.nodeGeneration||s.workspaceId!==null&&registered.workspaceCheckouts[s.workspaceId]!==s.checkoutId||instance?.node_id!==node.id||instance.provider!=='octodesk'||instance.manifest_approved!==true||instance.capability_verified!==true))throw new HostError('TARGET_CHANGED');
      const confirmed=rows.get('approval')?.[0];
      if(confirmed&&(confirmed.operation!=='integration.profile_approved'||confirmed.actor_id!==actor.scope.actor||canonicalHost(confirmed.input)!==canonicalHost(approval)||!registered))throw new HostError('FENCE_STALE');
      if(checkout.provisioned!==false&&checkout.provisioned!==true||checkout.provisioned===true&&!registered||profile.providers.length&&checkout.provisioned!==true)throw new HostError('FENCE_STALE');
      const challenge=node.integration_challenge as {nonce:string;expiresAt:number;selection:unknown}|null|undefined,probe=node.integration_probe as {nonce:string;expiresAt:number;selection:unknown;digest:string;manifest:IntegrationCapabilityManifest}|null|undefined;
      // A node can have only one outstanding local probe. Never silently
      // replace another setup's challenge while it is still valid.
      if(challenge&&challenge.expiresAt>this.now()&&canonicalHost(challenge.selection)!==canonicalHost(s))throw new HostError('IDEMPOTENCY_CONFLICT');
      if(probe&&probe.expiresAt>this.now()&&canonicalHost(probe.selection)!==canonicalHost(s))throw new HostError('IDEMPOTENCY_CONFLICT');
      if(probe&&canonicalHost(probe.selection)===canonicalHost(s)&&probe.digest!==integrationDigest({selection:s,manifest:probe.manifest}))throw new HostError('RECEIPT_CONFLICT');
      const result=confirmed?.result as {manifest:IntegrationCapabilityManifest;nodeId:string;instanceId:string;checkoutId:string;spaceId:string}|undefined;
      if(result&&(result.nodeId!==node.id||result.instanceId!==b.instanceId||result.checkoutId!==s.checkoutId||result.spaceId!==s.spaceId||integrationDigest(result.manifest)!==registered?.manifestDigest))throw new HostError('RECEIPT_CONFLICT');
      return{result:{challenge:challenge&&canonicalHost(challenge.selection)===canonicalHost(s)?{nonce:challenge.nonce,expiresAt:challenge.expiresAt}:null,probe:probe&&canonicalHost(probe.selection)===canonicalHost(s)?{nonce:probe.nonce,expiresAt:probe.expiresAt,digest:probe.digest,manifest:structuredClone(probe.manifest)}:null,approval:result?{manifest:structuredClone(result.manifest)}:null,active:!!registered&&checkout.provisioned===true&&canonicalHost(profile.providers)===canonicalHost(['octodesk']),instanceRevision:instance?.revision??null,checkoutRevision:checkout.revision},writes:[]};
    }};
  }
  assertCurrent(actor:IntegrationActor,setup:IntegrationPairingSetup,active:boolean):PairingDirectoryEvidence {
    this.identities.assertCurrent(actor,true);this.reserved.assertHostCurrent(actor,setup);
    const read=this.database.readCurrent;
    if(this.database.engine!=='sqlite'||typeof read!=='function'||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    const value=read.call(this.database,{...actor.scope,observedAt:this.now()},this.plan(actor,setup));
    if(!value||typeof value!=='object'||typeof(value as {then?:unknown}).then==='function'||active&&!(value as PairingDirectoryEvidence).active)throw new HostError('CAPABILITY_UNVERIFIED');
    return value as PairingDirectoryEvidence;
  }
  async inspect(actor:IntegrationActor,setup:IntegrationPairingSetup){
    this.assertCurrent(actor,setup,false);return this.owner(actor,setup).transact(actor.scope,this.plan(actor,setup));
  }
  async beginProbe(actor:IntegrationActor,setup:IntegrationPairingSetup,intent:PairingProbeIntent){
    await this.identities.assert(actor,true);this.assertCurrent(actor,setup,false);
    const input={...intent,setupId:setup.id,...(setup.renewalOf?{renewal:true as const}:{})};
    await new IntegrationHostDirectory(this.owner(actor,setup),boundedTestDirectoryAuthorization(actor,this.identities.ownerCommitFence(actor),setup,'beginPairingProbe',{input:setup.selection,intent:input})).beginPairingProbe(actor.scope,setup.host.hostId,setup.selection,actor.strongAuthAt,input);
  }
  async approve(actor:IntegrationActor,setup:IntegrationPairingSetup,intent:PairingApprovalIntent){
    await this.identities.assert(actor,true);this.assertCurrent(actor,setup,false);
    await new IntegrationHostDirectory(this.owner(actor,setup),boundedTestDirectoryAuthorization(actor,this.identities.ownerCommitFence(actor),setup,'approve',intent)).approve(actor.scope,setup.host.hostId,intent,actor.strongAuthAt);
  }
  async activate(actor:IntegrationActor,setup:IntegrationPairingSetup){
    await this.identities.assert(actor,true);this.assertCurrent(actor,setup,false);
    const input={setupId:setup.id,profileId:setup.profileId,selection:setup.selection};
    await new IntegrationHostDirectory(this.owner(actor,setup),boundedTestDirectoryAuthorization(actor,this.identities.ownerCommitFence(actor),setup,'activateProfile',input)).activateProfile(actor.scope,setup.host.hostId,input,actor.strongAuthAt);
  }
}
