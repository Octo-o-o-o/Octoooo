import {verify,type KeyObject} from 'node:crypto';
import {canonicalHost,closedObject,decimal,HostError,identifier} from './host.js';
import {decodeIntegrationCapabilities,type IntegrationCapabilityManifest} from './integration.js';
import {integrationDigest,integrationOpaqueToken} from './integration-digest.js';
import {verifyIntegrationPairingInviteForDisposition,verifyIntegrationPairingDisposition,type IntegrationPairingDisposition} from './integration-pairing-disposition.js';
import type {HostIntegrationPairingPlacement} from './host-integration-pairing-file.js';

export type RetainedHostPairingInvite=ReturnType<typeof verifyIntegrationPairingInviteForDisposition>;
export interface HostPairingDispositionTrust {gatewayKeys:ReadonlyMap<string,KeyObject>;hostPublicKey:KeyObject;instancePublicKey:KeyObject}
export interface RetainedHostIntegrationPairingFile {
 format:'anyvia.host.integration-pairing-file/1';proposal:{format:'anyvia.host.integration-pairing-proposal/1';body:Omit<RetainedHostPairingInvite,'gatewayProof'|'hostProof'>;gatewayProof:string};placement:HostIntegrationPairingPlacement;issuerKid:string;proof:string;
}
/** Read original public placement evidence across an SDK upgrade. Its body is
 * checked against the full, dual-signed ORIGINAL invite; no placeholder proof
 * or invented past admission clock is used. This is never new admission. */
export function verifyRetainedHostIntegrationPairingFile(input:unknown,originalInvite:unknown,trust:HostPairingDispositionTrust):RetainedHostIntegrationPairingFile{
 const invite=verifyIntegrationPairingInviteForDisposition(originalInvite,trust.gatewayKeys,trust.hostPublicKey,trust.instancePublicKey),v=closedObject(input,['format','proposal','placement','issuerKid','proof']),p=closedObject(v.placement,['connectionId','checkoutId','profileId','spaceId','connectorRevision','nodeGeneration','resourceFence','authorityId']);
 const{gatewayProof,hostProof:_host,...inviteBody}=invite;void _host;
 const proposal={format:'anyvia.host.integration-pairing-proposal/1' as const,body:inviteBody,gatewayProof};
 if(v.format!=='anyvia.host.integration-pairing-file/1'||canonicalHost(v.proposal)!==canonicalHost(proposal)||typeof v.proof!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(v.proof))throw new HostError('TARGET_CHANGED');
 for(const k of ['connectionId','checkoutId','profileId','spaceId','authorityId'])identifier(p[k]);decimal(p.nodeGeneration);decimal(p.resourceFence);integrationOpaqueToken(p.connectorRevision);identifier(v.issuerKid);
 if(p.connectionId!==invite.connectionId||invite.namespaceTarget&&p.checkoutId!==invite.namespaceTarget.targetId)throw new HostError('TARGET_CHANGED');
 const{proof,...body}=v,key=trust.gatewayKeys.get(String(v.issuerKid));
 if(!key||!invite.gatewayIssuers.some(x=>x.kid===v.issuerKid)||!verify(null,Buffer.from(canonicalHost(body)),key,Buffer.from(String(proof),'base64url')))throw new HostError('AUTH_REVOKED');
 return{format:v.format,proposal,placement:structuredClone(p)as unknown as HostIntegrationPairingPlacement,issuerKid:String(v.issuerKid),proof:v.proof};
}
/** Public negative evidence only. It cannot authorize a replacement invite,
 * extend a grant, settle a command or stand in for a Native approval. */
export interface HostIntegrationPairingDispositionFile {
 format:'anyvia.host.integration-pairing-disposition/1';
 invite:RetainedHostPairingInvite;disposition:IntegrationPairingDisposition;publicManifest:IntegrationCapabilityManifest;
}
export function verifyHostIntegrationPairingDispositionFile(input:unknown,trust:HostPairingDispositionTrust,now:number):HostIntegrationPairingDispositionFile{
 const value=closedObject(input,['format','invite','disposition','publicManifest']);
 if(value.format!=='anyvia.host.integration-pairing-disposition/1')throw new HostError('INVALID_REQUEST');
 const invite=verifyIntegrationPairingInviteForDisposition(value.invite,trust.gatewayKeys,trust.hostPublicKey,trust.instancePublicKey),disposition=verifyIntegrationPairingDisposition(value.disposition,invite,trust.instancePublicKey,now),publicManifest=decodeIntegrationCapabilities(value.publicManifest);
 if(publicManifest.instanceId!==invite.octodeskInstanceId||publicManifest.instanceFingerprint!==invite.instanceFingerprint)throw new HostError('TARGET_CHANGED');
 if(integrationDigest(publicManifest)!==disposition.nativeManifestDigest)throw new HostError('TARGET_CHANGED');
 return{format:value.format,invite,disposition,publicManifest};
}
