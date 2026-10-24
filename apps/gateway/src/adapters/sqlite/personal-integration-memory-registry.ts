import type Database from 'better-sqlite3';
import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest,integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import {assertIntegrationMemoryReceiver,type IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import {decodeIntegrationCapabilities} from '@anyvia/contracts/integration';
import type {IntegrationMemoryAuthorityReceipt} from '@anyvia/contracts/integration-memory-authority';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {DataPrincipal,DataPrincipalRegistry} from './data-access-types.js';
import type {IntegrationActor,IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import type {OriginalIntegrationMemoryDirectory,OriginalIntegrationMemoryAuthorityDirectory} from '../../modules/personal/ports/integration-memory.js';
import {assertOriginalAuthorityReceiver} from './personal-integration-memory-authority-receiver.js';

interface RecipientStop {
  operationId:string;payloadDigest:string;state:'required'|'unknown'|'confirmed';createdAt:number;
  expectedRegistrationRevision:number;
  connectionId:string;connectionEpoch:string;registeredRecipientId:string;recipientRevision:string;configurationEpoch:string;
  reason:'configuration_replaced'|'revoked';
}
interface RecipientRegistration {
  format:'anyvia.personal.integration-memory-recipient/1';id:string;revision:number;state:'active'|'revoked';
  connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;
  originalScopeGrantId:string;spaceId:string;receiver:IntegrationMemoryReceiverRegistration;receiverDigest:string;
  sourceOperationId:string;sourceReceiptDigest:string;approvedAt:number;
  sourceAuthority?:IntegrationMemoryAuthorityReceipt;
  stops:RecipientStop[];
}
const equal=(left:unknown,right:unknown)=>integrationDigest(left)===integrationDigest(right);
const principalPrefix='octodesk-memory:';
const objectPrefix='integration-memory-receiver:';

/** Trusted recipient metadata in the ORIGINAL Personal vault. This registry
 * grants no data/action permission. Every use still needs original DataAccess,
 * original scope, current Native policy and a fresh independent Recovery head. */
export class PersonalIntegrationMemoryRegistry implements DataPrincipalRegistry {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly actors:IntegrationActorAuthority,private readonly native:OriginalIntegrationMemoryDirectory,private readonly now:()=>number=Date.now,private readonly authorities?:OriginalIntegrationMemoryAuthorityDirectory){
    if(!vault.usesDatabase(db)||!dispatch.usesDatabase(db))throw new HostError('TENANT_MISMATCH');
  }
  assertOwnerConnection(actor:IntegrationActor,c:IntegrationConnectionReference):void{
    this.vault.withObservedTime(time=>this.db.transaction(()=>{
      if(actor.originalScopeGrantId||c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
      const current=this.scope({connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,originalScopeGrantId:c.originalScopeRef,spaceId:c.personalSpaceId},time);
      if(!equal(c,current))throw new HostError('FENCE_STALE');
    }).immediate(),this.now);
  }
  assertOwnerRevocationTarget(actor:IntegrationActor,c:IntegrationConnectionReference,id:string,expectedRevision:number):void{
    const v=this.get(id);if(v.connectionId!==c.connectionId||v.tenantId!==actor.scope.tenant||v.actorId!==actor.scope.actor||v.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
    if(v.revision!==expectedRevision)throw new HostError('FENCE_STALE');
  }
  usesDatabase(db:Database.Database){return this.db===db;}
  private id(connectionId:string,recipientId:string){return principalPrefix+integrationDigest([connectionId,recipientId]).slice(7);}
  private object(id:string){if(!new RegExp('^'+principalPrefix+'[a-f0-9]{64}$').test(id))throw new HostError('INVALID_REQUEST');return objectPrefix+id.slice(principalPrefix.length);}
  private get(id:string):RecipientRegistration {
    const item=this.vault.readServiceObject<RecipientRegistration>('integration',this.object(id)),value=item?.value;
    if(!item||!value||value.format!=='anyvia.personal.integration-memory-recipient/1'||value.id!==id||value.id!==this.id(value.connectionId,value.receiver.registeredRecipientId)||value.revision!==item.revision||!Number.isSafeInteger(value.revision)||value.revision<1||!['active','revoked'].includes(value.state)||value.receiverDigest!==integrationDigest(value.receiver))throw new HostError('AUTH_REVOKED');
    this.vault.assertIntegrationMemoryMetadata(this.object(id),item.revision,value);
    return value;
  }
  private scope(value:Pick<RecipientRegistration,'connectionId'|'connectionEpoch'|'tenantId'|'actorId'|'deviceId'|'originalScopeGrantId'|'spaceId'>,time:number):IntegrationConnectionReference {
    const c=this.native.connection(value.connectionId),grant=this.dispatch.inspectGrant(value.originalScopeGrantId),scope=grant.integrationScope;
    decodeIntegrationCapabilities(c.manifest);
    if(!scope||!grant.active||grant.expiresAt<=time||c.state!=='active'||c.connectionId!==value.connectionId||c.connectionEpoch!==value.connectionEpoch||c.tenantId!==value.tenantId||c.actorId!==value.actorId||c.deviceId!==value.deviceId||c.personalSpaceId!==value.spaceId||c.originalScopeRef!==value.originalScopeGrantId||scope.connectionId!==c.connectionId||scope.connectionEpoch!==c.connectionEpoch||scope.tenantId!==c.tenantId||scope.actorId!==c.actorId||scope.deviceId!==c.deviceId||scope.hostId!==c.hostId||scope.instanceId!==c.instanceId||scope.personalSpaceId!==c.personalSpaceId||scope.executionSpaceId!==c.execution.spaceId||scope.authorityEpoch!==c.authorityEpoch||scope.hostFingerprint!==c.approval.hostFingerprint||scope.instanceFingerprint!==c.manifest.instanceFingerprint||c.manifest.instanceId!==c.instanceId||c.approval.instanceFingerprint!==scope.instanceFingerprint||c.approval.octodeskInstanceId!==c.instanceId||c.approval.connectionId!==c.connectionId||c.approval.connectionEpoch!==c.connectionEpoch||c.approval.tenantId!==c.tenantId||c.approval.actorId!==c.actorId||c.approval.deviceId!==c.deviceId||c.approval.hostId!==c.hostId||c.approval.grantRef!==grant.id||c.approval.grantExpiresAt<=time)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(scope.expected);
    if(this.vault.status().restoreQuarantined)throw new HostError('RESTORE_QUARANTINED');
    return c;
  }
  private receiver(c:IntegrationConnectionReference,input:IntegrationMemoryReceiverRegistration,time:number,sourceAuthority?:IntegrationMemoryAuthorityReceipt):IntegrationMemoryReceiverRegistration {
    const receiver=assertIntegrationMemoryReceiver(input,time),subject=receiver.subject;
    const scope=this.dispatch.inspectGrant(c.originalScopeRef).integrationScope;
    if(sourceAuthority){if(!scope)throw new HostError('AUTH_REVOKED');return assertOriginalAuthorityReceiver(c,scope,receiver,sourceAuthority,time);}
    // Pairing selects model IDs; Native allocates receiver UUIDs afterwards.
    // The exact receiver is approved here from an original directory receipt,
    // never from caller-supplied metadata. It still grants no DataAccess use.
    if(!scope||!scope.operations.includes('memory.resolveRecipients')||!c.approval.operations.includes('memory.resolveRecipients'))throw new HostError('AUTH_REVOKED');
    if(receiver.binding.kind==='native_model'&&(!scope.receivers.includes(receiver.binding.target.modelId)||!c.approval.receivers.includes(receiver.binding.target.modelId)))throw new HostError('AUTH_REVOKED');
    if(receiver.purposes.some(purpose=>!scope.purposes.includes(purpose)||!c.approval.purposes.includes(purpose)))throw new HostError('AUTH_REVOKED');
    if(subject.kind==='native'){
      if(subject.instanceId!==c.instanceId||subject.instanceFingerprint!==c.manifest.instanceFingerprint||subject.instanceFingerprint!==c.approval.instanceFingerprint||!scope.workspaces.some(workspace=>equal(workspace,subject.workspace))||!c.approval.workspaces.some(workspace=>equal(workspace,subject.workspace))||!c.manifest.workspaces.some(workspace=>equal(workspace,subject.workspace)))throw new HostError('WORKSPACE_CHANGED');
    }else if(!scope.namespaces.some(namespace=>equal(namespace,subject.namespace))||!c.approval.namespaces.some(namespace=>equal(namespace,subject.namespace)))throw new HostError('AUTH_REVOKED');
    if(receiver.binding.kind==='native_host'&&(receiver.binding.hostId!==c.hostId||receiver.binding.connectionId!==c.connectionId||receiver.binding.connectionEpoch!==c.connectionEpoch||receiver.binding.deviceId!==c.deviceId||receiver.binding.hostPublicKeyFingerprint!==c.approval.hostFingerprint))throw new HostError('TARGET_CHANGED');
    return receiver;
  }
  /** Strong operator approval names an original operation/recipient only.
   * Content, keys and receiver identity are loaded from that Native receipt. */
  /** Original write evidence only. A no-op has no new revision/receipt and
   * cannot confirm a lost Owner call. No Native request is made here. */
  ownerApprovalReceipt(actor:IntegrationActor,input:{connectionId:string;operationId:string;registeredRecipientId:string;expectedRevision:number},fromAuthority:boolean,connectionDigest:string){
    if(!this.db.inTransaction||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.actors,actor,false);
    const id=this.id(input.connectionId,input.registeredRecipientId);
    if(!this.vault.readServiceObject('integration',this.object(id)))return null;
    const value=this.get(id),c=this.native.connection(input.connectionId);
    if(value.connectionId!==input.connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
    if(integrationDigest(c)!==connectionDigest||value.connectionEpoch!==c.connectionEpoch||value.originalScopeGrantId!==c.originalScopeRef||value.spaceId!==c.personalSpaceId)return null;
    if(value.state!=='active'||value.revision!==input.expectedRevision+1||value.sourceOperationId!==input.operationId||!!value.sourceAuthority!==fromAuthority)return null;
    if(!/^sha256:[a-f0-9]{64}$/.test(value.sourceReceiptDigest))throw new HostError('RESTORE_QUARANTINED');
    return this.public(value);
  }
  /** Retained stop evidence survives later receiver re-registration. */
  ownerRevocationReceipt(actor:IntegrationActor,connectionId:string,input:{id:string;operationId:string;expectedRevision:number}){
    if(!this.db.inTransaction||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.actors,actor,false);
    const value=this.get(input.id);
    if(value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
    const matches=value.stops.filter(stop=>stop.operationId===input.operationId);if(!matches.length)return null;
    if(matches.length!==1)throw new HostError('RESTORE_QUARANTINED');const stop=matches[0]!;
    if(stop.reason!=='revoked'||stop.expectedRegistrationRevision!==input.expectedRevision)throw new HostError('IDEMPOTENCY_CONFLICT');
    const target={connectionId:stop.connectionId,connectionEpoch:stop.connectionEpoch,registeredRecipientId:stop.registeredRecipientId,recipientRevision:stop.recipientRevision,configurationEpoch:stop.configurationEpoch,reason:stop.reason};
    if(stop.connectionId!==connectionId||stop.payloadDigest!==integrationDigest({target,expectedRegistrationRevision:stop.expectedRegistrationRevision})||stop.expectedRegistrationRevision>=value.revision)throw new HostError('RESTORE_QUARANTINED');
    return this.revocationReceipt(input.id,stop);
  }
  approve(actor:IntegrationActor,input:{connectionId:string;operationId:string;registeredRecipientId:string;expectedRevision:number}) {return this.approveMetadata(actor,input,false);}
  approveAuthority(actor:IntegrationActor,input:{connectionId:string;operationId:string;registeredRecipientId:string;expectedRevision:number}) {return this.approveMetadata(actor,input,true);}
  private async approveMetadata(actor:IntegrationActor,input:{connectionId:string;operationId:string;registeredRecipientId:string;expectedRevision:number},fromAuthority:boolean) {
    actor=structuredClone(actor);input=structuredClone(input);
    for(const value of [input.connectionId,input.operationId])identifier(value);
    integrationOpaqueToken(input.registeredRecipientId);
    if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)throw new HostError('INVALID_REQUEST');
    await this.actors.assert(actor,true);
    let evidence:Awaited<ReturnType<OriginalIntegrationMemoryDirectory['recipients']>>&{sourceAuthority?:IntegrationMemoryAuthorityReceipt};
    if(fromAuthority){
      if(!this.authorities)throw new HostError('CAPABILITY_UNVERIFIED');
      const current=await this.authorities.authority(actor,input.connectionId,input.operationId);
      if(current.state.state!=='active'||!current.state.receipt)throw new HostError('AUTH_REVOKED');
      evidence=structuredClone({...current,receivers:current.state.receipt.registration.receiverRegistrations,sourceAuthority:current.state.receipt});
    }else evidence=structuredClone(await this.native.recipients(actor,input.connectionId,input.operationId));
    await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time||evidence.operationId!==input.operationId||!Number.isSafeInteger(evidence.receivedAt)||evidence.receivedAt>time||evidence.receivedAt<time-30000||!/^sha256:[a-f0-9]{64}$/.test(evidence.receiptDigest))throw new HostError('AUTH_REVOKED');
      const c=evidence.connection;
      if(c.connectionId!==input.connectionId||c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device||actor.originalScopeGrantId)throw new HostError('TENANT_MISMATCH');
      const base={connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,originalScopeGrantId:c.originalScopeRef,spaceId:c.personalSpaceId};
      const current=this.scope(base,time);if(!equal(current,c))throw new HostError('FENCE_STALE');
      const candidates=evidence.receivers.filter(receiver=>receiver.registeredRecipientId===input.registeredRecipientId);
      if(candidates.length!==1)throw new HostError('AUTH_REVOKED');
      const receiver=this.receiver(c,candidates[0]!,time,evidence.sourceAuthority),id=this.id(c.connectionId,receiver.registeredRecipientId),object=this.object(id),old=this.vault.readServiceObject<RecipientRegistration>('integration',object);
      if((old?.revision??0)!==input.expectedRevision)throw new HostError('FENCE_STALE');
      const previous=old?this.get(id):null;
      if(previous?.state==='active'&&Object.entries(base).every(([key,value])=>equal(previous[key as keyof typeof base],value))&&equal(previous.receiver,receiver)&&equal(previous.sourceAuthority??null,evidence.sourceAuthority??null))return this.public(previous);
      const stops=previous?structuredClone(previous.stops):[];
      if(previous)stops.push(this.stop(previous,'configuration_replaced','memory-receiver-change:'+id.slice(principalPrefix.length)+':'+(previous.revision+1),time));
      // Leave a slot for immediate local revocation even while old cleanup is
      // unknown. A further configuration edit must first reconcile that work.
      if(stops.filter(stop=>stop.state!=='confirmed').length>7)throw new HostError('DELIVERY_UNKNOWN');
      const value:RecipientRegistration={format:'anyvia.personal.integration-memory-recipient/1',id,revision:(old?.revision??0)+1,state:'active',...base,receiver:structuredClone(receiver),receiverDigest:integrationDigest(receiver),sourceOperationId:input.operationId,sourceReceiptDigest:evidence.receiptDigest,approvedAt:time,stops,...(evidence.sourceAuthority?{sourceAuthority:structuredClone(evidence.sourceAuthority)}:{})};
      this.vault.writeServiceObject('integration',object,value.revision,value);
      this.vault.recordIntegrationMemoryMetadata(object,actor.ownerBoundary);
      return this.public(value);
    }).immediate(),this.now);
  }
  private stop(value:RecipientRegistration,reason:RecipientStop['reason'],operationId:string,time:number):RecipientStop {
    const target={connectionId:value.connectionId,connectionEpoch:value.connectionEpoch,registeredRecipientId:value.receiver.registeredRecipientId,recipientRevision:value.receiver.revision,configurationEpoch:value.receiver.configurationEpoch,reason};
    return{...target,expectedRegistrationRevision:value.revision,operationId,payloadDigest:integrationDigest({target,expectedRegistrationRevision:value.revision}),state:'required',createdAt:time};
  }
  private revocationReceipt(id:string,stop:RecipientStop){return{accepted:true as const,operationId:stop.operationId,payloadDigest:stop.payloadDigest,registrationId:id,revokedAtRevision:stop.expectedRegistrationRevision+1,stopIntentRecorded:true as const,nativeStopConfirmed:false as const};}
  private public(value:RecipientRegistration){return{id:value.id,revision:value.revision,state:value.state,registeredRecipientId:value.receiver.registeredRecipientId,connectionId:value.connectionId,sourceOperationId:value.sourceOperationId,receiver:structuredClone(value.receiver),stops:structuredClone(value.stops)};}
  private principal(value:RecipientRegistration,c:IntegrationConnectionReference):DataPrincipal {
    return{id:value.id,revision:value.revision,locality:'remote',providerId:'octodesk',installationId:c.instanceId,hostKeyId:c.approval.hostFingerprint,hostId:c.hostId,connectionId:c.connectionId,sessionId:value.receiver.registeredRecipientId,audience:'octodesk-integration-memory'};
  }
  resolve(id:string):DataPrincipal {
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const value=this.get(id);if(value.state!=='active')throw new HostError('AUTH_REVOKED');
      const c=this.scope(value,time);this.receiver(c,value.receiver,time,value.sourceAuthority);return this.principal(value,c);
    }).immediate(),this.now);
  }
  registered(id:string):{principal:DataPrincipal;receiver:IntegrationMemoryReceiverRegistration;connection:IntegrationConnectionReference;sourceAuthority?:IntegrationMemoryAuthorityReceipt} {
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{const value=this.get(id),principal=this.resolve(id),c=this.scope(value,time);return{principal,receiver:structuredClone(value.receiver),connection:structuredClone(c),...(value.sourceAuthority?{sourceAuthority:structuredClone(value.sourceAuthority)}:{})};}).immediate(),this.now);
  }
  /** Internal lookup of an already strongly approved Native identity. The
   * incoming receiver UUID cannot install metadata or become a data grant. */
  registeredForNative(connectionId:string,registeredRecipientId:string){
    identifier(connectionId);integrationOpaqueToken(registeredRecipientId);return this.registered(this.id(connectionId,registeredRecipientId));
  }
  /** Owner reconciliation includes revoked metadata without restoring access. */
  async listForOwner(actor:IntegrationActor,connectionId:string,after:string|null){
    actor=structuredClone(actor);identifier(connectionId);if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
    const cursor=after===null?objectPrefix:this.object(after);await this.actors.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const rows=this.db.prepare("SELECT id FROM personal_objects WHERE kind='integration' AND id>=? AND id<? AND id>? ORDER BY id LIMIT 49").all(objectPrefix,objectPrefix+'z',cursor) as Array<{id:string}>;
      const selected=rows.slice(0,48),items=[];
      for(const row of selected){const value=this.get(principalPrefix+row.id.slice(objectPrefix.length));if(value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)continue;items.push({...this.public(value),sourceOperationId:value.sourceOperationId,sourceReceiptDigest:value.sourceReceiptDigest});}
      return{items,next:rows.length>48?principalPrefix+selected.at(-1)!.id.slice(objectPrefix.length):null};
    }).immediate(),this.now);
  }
  listAvailable(after='',limit=48):{principals:DataPrincipal[];nextAfter:string|null} {
    if(typeof after!=='string'||!Number.isSafeInteger(limit)||limit<1||limit>48)throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const afterObject=after.startsWith(principalPrefix)?this.object(after):after<principalPrefix?objectPrefix:objectPrefix+'z';
      const rows=this.db.prepare("SELECT id FROM personal_objects WHERE kind='integration' AND state='active' AND id>=? AND id<? AND id>? ORDER BY id LIMIT ?").all(objectPrefix,objectPrefix+'z',afterObject,limit+1) as Array<{id:string}>;
      const selected=rows.slice(0,limit),principals:DataPrincipal[]=[];
      for(const row of selected){const id=principalPrefix+row.id.slice(objectPrefix.length);try{principals.push(this.resolve(id));}catch{/* No stale or revoked identity is advertised as available. */}}
      return{principals,nextAfter:rows.length>limit?principalPrefix+selected.at(-1)!.id.slice(objectPrefix.length):null};
    }).immediate());
  }
  async revoke(actor:IntegrationActor,id:string,expectedRevision:number,operationId:string) {
    actor=structuredClone(actor);
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new HostError('INVALID_REQUEST');
    identifier(operationId);await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const value=this.get(id);
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time||actor.originalScopeGrantId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)throw new HostError('AUTH_REVOKED');
      const previous=value.stops.find(stop=>stop.operationId===operationId);
      // The old operation's explicit input is id/revision/operationId. Its
      // implicit native target was frozen then; a later registration must not
      // rebind it or alter the original minimal receipt.
      if(previous){if(previous.reason!=='revoked'||previous.expectedRegistrationRevision!==expectedRevision)throw new HostError('IDEMPOTENCY_CONFLICT');return this.revocationReceipt(id,previous);}
      if(value.state==='revoked')throw new HostError('AUTH_REVOKED');
      if(value.revision!==expectedRevision)throw new HostError('FENCE_STALE');
      if(value.stops.filter(stop=>stop.state!=='confirmed').length>=8)throw new HostError('DELIVERY_UNKNOWN');
      const expected=this.stop(value,'revoked',operationId,time);
      value.state='revoked';value.revision++;value.stops.push(expected);
      this.vault.writeServiceObject('integration',this.object(id),value.revision,value);this.vault.recordIntegrationMemoryMetadata(this.object(id),actor.ownerBoundary);
      return this.revocationReceipt(id,expected);
    }).immediate());
  }
  /** Minimal retained metadata only. This does not regrant receiver access. */
  pendingStops(expected:PersonalWriteBoundary,after='') {
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
    this.vault.assertOwnerWriteBoundary(expected);
    const rows=this.db.prepare("SELECT id FROM personal_objects WHERE kind='integration' AND state='active' AND id>=? AND id<? AND id>? ORDER BY id LIMIT 49").all(objectPrefix,objectPrefix+'z',after||objectPrefix) as Array<{id:string}>;
    return{items:rows.slice(0,48).flatMap(row=>this.get(principalPrefix+row.id.slice(objectPrefix.length)).stops.filter(stop=>stop.state!=='confirmed').map(stop=>structuredClone(stop))),nextAfter:rows.length>48?rows[47]!.id:null};
    }).immediate());
  }
}
