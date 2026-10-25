import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS} from '@anyvia/contracts/integration-memory-source';
import {INTEGRATION_MEMORY_PRIVATE_PROFILE,decodeIntegrationMemoryPrivateRequest,decodeIntegrationMemoryPrivateResponse,integrationMemoryPrivateRequestDigest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OriginalMemoryUseInput} from './personal-integration-memory-use-types.js';

/** Journal binding only. The Original Source service must first verify the
 * current Native/cloud registration, signature, authority route and Recovery.
 * This adapter cannot turn an incoming request into a permission or proof. */
export function assertOriginalPrivateUseBinding(input:OriginalMemoryUseInput,requestInput:IntegrationMemoryPrivateRequest):IntegrationMemoryPrivateRequest{
  const request=decodeIntegrationMemoryPrivateRequest(requestInput),payload=request.payload;
  if(input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||input.privatePurpose!==payload.purpose||payload.kind==='status'||request.payloadDigest!==integrationMemoryPrivateRequestDigest(request)||input.requestDigest!==request.payloadDigest||input.sourceRequestId!==request.sourceRequestId||input.identity.connectionId!==request.connectionId||input.identity.nativeInstanceId!==request.octodeskInstanceId||input.identity.sourceAuthorityId!==request.sourceAuthorityId||input.identity.kind!==(payload.kind==='preflight'?'preflight':'use')||input.identity.useOperationId!==payload.projection.useOperationId||input.recipient.sessionId!==payload.receiver.registeredRecipientId||payload.kind==='use'&&input.use!==payload.use||payload.kind==='preflight'&&input.use!=='capture'||payload.projection.route.sourceAuthorityId!==request.sourceAuthorityId||payload.projection.route.transport.connectionId!==request.connectionId||payload.projection.route.transport.connectionEpoch!==request.connectionEpoch)throw new HostError('IDEMPOTENCY_CONFLICT');
  return request;
}
export function assertOriginalPrivateResponseBinding(input:OriginalMemoryUseInput,requestInput:IntegrationMemoryPrivateRequest,responseInput:IntegrationMemoryPrivateResponse):IntegrationMemoryPrivateResponse{
  const request=assertOriginalPrivateUseBinding(input,requestInput),response=decodeIntegrationMemoryPrivateResponse(responseInput),projection=request.payload.projection;
  for(const key of ['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','sourceRequestId','sourceAuthorityId','challenge']as const)if(response[key]!==request[key])throw new HostError('IDEMPOTENCY_CONFLICT');
  if(response.requestDigest!==request.payloadDigest||response.sourceRegistrationId!==projection.route.sourceRegistrationId||response.sourceRegistrationRevision!==projection.route.sourceRegistrationRevision||response.authorityProjectionDigest!==integrationDigest(projection)||response.closedSnapshotDigest!==projection.closedSnapshotDigest||!['denied','unknown',request.payload.kind].includes(response.decision.kind)||response.issuedAt<request.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||response.expiresAt<=response.issuedAt||response.expiresAt>request.expiresAt)throw new HostError('IDEMPOTENCY_CONFLICT');
  return response;
}
export function assertOriginalMemoryUseWire(input:OriginalMemoryUseInput,response:{format:string}|null):void{
  const privateWire=input.wireProfile===INTEGRATION_MEMORY_PRIVATE_PROFILE;
  if(Object.keys(input.identity).some(key=>!['connectionId','nativeInstanceId','kind','useOperationId','sourceAuthorityId'].includes(key))||input.identity.sourceAuthorityId!==undefined&&(typeof input.identity.sourceAuthorityId!=='string'||input.identity.sourceAuthorityId.length<1||input.identity.sourceAuthorityId.length>256||Array.from(input.identity.sourceAuthorityId).some(character=>/\s/.test(character)||character.charCodeAt(0)<32)))throw new HostError('RESTORE_QUARANTINED');
  if(input.wireProfile!==undefined&&!privateWire||privateWire&&(typeof input.privatePurpose!=='string'||input.privatePurpose.length<1||input.privatePurpose.length>128)||!privateWire&&input.privatePurpose!==undefined||response&&response.format!==(privateWire?'anyvia.integration.memory-source-response/2':'anyvia.integration.memory-source-response/1'))throw new HostError('RESTORE_QUARANTINED');
}
