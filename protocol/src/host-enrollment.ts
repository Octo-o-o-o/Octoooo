import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {schemaValidatorFor} from './schema-runtime.js';

export interface HostEnrollmentStart {
  format:'anyvia.host.enrollment/2';publicKey:string;proof:string;
  input:{installationId:string;tenant:string;actorId:string;deviceId:string;authorityId:string;authorityEpoch:string;os:string;arch:string;operationId:string;deviceCode:string;userCode:string;issuedAt:number;expiresAt:number};
}
export interface HostEnrollmentReceipt {format:'anyvia.host.enrollment-receipt/2';operationId:string;deviceCode:string;userCode:string;keyThumbprint:string;expiresAt:number;intervalMs:5000}
export interface HostEnrollmentStatus {format:'anyvia.host.enrollment-status/2';operationId:string;payloadDigest:string;keyThumbprint:string;expiresAt:number;observedAt:number;state:'pending'|'expired_unapproved'|'approved'|'consumed'|'superseded';nodeId:string|null;nextOperationId:string|null}
const validator=schemaValidatorFor('urn:anyvia:schema:host-enrollment:2');
export function decodeHostEnrollmentStart(input:unknown):HostEnrollmentStart{if(!validator(input)||(input as HostEnrollmentStart).format!=='anyvia.host.enrollment/2')throw new HostError('INVALID_REQUEST');return input as HostEnrollmentStart;}
export function decodeHostEnrollmentReceipt(input:unknown):HostEnrollmentReceipt{if(!validator(input)||(input as HostEnrollmentReceipt).format!=='anyvia.host.enrollment-receipt/2')throw new HostError('INVALID_REQUEST');return input as HostEnrollmentReceipt;}
export function decodeHostEnrollmentStatus(input:unknown):HostEnrollmentStatus{if(!validator(input)||(input as HostEnrollmentStatus).format!=='anyvia.host.enrollment-status/2')throw new HostError('INVALID_REQUEST');return input as HostEnrollmentStatus;}
/** Verification does not renew an expired intent. The committing authority
 * returns an existing receipt first, and rejects an expired new admission. */
export function verifyHostEnrollmentStart(input:unknown){
  const value=structuredClone(decodeHostEnrollmentStart(input)),{proof,...body}=value;let key:KeyObject;
  try{key=createPublicKey(value.publicKey);}catch{throw new HostError('INVALID_REQUEST');}
  const signature=Buffer.from(proof,'base64url');
  if(key.asymmetricKeyType!=='ed25519'||signature.toString('base64url')!==proof||value.input.expiresAt<=value.input.issuedAt||value.input.expiresAt-value.input.issuedAt>600000||!verify(null,Buffer.from(canonicalHost(body)),key,signature))throw new HostError('AUTH_REVOKED');
  return{value,keyThumbprint:integrationKeyFingerprint(key),payloadDigest:integrationDigest(body)};
}
export function signHostEnrollmentStart(input:HostEnrollmentStart['input'],privateKey:KeyObject):HostEnrollmentStart{
  if(privateKey.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw new HostError('AUTH_REVOKED');
  const body={format:'anyvia.host.enrollment/2' as const,publicKey:createPublicKey(privateKey).export({format:'pem',type:'spki'}).toString(),input:structuredClone(input)};
  return verifyHostEnrollmentStart({...body,proof:sign(null,Buffer.from(canonicalHost(body)),privateKey).toString('base64url')}).value;
}
