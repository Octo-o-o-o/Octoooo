import type Database from 'better-sqlite3';
import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalMemoryMutation,PersonalMemoryMutationResult,PersonalMemoryIntent} from '@anyvia/contracts/personal-execution';
import type {PersonalVault} from './personal-vault.js';
import type {IntegrationActor,IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import {assertPersonalMemoryOwnerIntentIndex} from './personal-memory-owner-intent-schema.js';

interface StoredIntent extends PersonalMemoryIntent {
 format:'anyvia.original.memory-owner-intent/1';identityKey:string;operationKey:string;conflictKey:string;
 expected:PersonalWriteBoundary;connectionDigest:string;input:PersonalMemoryMutation;
}
interface Row {id:string;identity_key:string;operation_key:string;conflict_key:string;input_digest:string;object_id:string;revision:number;state:StoredIntent['state']}
export interface MemoryOwnerIntentPort {
 connection(actor:IntegrationActor,id:string):IntegrationConnectionReference;
 assertTarget(actor:IntegrationActor,connection:IntegrationConnectionReference,input:PersonalMemoryMutation):void;
 execute(actor:IntegrationActor,input:PersonalMemoryMutation):Promise<PersonalMemoryMutationResult>;
 reconcile?(actor:IntegrationActor,connectionId:string,input:PersonalMemoryMutation,originalExpected:PersonalWriteBoundary,connectionDigest:string):PersonalMemoryMutationResult|null;
}
const object=(id:string)=>'integration-memory-owner-intent:'+integrationDigest(id).slice(7);
const ownerIdentity=(a:IntegrationActor)=>integrationDigest([a.ownerBoundary.nodeId,a.scope.tenant,a.scope.actor,a.scope.device]);
const identity=(a:IntegrationActor,connectionId:string)=>integrationDigest([ownerIdentity(a),connectionId]);
function operation(input:PersonalMemoryMutation):string|null{return input.action==='memory.sources.prepare'?input.input.operationId:'operationId'in input?input.operationId:null;}
function operationScope(input:PersonalMemoryMutation,connectionId:string):unknown{
 switch(input.action){
  case'memory.keys.create':return input.spaceId;
  case'memory.keys.revoke':case'memory.receivers.revoke':return input.id;
  case'memory.receivers.approve':case'memory.receivers.approveAuthority':return[connectionId,input.registeredRecipientId];
  case'memory.sources.prepare':return connectionId;
  case'memory.sources.bind':return input.sourceAccessRef.split(':').slice(0,2);
 }
}
/** Same target remains blocked after unknown, even if a caller invents a new
 * operation ID, refreshes its login or changes the requested revision. */
function target(input:PersonalMemoryMutation):unknown{
 switch(input.action){
  case'memory.keys.create':return['key-create',input.spaceId];
  case'memory.keys.revoke':return['key-revoke',input.id];
  case'memory.receivers.approve':case'memory.receivers.approveAuthority':return['receiver-approve',input.connectionId,input.registeredRecipientId];
  case'memory.receivers.revoke':return['receiver-revoke',input.id];
  case'memory.sources.prepare':return['source-prepare',input.input.spaceId,input.input.hostPrincipalId,input.input.modelPrincipalId,[...input.input.entries].sort((a,b)=>integrationDigest(a).localeCompare(integrationDigest(b)))];
  case'memory.sources.bind':return['source-bind',input.sourceAccessRef,input.principalId,input.use];
 }
}
function corresponds(input:PersonalMemoryMutation,result:PersonalMemoryMutationResult):boolean{
 switch(input.action){
  case'memory.receivers.approve':case'memory.receivers.approveAuthority':return result.kind==='memory_receiver'&&result.value.state==='active'&&result.value.connectionId===input.connectionId&&result.value.receiver.registeredRecipientId===input.registeredRecipientId&&[input.expectedRevision,input.expectedRevision+1].includes(result.value.revision)&&(result.value.revision===input.expectedRevision||result.value.sourceOperationId===input.operationId);
  case'memory.receivers.revoke':return result.kind==='memory_receiver_revoked'&&result.registrationId===input.id&&result.operationId===input.operationId&&result.revokedAtRevision===input.expectedRevision+1;
  case'memory.keys.create':return result.kind==='memory_key'&&result.value.spaceId===input.spaceId&&result.value.operationId===input.operationId&&result.value.key.notAfter===input.notAfter;
  case'memory.keys.revoke':return result.kind==='memory_key'&&result.value.id===input.id&&result.value.state==='revoked'&&result.value.revision===input.expectedRevision+1;
  case'memory.sources.prepare':return result.kind==='memory_source'&&result.value.operationId===input.input.operationId&&result.value.identities.length===input.input.entries.length;
  case'memory.sources.bind':return result.kind==='memory_source_bound'&&result.sourceAccessRef===input.sourceAccessRef&&result.revision===input.expectedRevision+1;
 }
}
/** The Original vault records an intent before invoking its existing service.
 * It stores no mirrored grant. Unknown is deliberately not a retry state. */
export class PersonalMemoryOwnerIntents {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly actors:IntegrationActorAuthority,private readonly port:MemoryOwnerIntentPort,private readonly now:()=>number=Date.now){
  if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');assertPersonalMemoryOwnerIntentIndex(db);
 }
 private assertOwner(a:IntegrationActor,mutation:boolean):void{
  if(a.originalScopeGrantId||a.scope.service||!a.scope.device||!a.scope.session)throw new HostError('AUTH_REVOKED');
  this.vault.assertOwnerWriteBoundary(a.ownerBoundary);assertIntegrationActorCurrent(this.actors,a,mutation);
 }
 private read(id:string):StoredIntent{
  identifier(id);const r=this.db.prepare('SELECT * FROM personal_memory_owner_intents WHERE id=?').get(id)as Row|undefined;
  const stored=r?this.vault.readServiceObject<StoredIntent>('integration',r.object_id):null,v=stored?.value;
  if(!r||!stored||!v||v.format!=='anyvia.original.memory-owner-intent/1'||v.id!==id||r.object_id!==object(id)||stored.revision!==r.revision||v.revision!==r.revision||r.identity_key!==v.identityKey||r.operation_key!==v.operationKey||r.conflict_key!==v.conflictKey||r.input_digest!==v.inputDigest||r.state!==v.state||integrationDigest(v.input)!==v.inputDigest||v.operationId!==operation(v.input)||v.action!==v.input.action||(v.state==='confirmed')!==(v.result!==null))throw new HostError('RESTORE_QUARANTINED');
  this.vault.assertIntegrationMemoryMetadata(r.object_id,r.revision,v);return v;
 }
 private save(v:StoredIntent,expected:PersonalWriteBoundary,insert=false):void{
  this.vault.writeServiceObject('integration',object(v.id),v.revision,v);
  if(insert)this.db.prepare('INSERT INTO personal_memory_owner_intents VALUES(?,?,?,?,?,?,?,?)').run(v.id,v.identityKey,v.operationKey,v.conflictKey,v.inputDigest,object(v.id),v.revision,v.state);
  else if(this.db.prepare('UPDATE personal_memory_owner_intents SET revision=?,state=? WHERE id=? AND revision=?').run(v.revision,v.state,v.id,v.revision-1).changes!==1)throw new HostError('FENCE_STALE');
  this.vault.recordIntegrationMemoryMetadata(object(v.id),expected);
 }
 private visible(a:IntegrationActor,v:StoredIntent):void{if(v.identityKey!==identity(a,v.connectionId))throw new HostError('TENANT_MISMATCH');}
 private assertTarget(a:IntegrationActor,c:IntegrationConnectionReference,input:PersonalMemoryMutation):void{
  if(this.port.assertTarget.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
  const result:unknown=this.port.assertTarget(a,c,input);
  if(result!==undefined)throw new HostError('AUTH_REVOKED');
 }
 private trustedIndex():StoredIntent[]{
  // A filtered corrupt projection must never hide an unknown operation.
  // Validate every retained row against its AEAD value and recovery anchor
  // before using any identity/conflict/state column as a selection predicate.
  assertPersonalMemoryOwnerIntentIndex(this.db);
  const rows=this.db.prepare('SELECT id FROM personal_memory_owner_intents ORDER BY id LIMIT 10001').all()as Array<{id:string}>;
  if(rows.length>10000)throw new HostError('RESTORE_QUARANTINED');
  return rows.map(r=>this.read(r.id));
 }
 private view(v:StoredIntent):PersonalMemoryIntent{return structuredClone({id:v.id,revision:v.revision,connectionId:v.connectionId,action:v.action,operationId:v.operationId,inputDigest:v.inputDigest,state:v.state,createdAt:v.createdAt,updatedAt:v.updatedAt,result:v.result});}
 async stage(actor:IntegrationActor,id:string,connectionId:string,input:PersonalMemoryMutation):Promise<PersonalMemoryIntent>{
  actor=structuredClone(actor);input=structuredClone(input);identifier(id);identifier(connectionId);await this.actors.assert(actor,true);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.assertOwner(actor,true);const retained=this.trustedIndex(),identityKey=identity(actor,connectionId),inputDigest=integrationDigest(input),operationKey=integrationDigest([ownerIdentity(actor),input.action,operationScope(input,connectionId),operation(input)??id]),conflictKey=integrationDigest([ownerIdentity(actor),target(input)]);
   const old=retained.filter(v=>v.id===id||v.operationKey===operationKey);
   if(old.length){if(old.length!==1||old[0]!.id!==id)throw new HostError('IDEMPOTENCY_CONFLICT');const v=this.read(id);this.visible(actor,v);if(v.inputDigest!==inputDigest||v.connectionId!==connectionId)throw new HostError('IDEMPOTENCY_CONFLICT');return this.view(v);}
   if(retained.some(v=>v.conflictKey===conflictKey&&['staged','unknown'].includes(v.state)))throw new HostError('DELIVERY_UNKNOWN');
   if(retained.length>=10000)throw new HostError('CAPACITY_EXHAUSTED');
   const connection=this.port.connection(actor,connectionId);this.assertTarget(actor,connection,input);
   const v:StoredIntent={format:'anyvia.original.memory-owner-intent/1',id,revision:1,identityKey,operationKey,conflictKey,connectionId,inputDigest,input,expected:structuredClone(actor.ownerBoundary),connectionDigest:integrationDigest(connection),action:input.action,operationId:operation(input),state:'staged',createdAt:time,updatedAt:time,result:null};
   this.save(v,actor.ownerBoundary,true);return this.view(v);
  }).immediate(),this.now);
 }
 async execute(actor:IntegrationActor,id:string,expectedRevision:number):Promise<PersonalMemoryIntent>{
  actor=structuredClone(actor);await this.actors.assert(actor,true);
  const admitted=this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.assertOwner(actor,true);this.trustedIndex();const v=this.read(id);this.visible(actor,v);
   if(v.state!=='staged')return{call:false as const,value:v};
   if(v.revision!==expectedRevision)throw new HostError('FENCE_STALE');
   const connection=this.port.connection(actor,v.connectionId);
   if(integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected)||integrationDigest(connection)!==v.connectionDigest)throw new HostError('AUTH_REVOKED');
   this.assertTarget(actor,connection,v.input);
   const next={...v,revision:v.revision+1,state:'unknown' as const,updatedAt:time};this.save(next,actor.ownerBoundary);return{call:true as const,value:next};
  }).immediate(),this.now);
  if(!admitted.call)return this.view(admitted.value);
  // Commit unknown BEFORE awaiting the original service. Failure at either
  // side of that await never restores permission to call it a second time.
  const result=await this.port.execute(actor,structuredClone(admitted.value.input));
  if(!validOwnerHttpContract('personal-execution',result)||!corresponds(admitted.value.input,result))throw new HostError('INVALID_REQUEST');
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.assertOwner(actor,true);const v=this.read(id);this.visible(actor,v);
   if(v.state==='confirmed')return this.view(v); // A synchronous evidence query already converged this same immutable intent.
   if(v.state!=='unknown'||v.revision!==admitted.value.revision)throw new HostError('FENCE_STALE');
   const next={...v,revision:v.revision+1,state:'confirmed' as const,updatedAt:time,result:structuredClone(result)};this.save(next,actor.ownerBoundary);return this.view(next);
  }).immediate(),this.now);
 }
 /** Query original commit evidence. All reads and the confirmation share
  * one synchronous Original TX; no mutation port or external call is used. */
 async reconcile(actor:IntegrationActor,id:string):Promise<PersonalMemoryIntent>{
  actor=structuredClone(actor);await this.actors.assert(actor,false);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.assertOwner(actor,false);this.trustedIndex();const v=this.read(id);this.visible(actor,v);
   if(v.state!=='unknown')return this.view(v);
   if(!this.port.reconcile||this.port.reconcile.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
   const result=this.port.reconcile(actor,v.connectionId,structuredClone(v.input),structuredClone(v.expected),v.connectionDigest);
   if(result&&typeof (result as unknown as {then?:unknown}).then==='function'){void Promise.resolve(result).catch(()=>{});throw new HostError('CAPABILITY_UNVERIFIED');}
   if(result===null)return this.view(v);
   if(!validOwnerHttpContract('personal-execution',result)||!corresponds(v.input,result))throw new HostError('RECEIPT_CONFLICT');
   this.assertOwner(actor,false);
   const next={...v,revision:v.revision+1,state:'confirmed' as const,updatedAt:time,result:structuredClone(result)};this.save(next,actor.ownerBoundary);return this.view(next);
  }).immediate(),this.now);
 }
 /** Absence is authoritative only after the entire retained index and its
  * recovery anchors pass. It never clears or recreates a known intent. */
 async lookup(actor:IntegrationActor,id:string):Promise<PersonalMemoryIntent|null>{
  actor=structuredClone(actor);identifier(id);await this.actors.assert(actor,false);
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{
   this.assertOwner(actor,false);const records=this.trustedIndex(),v=records.find(value=>value.id===id);
   if(v){this.visible(actor,v);return this.view(v);}
   if(this.db.prepare('SELECT 1 FROM personal_recovery_metadata_events WHERE object_id=? LIMIT 1').get(object(id)))throw new HostError('RESTORE_QUARANTINED');
   return null;
  }).immediate(),this.now);
 }
 async get(actor:IntegrationActor,id:string):Promise<PersonalMemoryIntent>{actor=structuredClone(actor);await this.actors.assert(actor,false);return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.assertOwner(actor,false);this.trustedIndex();const v=this.read(id);this.visible(actor,v);return this.view(v);}).immediate(),this.now);}
 async list(actor:IntegrationActor,connectionId:string,after:string|null){
  actor=structuredClone(actor);identifier(connectionId);if(after!==null)identifier(after);await this.actors.assert(actor,false);
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.assertOwner(actor,false);const rows=this.trustedIndex().filter(v=>v.identityKey===identity(actor,connectionId)&&v.id>(after??'')).slice(0,49);const items=rows.slice(0,48).map(v=>{this.visible(actor,v);return this.view(v);});return{items,next:rows.length>48?items.at(-1)!.id:null};}).immediate(),this.now);
 }
 async cancel(actor:IntegrationActor,id:string,expectedRevision:number):Promise<PersonalMemoryIntent>{
  actor=structuredClone(actor);await this.actors.assert(actor,true);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.assertOwner(actor,true);const v=this.read(id);this.visible(actor,v);if(v.state==='cancelled')return this.view(v);if(v.state!=='staged')throw new HostError('DELIVERY_UNKNOWN');if(v.revision!==expectedRevision)throw new HostError('FENCE_STALE');const next={...v,revision:v.revision+1,state:'cancelled' as const,updatedAt:time};this.save(next,actor.ownerBoundary);return this.view(next);}).immediate(),this.now);
 }
}
