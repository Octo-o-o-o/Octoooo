import {verify,createHash,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS} from '@anyvia/contracts/integration-memory-source';
import {decodeIntegrationMemoryPrivatePoll,decodeIntegrationMemoryPrivatePage,decodeIntegrationMemoryPrivateAck,integrationMemoryPrivateRequestDigest,type IntegrationMemoryPrivatePoll,type IntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';
type PrivateTransportIdentity=Pick<IntegrationMemoryPrivateResponse,'contractVersion'|'schemaDigest'|'connectionId'|'connectionEpoch'|'tenantId'|'actorId'|'deviceId'|'hostId'|'octodeskInstanceId'>;

/** Native-only carrier verification. This does not construct Source policy,
 * grant Memory use, validate graph completeness or turn an ACK into used. */
function authenticated(value:{signature:string},key:KeyObject):void{
  const {signature,...body}=value;
  if(!verify(null,Buffer.from(canonicalHost(body)),key,Buffer.from(signature,'base64url')))throw new HostError('AUTH_REVOKED');
}
function pinned(key:KeyObject,binding:IntegrationConnectionBinding):void{
  if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||'sha256:'+createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex')!==binding.instanceFingerprint)throw new HostError('TARGET_CHANGED');
}
export function assertNativePrivateSourcePoll(input:IntegrationMemoryPrivatePoll,b:IntegrationConnectionBinding,schemaDigest:string){
  const poll=decodeIntegrationMemoryPrivatePoll(input);
  if(poll.contractVersion!==INTEGRATION_CONTRACT_VERSION||poll.schemaDigest!==schemaDigest||poll.connectionId!==b.connectionId||poll.connectionEpoch!==b.connectionEpoch||poll.producer.kind!=='native_instance'||poll.producer.instanceFingerprint!==b.instanceFingerprint)throw new HostError('TARGET_CHANGED');
  return poll;
}
export function assertNativePrivateSourceResponse(input:PrivateTransportIdentity,b:IntegrationConnectionBinding,schemaDigest:string):void{
  if(input.contractVersion!==INTEGRATION_CONTRACT_VERSION||input.schemaDigest!==schemaDigest||input.connectionId!==b.connectionId||input.connectionEpoch!==b.connectionEpoch||input.tenantId!==b.tenantId||input.actorId!==b.actorId||input.deviceId!==b.deviceId||input.hostId!==b.hostId||input.octodeskInstanceId!==b.instanceId)throw new HostError('TARGET_CHANGED');
}
export function verifyNativePrivateSourcePage(input:unknown,pollInput:IntegrationMemoryPrivatePoll,b:IntegrationConnectionBinding,key:KeyObject,schemaDigest:string,credentialExpiresAt:number,now:number){
  pinned(key,b);const poll=assertNativePrivateSourcePoll(pollInput,b,schemaDigest),page=decodeIntegrationMemoryPrivatePage(input),margin=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(credentialExpiresAt)||page.contractVersion!==INTEGRATION_CONTRACT_VERSION||page.schemaDigest!==schemaDigest||page.connectionId!==b.connectionId||page.connectionEpoch!==b.connectionEpoch||page.pollId!==poll.pollId||page.nonce!==poll.nonce||canonicalHost(page.producer)!==canonicalHost(poll.producer)||page.entries.length>poll.limit||page.issuedAt>now+margin||page.expiresAt<=now+margin||page.expiresAt<=page.issuedAt||page.expiresAt-page.issuedAt>30000||page.expiresAt>credentialExpiresAt)throw new HostError('AUTH_REVOKED');
  if(poll.cursor?(page.streamId!==poll.cursor.streamId||page.streamEpoch!==poll.cursor.streamEpoch||page.from!==poll.cursor.sequence):page.from!=='0')throw new HostError('FENCE_STALE');
  let sequence=BigInt(page.from);
  for(const entry of page.entries){
    if(BigInt(entry.sequence)!==++sequence)throw new HostError('FENCE_STALE');
    if(entry.kind==='request'){
      const request:IntegrationMemoryPrivateRequest=entry.request;
      assertNativePrivateSourceResponse(request,b,schemaDigest);
      if(canonicalHost(request.signer)!==canonicalHost(page.producer)||request.payloadDigest!==integrationMemoryPrivateRequestDigest(request))throw new HostError('AUTH_REVOKED');authenticated(request,key);
      // Controller A is original Source/Native authority. Carrier B's list
      // of executable workspaces cannot authorize or rewrite that controller.
    }
  }
  if(sequence!==BigInt(page.through)||page.more&&page.entries.length===0)throw new HostError('FENCE_STALE');authenticated(page,key);return structuredClone(page);
}
export function verifyNativePrivateSourceAck(input:unknown,response:IntegrationMemoryPrivateResponse,b:IntegrationConnectionBinding,key:KeyObject,schemaDigest:string,now:number){
  pinned(key,b);assertNativePrivateSourceResponse(response,b,schemaDigest);const ack=decodeIntegrationMemoryPrivateAck(input),margin=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!Number.isSafeInteger(now)||now<0||ack.contractVersion!==INTEGRATION_CONTRACT_VERSION||ack.schemaDigest!==schemaDigest||ack.connectionId!==b.connectionId||ack.connectionEpoch!==b.connectionEpoch||ack.sourceRequestId!==response.sourceRequestId||ack.requestDigest!==response.requestDigest||ack.responseDigest!==integrationDigest(response)||ack.signer.kind!=='native_instance'||ack.signer.instanceFingerprint!==b.instanceFingerprint||ack.persistedAt<response.issuedAt-margin||ack.persistedAt>now+margin)throw new HostError('RECEIPT_CONFLICT');
  authenticated(ack,key);return structuredClone(ack);
}
