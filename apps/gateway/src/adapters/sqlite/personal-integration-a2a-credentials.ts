import {a2aDpopJkt,verifyA2ADpop,A2ADpopNonceRequired} from '../host-transport/integration-a2a-dpop.js';
import {PersonalIntegrationA2AProofs} from './personal-integration-a2a-proof.js';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError,identifier} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalA2ACredentialInput,PersonalA2ACredentialView} from '@anyvia/contracts/personal-execution';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {IntegrationA2APrincipal} from '../../modules/personal/ports/integration-a2a.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {PersonalIntegrationIdentities} from './personal-integration-identities.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import {assertPersonalIntegrationA2A} from './personal-integration-a2a-schema.js';
interface Credential extends PersonalA2ACredentialView {format:'anyvia.original.a2a-credential/2';identity:{nodeId:string;tenantId:string;actorId:string;deviceId:string};expected:IntegrationActor['ownerBoundary'];inputDigest:string;tokenDigest:string;scopeGrantId:string;scopeGrantRevision:number;connectionEpoch:string;authorityEpoch:string;createdAt:number}
const object=(nodeId:string,id:string)=>'integration-a2a-credential:'+integrationDigest([nodeId,id]).slice(7);
const same=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
/** Durable preparation only until the new Native external-client receiver
 * approval/import contract is implemented. Prepared secrets never authenticate.
 * Policy revision is independent from storage revision: activation/revocation
 * must not silently change the Native-approved public credential policy.
 * No activation method or fallback Native approval is provided here.
 * Resource-bound transport credential only. The SAME Original Personal scope,
 * Native approval, Recovery and once-UV checks still admit every command. */
export class PersonalIntegrationA2ACredentials{
 private readonly handles=new WeakMap<IntegrationActor,{id:string;revision:number;digest:string}>();
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly identities:Pick<PersonalIntegrationIdentities,'assert'|'assertCurrent'|'delegatedActor'>,private readonly original:PersonalIntegrationIntents,readonly endpoint:string,private readonly now:()=>number=Date.now){if(!vault.usesDatabase(db)||!dispatch.usesDatabase(db))throw new HostError('TENANT_MISMATCH');const u=new URL(endpoint);if(u.username||u.password||u.search||u.hash||u.pathname!=='/v3/a2a'||u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw new HostError('INVALID_REQUEST');}
 private all():Credential[]{
  assertPersonalIntegrationA2A(this.db);const rows=this.db.prepare("SELECT id,revision FROM personal_objects WHERE id GLOB 'integration-a2a-credential:*' ORDER BY id LIMIT 257").all() as Array<{id:string;revision:number}>;
  if(rows.length>256)throw new HostError('CAPACITY_EXHAUSTED');
  return rows.map(row=>{const item=this.vault.readServiceObject<Credential>('integration',row.id),c=item?.value;if(!item||!c||c.format!=='anyvia.original.a2a-credential/2'||c.revision!==row.revision||!/^[1-9][0-9]{0,18}$/.test(c.policyRevision)||item.revision!==row.revision||object(c.identity.nodeId,c.id)!==row.id||!['prepared','revoked'].includes(c.state))throw new HostError('RESTORE_QUARANTINED');this.vault.assertIntegrationMemoryMetadata(row.id,row.revision,c);return c;});
 }
 private identity(actor:IntegrationActor){if(actor.scope.service||!actor.scope.device)throw new HostError('AUTH_REVOKED');return{nodeId:actor.ownerBoundary.nodeId,tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device};}
 private owner(actor:IntegrationActor){if(actor.originalScopeGrantId||!actor.scope.session)throw new HostError('AUTH_REVOKED');this.identities.assertCurrent(actor,true);}
 private save(actor:IntegrationActor,c:Credential){const id=object(c.identity.nodeId,c.id);this.vault.writeServiceObject('integration',id,c.revision,c);this.vault.recordIntegrationMemoryMetadata(id,actor.ownerBoundary);}
 private view(c:Credential):PersonalA2ACredentialView{return structuredClone({id:c.id,revision:c.revision,policyRevision:c.policyRevision,clientId:c.clientId,credentialEpoch:c.credentialEpoch,connectionEpoch:c.connectionEpoch,name:c.name,jkt:c.jkt,connectionId:c.connectionId,endpoint:c.endpoint,workspace:c.workspace,operations:c.operations,budget:c.budget,commandTtlMs:c.commandTtlMs,expiresAt:c.expiresAt,state:c.state});}
 private current(actor:IntegrationActor,c:Credential,time:number,preparation=false){
  this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);this.identities.assertCurrent(actor,false);
  if(c.state!==(preparation?'prepared':'active')||c.expiresAt<=time||c.endpoint!==this.endpoint||!same(c.identity,this.identity(actor))||!same(c.expected,actor.ownerBoundary)||actor.originalScopeGrantId&&actor.originalScopeGrantId!==c.scopeGrantId)throw new HostError('AUTH_REVOKED');
  const connection=this.original.connectionMetadata(c.connectionId),grant=this.dispatch.inspectGrant(c.scopeGrantId),scope=grant.integrationScope;
  if(!scope||!grant.active||grant.revision!==c.scopeGrantRevision||grant.expiresAt<=time||connection.state!=='active'||connection.originalScopeRef!==grant.id||connection.connectionEpoch!==c.connectionEpoch||connection.authorityEpoch!==c.authorityEpoch||connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device||connection.approval.grantExpiresAt<=time||scope.connectionId!==c.connectionId||scope.connectionEpoch!==c.connectionEpoch||!scope.workspaces.some(w=>same(w,c.workspace))||!connection.approval.workspaces.some(w=>same(w,c.workspace))||c.operations.some(op=>!scope.operations.includes(op)||!connection.approval.operations.includes(op)||!connection.manifest.capabilities.execute.includes(op)&&!connection.manifest.capabilities.observe.includes(op)))throw new HostError('AUTH_REVOKED');
  return connection;
 }
 async prepare(actor:IntegrationActor,input:PersonalA2ACredentialInput){
  actor=structuredClone(actor);input=structuredClone(input);await this.identities.assert(actor,true);
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.owner(actor);identifier(input.id);identifier(input.clientId);if(!/^[A-Za-z0-9_-]{16,128}$/.test(input.id)||!input.name.trim()||Array.from(input.name).length>100||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=time||input.expiresAt>time+7*86400000||!Number.isSafeInteger(input.commandTtlMs)||input.commandTtlMs<1000||input.commandTtlMs>120000||!input.operations.length||input.operations.length>100||new Set(input.operations).size!==input.operations.length)throw new HostError('INVALID_REQUEST');
   const rows=this.all(),previous=rows.find(c=>c.id===input.id),inputDigest=integrationDigest(input),jkt=a2aDpopJkt(input.publicKey);
   if(previous){if(previous.inputDigest!==inputDigest)throw new HostError('IDEMPOTENCY_CONFLICT');this.current(actor,previous,time,true);return{credential:this.view(previous),token:null};}
   // A lost response/reopened Owner page cannot replace a still-live original
   // client/key preparation with a new operation ID. Explicit revocation is
   // required before issuing a replacement, even when its secret was lost.
   if(rows.some(c=>c.state!=='revoked'&&c.connectionId===input.connectionId&&same(c.identity,this.identity(actor))&&(c.clientId===input.clientId||c.jkt===jkt)))throw new HostError('IDEMPOTENCY_CONFLICT');
   if(rows.length>=256)throw new HostError('CAPACITY_EXHAUSTED');
   const connection=this.original.connectionMetadata(input.connectionId),grant=this.dispatch.inspectGrant(connection.originalScopeRef),scope=grant.integrationScope,workspace=scope?.workspaces.find(w=>w.id===input.workspaceId);
   if(!scope||!workspace||input.expiresAt>Math.min(grant.expiresAt,connection.approval.grantExpiresAt))throw new HostError('AUTH_REVOKED');
   const validation={protocolVersion:'anyvia.integration/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:connection.manifest.schemaDigest,connectionId:connection.connectionId,connectionEpoch:connection.connectionEpoch,tenantId:connection.tenantId,actorId:connection.actorId,deviceId:connection.deviceId,hostId:connection.hostId,octodeskInstanceId:connection.instanceId,workspaceId:workspace.id,operationId:input.id,operation:'task.create',objectId:null,expectedRevision:null,authorityEpoch:connection.authorityEpoch,grantRef:grant.id,deadline:time+input.commandTtlMs,traceId:input.id,payloadDigest:integrationDigest(null),payload:{target:workspace,budget:input.budget,input:{text:'Credential policy validation only',memoryPackets:[],artifactRefs:[]},continuationOf:null}};
   decodeIntegrationCommand(validation);
   const token='ava2a_'+input.id+'.'+randomBytes(32).toString('base64url');
   const c:Credential={format:'anyvia.original.a2a-credential/2',id:input.id,revision:1,policyRevision:'1',clientId:input.clientId,credentialEpoch:randomBytes(32).toString('base64url'),name:input.name,jkt,connectionId:input.connectionId,endpoint:this.endpoint,workspace,operations:input.operations,budget:input.budget,commandTtlMs:input.commandTtlMs,expiresAt:input.expiresAt,state:'prepared',identity:this.identity(actor),expected:actor.ownerBoundary,inputDigest,tokenDigest:integrationDigest(token),scopeGrantId:grant.id,scopeGrantRevision:grant.revision,connectionEpoch:connection.connectionEpoch,authorityEpoch:connection.authorityEpoch,createdAt:time};
   this.current(actor,c,time,true);this.save(actor,c);return{credential:this.view(c),token};
  }).immediate(),this.now);
 }
 /** Final synchronous Owner secret response guard, after the last await. */
 assertPreparation(actor:IntegrationActor,view:PersonalA2ACredentialView):void{this.vault.withObservedTime(time=>{if(!this.db.inTransaction)throw new HostError('CAPABILITY_UNVERIFIED');this.owner(actor);const c=this.all().find(c=>c.id===view.id);if(!c||!same(this.view(c),view))throw new HostError('FENCE_STALE');this.current(actor,c,time,true);},this.now);}
 async list(actor:IntegrationActor,connectionId:string){await this.identities.assert(actor,false);return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);this.identities.assertCurrent(actor,false);return this.all().filter(c=>same(c.identity,this.identity(actor))&&c.connectionId===connectionId).map(c=>this.view(c));}).immediate(),this.now);}
 async revoke(actor:IntegrationActor,connectionId:string,id:string,revision:number){await this.identities.assert(actor,true);return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.owner(actor);const c=this.all().find(c=>c.id===id);if(!c||c.connectionId!==connectionId||!same(c.identity,this.identity(actor)))throw new HostError('AUTH_REVOKED');if(c.state==='revoked')return this.view(c);if(c.revision!==revision)throw new HostError('FENCE_STALE');const next={...c,revision:c.revision+1,state:'revoked' as const};this.save(actor,next);return this.view(next);}).immediate(),this.now);}
 async authenticate(authorization:string,requestId:string,proof:string,method:string,resource:string):Promise<IntegrationA2APrincipal>{
  const match=/^DPoP (ava2a_([A-Za-z0-9_-]{16,128})\.[A-Za-z0-9_-]{43})$/.exec(authorization);if(!match)throw new HostError('AUTH_REVOKED');
  const initial=this.vault.withObservedTime(()=>this.db.transaction(()=>{const c=this.all().find(c=>c.id===match[2]);if(!c||c.state!=='active'||!timingSafeEqual(Buffer.from(c.tokenDigest),Buffer.from(integrationDigest(match[1]))))throw new HostError('AUTH_REVOKED');return c;}).immediate(),this.now);
  // Only the configured public resource is accepted; never trust forwarding
  // headers to supply the proof URI or a client certificate/key binding.
  if(resource!==this.endpoint&&resource!==new URL('/.well-known/agent-card.json',this.endpoint).href)throw new HostError('AUTH_REVOKED');
  this.vault.withObservedTime(time=>verifyA2ADpop({proof,token:match[1]!,jkt:initial.jkt,method,resource,now:time}),this.now);
  const actor=await this.identities.delegatedActor(initial.scopeGrantId,requestId);
  const result=this.vault.withObservedTime(time=>this.db.transaction(()=>{
   const c=this.all().find(c=>c.id===initial.id);if(!c||!same(c,initial))throw new HostError('AUTH_REVOKED');
   const connection=this.current(actor,c,time),claims=verifyA2ADpop({proof,token:match[1]!,jkt:c.jkt,method,resource,now:time});
   const fence=new PersonalIntegrationA2AProofs(this.db,this.vault).consume(actor,{id:c.id,revision:c.revision,jkt:c.jkt,expiresAt:c.expiresAt},claims,time);
   if(fence.kind==='nonce')return fence;
   this.handles.set(actor,{id:c.id,revision:c.revision,digest:integrationDigest(c)});
   return{kind:'principal' as const,principal:{actor,client:Object.freeze({clientId:c.clientId,credentialId:c.id,credentialRevision:c.revision,credentialEpoch:c.credentialEpoch,connectionEpoch:c.connectionEpoch,resource:c.endpoint,jkt:c.jkt}),connectionId:c.connectionId,workspace:Object.freeze(structuredClone(c.workspace)),manifest:connection.manifest,operations:c.operations}};
  }).immediate(),this.now);
  if(result.kind==='nonce')throw new A2ADpopNonceRequired(result.nonce);
  return result.principal;
 }
 assertCurrent(actor:IntegrationActor):PersonalA2ACredentialView{return this.vault.withObservedTime(time=>this.db.transaction(()=>{const handle=this.handles.get(actor),c=handle&&this.all().find(c=>c.id===handle.id);if(!handle||!c||c.revision!==handle.revision||integrationDigest(c)!==handle.digest)throw new HostError('AUTH_REVOKED');this.current(actor,c,time);return this.view(c);}).immediate(),this.now);}
}
