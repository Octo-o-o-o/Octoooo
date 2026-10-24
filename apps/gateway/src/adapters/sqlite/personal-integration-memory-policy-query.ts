import {createPublicKey} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateTrust} from '@anyvia/contracts/integration-memory-private-exchange';
import type {IntegrationCommands} from '../../modules/personal/application/integration-commands.js';
import type {OriginalIntegrationMemoryAuthorityDirectory} from '../../modules/personal/ports/integration-memory.js';
import type {PersonalIntegrationIdentities} from './personal-integration-identities.js';
import type {PersonalIntegrationMemoryRegistry} from './personal-integration-memory-registry.js';
import type {PersonalIntegrationMemoryUses,OriginalMemoryUseIdentity} from './personal-integration-memory-uses.js';

export function originalMemoryPrivateUseIdentity(request:IntegrationMemoryPrivateRequest):OriginalMemoryUseIdentity {
  if(request.payload.kind==='status')throw new HostError('INVALID_REQUEST');
  return{connectionId:request.connectionId,nativeInstanceId:request.octodeskInstanceId,sourceAuthorityId:request.sourceAuthorityId,kind:request.payload.kind,useOperationId:request.payload.projection.useOperationId};
}
const equal=(left:unknown,right:unknown)=>integrationDigest(left)===integrationDigest(right);

/** A current Native policy query uses the ORIGINAL Personal command saga and
 * sole Execution effect. Historical receiver approval only authenticates an
 * incoming request before that query; it never authorizes a Source proof.
 * Compiler preflight needs a separately trusted Original compiler directory. */
export class PersonalIntegrationMemoryPolicyQuery {
  constructor(private readonly recipients:Pick<PersonalIntegrationMemoryRegistry,'registeredForNative'>,private readonly uses:Pick<PersonalIntegrationMemoryUses,'current'|'privateRequest'|'privateExchange'|'currentPrivateStatus'>,private readonly identities:Pick<PersonalIntegrationIdentities,'delegatedActor'|'assert'>,private readonly commands:Pick<IntegrationCommands,'submit'>,private readonly directory:OriginalIntegrationMemoryAuthorityDirectory,private readonly now:()=>number=Date.now){}
  private registered(request:IntegrationMemoryPrivateRequest){
    const value=this.recipients.registeredForNative(request.connectionId,request.payload.receiver.registeredRecipientId),c=value.connection,r=value.sourceAuthority;
    if(!r||r.state!=='active'||c.state!=='active'||c.instanceId!==request.octodeskInstanceId||c.connectionEpoch!==request.connectionEpoch||r.registration.issuerAuthorityId!==request.sourceAuthorityId||r.registration.registrationId!==request.payload.projection.route.sourceRegistrationId||r.registration.revision!==request.payload.projection.route.sourceRegistrationRevision)throw new HostError('AUTH_REVOKED');
    const trust:IntegrationMemoryPrivateTrust={approval:c.approval,instanceKey:createPublicKey(c.approval.publicKey),receiver:value.receiver,authority:{registration:r.registration,keys:new Map(r.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))},acceptedExchange:digest=>{try{return this.uses.privateExchange(digest);}catch{return null;}}};
    return{value,trust};
  }
  /** Crypto/identity authentication using previously approved metadata only.
   * It admits no data or action and is not the subsequent fresh policy query. */
  authenticate(input:IntegrationMemoryPrivateRequest){
    const request=structuredClone(decodeIntegrationMemoryPrivateRequest(input));
    if(request.payload.kind==='preflight')throw new HostError('CAPABILITY_UNVERIFIED');
    const registered=this.registered(request);verifyIntegrationMemoryPrivateRequest(request,registered.trust,this.now());return{request,...registered};
  }
  /** No body leaves this service. The Original use/raw request must already
   * be durably reserved before the FIRST outbound Native query. */
  async authority(input:IntegrationMemoryPrivateRequest){
    const authenticated=this.authenticate(input),request=authenticated.request,registered={value:authenticated.value,trust:authenticated.trust},snapshot=integrationDigest(registered.value);
    const originalRequest=request.payload.kind==='status'?this.uses.currentPrivateStatus(request).originalRequest:request,identity=originalMemoryPrivateUseIdentity(originalRequest);
    const current=()=>{
      const check=this.registered(request);
      if(integrationDigest(check.value)!==snapshot)throw new HostError('FENCE_STALE');
      const receipt=this.uses.current(identity,originalRequest.payloadDigest).receipt;
      if(receipt.sourceRequestId!==originalRequest.sourceRequestId||!equal(this.uses.privateRequest(identity,originalRequest.payloadDigest),originalRequest))throw new HostError('IDEMPOTENCY_CONFLICT');
      if(request.payload.kind==='status'&&!equal(this.uses.currentPrivateStatus(request).originalRequest,originalRequest))throw new HostError('IDEMPOTENCY_CONFLICT');
      verifyIntegrationMemoryPrivateRequest(request,check.trust,this.now());return check;
    };
    current();
    // Business identity excludes the payload digest. Altered input with the
    // same sourceRequestId must conflict with the original durable journal.
    const operationId='memory-policy:'+integrationDigest({format:'anyvia.personal.memory-policy-query/1',connectionId:request.connectionId,sourceAuthorityId:request.sourceAuthorityId,sourceRequestId:request.sourceRequestId}).slice(7);
    const actor=await this.identities.delegatedActor(registered.value.connection.originalScopeRef,operationId);current();
    const connection=registered.value.connection;
    // A Namespace-only connection uses its ORIGINAL typed target and null.
    // Existing execution connections retain their actual B workspace.
    const workspaces=connection.approval.workspaces.filter(workspace=>connection.manifest.workspaces.some(actual=>equal(actual,workspace))).sort((a,b)=>integrationDigest(a).localeCompare(integrationDigest(b)));
    if(!connection.namespaceTarget&&!workspaces.length)throw new HostError('WORKSPACE_CHANGED');
    const submitted=await this.commands.submit(actor,{operationId,connectionId:request.connectionId,workspaceId:connection.namespaceTarget?null:workspaces[0]!.id,operation:'memory.sourceAuthorityGet',objectId:null,expectedRevision:null,payload:{sourceAuthorityId:request.sourceAuthorityId,registrationId:registered.trust.authority.registration.registrationId},deadline:request.expiresAt});current();
    await this.identities.assert(actor,false);current();
    if(!submitted.receipt||submitted.receipt.deliveryState!=='accepted'||submitted.receipt.executionState!=='succeeded')throw new HostError('DELIVERY_UNKNOWN');
    const evidence=await this.directory.authority(actor,request.connectionId,operationId);current();
    await this.identities.assert(actor,false);current();
    if(evidence.state.state!=='active'||!evidence.state.receipt||!equal(evidence.connection,connection)||!equal(evidence.state.receipt.registration,registered.trust.authority.registration))throw new HostError('AUTH_REVOKED');
    const assertCurrent=()=>{
      const time=this.now();
      if(time<evidence.receivedAt||time-evidence.receivedAt>=30000||evidence.state.observedAt>time+1000||evidence.state.observedAt<time-30000)throw new HostError('AUTH_REVOKED');
      current();
    };
    assertCurrent();return{operationId,actor,registered:registered.value,trust:registered.trust,evidence,assertCurrent};
  }
}
