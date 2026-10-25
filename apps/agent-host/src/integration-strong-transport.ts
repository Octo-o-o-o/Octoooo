import {verify,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationStrongPoll,decodeIntegrationStrongPage,decodeIntegrationStrongAck,type IntegrationStrongPoll,type IntegrationStrongRequest,type IntegrationStrongResponse} from '@anyvia/contracts/integration-strong-auth';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';
type Pin={contractVersion:string;schemaDigest:string;connectionId:string;connectionEpoch:string};
function authenticated(value:{signature:string},key:KeyObject){const {signature,...body}=value;if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(canonicalHost(body)),key,Buffer.from(signature,'base64url')))throw new HostError('AUTH_REVOKED');}
export function assertNativeStrongBinding(value:Pin,b:IntegrationConnectionBinding,schemaDigest:string){if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==schemaDigest||value.connectionId!==b.connectionId||value.connectionEpoch!==b.connectionEpoch)throw new HostError('TARGET_CHANGED');}
export function assertNativeStrongRequest(value:IntegrationStrongRequest,b:IntegrationConnectionBinding,schemaDigest:string){
 assertNativeStrongBinding(value,b,schemaDigest);const m=value.ownerMapping;assertNativeStrongBinding(m,b,schemaDigest);
 if(m.native.instanceId!==b.instanceId||m.native.fingerprint!==b.instanceFingerprint)throw new HostError('TARGET_CHANGED');
 for(const k of ['tenantId','actorId','hostId','deviceId'] as const)if(m.remote[k]!==b[k])throw new HostError('TARGET_CHANGED');
}
/** Carrier authentication only; Original authorities still verify scope,
 * mapping, UV and atomic once-consumption. Native ACK never means execution. */
export function verifyNativeStrongPage(input:unknown,pollInput:IntegrationStrongPoll,b:IntegrationConnectionBinding,key:KeyObject,schemaDigest:string,credentialExpiresAt:number,now:number){
 const poll=decodeIntegrationStrongPoll(pollInput),p=decodeIntegrationStrongPage(input);assertNativeStrongBinding(poll,b,schemaDigest);assertNativeStrongBinding(p,b,schemaDigest);
 if(integrationKeyFingerprint(key)!==b.instanceFingerprint||p.instanceId!==b.instanceId||p.instanceFingerprint!==b.instanceFingerprint||p.pollId!==poll.pollId||p.nonce!==poll.nonce||p.entries.length>poll.limit||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(credentialExpiresAt)||p.issuedAt>now+5000||p.expiresAt<=now+5000||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>30000||p.expiresAt>credentialExpiresAt)throw new HostError('AUTH_REVOKED');
 if(poll.cursor?(p.streamId!==poll.cursor.streamId||p.streamEpoch!==poll.cursor.streamEpoch||p.from!==poll.cursor.sequence):p.from!=='0')throw new HostError('FENCE_STALE');
 let sequence=BigInt(p.from);
 for(const entry of p.entries){if(BigInt(entry.sequence)!==++sequence)throw new HostError('FENCE_STALE');if(entry.kind==='request'){assertNativeStrongRequest(entry.request,b,schemaDigest);authenticated(entry.request,key);authenticated(entry.request.ownerMapping,key);}}
 if(sequence!==BigInt(p.through)||p.more&&!p.entries.length)throw new HostError('FENCE_STALE');authenticated(p,key);return p;
}
export function verifyNativeStrongAck(input:unknown,response:IntegrationStrongResponse,b:IntegrationConnectionBinding,key:KeyObject,schemaDigest:string,now:number){
 const ack=decodeIntegrationStrongAck(input);assertNativeStrongBinding(response,b,schemaDigest);assertNativeStrongBinding(ack,b,schemaDigest);
 if(integrationKeyFingerprint(key)!==b.instanceFingerprint||ack.instanceId!==b.instanceId||ack.instanceFingerprint!==b.instanceFingerprint||ack.nativeChallengeId!==response.nativeChallengeId||ack.requestDigest!==response.requestDigest||ack.responseDigest!==integrationDigest(response)||!Number.isSafeInteger(now)||now<0||ack.persistedAt<response.issuedAt-5000||ack.persistedAt>now+5000)throw new HostError('RECEIPT_CONFLICT');authenticated(ack,key);return ack;
}
