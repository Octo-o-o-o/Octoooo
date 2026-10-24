import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION,type IntegrationCommand} from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import {OWNER_INTEGRATION_CONTROLS,type PersonalIntegrationControlInput,type PersonalIntegrationControlIntent,type PersonalIntegrationAuthenticationChallenge} from '@anyvia/contracts/personal-execution';
import type {IntegrationActor,IntegrationDraft} from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority,type IntegrationCommands} from '../../modules/personal/application/integration-commands.js';
import {compileOwnerLoopCreation} from '../../modules/personal/application/integration-owner-loop.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import type {PersonalIntegrationPermissions} from './personal-integration-permissions.js';
import type {PersonalIntegrationOperationAuthentication} from './personal-integration-operation-auth.js';
import {assertPersonalIntegrationOwnerControls} from './personal-integration-owner-control-schema.js';

interface StoredControl extends Omit<PersonalIntegrationControlIntent,'preview'|'authenticationReady'> {format:'anyvia.original.owner-control/1';identityKey:string;inputDigest:string;draft:IntegrationDraft;expected:IntegrationActor['ownerBoundary'];connectionDigest:string}
const identity=(a:IntegrationActor,c:string)=>integrationDigest([a.ownerBoundary.nodeId,a.scope.tenant,a.scope.actor,a.scope.device,c]);
const object=(identityKey:string)=>'integration-owner-control:'+identityKey.slice(7);

/** A durable observation barrier for the ordinary Owner control surface.
 * It grants nothing. Only existing Original commands can admit Execution;
 * an unknown slot can only query that same original operation. */
export class PersonalIntegrationOwnerControls {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly actors:IntegrationActorAuthority,private readonly original:PersonalIntegrationIntents,private readonly permissions:PersonalIntegrationPermissions,private readonly commands:IntegrationCommands,private readonly authentication:()=>PersonalIntegrationOperationAuthentication|null,private readonly now:()=>number=Date.now){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationOwnerControls(db);}
 private owner(a:IntegrationActor,mutation=false){if(a.originalScopeGrantId||a.scope.service||!a.scope.device||!a.scope.session)throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(a.ownerBoundary);assertIntegrationActorCurrent(this.actors,a,mutation);}
 private read(a:IntegrationActor,connectionId:string):StoredControl|null{
  assertPersonalIntegrationOwnerControls(this.db);const key=identity(a,connectionId),id=object(key),stored=this.vault.readServiceObject<StoredControl>('integration',id);
  if(!stored)return null;const v=stored.value;
  if(v.format!=='anyvia.original.owner-control/1'||v.identityKey!==key||v.connectionId!==connectionId||v.id!==v.operationId||v.operationId!==v.draft.operationId||v.operation!==v.draft.operation||v.objectId!==v.draft.objectId||v.expectedRevision!==v.draft.expectedRevision||v.revision!==stored.revision||!['prepared','attempted','known','cancelled'].includes(v.state))throw new HostError('RESTORE_QUARANTINED');
  this.vault.assertIntegrationMemoryMetadata(id,v.revision,v);return v;
 }
 private save(a:IntegrationActor,v:StoredControl){this.vault.writeServiceObject('integration',object(v.identityKey),v.revision,v);this.vault.recordIntegrationMemoryMetadata(object(v.identityKey),a.ownerBoundary);}
 private validate(a:IntegrationActor,draft:IntegrationDraft){
  const c=this.original.connectionMetadata(draft.connectionId);this.permissions.inspectTarget(a,c,draft);
  const command:IntegrationCommand={protocolVersion:'anyvia.integration/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:c.manifest.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,octodeskInstanceId:c.instanceId,workspaceId:draft.workspaceId,operationId:draft.operationId,payloadDigest:integrationDigest(null),objectId:draft.objectId,expectedRevision:draft.expectedRevision,authorityEpoch:c.authorityEpoch,deadline:draft.deadline,grantRef:c.originalScopeRef,traceId:draft.operationId,operation:draft.operation,payload:structuredClone(draft.payload)};
  command.payloadDigest=integrationPayloadDigest(command);decodeIntegrationCommand(command);return c;
 }
 private view(v:StoredControl,preview=false,actor?:IntegrationActor):PersonalIntegrationControlIntent{let authenticationReady=false;if(preview&&actor&&v.authentication){try{this.permissions.assert(actor,this.original.connectionMetadata(v.connectionId),v.draft);authenticationReady=true;}catch(error){if(!(error instanceof HostError)||error.code!=='AUTH_REVOKED')throw error;}}return structuredClone({id:v.id,revision:v.revision,connectionId:v.connectionId,operationId:v.operationId,operation:v.operation,objectId:v.objectId,expectedRevision:v.expectedRevision,state:v.state,createdAt:v.createdAt,updatedAt:v.updatedAt,authentication:v.authentication,authenticationReady,effectId:v.effectId,preview:preview?JSON.stringify(v.draft.payload,null,2):null});}
 async get(actor:IntegrationActor,connectionId:string,preview=false){actor=structuredClone(actor);await this.actors.assert(actor,preview);return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.owner(actor,preview);const c=this.original.connectionMetadata(connectionId);if(c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');const v=this.read(actor,connectionId);if(v&&preview){if(v.state!=='prepared')throw new HostError('DELIVERY_UNKNOWN');this.validate(actor,v.draft);}return v?this.view(v,preview,actor):null;}).immediate(),this.now);}
 async prepare(actor:IntegrationActor,input:PersonalIntegrationControlInput){
  actor=structuredClone(actor);input=structuredClone(input);await this.actors.assert(actor,true);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.owner(actor,true);const connectionId=input.draft.connectionId,previous=this.read(actor,connectionId),inputDigest=integrationDigest(input);
   if(previous?.operationId===input.draft.operationId){if(previous.inputDigest!==inputDigest)throw new HostError('IDEMPOTENCY_CONFLICT');if(previous.state==='prepared')this.validate(actor,previous.draft);return this.view(previous,previous.state==='prepared',actor);}
   if(previous&&['prepared','attempted'].includes(previous.state))throw new HostError('DELIVERY_UNKNOWN');
   this.original.assertOwnerControlAdmission(actor,connectionId);
   if(!(OWNER_INTEGRATION_CONTROLS as readonly string[]).includes(input.draft.operation)||input.draft.operation==='loop.create'&&input.action!=='loop.create'||input.draft.operation!=='loop.create'&&input.action!=='command.submit')throw new HostError('INVALID_REQUEST');
   const draft=input.action==='loop.create'?compileOwnerLoopCreation(actor,this.original.connectionMetadata(connectionId),input.draft):input.draft,c=this.validate(actor,draft);
   if(JSON.stringify(draft.payload).length>65536)throw new HostError('INVALID_REQUEST');
   const v:StoredControl={format:'anyvia.original.owner-control/1',id:draft.operationId,revision:(previous?.revision??0)+1,identityKey:identity(actor,connectionId),inputDigest,draft,expected:structuredClone(actor.ownerBoundary),connectionDigest:integrationDigest(c),connectionId,operationId:draft.operationId,operation:draft.operation,objectId:draft.objectId,expectedRevision:draft.expectedRevision,state:'prepared',createdAt:time,updatedAt:time,authentication:null,effectId:null};
   this.save(actor,v);return this.view(v,true,actor);
  }).immediate(),this.now);
 }
 async authenticate(actor:IntegrationActor,connectionId:string,id:string,revision:number,renew=false):Promise<PersonalIntegrationAuthenticationChallenge>{
  actor=structuredClone(actor);await this.actors.assert(actor,true);const initial=this.vault.withObservedTime(()=>this.db.transaction(()=>{this.owner(actor,true);const v=this.read(actor,connectionId);if(!v||v.id!==id||v.revision!==revision||v.state!=='prepared')throw new HostError('FENCE_STALE');this.validate(actor,v.draft);return v;}).immediate(),this.now),auth=this.authentication();if(!auth)throw new HostError('CAPABILITY_UNVERIFIED');
  const prepared=await(renew?auth.renew(actor,initial.draft):auth.prepare(actor,initial.draft)),t=prepared.target;
  const challenge:PersonalIntegrationAuthenticationChallenge={kind:'authentication_challenge',challengeId:prepared.challengeId,operationId:t.operationId,operation:initial.operation,spaceId:t.spaceId,workspaceId:t.workspaceId,nativeObjectId:t.nativeObjectId,nativeRevision:t.nativeRevision,commandInputDigest:t.commandInputDigest,expiresAt:t.expiresAt};
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.owner(actor,true);const v=this.read(actor,connectionId);if(!v||v.id!==id||v.revision!==revision||v.state!=='prepared')throw new HostError('FENCE_STALE');const next={...v,revision:v.revision+1,updatedAt:time,draft:structuredClone(prepared.draft),authentication:challenge};this.save(actor,next);return challenge;}).immediate(),this.now);
 }
 async cancel(actor:IntegrationActor,connectionId:string,id:string,revision:number){actor=structuredClone(actor);await this.actors.assert(actor,true);return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.owner(actor,true);const v=this.read(actor,connectionId);if(!v||v.id!==id)throw new HostError('FENCE_STALE');if(v.state==='cancelled')return this.view(v);if(v.state!=='prepared')throw new HostError('DELIVERY_UNKNOWN');if(v.revision!==revision)throw new HostError('FENCE_STALE');const next={...v,revision:v.revision+1,state:'cancelled' as const,updatedAt:time};this.save(actor,next);return this.view(next);}).immediate(),this.now);}
 async execute(actor:IntegrationActor,connectionId:string,id:string,revision:number){
  actor=structuredClone(actor);await this.actors.assert(actor,true);
  const captured=this.vault.withObservedTime(()=>this.db.transaction(()=>{this.owner(actor,true);const v=this.read(actor,connectionId);if(!v||v.id!==id)throw new HostError('FENCE_STALE');if(v.state!=='prepared')return{call:false,value:v};if(v.revision!==revision)throw new HostError('FENCE_STALE');this.validate(actor,v.draft);return{call:true,value:v};}).immediate(),this.now);
  if(!captured.call)return this.view(captured.value);
  // Original validates deadline, capability, Memory, UV and quota once. The
  // journal transition joins that same transaction, so a rejected admission
  // leaves the preview cancellable and no separate failure inference is needed.
  const result=await this.commands.submitWithOriginalCommit(actor,captured.value.draft,()=>{
   if(!this.db.inTransaction)throw new HostError('CAPABILITY_UNVERIFIED');this.owner(actor,true);const v=this.read(actor,connectionId);
   if(!v||v.id!==id||v.revision!==revision||v.state!=='prepared')throw new HostError('FENCE_STALE');
   const c=this.original.connectionMetadata(connectionId);if(integrationDigest(c)!==v.connectionDigest||integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected))throw new HostError('AUTH_REVOKED');
   this.original.assertOwnerControlAdmission(actor,connectionId,id);this.save(actor,{...v,revision:v.revision+1,state:'attempted',updatedAt:this.now()});
  });
  if(result.receipt)this.original.recordReceipt(this.original.inspect(actor,connectionId,id)!.key,result.effectId,result.receipt);
  return this.observe(actor,connectionId,id,result.effectId,result.receipt);
 }
 async reconcile(actor:IntegrationActor,connectionId:string,id:string){
  actor=structuredClone(actor);await this.actors.assert(actor,false);const v=this.vault.withObservedTime(()=>this.db.transaction(()=>{this.owner(actor);const value=this.read(actor,connectionId);if(!value||value.id!==id)throw new HostError('FENCE_STALE');return value;}).immediate(),this.now);if(v.state!=='attempted')return this.view(v);
  let receipt:IntegrationHistoryReceipt|null;try{receipt=await this.commands.operation(actor,connectionId,v.operationId);}catch(error){if(error instanceof HostError&&error.code==='DELIVERY_UNKNOWN')return this.get(actor,connectionId);throw error;}
  return this.observe(actor,connectionId,id,this.original.inspect(actor,connectionId,v.operationId)?.effectId??null,receipt);
 }
 private observe(actor:IntegrationActor,connectionId:string,id:string,effectId:string|null,receipt:IntegrationHistoryReceipt|null){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
  this.owner(actor);const v=this.read(actor,connectionId);if(!v||v.id!==id)throw new HostError('FENCE_STALE');if(v.state!=='attempted')return this.view(v);
  const creation=v.operation==='task.create'?'taskId':v.operation==='plan.create'?'planId':v.operation==='loop.create'?'loopId':null;
  const known=receipt?.deliveryState==='rejected'||receipt?.deliveryState==='accepted'&&(!creation||receipt.nativeIds[creation]!==null);
  if(!known&&effectId===v.effectId)return this.view(v);
  const next={...v,revision:v.revision+1,state:known?'known' as const:'attempted' as const,effectId,updatedAt:time};this.save(actor,next);return this.view(next);
 }).immediate(),this.now);}
 /** Final response disclosure is checked again synchronously by runtime. */
 assertPreview(actor:IntegrationActor,connectionId:string,id:string,revision:number,authenticationReady:boolean){this.owner(actor,true);const v=this.read(actor,connectionId);if(!v||v.id!==id||v.revision!==revision||v.state!=='prepared')throw new HostError('FENCE_STALE');const c=this.validate(actor,v.draft);if(authenticationReady)this.permissions.assert(actor,c,v.draft);}
}
