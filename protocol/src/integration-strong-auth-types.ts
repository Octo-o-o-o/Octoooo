import type {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import type {IntegrationMemoryRecoveryHead} from './integration-memory-types.js';

/** Separate from a transport ticket or a Memory source authorization. */
export const INTEGRATION_STRONG_OPERATIONS=['connection.approve','connection.rotate','connection.revoke','connection.drain','session.bind','plan.resume','loop.resume','loop.reviseBudgets','schedule.catchUp','memory.review','memory.apply','memory.correct','memory.forget','artifacts.patch'] as const;
export type IntegrationStrongOperation=typeof INTEGRATION_STRONG_OPERATIONS[number];
interface Pin {contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string}
export interface IntegrationOwnerMapping extends Pin {
 format:'octodesk.native.owner-mapping/1';mappingId:string;mappingRevision:string;
 native:{instanceId:string;fingerprint:string;principalKey:string;actorId:string;tenantId:string|null};
 remote:{actorId:string;tenantId:string;deviceId:string;hostId:string};
 connectionId:string;connectionEpoch:string;credentialId:string;grantRef:string;inviteDigest:string;
 approval:{bindingDigest:string;scopeDigest:string;approvedAt:number;confirmationId:string};
 issuedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationStrongBinding {
 connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;
 instanceId:string;instanceFingerprint:string;operationId:string;operation:IntegrationStrongOperation;
 workspaceId:string|null;objectId:string|null;expectedRevision:string|null;
 commandInputDigest:string;commandDigest:string;payloadDigest:string;executionGrantRef:string;dispatchId:string;scopeGrantId:string;scopeGrantRevision:number;scopeDigest:string;
 ownerLinkDigest:string;ownerMappingDigest:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number;
}
/** Issued only from the already consumed ORIGINAL domain challenge and
 * cryptographically verified WebAuthn ceremony, never from a caller's ref. */
export interface IntegrationStrongProof extends Pin {
 format:'anyvia.integration.strong-proof/1';proofId:string;issuerKid:string;issuerChallengeId:string;issuerChallengeRevision:number;
 assurance:'webauthn_uv';credentialId:string;verifiedAt:number;evidenceDigest:string;
 binding:IntegrationStrongBinding;recovery:IntegrationMemoryRecoveryHead;issuedAt:number;expiresAt:number;signature:string;
}
/** Created durably by Native after original transport and command admission
 * checks. Its boot/monotonic observation is local state, not echoed authority. */
export interface IntegrationStrongRequest extends Pin {
 format:'octodesk.native.strong-request/1';nativeChallengeId:string;nativeChallengeNonce:string;nativeBootId:string;
 phase:'admission'|'execution';strongAuthRef:string;proofId:string|null;proofDigest:string|null;
 connectionId:string;connectionEpoch:string;operationId:string;payloadDigest:string;commandInputDigest:string;commandDigest:string;
 ownerMapping:IntegrationOwnerMapping;issuedAt:number;expiresAt:number;signature:string;
}
interface ResponseBase extends Pin {
 format:'anyvia.integration.strong-response/1';issuerKid:string;nativeChallengeId:string;nativeChallengeNonce:string;nativeBootId:string;
 requestDigest:string;connectionId:string;connectionEpoch:string;operationId:string;payloadDigest:string;
 checkedAt:number;issuedAt:number;expiresAt:number;signature:string;
}
export type IntegrationStrongResponse=ResponseBase&(
 {authorized:false;reasonCode:'not_authorized'|'reconciliation_required'}|
 {authorized:true;proof:IntegrationStrongProof;proofDigest:string;issuerState:{enabled:true;fingerprint:string;revokedAt:null};
  consumed:{dispatchId:string;operationId:string;payloadDigest:string};
  current:{authorityEpoch:number;vaultGeneration:number;restrictionSequence:number;recovery:IntegrationMemoryRecoveryHead}}
);
export interface IntegrationStrongPoll extends Pin {
 format:'octodesk.native.strong-poll/1';connectionId:string;connectionEpoch:string;pollId:string;nonce:string;
 cursor:{streamId:string;streamEpoch:string;sequence:string}|null;limit:number;
}
export interface IntegrationStrongPage extends Pin {
 format:'octodesk.native.strong-page/1';connectionId:string;connectionEpoch:string;instanceId:string;instanceFingerprint:string;
 pollId:string;nonce:string;streamId:string;streamEpoch:string;from:string;through:string;
 entries:Array<{sequence:string;kind:'request';request:IntegrationStrongRequest}|{sequence:string;kind:'tombstone';nativeChallengeId:string;requestDigest:string;reason:'acknowledged'|'expired'|'revoked'}>;more:boolean;issuedAt:number;expiresAt:number;signature:string;
}
/** Only Native's ORIGINAL SQLite owner can acknowledge the durable decision. */
export interface IntegrationStrongAck extends Pin {
 format:'octodesk.native.strong-ack/1';connectionId:string;connectionEpoch:string;nativeChallengeId:string;
 requestDigest:string;responseDigest:string;instanceId:string;instanceFingerprint:string;persistedAt:number;signature:string;
}
