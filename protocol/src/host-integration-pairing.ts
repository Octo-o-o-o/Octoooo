import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost,closedObject} from './host.js';
import {decodeIntegrationPairingInvite,type IntegrationPairingInvite} from './integration.js';
import {integrationKeyFingerprint,verifyIntegrationPairingInvite} from './integration-digest.js';
import {schemaValidatorFor} from './schema-runtime.js';

type InviteBody=Omit<IntegrationPairingInvite,'gatewayProof'|'hostProof'>;
/** Public setup file only. A proposal is never an accepted Native invite,
 * credential, permission, or an executable command. Host keys remain local. */
export interface HostIntegrationPairingProposal {
  format:'anyvia.host.integration-pairing-proposal/1';body:InviteBody;gatewayProof:string;
}
export interface HostIntegrationPairingTrust {
  tenantId:string;actorId:string;deviceId:string;hostId:string;authorityEpoch:string;
  instanceId:string;instanceFingerprint:string;gatewayKeys:ReadonlyMap<string,KeyObject>;
}

export function decodeHostIntegrationPairingProposal(input:unknown):HostIntegrationPairingProposal {
  if(!schemaValidatorFor('urn:anyvia:schema:host-integration-pairing-proposal:1')(input))throw new HostError('INVALID_REQUEST');
  const row=closedObject(input,['format','body','gatewayProof']);
  if(row.format!=='anyvia.host.integration-pairing-proposal/1'||!row.body||typeof row.body!=='object'||Array.isArray(row.body)||Object.hasOwn(row.body,'gatewayProof')||Object.hasOwn(row.body,'hostProof'))throw new HostError('INVALID_REQUEST');
  // Reuse the strict ORIGINAL invite decoder for its complete body schema.
  // This local shape check never asserts the placeholder is a Host signature,
  // and no fabricated completed invite is returned or sent to a peer.
  const decoded=decodeIntegrationPairingInvite({...row.body,gatewayProof:row.gatewayProof,hostProof:row.gatewayProof}),{gatewayProof,hostProof:_shape,...body}=decoded;void _shape;
  return{format:'anyvia.host.integration-pairing-proposal/1',body:structuredClone(body),gatewayProof};
}

export function prepareHostIntegrationPairingProposal(input:InviteBody,gatewayKey:KeyObject):HostIntegrationPairingProposal {
  if(gatewayKey.type!=='private'||gatewayKey.asymmetricKeyType!=='ed25519'||Object.hasOwn(input,'gatewayProof')||Object.hasOwn(input,'hostProof'))throw new HostError('AUTH_REVOKED');
  const body=structuredClone(input),fingerprint=integrationKeyFingerprint(createPublicKey(gatewayKey));
  if(!body.gatewayIssuers.some(issuer=>issuer.fingerprint===fingerprint&&integrationKeyFingerprint(createPublicKey(issuer.publicKey))===fingerprint))throw new HostError('AUTH_REVOKED');
  return decodeHostIntegrationPairingProposal({format:'anyvia.host.integration-pairing-proposal/1',body,gatewayProof:sign(null,Buffer.from(canonicalHost(body)),gatewayKey).toString('base64url')});
}

/** Called by the enrolled local Host only after matching its actual setup
 * identity and observed local Native instance. Keys in the imported file
 * never become trust roots. Original scope admission still runs at Gateway. */
export function counterSignHostIntegrationPairingProposal(input:unknown,trust:HostIntegrationPairingTrust,hostKey:KeyObject,now:number=Date.now()):IntegrationPairingInvite {
  const proposal=decodeHostIntegrationPairingProposal(input),body=proposal.body,bytes=Buffer.from(canonicalHost(body));
  if(hostKey.type!=='private'||hostKey.asymmetricKeyType!=='ed25519'||!Number.isSafeInteger(now)||now<0||body.expiresAt<=now||body.expiresAt>now+600000||body.maxGrantExpiresAt<=now)throw new HostError('AUTH_REVOKED');
  for(const field of ['tenantId','actorId','deviceId','hostId','authorityEpoch']as const)if(body[field]!==trust[field])throw new HostError('TARGET_CHANGED');
  if(body.octodeskInstanceId!==trust.instanceId||body.instanceFingerprint!==trust.instanceFingerprint||body.hostFingerprint!==integrationKeyFingerprint(createPublicKey(hostKey))||integrationKeyFingerprint(createPublicKey(body.hostPublicKey))!==body.hostFingerprint)throw new HostError('TARGET_CHANGED');
  let signed=false;
  for(const issuer of body.gatewayIssuers){const key=trust.gatewayKeys.get(issuer.kid);if(!key||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==issuer.fingerprint||integrationKeyFingerprint(createPublicKey(issuer.publicKey))!==issuer.fingerprint)throw new HostError('AUTH_REVOKED');signed ||= verify(null,bytes,key,Buffer.from(proposal.gatewayProof,'base64url'));}
  if(!signed)throw new HostError('AUTH_REVOKED');
  const completed={...body,gatewayProof:proposal.gatewayProof,hostProof:sign(null,bytes,hostKey).toString('base64url')};
  return verifyIntegrationPairingInvite(completed,trust.gatewayKeys,createPublicKey(hostKey),now);
}
