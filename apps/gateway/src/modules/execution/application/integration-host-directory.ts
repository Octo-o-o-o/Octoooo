import {randomUUID} from 'node:crypto';
import {HostError,canonicalHost,closedObject,decimal,identifier,HOST_LIMITS} from '@anyvia/contracts/host';
import {decodeHost2Envelope,decodeIntegrationCapabilities,INTEGRATION_CONTRACT_VERSION,type IntegrationCapabilityManifest} from '@anyvia/contracts/integration';
import {integrationOpaqueToken,integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';
import type {ExecutionDatabase,ReadSet,TxScope,TransactionPlan} from '../ports/database.js';
import {ExecutionUnit,member} from '../domain/transaction.js';
import {hostEnrollmentNeedsReauthorization} from '../domain/host-enrollment.js';
import type {IntegrationRegisteredProfile,IntegrationSourceExecutionIdentity} from '../ports/integration.js';
import type {IntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import type {IntegrationStrongRequest} from '@anyvia/contracts/integration-strong-auth';
import {integrationNamespaceBinding,assertIntegrationNamespaceManifest} from '../domain/integration-namespace-target.js';
import {pendingIntegrationProfileApproval,pendingIntegrationProfileAuditId,type IntegrationPendingProfileApproval} from '../domain/integration-pending-profile-approval.js';

export interface IntegrationHostIdentity {node:string;generation:string;certificateThumbprint:string}
export type IntegrationDirectoryTestOperation='renewReservedTarget'|'beginPairingProbe'|'approve'|'activateProfile';
export interface IntegrationDirectoryTestAuthorization {kind:'bounded_owner_test';assertCurrent(value:{operation:IntegrationDirectoryTestOperation;nodeId:string;scope:TxScope;strongAuthAt:number;input:unknown}):void}
export interface IntegrationProfileSelection {binding:IntegrationConnectionBinding;connectorRevision:string;checkoutId:string;spaceId:string;workspaceId:string|null}
interface Probe {nonce:string;expiresAt:number;selection:IntegrationProfileSelection;manifest:IntegrationCapabilityManifest;digest:string}
interface ProfileApproval {nodeId:string;instanceId:string;checkoutId:string;spaceId:string;manifest:IntegrationCapabilityManifest}
type TransportMetadata=Pick<IntegrationMemoryPrivateRequest,'schemaDigest'|'tenantId'|'actorId'|'deviceId'|'hostId'|'octodeskInstanceId'|'connectionId'|'connectionEpoch'>&{instanceFingerprint?:string;nativeBootId?:string};
const sourceMetadata=(r:IntegrationMemoryPrivateRequest):TransportMetadata=>({schemaDigest:r.schemaDigest,tenantId:r.tenantId,actorId:r.actorId,deviceId:r.deviceId,hostId:r.hostId,octodeskInstanceId:r.octodeskInstanceId,connectionId:r.connectionId,connectionEpoch:r.connectionEpoch,...(r.signer.kind==='native_instance'?{instanceFingerprint:r.signer.instanceFingerprint}:{})});
const strongMetadata=(r:IntegrationStrongRequest):TransportMetadata=>({schemaDigest:r.schemaDigest,...r.ownerMapping.remote,octodeskInstanceId:r.ownerMapping.native.instanceId,instanceFingerprint:r.ownerMapping.native.fingerprint,nativeBootId:r.nativeBootId,connectionId:r.connectionId,connectionEpoch:r.connectionEpoch});
const selectionKeys=['binding','connectorRevision','checkoutId','spaceId','workspaceId'];
/** Facts from the enrolled node belong to the original Execution directory.
 * Registering these facts never creates an invocation grant or Personal permit. */
export class IntegrationHostDirectory {
  constructor(private readonly database:ExecutionDatabase,private readonly testAuthorization?:IntegrationDirectoryTestAuthorization){}
  private run<T>(scope:TxScope,reads:ReadSet[],apply:(unit:ExecutionUnit)=>T){return this.database.transact(scope,{reads:[{name:'tenant',table:'tenants',where:{id:scope.tenant}},...(!scope.service?[{name:'member',table:'memberships',where:{id:scope.actor}},{name:'device',table:'devices',where:{id:scope.device}}] as ReadSet[]:[]),...reads],apply:(rows,time)=>{const u=new ExecutionUnit(rows,scope,time);return{result:apply(u),writes:u.writes};}});}
  private host(u:ExecutionUnit,identity:IntegrationHostIdentity){const node=u.one('node'),tenant=u.one('tenant');if(!u.scope.service||u.scope.actor!==node.id||node.id!==identity.node||node.generation!==identity.generation||node.certificate_thumbprint!==identity.certificateThumbprint||node.revoked_at!==null||tenant.status!=='active'||tenant.quarantined!==false)throw new HostError('AUTH_REVOKED');return node;}
  private owner(u:ExecutionUnit,strongAuthAt:number,testStep?:{operation:IntegrationDirectoryTestOperation;input:unknown}){
    if(u.scope.service||!u.scope.device)throw new HostError('AUTH_REVOKED');member(u,true);const node=u.one('node');
    if(node.owner_id!==u.scope.actor||node.revoked_at!==null||!Number.isSafeInteger(strongAuthAt)||strongAuthAt>u.time)throw new HostError('AUTH_REVOKED');
    if(this.testAuthorization){
      if(this.testAuthorization.kind!=='bounded_owner_test'||!testStep||this.testAuthorization.assertCurrent.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
      const result:unknown=this.testAuthorization.assertCurrent({...testStep,nodeId:node.id,scope:u.scope,strongAuthAt});if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
    }else if(strongAuthAt+300000<=u.time)throw new HostError('AUTH_REVOKED');return node;
  }
  private selection(input:IntegrationProfileSelection){
    closedObject(input,selectionKeys);const b=closedObject(input.binding,['connectionId','tenantId','actorId','deviceId','hostId','instanceId','instanceFingerprint','connectionEpoch','authorityEpoch','workspaceIdentities',...(input.workspaceId===null?['namespaceIdentities','namespaceTarget']:[])]);
    for(const key of ['connectionId','tenantId','actorId','deviceId','hostId'])identifier(b[key]);integrationOpaqueToken(b.instanceId);for(const key of ['connectionEpoch','authorityEpoch'])decimal(b[key]);
    if(!/^sha256:[0-9a-f]{64}$/.test(String(b.instanceFingerprint))||!b.workspaceIdentities||typeof b.workspaceIdentities!=='object'||Array.isArray(b.workspaceIdentities))throw new HostError('INVALID_REQUEST');
    const identities=Object.entries(b.workspaceIdentities);if(identities.length>128)throw new HostError('INVALID_REQUEST');for(const [id,digest]of identities){integrationOpaqueToken(id);if(!/^sha256:[0-9a-f]{64}$/.test(String(digest)))throw new HostError('INVALID_REQUEST');}
    for(const key of ['checkoutId','spaceId'] as const)identifier(input[key]);integrationOpaqueToken(input.connectorRevision);
    if(input.workspaceId===null){const selected=integrationNamespaceBinding(input.binding);if(!selected||selected.target.targetId!==input.checkoutId)throw new HostError('TARGET_CHANGED');}
    else{integrationOpaqueToken(input.workspaceId);if(!identities.length||!Object.hasOwn(b.workspaceIdentities,input.workspaceId))throw new HostError('TARGET_CHANGED');}
    canonicalHost(input);return input;
  }
  /** Reserve the actual typed resource before signing its Native invitation.
   * Unverified public directory facts grant nothing: no instance/profile is
   * enabled here. Real Host probing and Native approval remain mandatory. */
  reserveTarget(scope:TxScope,nodeId:string,input:{setupId:string;profileId:string;selection:IntegrationProfileSelection;manifest:IntegrationCapabilityManifest},strongAuthAt:number){
    input=structuredClone(input);closedObject(input,['setupId','profileId','selection','manifest']);identifier(input.setupId);identifier(input.profileId);this.selection(input.selection);const manifest=decodeIntegrationCapabilities(input.manifest),s=input.selection,namespace=assertIntegrationNamespaceManifest(s.binding,manifest),target=manifest.workspaces.find(w=>w.id===s.workspaceId);
    if(manifest.instanceId!==s.binding.instanceId||manifest.instanceFingerprint!==s.binding.instanceFingerprint||!namespace&&(!target||s.binding.workspaceIdentities[target.id]!==target.canonicalIdentity))throw new HostError('TARGET_CHANGED');
    const digest=integrationDigest(input);
    return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:s.spaceId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}},{name:'profile',table:'profiles',where:{id:input.profileId}}],u=>{
      const node=this.owner(u,strongAuthAt),b=s.binding;if(b.hostId!==node.id||b.tenantId!==scope.tenant||b.actorId!==scope.actor||b.deviceId!==scope.device||b.authorityEpoch!==u.one('tenant').authority_epoch||!(u.one('space').members as string[]).includes(scope.actor))throw new HostError('AUTH_REVOKED');
      const old=u.list('checkout')[0],profile=u.list('profile')[0];
      if(Boolean(old)!==Boolean(profile))throw new HostError('FENCE_STALE');
      if(profile&&(profile.integration_setup_id!==input.setupId||profile.space_id!==s.spaceId||canonicalHost(profile.members)!==canonicalHost([scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||canonicalHost(profile.providers)!==canonicalHost([])||canonicalHost(profile.trust_profiles)!==canonicalHost([String(node.trust_profile)])))throw new HostError('TARGET_CHANGED');
      if(old){if(old.integration_setup_id!==input.setupId||old.integration_setup_digest!==digest||old.node_id!==node.id||old.space_id!==s.spaceId||old.integration_connection_id!==b.connectionId||old.provisioned!==false)throw new HostError('FENCE_STALE');return{checkoutId:old.id,revision:old.revision};}
      u.insert('profiles',{id:input.profileId,revision:'1',space_id:s.spaceId,members:[scope.actor],providers:[],node_pool:[node.id],trust_profiles:[String(node.trust_profile)],integration_setup_id:input.setupId});
      u.insert('checkouts',{id:s.checkoutId,revision:'1',node_id:node.id,space_id:s.spaceId,generation:'1',active_attempt:null,mode:namespace?'native_memory_namespace_set':'native_workspace',integration_connection_id:b.connectionId,native_workspace_id:s.workspaceId,canonical_identity:namespace?namespace.target.namespaceSetDigest:b.workspaceIdentities[s.workspaceId!],...(namespace?{namespace_identities:namespace.identities}:{}),provisioned:false,locality_score:0,integration_setup_id:input.setupId,integration_setup_digest:digest});
      return{checkoutId:s.checkoutId,revision:'1'};
    });
  }
  /** Rebind only a never-provisioned reservation, after Original has retained
   * the signed Native fence and a linked child intent. The enclosing database
   * port must recheck that exact Original intent inside this commit. */
  recoverReservedTarget(scope:TxScope,nodeId:string,input:{setupId:string;profileId:string;selection:IntegrationProfileSelection;manifest:IntegrationCapabilityManifest},previous:{setupId:string;reservationDigest:string},host:{nodeGeneration:string;resourceFence:string;hostPublicKey:string;hostFingerprint:string;trustProfile:string},strongAuthAt:number){
    input=structuredClone(input);previous=structuredClone(previous);host=structuredClone(host);
    closedObject(input,['setupId','profileId','selection','manifest']);closedObject(previous,['setupId','reservationDigest']);closedObject(host,['nodeGeneration','resourceFence','hostPublicKey','hostFingerprint','trustProfile']);
    identifier(input.setupId);identifier(input.profileId);identifier(previous.setupId);decimal(host.nodeGeneration);decimal(host.resourceFence);identifier(host.trustProfile);this.selection(input.selection);
    if(input.setupId===previous.setupId||!/^sha256:[0-9a-f]{64}$/.test(previous.reservationDigest))throw new HostError('INVALID_REQUEST');
    const manifest=decodeIntegrationCapabilities(input.manifest),s=input.selection,b=s.binding,namespace=assertIntegrationNamespaceManifest(b,manifest),digest=integrationDigest(input),auditId='ipr:'+integrationDigest([scope.actor,nodeId,input,previous,host]).slice(7);
    if(manifest.instanceId!==b.instanceId||manifest.instanceFingerprint!==b.instanceFingerprint)throw new HostError('TARGET_CHANGED');
    return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:s.spaceId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}},{name:'profile',table:'profiles',where:{id:input.profileId}},{name:'instance',table:'instances',where:{id:b.instanceId}},{name:'receipt',table:'audit',where:{id:auditId}}],u=>{
      const node=this.owner(u,strongAuthAt),checkout=u.one('checkout'),profile=u.one('profile'),instance=u.list('instance')[0],receipt=u.list('receipt')[0];
      if(node.generation!==host.nodeGeneration||node.resource_fence!==host.resourceFence||node.enrollment_public_key!==host.hostPublicKey||node.enrollment_key!==host.hostFingerprint||node.trust_profile!==host.trustProfile||node.draining!==false||hostEnrollmentNeedsReauthorization(node)||b.hostId!==node.id||b.tenantId!==scope.tenant||b.actorId!==scope.actor||b.deviceId!==scope.device||b.authorityEpoch!==u.one('tenant').authority_epoch||!(u.one('space').members as string[]).includes(scope.actor))throw new HostError('TARGET_CHANGED');
      if(checkout.node_id!==node.id||checkout.space_id!==s.spaceId||checkout.integration_connection_id!==b.connectionId||checkout.native_workspace_id!==s.workspaceId||checkout.mode!==(namespace?'native_memory_namespace_set':'native_workspace')||checkout.canonical_identity!==(namespace?namespace.target.namespaceSetDigest:b.workspaceIdentities[s.workspaceId!])||namespace&&canonicalHost(checkout.namespace_identities)!==canonicalHost(namespace.identities)||checkout.provisioned!==false||checkout.active_attempt!==null||profile.space_id!==s.spaceId||canonicalHost(profile.members)!==canonicalHost([scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||canonicalHost(profile.providers)!==canonicalHost([])||canonicalHost(profile.trust_profiles)!==canonicalHost([host.trustProfile])||(instance?.integration_profiles as Record<string,unknown>|undefined)?.[b.connectionId])throw new HostError('FENCE_STALE');
      const result={checkoutId:checkout.id,setupId:input.setupId,reservationDigest:digest};
      if(checkout.integration_setup_id===input.setupId){
        if(checkout.integration_setup_digest!==digest||profile.integration_setup_id!==input.setupId||!receipt||receipt.operation!=='integration.reservation_rebound'||receipt.actor_id!==scope.actor||canonicalHost(receipt.input)!==canonicalHost({input,previous,host})||canonicalHost(receipt.result)!==canonicalHost(result))throw new HostError('RESTORE_QUARANTINED');return result;
      }
      if(receipt||checkout.integration_setup_id!==previous.setupId||checkout.integration_setup_digest!==previous.reservationDigest||profile.integration_setup_id!==previous.setupId)throw new HostError('FENCE_STALE');
      u.update('checkouts',checkout,{integration_setup_id:input.setupId,integration_setup_digest:digest});u.update('profiles',profile,{integration_setup_id:input.setupId});
      u.insert('audit',{id:auditId,revision:'1',actor_id:scope.actor,operation:'integration.reservation_rebound',object_id:checkout.id,input:{input,previous,host},result,at:u.time});return result;
    });
  }
  /** Enables only placement metadata, after actual Native approval/probe.
   * Original Personal permission and final dispatch remain independent gates. */
  renewReservedTarget(scope:TxScope,nodeId:string,input:{setupId:string;profileId:string;selection:IntegrationProfileSelection;manifest:IntegrationCapabilityManifest},previous:{setupId:string;reservationDigest:string;pendingProfileApproval?:IntegrationPendingProfileApproval},strongAuthAt:number){
    input=structuredClone(input);previous=structuredClone(previous);closedObject(input,['setupId','profileId','selection','manifest']);closedObject(previous,['setupId','reservationDigest',...(previous.pendingProfileApproval?['pendingProfileApproval']:[])]);identifier(input.setupId);identifier(input.profileId);identifier(previous.setupId);this.selection(input.selection);decodeIntegrationCapabilities(input.manifest);
    const pending=previous.pendingProfileApproval?pendingIntegrationProfileApproval(previous.pendingProfileApproval):null,s=input.selection,b=s.binding,digest=integrationDigest(input),auditId='ipr:'+integrationDigest([input.setupId,previous]).slice(7);
    return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:s.spaceId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}},{name:'profile',table:'profiles',where:{id:input.profileId}},{name:'instance',table:'instances',where:{id:b.instanceId}},{name:'receipt',table:'audit',where:{id:auditId}},{name:'effects',table:'effects',where:{checkout_id:s.checkoutId}},...(pending?[{name:'pendingApproval',table:'audit' as const,where:{id:pendingIntegrationProfileAuditId(scope.actor,nodeId,pending)}}]:[])],u=>{
      const node=this.owner(u,strongAuthAt,{operation:'renewReservedTarget',input:{input,previous}}),checkout=u.one('checkout'),profile=u.one('profile'),instance=u.one('instance'),receipt=u.list('receipt')[0],registered=(instance.integration_profiles as Record<string,IntegrationRegisteredProfile>|undefined)?.[b.connectionId];
      if(!registered||canonicalHost(registered.binding)!==canonicalHost(b)||registered.connectorRevision!==s.connectorRevision||registered.workspaceCheckouts[s.workspaceId!]!==s.checkoutId||instance.node_id!==node.id||instance.provider!=='octodesk'||checkout.node_id!==node.id||checkout.space_id!==s.spaceId||checkout.integration_connection_id!==b.connectionId||checkout.native_workspace_id!==s.workspaceId||checkout.mode!=='native_workspace'||checkout.canonical_identity!==b.workspaceIdentities[s.workspaceId!]||checkout.provisioned!==true||checkout.active_attempt!==null||profile.space_id!==s.spaceId||canonicalHost(profile.members)!==canonicalHost([scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||canonicalHost(profile.providers)!==canonicalHost(['octodesk'])||canonicalHost(profile.trust_profiles)!==canonicalHost([String(node.trust_profile)])||b.hostId!==node.id||b.tenantId!==scope.tenant||b.actorId!==scope.actor||b.deviceId!==scope.device||b.authorityEpoch!==u.one('tenant').authority_epoch||!(u.one('space').members as string[]).includes(scope.actor))throw new HostError('TARGET_CHANGED');
      if(u.list('effects').some(e=>String(e.operation).startsWith('integration:')&&(e.state!=='integration_final'||e.integration_calls_settled!==true||e.integration_cost_settled!==true)))throw new HostError('DELIVERY_UNKNOWN');
      // Recheck the exact old intent inside this queued commit. A lost ACK
      // may only read the same D reservation; it never reapplies C's intent.
      if(pending&&(u.list('pendingApproval').length||instance.revision!==pending.expectedInstanceRevision||checkout.revision!==(checkout.integration_setup_id===input.setupId?String(BigInt(pending.expectedCheckoutRevision)+1n):pending.expectedCheckoutRevision)))throw new HostError('FENCE_STALE');
      const result={checkoutId:checkout.id,setupId:input.setupId,reservationDigest:digest};
      if(checkout.integration_setup_id===input.setupId){if(checkout.integration_setup_digest!==digest||profile.integration_setup_id!==input.setupId||!receipt||receipt.operation!=='integration.connection_renewal_reserved'||canonicalHost(receipt.input)!==canonicalHost({input,previous})||canonicalHost(receipt.result)!==canonicalHost(result))throw new HostError('RESTORE_QUARANTINED');return result;}
      if(receipt||checkout.integration_setup_id!==previous.setupId||checkout.integration_setup_digest!==previous.reservationDigest||profile.integration_setup_id!==previous.setupId)throw new HostError('FENCE_STALE');
      u.update('checkouts',checkout,{integration_setup_id:input.setupId,integration_setup_digest:digest,integration_renewal_audit_id:auditId});u.update('profiles',profile,{integration_setup_id:input.setupId});
      u.insert('audit',{id:auditId,revision:'1',actor_id:scope.actor,operation:'integration.connection_renewal_reserved',object_id:checkout.id,input:{input,previous},result,at:u.time});return result;
    });
  }
  activateProfile(scope:TxScope,nodeId:string,input:{setupId:string;profileId:string;selection:IntegrationProfileSelection},strongAuthAt:number){
    input=structuredClone(input);closedObject(input,['setupId','profileId','selection']);identifier(input.setupId);identifier(input.profileId);this.selection(input.selection);const s=input.selection;
    return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}},{name:'profile',table:'profiles',where:{id:input.profileId}},{name:'instance',table:'instances',where:{id:s.binding.instanceId}}],u=>{
      const node=this.owner(u,strongAuthAt,{operation:'activateProfile',input:input}),checkout=u.one('checkout'),profile=u.one('profile'),instance=u.one('instance'),registered=(instance.integration_profiles as Record<string,IntegrationRegisteredProfile>|undefined)?.[s.binding.connectionId];
      if(checkout.integration_setup_id!==input.setupId||checkout.provisioned!==true||checkout.integration_connection_id!==s.binding.connectionId||profile.integration_setup_id!==input.setupId||profile.space_id!==s.spaceId||canonicalHost(profile.members)!==canonicalHost([scope.actor])||canonicalHost(profile.node_pool)!==canonicalHost([node.id])||instance.node_id!==node.id||instance.provider!=='octodesk'||instance.manifest_approved!==true||instance.capability_verified!==true||!registered||canonicalHost(registered.binding)!==canonicalHost(s.binding)||s.binding.actorId!==scope.actor||s.binding.deviceId!==scope.device||s.binding.authorityEpoch!==u.one('tenant').authority_epoch)throw new HostError('CAPABILITY_UNVERIFIED');
      if(!(profile.providers as string[]).includes('octodesk'))u.update('profiles',profile,{providers:['octodesk']});return{profileId:profile.id};
    });
  }
  begin(scope:TxScope,nodeId:string,input:IntegrationProfileSelection,strongAuthAt:number){
    this.selection(input);return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:input.spaceId}}],u=>{const node=this.owner(u,strongAuthAt),b=input.binding;if(b.tenantId!==scope.tenant||b.actorId!==scope.actor||b.deviceId!==scope.device||b.hostId!==node.id||b.authorityEpoch!==u.one('tenant').authority_epoch||!(u.one('space').members as string[]).includes(scope.actor))throw new HostError('AUTH_REVOKED');const challenge={nonce:randomUUID(),expiresAt:u.time+300000,selection:structuredClone(input)};u.update('nodes',node,{integration_challenge:challenge,integration_probe:null});return challenge;});
  }
  /** Pairing uses the nonce persisted by Original before this transaction.
   * Exact retries query/reuse it, and cannot clear an already recorded probe. */
  beginPairingProbe(scope:TxScope,nodeId:string,input:IntegrationProfileSelection,strongAuthAt:number,intent:{setupId:string;nonce:string;expiresAt:number;renewal?:true}){
    input=structuredClone(input);intent=structuredClone(intent);this.selection(input);identifier(intent.setupId);identifier(intent.nonce);
    return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:input.spaceId}},{name:'checkout',table:'checkouts',where:{id:input.checkoutId}},...(intent.renewal?[{name:'renewals',table:'audit' as const,idsFrom:{read:'checkout',field:'integration_renewal_audit_id'}}]:[])],u=>{
      const node=this.owner(u,strongAuthAt,{operation:'beginPairingProbe',input:{input,intent}}),b=input.binding,checkout=u.one('checkout');
      if(b.tenantId!==scope.tenant||b.actorId!==scope.actor||b.deviceId!==scope.device||b.hostId!==node.id||b.authorityEpoch!==u.one('tenant').authority_epoch||!(u.one('space').members as string[]).includes(scope.actor)||checkout.integration_setup_id!==intent.setupId||checkout.integration_connection_id!==b.connectionId||checkout.node_id!==node.id||checkout.provisioned!==!!intent.renewal)throw new HostError('AUTH_REVOKED');
      if(intent.renewal&&!u.list('renewals').some(r=>{const v=(r.input as {input?:{setupId?:string;selection?:unknown}}|undefined)?.input;return r.operation==='integration.connection_renewal_reserved'&&r.object_id===input.checkoutId&&r.actor_id===scope.actor&&v?.setupId===intent.setupId&&integrationDigest(v)===checkout.integration_setup_digest&&canonicalHost(v.selection)===canonicalHost(input);}))throw new HostError('FENCE_STALE');
      if(!Number.isSafeInteger(intent.expiresAt)||intent.expiresAt<=u.time||intent.expiresAt>u.time+300000)throw new HostError('CAPABILITY_UNVERIFIED');
      const old=node.integration_challenge as {nonce:string;expiresAt:number;selection:IntegrationProfileSelection}|null,probe=node.integration_probe as Probe|null;
      if(probe?.nonce===intent.nonce){if(canonicalHost(probe.selection)!==canonicalHost(input)||probe.expiresAt!==intent.expiresAt)throw new HostError('IDEMPOTENCY_CONFLICT');return{nonce:intent.nonce,expiresAt:intent.expiresAt,selection:input};}
      const challenge={nonce:intent.nonce,expiresAt:intent.expiresAt,selection:input};
      if(old?.nonce===intent.nonce){if(canonicalHost(old)!==canonicalHost(challenge))throw new HostError('IDEMPOTENCY_CONFLICT');return challenge;}
      if(old&&old.expiresAt>u.time||probe&&probe.expiresAt>u.time)throw new HostError('IDEMPOTENCY_CONFLICT');
      u.update('nodes',node,{integration_challenge:challenge,integration_probe:null});return challenge;
    });
  }
  challenge(scope:TxScope,identity:IntegrationHostIdentity){return this.run(scope,[{name:'node',table:'nodes',where:{id:identity.node}}],u=>{const node=this.host(u,identity),challenge=node.integration_challenge as {nonce:string;expiresAt:number;selection:IntegrationProfileSelection}|undefined;if(!challenge||challenge.expiresAt<=u.time)throw new HostError('CAPABILITY_UNVERIFIED');return challenge;});}
  record(scope:TxScope,identity:IntegrationHostIdentity,input:{nonce:string;selection:IntegrationProfileSelection;manifest:IntegrationCapabilityManifest;digest:string}){
    closedObject(input,['nonce','selection','manifest','digest']);this.selection(input.selection);const manifest=decodeIntegrationCapabilities(input.manifest);if(input.digest!==integrationDigest({selection:input.selection,manifest}))throw new HostError('INVALID_REQUEST');
    return this.run(scope,[{name:'node',table:'nodes',where:{id:identity.node}}],u=>{const node=this.host(u,identity),challenge=node.integration_challenge as {nonce:string;expiresAt:number;selection:IntegrationProfileSelection}|undefined,b=input.selection.binding;
      const namespace=assertIntegrationNamespaceManifest(input.selection.binding,manifest);
      if(!challenge||challenge.nonce!==input.nonce||challenge.expiresAt<=u.time||canonicalHost(challenge.selection)!==canonicalHost(input.selection)||manifest.instanceId!==b.instanceId||manifest.instanceFingerprint!==b.instanceFingerprint||(!namespace&&!manifest.workspaces.some(w=>w.id===input.selection.workspaceId&&w.canonicalIdentity===b.workspaceIdentities[w.id]))||manifest.workspaces.some(w=>Object.hasOwn(b.workspaceIdentities,w.id)&&w.canonicalIdentity!==b.workspaceIdentities[w.id])||Object.keys(b.workspaceIdentities).some(id=>!manifest.workspaces.some(w=>w.id===id)))throw new HostError('CAPABILITY_UNVERIFIED');
      const probe:Probe={...input,expiresAt:challenge.expiresAt};u.update('nodes',node,{integration_challenge:null,integration_probe:probe});return{recorded:true as const,digest:input.digest};});
  }
  approve(scope:TxScope,nodeId:string,input:{digest:string;expectedInstanceRevision:string|null;expectedCheckoutRevision:string|null},strongAuthAt:number):Promise<ProfileApproval>{
    closedObject(input,['digest','expectedInstanceRevision','expectedCheckoutRevision']);if(!/^sha256:[0-9a-f]{64}$/.test(input.digest))throw new HostError('INVALID_REQUEST');if(input.expectedInstanceRevision!==null)decimal(input.expectedInstanceRevision);if(input.expectedCheckoutRevision!==null)decimal(input.expectedCheckoutRevision);
    // The probe supplies only IDs for transaction-consistent reads. Its complete
    // digest and lifetime are checked again inside the committing transaction.
    const approvalId='ip:'+integrationDigest([scope.actor,nodeId,input]).slice(7);
    return this.database.transact(scope,{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:nodeId}},{name:'approval',table:'audit',where:{id:approvalId}}],apply:rows=>({result:{probe:rows.get('node')![0]?.integration_probe as Probe|undefined,receipt:rows.get('approval')![0]},writes:[]})}).then(({probe:probed,receipt})=>{
      if(receipt)return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}}],u=>{this.owner(u,strongAuthAt,{operation:'approve',input:input});if(receipt.operation!=='integration.profile_approved'||receipt.actor_id!==scope.actor||canonicalHost(receipt.input)!==canonicalHost(input))throw new HostError('IDEMPOTENCY_CONFLICT');return receipt.result as ProfileApproval;});
      if(!probed||probed.digest!==input.digest)throw new HostError('CAPABILITY_UNVERIFIED');const s=probed.selection;
      return this.run(scope,[{name:'node',table:'nodes',where:{id:nodeId}},{name:'space',table:'spaces',where:{id:s.spaceId}},{name:'instance',table:'instances',where:{id:s.binding.instanceId}},{name:'checkout',table:'checkouts',where:{id:s.checkoutId}}],u=>{
        const node=this.owner(u,strongAuthAt,{operation:'approve',input:input}),probe=node.integration_probe as Probe|undefined;if(!probe||probe.digest!==input.digest||probe.expiresAt<=u.time||canonicalHost(probe)!==canonicalHost(probed)||s.binding.authorityEpoch!==u.one('tenant').authority_epoch||s.binding.actorId!==scope.actor||s.binding.deviceId!==scope.device||!(u.one('space').members as string[]).includes(scope.actor))throw new HostError('CAPABILITY_UNVERIFIED');
        const old=u.list('instance')[0],checkout=u.list('checkout')[0];if((old?.revision??null)!==input.expectedInstanceRevision||(checkout?.revision??null)!==input.expectedCheckoutRevision)throw new HostError('FENCE_STALE');
        const namespace=assertIntegrationNamespaceManifest(s.binding,probe.manifest);
        if(old&&(old.provider!=='octodesk'||old.node_id!==node.id||old.account_owner!==node.owner_id)||checkout&&(checkout.mode!==(namespace?'native_memory_namespace_set':'native_workspace')||checkout.node_id!==node.id||checkout.space_id!==s.spaceId||checkout.integration_connection_id!==s.binding.connectionId||(!namespace&&checkout.native_workspace_id!==s.workspaceId)))throw new HostError('TARGET_CHANGED');
        const profiles=structuredClone((old?.integration_profiles??{}) as Record<string,IntegrationRegisteredProfile>),prior=profiles[s.binding.connectionId];
        if(prior&&(BigInt(prior.binding.connectionEpoch)>BigInt(s.binding.connectionEpoch)||prior.binding.actorId!==s.binding.actorId||prior.binding.deviceId!==s.binding.deviceId))throw new HostError('FENCE_STALE');
        if(prior&&prior.binding.connectionEpoch===s.binding.connectionEpoch&&canonicalHost(prior.binding)!==canonicalHost(s.binding))throw new HostError('FENCE_STALE');
        profiles[s.binding.connectionId]={binding:s.binding,manifest:probe.manifest,manifestDigest:integrationDigest(probe.manifest),nodeGeneration:String(node.generation),connectorRevision:s.connectorRevision,workspaceCheckouts:s.workspaceId===null?{}:{...(prior?.workspaceCheckouts??{}),[s.workspaceId]:s.checkoutId},approvedAt:u.time};
        const facts={node_id:node.id,account_owner:node.owner_id,provider:'octodesk',connector_revision:s.connectorRevision,manifest_approved:true,capability_verified:true,operations:[],runtime_profile:'native-integration',context_trace_complete:false,cost_enforceable:probe.manifest.capabilities.hardBudget==='enforced',integration_profiles:profiles};
        if(old)u.update('instances',old,facts);else u.insert('instances',{id:s.binding.instanceId,revision:'1',...facts});
        const native={node_id:node.id,space_id:s.spaceId,generation:checkout?.generation??'1',active_attempt:null,mode:namespace?'native_memory_namespace_set':'native_workspace',integration_connection_id:s.binding.connectionId,native_workspace_id:s.workspaceId,canonical_identity:namespace?namespace.target.namespaceSetDigest:s.binding.workspaceIdentities[s.workspaceId!],...(namespace?{namespace_identities:namespace.identities}:{}),provisioned:true,locality_score:0};
        if(checkout)u.update('checkouts',checkout,native);else u.insert('checkouts',{id:s.checkoutId,revision:'1',...native});u.update('nodes',node,{integration_probe:null});const result={nodeId:node.id,instanceId:s.binding.instanceId,checkoutId:s.checkoutId,spaceId:s.spaceId,manifest:probe.manifest};u.insert('audit',{id:approvalId,revision:'1',actor_id:scope.actor,operation:'integration.profile_approved',object_id:s.binding.instanceId,input,result,at:u.time});return result;
      });
    });
  }
  hello(scope:TxScope,identity:IntegrationHostIdentity,input:unknown){
    const envelope=decodeHost2Envelope(input);const body=closedObject(envelope.body,['tenantId','hostId','bootId','contractVersion','schemaDigest','manifestDigest','protocols']);
    return this.run(scope,[{name:'node',table:'nodes',where:{id:identity.node}},{name:'instances',table:'instances',where:{node_id:identity.node}}],u=>{const node=this.host(u,identity);if(envelope.kind!=='hello'||envelope.ticket!==null||envelope.stream.sequence!=='0'||envelope.stream.epoch!==envelope.connectionEpoch||envelope.connectionEpoch==='0'||envelope.connectionEpoch!==node.connection_epoch||body.tenantId!==scope.tenant||body.hostId!==node.id||body.bootId!==node.boot_id||body.contractVersion!==INTEGRATION_CONTRACT_VERSION||body.manifestDigest!==node.connected_manifest_digest||!(body.protocols as string[]).includes('anyvia.host/2')||new Set(body.protocols as string[]).size!==(body.protocols as string[]).length||!u.list('instances').some(instance=>instance.provider==='octodesk'&&Object.values((instance.integration_profiles??{}) as Record<string,IntegrationRegisteredProfile>).some(profile=>profile.manifest.schemaDigest===body.schemaDigest))||Number(node.last_seen_at)+HOST_LIMITS.staleMs<=u.time)throw new HostError('FENCE_STALE');
      const negotiated={protocol:envelope.protocol,encoding:envelope.encoding,connectionEpoch:envelope.connectionEpoch,streamId:envelope.stream.id,bootId:body.bootId,contractVersion:body.contractVersion};const old=node.integration_transport;if(old&&canonicalHost(old)===canonicalHost(negotiated))return negotiated;u.update('nodes',node,{integration_transport:negotiated});return negotiated;
    });
  }
  /** Current transport facts only. Source policy still belongs to the
   * original Personal authorizer; an enrolled Host is never a data grant. */
  sourceTransport(scope:TxScope,identity:IntegrationHostIdentity,epoch:string,request:IntegrationMemoryPrivateRequest,expected?:Readonly<IntegrationSourceExecutionIdentity>){
    return this.database.transact(scope,this.transportPlan(scope,identity,epoch,sourceMetadata(request),expected));
  }
  /** This call is synchronous and occurs after the LAST await. A preceding
   * successful Promise never authorizes the subsequent Source byte write. */
  sourceTransportNow(scope:TxScope,identity:IntegrationHostIdentity,epoch:string,request:IntegrationMemoryPrivateRequest,expected:Readonly<IntegrationSourceExecutionIdentity>){
    const read=this.database.readCurrent;if(!read||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    if(read.call(this.database,scope,this.transportPlan(scope,identity,epoch,sourceMetadata(request),expected))!==undefined)throw new HostError('AUTH_REVOKED');
  }
  strongTransport(scope:TxScope,identity:IntegrationHostIdentity,epoch:string,request:IntegrationStrongRequest,expected?:Readonly<IntegrationSourceExecutionIdentity>){return this.database.transact(scope,this.transportPlan(scope,identity,epoch,strongMetadata(request),expected));}
  strongTransportNow(scope:TxScope,identity:IntegrationHostIdentity,epoch:string,request:IntegrationStrongRequest,expected:Readonly<IntegrationSourceExecutionIdentity>){
    const read=this.database.readCurrent;if(!read||read.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    if(read.call(this.database,scope,this.transportPlan(scope,identity,epoch,strongMetadata(request),expected))!==undefined)throw new HostError('AUTH_REVOKED');
  }
  private transportPlan(scope:TxScope,identity:IntegrationHostIdentity,epoch:string,request:TransportMetadata,expected?:Readonly<IntegrationSourceExecutionIdentity>):TransactionPlan<void>{
    scope=structuredClone(scope);identity=structuredClone(identity);request=structuredClone(request);expected=expected?structuredClone(expected):undefined;
    decimal(epoch);
    return{readOnly:true,reads:[{name:'tenant',table:'tenants',where:{id:scope.tenant}},{name:'node',table:'nodes',where:{id:identity.node}},{name:'instance',table:'instances',where:{id:request.octodeskInstanceId}},{name:'sourceMember',table:'memberships',where:{id:request.actorId}},{name:'sourceDevice',table:'devices',where:{id:request.deviceId}}],apply:(rows,time)=>{
      const u=new ExecutionUnit(rows,scope,time);
      const node=this.host(u,identity),instance=u.one('instance'),actor=u.one('sourceMember'),device=u.one('sourceDevice'),tenant=u.one('tenant'),transport=node.integration_transport as {protocol?:string;connectionEpoch?:string;bootId?:string;contractVersion?:string}|undefined,profile=(instance.integration_profiles as Record<string,IntegrationRegisteredProfile>|undefined)?.[request.connectionId],b=profile?.binding;
      if(actor.user_id!==request.actorId||actor.status!=='active'||actor.role==='viewer'||device.user_id!==request.actorId||device.revoked_at!==null)throw new HostError('AUTH_REVOKED');
      if(expected&&(expected.tenantId!==request.tenantId||expected.actorId!==request.actorId||expected.deviceId!==request.deviceId||expected.deviceGeneration!==device.credential_generation||expected.authorityId!==tenant.authority_id||expected.authorityEpoch!==tenant.authority_epoch))throw new HostError('AUTH_REVOKED');
      if(request.tenantId!==scope.tenant||request.hostId!==identity.node||epoch==='0'||epoch!==node.connection_epoch||Number(node.last_seen_at)+HOST_LIMITS.staleMs<=u.time||!transport||transport.protocol!=='anyvia.host/2'||transport.connectionEpoch!==epoch||transport.bootId!==node.boot_id||transport.contractVersion!==INTEGRATION_CONTRACT_VERSION||instance.node_id!==identity.node||instance.provider!=='octodesk'||!profile||profile.nodeGeneration!==identity.generation||profile.manifest.schemaDigest!==request.schemaDigest||!b||b.authorityEpoch!==u.one('tenant').authority_epoch)throw new HostError('AUTH_REVOKED');
      for(const field of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId'] as const)if(b[field]!==request[field])throw new HostError('AUTH_REVOKED');
      if(b.instanceId!==request.octodeskInstanceId||request.instanceFingerprint!==undefined&&b.instanceFingerprint!==request.instanceFingerprint||request.nativeBootId!==undefined&&profile.manifest.bootId!==request.nativeBootId)throw new HostError('AUTH_REVOKED');
      return{result:undefined,writes:[]};
    }};
  }
}
