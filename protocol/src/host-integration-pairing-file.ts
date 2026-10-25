import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {canonicalHost,closedObject,decimal,HostError,identifier} from './host.js';
import {integrationOpaqueToken,integrationKeyFingerprint} from './integration-digest.js';
import {decodeHostIntegrationPairingProposal,type HostIntegrationPairingProposal} from './host-integration-pairing.js';
import {schemaValidatorFor} from './schema-runtime.js';

export interface HostIntegrationPairingPlacement {connectionId:string;checkoutId:string;profileId:string;spaceId:string;connectorRevision:string;nodeGeneration:string;resourceFence:string;authorityId:string}
/** Signed public setup envelope; never a command, execution grant or Native
 * protocol replacement. The inner invitation remains the original wire. */
export interface HostIntegrationPairingFile {format:'anyvia.host.integration-pairing-file/1';proposal:HostIntegrationPairingProposal;placement:HostIntegrationPairingPlacement;issuerKid:string;proof:string}
export function decodeHostIntegrationPairingFile(input:unknown):HostIntegrationPairingFile{
  if(!schemaValidatorFor('urn:anyvia:schema:host-integration-pairing-file:1')(input))throw new HostError('INVALID_REQUEST');
  const value=closedObject(input,['format','proposal','placement','issuerKid','proof']),p=closedObject(value.placement,['connectionId','checkoutId','profileId','spaceId','connectorRevision','nodeGeneration','resourceFence','authorityId']),proposal=decodeHostIntegrationPairingProposal(value.proposal);
  for(const name of ['connectionId','checkoutId','profileId','spaceId','authorityId'])identifier(p[name]);integrationOpaqueToken(p.connectorRevision);decimal(p.nodeGeneration);decimal(p.resourceFence);identifier(value.issuerKid);
  if(value.format!=='anyvia.host.integration-pairing-file/1'||typeof value.proof!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(value.proof)||p.connectionId!==proposal.body.connectionId||proposal.body.namespaceTarget&&proposal.body.namespaceTarget.targetId!==p.checkoutId)throw new HostError('TARGET_CHANGED');
  return{format:'anyvia.host.integration-pairing-file/1',proposal,placement:structuredClone(p)as unknown as HostIntegrationPairingPlacement,issuerKid:value.issuerKid as string,proof:value.proof};
}
export function prepareHostIntegrationPairingFile(proposal:HostIntegrationPairingProposal,placement:HostIntegrationPairingPlacement,issuerKid:string,key:KeyObject):HostIntegrationPairingFile{
  if(key.type!=='private'||key.asymmetricKeyType!=='ed25519'||!proposal.body.gatewayIssuers.some(k=>k.kid===issuerKid&&k.fingerprint===integrationKeyFingerprint(createPublicKey(key))))throw new HostError('AUTH_REVOKED');
  const body={format:'anyvia.host.integration-pairing-file/1' as const,proposal:structuredClone(proposal),placement:structuredClone(placement),issuerKid};return decodeHostIntegrationPairingFile({...body,proof:sign(null,Buffer.from(canonicalHost(body)),key).toString('base64url')});
}
export function verifyHostIntegrationPairingFile(input:unknown,keys:ReadonlyMap<string,KeyObject>):HostIntegrationPairingFile{
  const value=decodeHostIntegrationPairingFile(input),{proof,...body}=value,key=keys.get(value.issuerKid),issuer=value.proposal.body.gatewayIssuers.find(k=>k.kid===value.issuerKid);
  if(!key||key.asymmetricKeyType!=='ed25519'||!issuer||issuer.fingerprint!==integrationKeyFingerprint(key)||integrationKeyFingerprint(createPublicKey(issuer.publicKey))!==issuer.fingerprint||!verify(null,Buffer.from(canonicalHost(body)),key,Buffer.from(proof,'base64url')))throw new HostError('AUTH_REVOKED');return value;
}
