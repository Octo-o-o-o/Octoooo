import {Buffer} from 'node:buffer';
import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost,closedObject} from './host.js';
import {decodeIntegrationPairingInvite,INTEGRATION_CONTRACT_VERSION,type IntegrationPairingInvite} from './integration.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-digest.js';
import {integrationCurrentSchemaDigest,integrationHistoryValidator} from './integration-history-runtime.js';
import {schemaValidatorFor} from './schema-runtime.js';

/** A denial/fence statement, NEVER an approval, credential, permission,
 * execution receipt, refund or an instruction to renew an Original grant.
 * The three pin fields refer to the ORIGINAL invite, including N-1. */
export interface IntegrationPairingDisposition {
 format:'anyvia.integration.pairing-disposition/1';
 contractVersion:string;schemaDigest:string;fixturesDigest:string;
 status:'not_approved_fenced';
 inviteId:string;inviteDigest:string;connectionId:string;connectionEpoch:string;
 tenantId:string;actorId:string;deviceId:string;hostId:string;hostFingerprint:string;
 grantRef:string;authorityEpoch:string;octodeskInstanceId:string;instanceFingerprint:string;
 inviteExpiresAt:number;maxGrantExpiresAt:number;
 fenceId:string;fenceRevision:string;fencedAt:number;
 reason:'precondition_rejected'|'invite_expired';nativeManifestDigest:string;
 proof:string;
}
export interface IntegrationPairingFenceFacts {
 fenceId:string;fenceRevision:string;fencedAt:number;
 reason:IntegrationPairingDisposition['reason'];nativeManifestDigest:string;
}
type RetainedInvite=Omit<IntegrationPairingInvite,'contractVersion'|'operations'>&{contractVersion:string;operations:string[]};
/** Historical decoding is restricted to this non-execution fact. It does
 * not return a historical value as a currently admissible pairing invite. */
function retainedInvite(value:unknown):RetainedInvite{
 const row=value as {contractVersion?:unknown;schemaDigest?:unknown}|null;
 if(row?.contractVersion===INTEGRATION_CONTRACT_VERSION){
  const invite=decodeIntegrationPairingInvite(value);
  if(invite.schemaDigest!==integrationCurrentSchemaDigest())throw new HostError('PROTOCOL_INCOMPATIBLE');return invite;
 }
 if(typeof row?.contractVersion!=='string')throw new HostError('INVALID_REQUEST');
 const original=integrationHistoryValidator(row.contractVersion,'pairing-invite');
 if(!original)throw new HostError('PROTOCOL_INCOMPATIBLE');
 if(!original.validate(value))throw new HostError('INVALID_REQUEST');
 if(row.schemaDigest!==original.schemaDigest)throw new HostError('PROTOCOL_INCOMPATIBLE');
 return structuredClone(value) as RetainedInvite;
}
export function decodeIntegrationPairingDisposition(value:unknown):IntegrationPairingDisposition{
 if(!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/pairing-disposition')(value))throw new HostError('INVALID_REQUEST');
 return structuredClone(value) as IntegrationPairingDisposition;
}
/** Retention-only cryptographic inspection for a Native denial/fence. Time
 * eligibility is deliberately NOT asserted and no fake clock is accepted.
 * Keys come from the original pinned/independently verified trust context.
 * This return type cannot pass a current new-admission command decoder. */
export function verifyIntegrationPairingInviteForDisposition(input:unknown,gatewayKeys:ReadonlyMap<string,KeyObject>,pinnedHostKey:KeyObject,pinnedInstanceKey:KeyObject):RetainedInvite{
 const invite=retainedInvite(input),{gatewayProof,hostProof,...body}=invite,bytes=Buffer.from(canonicalHost(body));
 if(pinnedHostKey.type!=='public'||pinnedHostKey.asymmetricKeyType!=='ed25519'||pinnedInstanceKey.type!=='public'||pinnedInstanceKey.asymmetricKeyType!=='ed25519')throw new HostError('AUTH_REVOKED');
 if(integrationKeyFingerprint(pinnedHostKey)!==invite.hostFingerprint||integrationKeyFingerprint(createPublicKey(invite.hostPublicKey))!==invite.hostFingerprint||integrationKeyFingerprint(pinnedInstanceKey)!==invite.instanceFingerprint)throw new HostError('TARGET_CHANGED');
 if(!verify(null,bytes,pinnedHostKey,Buffer.from(hostProof,'base64url')))throw new HostError('AUTH_REVOKED');
 let gateway=false;
 for(const issuer of invite.gatewayIssuers){
  const key=gatewayKeys.get(issuer.kid);
  if(!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==issuer.fingerprint||integrationKeyFingerprint(createPublicKey(issuer.publicKey))!==issuer.fingerprint)throw new HostError('AUTH_REVOKED');
  gateway ||= verify(null,bytes,key,Buffer.from(gatewayProof,'base64url'));
 }
 if(!gateway)throw new HostError('AUTH_REVOKED');return invite;
}
function binding(invite:RetainedInvite){
 return{format:'anyvia.integration.pairing-disposition/1' as const,contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,status:'not_approved_fenced' as const,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,hostFingerprint:invite.hostFingerprint,grantRef:invite.grantRef,authorityEpoch:invite.authorityEpoch,octodeskInstanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,inviteExpiresAt:invite.expiresAt,maxGrantExpiresAt:invite.maxGrantExpiresAt};
}
function timeBoundary(value:IntegrationPairingDisposition,now:number):void{
 if(!Number.isSafeInteger(now)||now<0||value.fencedAt>now+2000||value.reason==='invite_expired'&&value.fencedAt<value.inviteExpiresAt)throw new HostError('AUTH_REVOKED');
}
/** Native MUST call only after its original transaction has established no
 * approval, accepted pairing operation or Owner confirmation for this exact
 * invite AND durably fenced that invite at every later admission entrance.
 * An existing approval returns that ORIGINAL approval instead of this fact.
 * Commit-unknown must be queried by the same fence identity before export.
 * This shared signer cannot inspect a caller's database or assert its state. */
export function signIntegrationPairingDisposition(originalInvite:unknown,facts:IntegrationPairingFenceFacts,instanceKey:KeyObject):IntegrationPairingDisposition{
 if(instanceKey.type!=='private'||instanceKey.asymmetricKeyType!=='ed25519')throw new HostError('AUTH_REVOKED');
 const invite=retainedInvite(originalInvite);
 if(integrationKeyFingerprint(createPublicKey(instanceKey))!==invite.instanceFingerprint)throw new HostError('TARGET_CHANGED');
 const closed=closedObject(structuredClone(facts),['fenceId','fenceRevision','fencedAt','reason','nativeManifestDigest']);
 const body={...binding(invite),...closed};
 // Validate before signing; unrecognized fields in facts remain rejected.
 decodeIntegrationPairingDisposition({...body,proof:'A'.repeat(86)});
 const result=decodeIntegrationPairingDisposition({...body,proof:sign(null,Buffer.from(canonicalHost(body)),instanceKey).toString('base64url')});
 timeBoundary(result,facts.fencedAt);return result;
}
/** Uses the ORIGINAL pinned Native public key, never a key supplied in the
 * statement. Expired invites can be checked; the fact conveys no new work.
 * Renewal separately checks current Original identity, grant, Recovery head,
 * Host, fresh Native directory and an unexpanded original expiry/limit set. */
export function verifyIntegrationPairingDisposition(input:unknown,originalInvite:unknown,pinnedInstanceKey:KeyObject,now:number):IntegrationPairingDisposition{
 const value=decodeIntegrationPairingDisposition(input),invite=retainedInvite(originalInvite),expected=binding(invite);
 if(pinnedInstanceKey.type!=='public'||pinnedInstanceKey.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(pinnedInstanceKey)!==invite.instanceFingerprint)throw new HostError('TARGET_CHANGED');
 for(const key of Object.keys(expected)as Array<keyof typeof expected>)if(value[key]!==expected[key])throw new HostError('TARGET_CHANGED');
 const{proof,...body}=value;
 if(!verify(null,Buffer.from(canonicalHost(body)),pinnedInstanceKey,Buffer.from(proof,'base64url')))throw new HostError('AUTH_REVOKED');
 timeBoundary(value,now);return value;
}
