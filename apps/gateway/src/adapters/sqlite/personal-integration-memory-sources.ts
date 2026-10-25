import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError,identifier} from '@anyvia/contracts/host';
import type {MemoryNamespace,MemoryPacket,MemoryRecordRef} from '@anyvia/contracts/integration';
import {integrationDigest,integrationContentDigest,memoryPacketDigest,assertMemoryPacket} from '@anyvia/contracts/integration-digest';
import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import type {IntegrationMemoryAuthorityReceipt} from '@anyvia/contracts/integration-memory-authority';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {IntegrationActor,IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {PersonalDataAccess} from './personal-data-access.js';
import type {DataCompiledContext,DataPrincipal,IntegrationDataUse} from './data-access-types.js';

/** Explicit Anyvia mapping of the ORIGINAL node/space, never a Native namespace
 * alias or Project ACL. The referenced Personal space remains the authority. */
export function originalPersonalMemoryNamespace(nodeId:string,spaceId:string):MemoryNamespace {
  identifier(nodeId);identifier(spaceId);
  return{ownerSystem:'anyvia',namespaceId:'personal:'+integrationDigest({format:'anyvia.personal.memory-namespace/1',nodeId,spaceId}).slice(7),ownerKind:'local_user',scopeLabel:'local'};
}
export interface OriginalMemorySourceRecipients {
  usesDatabase(db:Database.Database):boolean;
  registered(id:string):{principal:DataPrincipal;receiver:IntegrationMemoryReceiverRegistration;connection:IntegrationConnectionReference;sourceAuthority?:IntegrationMemoryAuthorityReceipt};
}
export interface OriginalMemoryPacketPreparation {
  operationId:string;spaceId:string;hostPrincipalId:string;modelPrincipalId:string;
  entries:Array<{recordId:string;hostContextId:string;modelContextId:string}>;
}
interface UseBinding {principalId:string;registeredRecipientId:string;use:IntegrationDataUse;contextId:string}
interface SourceEntry {sourceAccessRef:string;deliveryId:string;originalSource:MemoryRecordRef;bindings:UseBinding[]}
interface SourceMap {
  format:'anyvia.personal.integration-memory-source/1';id:string;revision:number;inputDigest:string;
  input:OriginalMemoryPacketPreparation;expected:PersonalWriteBoundary;
  connectionId:string;connectionEpoch:string;nativeInstanceId:string;tenantId:string;actorId:string;deviceId:string;
  packetId:string;expiresAt:number;entries:SourceEntry[];createdAt:number;
  edits:Array<{operationId:string;payloadDigest:string;sourceAccessRef:string;revision:number}>;
}
const prefix='integration-memory-source:';
const equal=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
function denied():never {throw new HostError('AUTH_REVOKED');}
const sourceIdentity=(ref:MemoryRecordRef)=>Object.fromEntries(Object.entries(ref).filter(([key])=>!['recipient','purpose','processingLocation','expiresAt'].includes(key)));

/** Opaque source/delivery mappings in the ORIGINAL encrypted Personal vault.
 * They confer no permission. Each B use resolves a current, separately granted
 * original DataAccess context for that exact registered receiver and use. */
export class PersonalIntegrationMemorySources {
  assertOwnerPreparationTarget(actor:IntegrationActor,c:IntegrationConnectionReference,input:OriginalMemoryPacketPreparation):void{
    this.vault.withObservedTime(time=>this.db.transaction(()=>{
      if(input.spaceId!==c.personalSpaceId||!input.entries.length)denied();
      const current=this.initial(actor,input,time);if(current.some(v=>!equal(v.host.connection,c)))denied();
    }).immediate(),this.now);
  }
  assertOwnerBindingTarget(actor:IntegrationActor,c:IntegrationConnectionReference,sourceAccessRef:string,principalId:string,expectedRevision:number):void{
    const {value}=this.parse(sourceAccessRef),receiver=this.recipients.registered(principalId);
    if(value.connectionId!==c.connectionId||value.input.spaceId!==c.personalSpaceId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device||!equal(receiver.connection,c))denied();
    if(value.revision!==expectedRevision)throw new HostError('FENCE_STALE');
  }

  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly data:PersonalDataAccess,private readonly dispatch:PersonalDispatch,private readonly recipients:OriginalMemorySourceRecipients,private readonly actors:IntegrationActorAuthority,private readonly now:()=>number=Date.now){
    if(!vault.usesDatabase(db)||!data.usesDatabase(db)||!dispatch.usesDatabase(db)||!recipients.usesDatabase(db))throw new HostError('TENANT_MISMATCH');
  }
  usesDatabase(db:Database.Database){return this.db===db;}
  private key(connectionId:string,operationId:string){return integrationDigest(['anyvia.personal.memory-source-operation/1',this.vault.status().nodeId,connectionId,operationId]).slice(7);}
  private get(id:string):SourceMap|null {
    if(!/^[a-f0-9]{64}$/.test(id))throw new HostError('INVALID_REQUEST');
    const item=this.vault.readServiceObject<SourceMap>('integration',prefix+id),value=item?.value;
    if(!item)return null;
    if(!value||value.format!=='anyvia.personal.integration-memory-source/1'||value.id!==id||value.revision!==item.revision||value.id!==this.key(value.connectionId,value.input.operationId)||value.inputDigest!==integrationDigest({input:value.input,expected:value.expected})||!value.entries.length||value.entries.length!==value.input.entries.length)throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(prefix+id,value.revision,value);
    for(const [index,entry]of value.entries.entries())if(entry.sourceAccessRef!=='memory-source:'+id+':'+index||!entry.deliveryId||entry.originalSource.recordId!==value.input.entries[index]!.recordId||!equal(entry.originalSource.namespace,originalPersonalMemoryNamespace(value.expected.nodeId,value.input.spaceId)))throw new HostError('RESTORE_QUARANTINED');
    return value;
  }
  private parse(handle:string){const match=/^memory-source:([a-f0-9]{64}):(0|[1-9][0-9]?)$/.exec(handle);if(!match)throw new HostError('AUTH_REVOKED');const value=this.get(match[1]!),index=Number(match[2]);if(!value||!value.entries[index])throw new HostError('AUTH_REVOKED');return{value,index,entry:value.entries[index]!};}
  private originalSource(spaceId:string,recordId:string,context:DataCompiledContext,receiver:IntegrationMemoryReceiverRegistration,time:number):MemoryRecordRef {
    const record=this.vault.recordsByIds(spaceId,[recordId])[0],node=this.vault.status();
    if(!record||record.state!=='confirmed'||context.recordRevisions[recordId]!==record.revision||!record.purposes.includes(context.processingPurpose)||record.validUntil!==null&&record.validUntil<=time)denied();
    // One opaque provenance reference commits to the entire original source,
    // including its unchanged original derivedFrom record IDs. It does not
    // turn the provenance namespace/event into Native identity or disclose
    // unselected ancestor records; original Vault erasure governs that graph.
    return{ownerSystem:'anyvia',namespace:originalPersonalMemoryNamespace(node.nodeId!,spaceId),recordId,revision:String(record!.revision),contentDigest:integrationContentDigest(record!.text),sourceRefs:['anyvia-personal-source:'+integrationDigest({nodeId:node.nodeId,spaceId,source:record!.source}).slice(7)],classification:'personal_private',purpose:context.processingPurpose,recipient:receiver.registeredRecipientId,processingLocation:receiver.processingLocation,expiresAt:Math.min(context.expiresAt,receiver.expiresAt,record!.validUntil??Number.MAX_SAFE_INTEGER),deletionEpoch:String(node.restrictionSequence)};
  }
  private namespaceScope(c:IntegrationConnectionReference,namespace:MemoryNamespace,time:number){
    const grant=this.dispatch.inspectGrant(c.originalScopeRef),scope=grant.integrationScope;
    if(!scope||!grant.active||grant.expiresAt<=time||c.state!=='active'||c.personalSpaceId!==scope.personalSpaceId||scope.connectionId!==c.connectionId||scope.connectionEpoch!==c.connectionEpoch||!scope.namespaces.some(value=>equal(value,namespace))||!c.approval.namespaces.some(value=>equal(value,namespace)))denied();
  }
  private scope(actor:IntegrationActor,c:IntegrationConnectionReference,namespace:MemoryNamespace,time:number){
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);this.namespaceScope(c,namespace,time);
    if(c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device)denied();
  }
  private useTransport(value:SourceMap,entry:SourceEntry,current:{connection:IntegrationConnectionReference;sourceAuthority?:IntegrationMemoryAuthorityReceipt},time:number){
    if(value.expiresAt<=time||entry.originalSource.expiresAt<=time)denied();
    if(current.connection.connectionId===value.connectionId&&current.connection.connectionEpoch===value.connectionEpoch&&current.connection.instanceId===value.nativeInstanceId)return;
    // A different B needs an independently approved original Native r3 policy
    // and an exact new original DataAccess context. An incoming Source request
    // or knowledge of an opaque handle cannot install this metadata. The
    // Source service additionally checks current Native policy before proof.
    const original=current.sourceAuthority;
    if(!original||original.state!=='active'||original.connectionId!==current.connection.connectionId||original.connectionEpoch!==current.connection.connectionEpoch||!original.registration.sourceNamespaces.some(namespace=>equal(namespace,entry.originalSource.namespace)))denied();
  }
  private context(spaceId:string,contextId:string,use:IntegrationDataUse,principalId:string,expected:PersonalWriteBoundary,time:number){
    const registered=this.recipients.registered(principalId),{receiver,principal,connection}=registered;
    if(!receiver.enabled||receiver.expiresAt<=time||!receiver.uses.includes(use)||connection.state!=='active'||principal.connectionId!==connection.connectionId||principal.installationId!==connection.instanceId)denied();
    const context=this.data.integrationContextForCompiler(spaceId,contextId,use,principal,expected,time);
    // The present packet carries record text only. A whole-case disclosure
    // must use a lossless, separately verified context path; dropping its
    // original rules or statement is never a permissible fallback.
    if(context.caseRequirements||context.payload.caseRequirements)throw new HostError('CAPABILITY_UNVERIFIED');
    if(!receiver.purposes.includes(context.processingPurpose)||!['query','forget'].includes(use)&&!context.fields.includes('text'))denied();
    return{context,...registered};
  }
  private initial(actor:IntegrationActor,input:OriginalMemoryPacketPreparation,time:number){
    const entries=input.entries.map(entry=>{
      const host=this.context(input.spaceId,entry.hostContextId,'host_transfer',input.hostPrincipalId,actor.ownerBoundary,time),model=this.context(input.spaceId,entry.modelContextId,'model_send',input.modelPrincipalId,actor.ownerBoundary,time);
      if(host.receiver.binding.kind!=='native_host'||model.receiver.binding.kind!=='native_model'||host.receiver.subject.kind!=='native'||model.receiver.subject.kind!=='native'||!equal(host.receiver.subject,model.receiver.subject)||!equal(host.connection,model.connection)||host.context.processingPurpose!==model.context.processingPurpose)denied();
      const source=this.originalSource(input.spaceId,entry.recordId,host.context,host.receiver,time),modelSource=this.originalSource(input.spaceId,entry.recordId,model.context,model.receiver,time);
      if(!equal(sourceIdentity(source),sourceIdentity(modelSource)))denied();
      this.scope(actor,host.connection,source.namespace,time);
      return{host,model,source};
    });
    if(entries.some(entry=>!equal(entry.host.connection,entries[0]!.host.connection)||entry.source.purpose!==entries[0]!.source.purpose||entry.source.recipient!==entries[0]!.source.recipient||entry.source.processingLocation!==entries[0]!.source.processingLocation))denied();
    return entries;
  }
  async prepare(actor:IntegrationActor,input:OriginalMemoryPacketPreparation){
    actor=structuredClone(actor);input=structuredClone(input);
    if(actor.originalScopeGrantId)denied();
    for(const value of [input.operationId,input.spaceId,input.hostPrincipalId,input.modelPrincipalId])identifier(value);
    if(!Array.isArray(input.entries)||input.entries.length<1||input.entries.length>100||new Set(input.entries.map(entry=>entry.recordId)).size!==input.entries.length)throw new HostError('INVALID_REQUEST');
    for(const entry of input.entries)for(const value of [entry.recordId,entry.hostContextId,entry.modelContextId])identifier(value);
    await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time)denied();
      const current=this.initial(actor,input,time),c=current[0]!.host.connection,id=this.key(c.connectionId,input.operationId),old=this.get(id),inputDigest=integrationDigest({input,expected:actor.ownerBoundary});
      if(old){if(old.inputDigest!==inputDigest)throw new HostError('IDEMPOTENCY_CONFLICT');return this.packet(old,current.map(value=>value.host.context),time);}
      const value:SourceMap={format:'anyvia.personal.integration-memory-source/1',id,revision:1,inputDigest,input,expected:structuredClone(actor.ownerBoundary),connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,nativeInstanceId:c.instanceId,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,packetId:randomUUID(),expiresAt:Math.min(...current.flatMap(value=>[value.source.expiresAt,value.model.context.expiresAt])),createdAt:time,edits:[],entries:current.map((value,index)=>({sourceAccessRef:'memory-source:'+id+':'+index,deliveryId:randomUUID(),originalSource:value.source,bindings:[{use:'host_transfer',principalId:input.hostPrincipalId,registeredRecipientId:value.host.receiver.registeredRecipientId,contextId:input.entries[index]!.hostContextId},{use:'model_send',principalId:input.modelPrincipalId,registeredRecipientId:value.model.receiver.registeredRecipientId,contextId:input.entries[index]!.modelContextId}]}))};
      this.vault.writeServiceObject('integration',prefix+id,1,value);this.vault.recordIntegrationMemoryMetadata(prefix+id,actor.ownerBoundary);
      return this.packet(value,current.map(value=>value.host.context),time);
    }).immediate(),this.now);
  }
  private packet(value:SourceMap,contexts:DataCompiledContext[],time:number){
    const records=value.entries.map(entry=>structuredClone(entry.originalSource)),first=records[0]!;
    const packet:MemoryPacket={packetId:value.packetId,records,entries:value.entries.map((entry,index)=>{
      const c=contexts[index]!,record=c.payload.records.find(record=>record.id===entry.originalSource.recordId),text=record?.values.text;
      if(typeof text!=='string'||integrationContentDigest(text)!==entry.originalSource.contentDigest)denied();
      return{ownerSystem:'anyvia',namespaceId:entry.originalSource.namespace.namespaceId,recordId:entry.originalSource.recordId,revision:entry.originalSource.revision,contentDigest:entry.originalSource.contentDigest,content:text!,deliveryId:entry.deliveryId,authorizationRef:'data-context:'+c.id,sourceAccessRef:entry.sourceAccessRef,allowHostTransfer:true,allowModelSend:true};
    }),recipient:first.recipient,purpose:first.purpose,processingLocation:first.processingLocation,expiresAt:value.expiresAt,deletionEpoch:first.deletionEpoch,contentDigest:''};
    packet.contentDigest=memoryPacketDigest(packet);assertMemoryPacket(packet,time);
    return{state:'prepared' as const,connectionId:value.connectionId,sourceMappingRevision:value.revision,engineUse:'not_observed' as const,packet};
  }
  async listForOwner(actor:IntegrationActor,connectionId:string,after:string|null){
    actor=structuredClone(actor);identifier(connectionId);if(actor.originalScopeGrantId||after!==null&&!/^[a-f0-9]{64}$/.test(after))throw new HostError('INVALID_REQUEST');await this.actors.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const rows=this.db.prepare("SELECT id FROM personal_objects WHERE kind='integration' AND id>=? AND id<? AND id>? ORDER BY id LIMIT 49").all(prefix,prefix+'z',prefix+(after??'')) as Array<{id:string}>;
      const selected=rows.slice(0,48),items=[];
      for(const row of selected){const value=this.get(row.id.slice(prefix.length));if(!value||value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)continue;items.push(this.minimal(value));}
      return{items,next:rows.length>48?selected.at(-1)!.id.slice(prefix.length):null};
    }).immediate(),this.now);
  }
  private minimal(value:SourceMap){return{operationId:value.input.operationId,packetId:value.packetId,sourceMappingRevision:value.revision,identities:value.entries.map(entry=>({sourceAccessRef:entry.sourceAccessRef,deliveryId:entry.deliveryId})),engineUse:'not_observed' as const};}
  /** Owner-only reconciliation after restart/revocation. Original IDs survive;
   * returning them never refreshes grants, expiry, body or execution rights. */
  /** Match the original full input/boundary, not only its public receipt. */
  ownerPreparationReceipt(actor:IntegrationActor,connectionId:string,input:OriginalMemoryPacketPreparation,originalExpected:PersonalWriteBoundary){
    if(!this.db.inTransaction||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.actors,actor,false);
    const value=this.get(this.key(connectionId,input.operationId));if(!value)return null;
    if(value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
    if(value.inputDigest!==integrationDigest({input,expected:originalExpected}))throw new HostError('IDEMPOTENCY_CONFLICT');
    return this.minimal(value);
  }
  /** Read the exact historical binding edit; never compile or bind again. */
  ownerBindingReceipt(actor:IntegrationActor,connectionId:string,input:{operationId:string;sourceAccessRef:string;principalId:string;contextId:string;use:IntegrationDataUse;expectedRevision:number}){
    if(!this.db.inTransaction||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.actors,actor,false);
    const {value}=this.parse(input.sourceAccessRef);
    if(value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
    const matches=value.edits.filter(edit=>edit.operationId===input.operationId);if(!matches.length)return null;
    if(matches.length!==1)throw new HostError('RESTORE_QUARANTINED');const prior=matches[0]!;
    if(prior.payloadDigest!==integrationDigest(input)||prior.sourceAccessRef!==input.sourceAccessRef||prior.revision!==input.expectedRevision+1)throw new HostError('IDEMPOTENCY_CONFLICT');
    return{sourceAccessRef:prior.sourceAccessRef,revision:prior.revision};
  }
  async receipt(actor:IntegrationActor,connectionId:string,operationId:string){
    actor=structuredClone(actor);if(actor.originalScopeGrantId)denied();identifier(connectionId);identifier(operationId);await this.actors.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const value=this.get(this.key(connectionId,operationId));
      if(!value||value.connectionId!==connectionId||value.tenantId!==actor.scope.tenant||value.actorId!==actor.scope.actor||value.deviceId!==actor.scope.device)denied();
      return this.minimal(value);
    }).immediate(),this.now);
  }
  /** Current B context selection is a strong original-authority edit, not a
   * packet flag or a Native request registering its own permission. */
  async bindUse(actor:IntegrationActor,input:{operationId:string;sourceAccessRef:string;principalId:string;contextId:string;use:IntegrationDataUse;expectedRevision:number}){
    actor=structuredClone(actor);input=structuredClone(input);if(actor.originalScopeGrantId)denied();identifier(input.operationId);await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time)denied();
      const {value,entry}=this.parse(input.sourceAccessRef),digest=integrationDigest(input),prior=value.edits.find(edit=>edit.operationId===input.operationId);
      if(prior){if(prior.payloadDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return{sourceAccessRef:prior.sourceAccessRef,revision:prior.revision};}
      if(value.revision!==input.expectedRevision)throw new HostError('FENCE_STALE');
      const current=this.context(value.input.spaceId,input.contextId,input.use,input.principalId,actor.ownerBoundary,time);
      this.scope(actor,current.connection,entry.originalSource.namespace,time);
      this.useTransport(value,entry,current,time);
      if(!equal(sourceIdentity(this.originalSource(value.input.spaceId,entry.originalSource.recordId,current.context,current.receiver,time)),sourceIdentity(entry.originalSource)))denied();
      const binding:UseBinding={principalId:input.principalId,registeredRecipientId:current.receiver.registeredRecipientId,use:input.use,contextId:input.contextId},existing=entry.bindings.findIndex(item=>item.use===binding.use&&item.registeredRecipientId===binding.registeredRecipientId);
      if(existing>=0)entry.bindings[existing]=binding;else{if(entry.bindings.length>=64)throw new HostError('CAPACITY_EXHAUSTED');entry.bindings.push(binding);}
      value.revision++;value.edits.push({operationId:input.operationId,payloadDigest:digest,sourceAccessRef:entry.sourceAccessRef,revision:value.revision});this.vault.writeServiceObject('integration',prefix+value.id,value.revision,value);this.vault.recordIntegrationMemoryMetadata(prefix+value.id,actor.ownerBoundary);
      return{sourceAccessRef:entry.sourceAccessRef,revision:value.revision};
    }).immediate(),this.now);
  }
  /** Internal SourceAuthorizer input. The caller must FIRST verify the actual
   * Native/cloud signed request, original root/receiver and fresh Recovery.
   * This lookup alone is neither a proof nor an engine-used receipt. */
  resolve(input:{sourceAccessRef:string;connectionId:string;nativeInstanceId:string;registeredRecipientId:string;recipientRevision:string;configurationEpoch:string;use:IntegrationDataUse;purpose:string},expected:PersonalWriteBoundary){
    input=structuredClone(input);expected=structuredClone(expected);
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const {value,entry}=this.parse(input.sourceAccessRef);
      const bindings=entry.bindings.filter(binding=>binding.use===input.use&&binding.registeredRecipientId===input.registeredRecipientId);if(bindings.length!==1)denied();
      const binding=bindings[0]!,current=this.context(value.input.spaceId,binding.contextId,input.use,binding.principalId,expected,time);
      this.namespaceScope(current.connection,entry.originalSource.namespace,time);
      this.useTransport(value,entry,current,time);
      if(current.connection.connectionId!==input.connectionId||current.connection.instanceId!==input.nativeInstanceId||current.receiver.revision!==input.recipientRevision||current.receiver.configurationEpoch!==input.configurationEpoch||current.context.processingPurpose!==input.purpose)denied();
      const source=this.originalSource(value.input.spaceId,entry.originalSource.recordId,current.context,current.receiver,time);
      if(!equal(sourceIdentity(source),sourceIdentity(entry.originalSource)))denied();
      return{sourceAccessRef:entry.sourceAccessRef,deliveryId:entry.deliveryId,packetId:value.packetId,sourceMappingRevision:value.revision,originalSource:structuredClone(entry.originalSource),source,context:current.context,principal:current.principal,receiver:current.receiver,connection:current.connection};
    }).immediate(),this.now);
  }
}
