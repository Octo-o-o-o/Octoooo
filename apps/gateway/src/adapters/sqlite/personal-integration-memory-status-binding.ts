import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {integrationVersionForSchema} from '@anyvia/contracts/integration-history';
import {INTEGRATION_MEMORY_PRIVATE_PROFILE,integrationMemoryPrivateRequestDigest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OriginalMemoryUseRecord,OriginalMemoryStatusRecord} from './personal-integration-memory-use-types.js';

const equal=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
function broken():never{throw new HostError('RESTORE_QUARANTINED');}
/** Exact ORIGINAL accepted pair only. This is journal integrity, not a Native
 * signature, a current Source grant, compiler trust or fresh Recovery proof. */
export function assertOriginalPrivateStatusBinding(value:OriginalMemoryUseRecord,request:IntegrationMemoryPrivateRequest):void {
  const original=value.privateRequest,response=value.response,p=request.payload;
  if(value.input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||!original||!response||p.kind!=='status'||request.payloadDigest!==integrationMemoryPrivateRequestDigest(request)||p.originalUseRequestDigest!==value.requestDigest||p.statusRequest.proofDigest!==integrationDigest(p.statusRequest.proof)||!equal(p.projection,original.payload.projection)||!equal(p.subject,original.payload.subject)||!equal(p.receiver,original.payload.receiver)||p.purpose!==original.payload.purpose)throw new HostError('IDEMPOTENCY_CONFLICT');
  for(const field of ['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','sourceAuthorityId']as const)if(request[field]!==original[field])throw new HostError('IDEMPOTENCY_CONFLICT');
  const proofs=response.decision.kind==='use'?response.decision.proofs:response.decision.kind==='preflight'?[response.decision.proof]:[];
  if(!proofs.some(proof=>equal(proof,p.statusRequest.proof)))throw new HostError('IDEMPOTENCY_CONFLICT');
}
export function assertOriginalPrivateStatusResponse(request:IntegrationMemoryPrivateRequest,response:IntegrationMemoryPrivateResponse):void {
  for(const field of ['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','sourceRequestId','sourceAuthorityId','challenge']as const)if(request[field]!==response[field])throw new HostError('IDEMPOTENCY_CONFLICT');
  const p=request.payload;
  if(p.kind!=='status'||response.requestDigest!==request.payloadDigest||response.sourceRegistrationId!==p.projection.route.sourceRegistrationId||response.sourceRegistrationRevision!==p.projection.route.sourceRegistrationRevision||response.authorityProjectionDigest!==integrationDigest(p.projection)||response.closedSnapshotDigest!==p.projection.closedSnapshotDigest||!['status','denied','unknown'].includes(response.decision.kind)||response.expiresAt>request.expiresAt||response.expiresAt<=response.issuedAt)throw new HostError('IDEMPOTENCY_CONFLICT');
  if(response.decision.kind==='status'){
    const s=response.decision.status,r=p.statusRequest;
    if(s.requestId!==r.requestId||s.nonce!==r.nonce||s.proofDigest!==r.proofDigest||s.expiresAt>response.expiresAt)throw new HostError('IDEMPOTENCY_CONFLICT');
  }
}
export function assertOriginalPrivateStatusJournal(value:OriginalMemoryUseRecord):void {
  const statuses=value.privateStatuses;
  if(statuses===undefined)return;
  if(value.input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||!Array.isArray(statuses)||statuses.length>128||new Set(statuses.map(s=>s.sourceRequestId)).size!==statuses.length||statuses.some(s=>s.sourceRequestId===value.sourceRequestId))broken();
  for(const s of statuses){
    if(!s||typeof s.sourceRequestId!=='string'||!s.sourceRequestId||!/^sha256:[a-f0-9]{64}$/.test(s.requestDigest)||!['reserved','released','revoked'].includes(s.state)||!Number.isSafeInteger(s.createdAt)||s.createdAt<0||s.responseDigest!==null&&!/^sha256:[a-f0-9]{64}$/.test(s.responseDigest))broken();
    if(s.state==='revoked'){
      if(value.state!=='revoked'||s.request!==null||s.response!==null)broken();continue;
    }
    if(value.state==='revoked'||!s.request||s.request.sourceRequestId!==s.sourceRequestId||s.request.payloadDigest!==s.requestDigest||integrationVersionForSchema(s.request.schemaDigest)!==s.request.contractVersion||s.state==='reserved'&&(s.response!==null||s.responseDigest!==null)||s.state==='released'&&(!s.response||integrationDigest(s.response)!==s.responseDigest))broken();
    assertOriginalPrivateStatusBinding(value,s.request);
    if(s.response)assertOriginalPrivateStatusResponse(s.request,s.response);
  }
}
export function minimalOriginalMemoryStatus(s:OriginalMemoryStatusRecord){return{sourceRequestId:s.sourceRequestId,requestDigest:s.requestDigest,state:s.state,responseDigest:s.responseDigest,nativeUseEvidence:'not_observed' as const};}
