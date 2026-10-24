import {isIntegrationSourceWriter} from '@anyvia/contracts/integration-source-writers';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION,type IntegrationNamespaceWatermark} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS} from '@anyvia/contracts/integration-memory-source';
import {integrationMemoryReceiverBindingDigest,type IntegrationMemorySourceUseProof,type IntegrationMemoryAuthorizationStatus} from '@anyvia/contracts/integration-memory-lifecycle';
import {verifyIntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateTrust} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OriginalMemoryRecoveryAuthority,OriginalMemoryRecoveryObservation} from '../../modules/personal/ports/integration-memory-source.js';
import type {PersonalWriteBoundary,PersonalIntegrationDataUse} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDataAccess} from './personal-data-access.js';
import type {PersonalIntegrationIdentities} from './personal-integration-identities.js';
import type {PersonalIntegrationMemorySources} from './personal-integration-memory-sources.js';
import type {PersonalIntegrationMemorySigning} from './personal-integration-memory-signing.js';
import type {PersonalIntegrationMemoryUses} from './personal-integration-memory-uses.js';
import {type PersonalIntegrationMemoryPolicyQuery,originalMemoryPrivateUseIdentity} from './personal-integration-memory-policy-query.js';

type Resolved=ReturnType<PersonalIntegrationMemorySources['resolve']>;
function originalDataUse(use:IntegrationMemorySourceUseProof['use']):PersonalIntegrationDataUse{
  if(use==='result_export'||use==='artifact_produce'||use==='message_persist')throw new HostError('CAPABILITY_UNVERIFIED');
  return use;
}
const equal=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
const unsigned=(value:{signature:string})=>Object.fromEntries(Object.entries(value).filter(([field])=>field!=='signature'));

/** The ORIGINAL Anyvia Source authority. This service reads real DataAccess
 * grants/contexts and opaque mappings, reserves original quotas, queries Native
 * policy through the original command saga, and anchors its journal before a
 * response can leave. Its return value is internal; transports must invoke the
 * synchronous final guard immediately before their actual write. */
export class PersonalIntegrationMemorySourceAuthorizer {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly data:PersonalDataAccess,private readonly sources:PersonalIntegrationMemorySources,private readonly signing:PersonalIntegrationMemorySigning,private readonly uses:PersonalIntegrationMemoryUses,private readonly policies:Pick<PersonalIntegrationMemoryPolicyQuery,'authenticate'|'authority'>,private readonly identities:Pick<PersonalIntegrationIdentities,'delegatedActor'|'assert'|'delegatedCommitFence'>,private readonly recovery:OriginalMemoryRecoveryAuthority,private readonly now:()=>number=Date.now){
    if(!vault.usesDatabase(db)||!data.usesDatabase(db)||!sources.usesDatabase(db)||!uses.usesDatabase(db)||!signing.usesDatabase(db))throw new HostError('TENANT_MISMATCH');
  }
  private original<T>(read:()=>T):T {
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{if(wall<time)throw new HostError('AUTH_REVOKED');return read();}).immediate(),this.now);
  }
  private resolve(request:IntegrationMemoryPrivateRequest,expected:PersonalWriteBoundary):Resolved[]{
    const p=request.payload;
    const use=p.kind==='use'?p.use:p.kind==='preflight'?'capture':p.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'?p.statusRequest.proof.use:'capture';
    const result=p.projection.dependencies.map(edge=>{
      const value=this.sources.resolve({sourceAccessRef:edge.sourceAccessRef,connectionId:request.connectionId,nativeInstanceId:request.octodeskInstanceId,registeredRecipientId:p.receiver.registeredRecipientId,recipientRevision:p.receiver.revision,configurationEpoch:p.receiver.configurationEpoch,use:originalDataUse(use),purpose:p.purpose},expected);
      if(value.packetId!==edge.packetId||value.deliveryId!==edge.deliveryId||!equal(value.originalSource,edge.originalSource)||this.signing.authorityId(value.context.spaceId)!==request.sourceAuthorityId)throw new HostError('AUTH_REVOKED');return value;
    });
    if(!result.length||result.some(value=>value.context.spaceId!==result[0]!.context.spaceId||!equal(value.principal,result[0]!.principal)))throw new HostError('AUTH_REVOKED');return result;
  }
  private activeKey(trust:IntegrationMemoryPrivateTrust,expected:PersonalWriteBoundary){
    const matches=trust.authority.registration.keys.flatMap(key=>{
      try{const actual=this.signing.active(key.kid,trust.authority.registration.issuerAuthorityId,expected);return equal(actual.key,key)?[actual]:[];}catch{return[];}
    }).sort((a,b)=>a.key.kid.localeCompare(b.key.kid));
    if(!matches.length)throw new HostError('AUTH_REVOKED');return matches[0]!;
  }
  private watermark(value:Resolved,authorityId:string,observedAt:number):IntegrationNamespaceWatermark {
    const status=this.vault.status();
    if(!status.nodeId||status.restoreQuarantined||value.source.deletionEpoch!==String(status.restrictionSequence))throw new HostError('RESTORE_QUARANTINED');
    const head={namespace:value.source.namespace,deletionEpoch:String(status.restrictionSequence),permissionEpoch:String(status.restrictionSequence),authorityId,authorityEpoch:String(status.authorityEpoch),observedAt};
    return{...head,evidenceDigest:integrationDigest({head,nodeId:status.nodeId,sourceMappingRevision:value.sourceMappingRevision,contextId:value.context.id,contextDigest:value.context.digest})};
  }
  private proof(request:IntegrationMemoryPrivateRequest,resolved:Resolved,index:number,key:ReturnType<PersonalIntegrationMemorySigning['active']>,observation:OriginalMemoryRecoveryObservation,issuedAt:number,expiresAt:number):IntegrationMemorySourceUseProof {
    if(request.payload.kind!=='use')throw new HostError('INVALID_REQUEST');
    const p=request.payload,c=resolved.context,processor=this.data.grant(c.spaceId,c.processorGrantId),disclosure=this.data.grant(c.spaceId,c.disclosureGrantId),authorityId=request.sourceAuthorityId;
    if(processor.revision!==c.processorGrantRevision||disclosure.revision!==c.disclosureGrantRevision||processor.kind!=='processor_read'||disclosure.kind!=='recipient_disclosure'||disclosure.integrationUse!==p.use)throw new HostError('AUTH_REVOKED');
    const reference=(grant:typeof processor)=>({authorityId,grantId:grant.id,revision:String(grant.revision),expiresAt:grant.expiresAt,evidenceDigest:integrationDigest(grant)}),use={...reference(disclosure),kind:'recipient_disclosure' as const,integrationUse:p.use},metadataOnly=['query','forget'].includes(p.use);
    const payload:Omit<IntegrationMemorySourceUseProof,'signature'>={format:'anyvia.integration.memory-source-use-proof/2',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:request.schemaDigest,issuerAuthorityId:authorityId,sourceRegistrationId:p.projection.route.sourceRegistrationId,sourceRegistrationRevision:p.projection.route.sourceRegistrationRevision,kid:key.key.kid,issuedAt,expiresAt,proofId:'memory-proof:'+integrationDigest([authorityId,request.sourceRequestId,p.projection.dependencies[index]!.nativeSource]).slice(7),revision:'1',immutablePreparation:p.immutablePreparation,useOperationId:p.projection.useOperationId,nativeEntity:p.projection.nativeEntity,nativeSource:p.projection.dependencies[index]!.nativeSource,originalSource:resolved.originalSource,source:resolved.source,originalSourceRefDigest:integrationDigest(resolved.originalSource),sourceRefDigest:integrationDigest(resolved.source),use:p.use,subject:p.subject,registeredRecipientId:resolved.receiver.registeredRecipientId,recipientRevision:resolved.receiver.revision,configurationEpoch:resolved.receiver.configurationEpoch,receiverBindingDigest:integrationMemoryReceiverBindingDigest(resolved.receiver),purpose:p.purpose,processingLocation:resolved.receiver.processingLocation,disclosure:{mode:metadataOnly?'metadata_only':'whole_dependency',fields:c.fields,contentDigest:resolved.source.contentDigest},authorizations:{processorRead:{...reference(processor),kind:'processor_read',integrationUse:null},recipientDisclosure:use,use},sourceWatermark:this.watermark(resolved,authorityId,issuedAt),recovery:{...observation.head}};
    return this.signing.sign<IntegrationMemorySourceUseProof>(key.id,payload,c.expected);
  }
  async authorize(input:IntegrationMemoryPrivateRequest){
    const authenticated=this.policies.authenticate(input),request=authenticated.request;
    // The shared wire can describe these distinct writers. Production still
    // requires their actual Original grant/receipt/receiver lifecycle; the
    // existing read/model/capture contexts cannot be reclassified as one.
    const payload=request.payload,use=payload.kind==='use'?payload.use:payload.kind==='status'&&payload.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'?payload.statusRequest.proof.use:null;
    if(isIntegrationSourceWriter(payload.projection.controller)||use!==null&&['result_export','artifact_produce','message_persist'].includes(use))throw new HostError('CAPABILITY_UNVERIFIED');
    const actor=await this.identities.delegatedActor(authenticated.value.connection.originalScopeRef,request.sourceRequestId);
    const identityFence=this.identities.delegatedCommitFence(actor);identityFence.assertCurrent();
    const {prepared,key}=this.original(()=>{this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);return{prepared:this.resolve(request,actor.ownerBoundary),key:this.activeKey(authenticated.trust,actor.ownerBoundary)};}),preparedDigest=integrationDigest(prepared);
    const current=()=>this.original(()=>{
      identityFence.assertCurrent();
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const check=this.policies.authenticate(request);
      if(!equal(check.value,authenticated.value)||!equal(this.activeKey(check.trust,actor.ownerBoundary),key)||integrationDigest(this.resolve(request,actor.ownerBoundary))!==preparedDigest)throw new HostError('FENCE_STALE');
    });
    current();
    if(request.payload.kind==='use'){
      this.uses.reservePrivate({identity:originalMemoryPrivateUseIdentity(request),sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,spaceId:prepared[0]!.context.spaceId,use:originalDataUse(request.payload.use),recipient:prepared[0]!.principal,contextIds:[...new Set(prepared.map(value=>value.context.id))],expected:actor.ownerBoundary},request);
    }else if(request.payload.kind==='status')this.uses.reservePrivateStatus(request);
    else throw new HostError('CAPABILITY_UNVERIFIED');
    const policy=await this.policies.authority(request);current();policy.assertCurrent();
    await this.identities.assert(actor,false);current();policy.assertCurrent();
    const checkStartedAt=this.now();let observation=await this.recovery.memorySourceHead();current();policy.assertCurrent();observation.assertCurrent();
    await this.identities.assert(actor,false);current();policy.assertCurrent();observation.assertCurrent();
    let response:IntegrationMemoryPrivateResponse|null=null;
    if(request.payload.kind==='status'){
      const stored=this.uses.currentPrivateStatus(request);response=stored.response;
      if(!response&&stored.receipt.responseDigest!==null)throw new HostError('DELIVERY_UNKNOWN');
    }else{
      const identity=originalMemoryPrivateUseIdentity(request),receipt=this.uses.current(identity,request.payloadDigest).receipt;
      if(receipt.responseDigest!==null)response=this.uses.privateResponse(identity,request.payloadDigest);
    }
    if(!response){
      const issuedAt=this.now(),registration=policy.trust.authority.registration,expiresAt=Math.min(request.expiresAt,key.key.notAfter,issuedAt+registration.maximumProofLifetimeMs,observation.head.observedAt+30000,...prepared.flatMap(value=>[value.source.expiresAt,value.context.expiresAt,value.receiver.expiresAt]));
      if(expiresAt<=issuedAt+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS)throw new HostError('AUTH_REVOKED');
      let decision:IntegrationMemoryPrivateResponse['decision'];
      if(request.payload.kind==='use')decision={kind:'use',proofs:this.original(()=>prepared.map((value,index)=>this.proof(request,value,index,key,observation,issuedAt,expiresAt)))};
      else if(request.payload.kind==='status'){
        const challenge=request.payload.statusRequest,proof=challenge.proof,statusExpiry=Math.min(expiresAt,proof.expiresAt,checkStartedAt+registration.maximumStatusLifetimeMs);
        if(statusExpiry<=issuedAt+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS)throw new HostError('AUTH_REVOKED');
        const heads=prepared.map(value=>this.watermark(value,request.sourceAuthorityId,issuedAt)),unique=[...new Map(heads.map(head=>[integrationDigest(head.namespace),head])).values()];
        const status=this.signing.sign<IntegrationMemoryAuthorizationStatus>(key.id,{format:'anyvia.integration.memory-authorization-status/2',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:request.schemaDigest,issuerAuthorityId:request.sourceAuthorityId,sourceRegistrationId:registration.registrationId,sourceRegistrationRevision:registration.revision,kid:key.key.kid,requestId:challenge.requestId,nonce:challenge.nonce,proofDigest:challenge.proofDigest,checkStartedAt,issuedAt,expiresAt:statusExpiry,authorized:true,authorizationBindingDigest:integrationDigest(unsigned(proof)),sourceWatermarks:unique,recovery:{...observation.head}},actor.ownerBoundary);
        decision={kind:'status',status};
      }else throw new HostError('CAPABILITY_UNVERIFIED');
      current();policy.assertCurrent();observation.assertCurrent();
      response=this.signing.sign<IntegrationMemoryPrivateResponse>(key.id,{format:'anyvia.integration.memory-source-response/2',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:request.schemaDigest,connectionId:request.connectionId,connectionEpoch:request.connectionEpoch,tenantId:request.tenantId,actorId:request.actorId,deviceId:request.deviceId,hostId:request.hostId,octodeskInstanceId:request.octodeskInstanceId,sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,sourceAuthorityId:request.sourceAuthorityId,challenge:request.challenge,responseId:'memory-response:'+integrationDigest([request.sourceAuthorityId,request.sourceRequestId]).slice(7),revision:'1',sourceRegistrationId:registration.registrationId,sourceRegistrationRevision:registration.revision,kid:key.key.kid,authorityProjectionDigest:integrationDigest(request.payload.projection),closedSnapshotDigest:request.payload.projection.closedSnapshotDigest,decision,issuedAt,expiresAt},actor.ownerBoundary);
      if(request.payload.kind==='use')verifyIntegrationMemoryPrivateResponse(response,request,policy.trust,issuedAt);
      if(request.payload.kind==='status')this.uses.releasePrivateStatus(request,response);else this.uses.releasePrivate(originalMemoryPrivateUseIdentity(request),request,response);
      // Persisting a signed response advances Original metadata. Obtain a NEW
      // independent head before transport; never reuse the invalid old guard
      // or re-sign the already frozen response to renew its TTL.
      observation=await this.recovery.memorySourceHead();current();policy.assertCurrent();observation.assertCurrent();
      await this.identities.assert(actor,false);current();policy.assertCurrent();observation.assertCurrent();
    }
    const assertCurrent=()=>{current();policy.assertCurrent();observation.assertCurrent();
      if(response!.expiresAt<=this.now()+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS)throw new HostError('AUTH_REVOKED');
      if(request.payload.kind==='status'){
        const stored=this.uses.currentPrivateStatus(request);if(!stored.response||!equal(stored.response,response))throw new HostError('DELIVERY_UNKNOWN');
      }else if(!equal(this.uses.privateResponse(originalMemoryPrivateUseIdentity(request),request.payloadDigest),response))throw new HostError('DELIVERY_UNKNOWN');
    };
    const revalidate=async()=>{await this.identities.assert(actor,false);assertCurrent();};
    assertCurrent();return{response:structuredClone(response),executionIdentity:identityFence.executionIdentity,assertCurrent,revalidate};
  }
}
