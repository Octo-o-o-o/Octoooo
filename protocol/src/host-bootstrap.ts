import {createPublicKey,sign,verify,X509Certificate,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {integrationKeyFingerprint} from './integration-canonical.js';

export interface PersonalHostBootstrap {
  format:'anyvia.host.bootstrap/1';installationId:string;tenantId:string;actorId:string;deviceId:string;authorityId:string;authorityEpoch:string;
  gatewayUrl:string;caCertificate:string;caFingerprint:string;
  ticketIssuer:{kid:string;publicKey:string;fingerprint:string};nonce:string;issuedAt:number;expiresAt:number;proof:string;
}
const validator=schemaValidatorFor('urn:anyvia:schema:host-bootstrap:1');
export function decodePersonalHostBootstrap(input:unknown):PersonalHostBootstrap {
  if(!validator(input))throw new HostError('INVALID_REQUEST');return input as PersonalHostBootstrap;
}
function authority(value:PersonalHostBootstrap,expectedFingerprint:string,now:number){
  if(!Number.isSafeInteger(now)||now<0||value.caFingerprint!==expectedFingerprint||value.issuedAt>now+1000||value.expiresAt<=now||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>600000)throw new HostError('AUTH_REVOKED');
  let certificate:X509Certificate,ticket:KeyObject,url:URL;
  try{certificate=new X509Certificate(value.caCertificate);ticket=createPublicKey(value.ticketIssuer.publicKey);url=new URL(value.gatewayUrl);}catch{throw new HostError('INVALID_REQUEST');}
  if(!certificate.ca||certificate.fingerprint256!==expectedFingerprint||certificate.publicKey.asymmetricKeyType!=='ec'||certificate.publicKey.asymmetricKeyDetails?.namedCurve!=='prime256v1'||!certificate.verify(certificate.publicKey)||Date.parse(certificate.validFrom)>now||Date.parse(certificate.validTo)<=now||value.expiresAt>Date.parse(certificate.validTo)||ticket.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(ticket)!==value.ticketIssuer.fingerprint||value.ticketIssuer.kid!==value.installationId||url.protocol!=='https:'||url.origin!==value.gatewayUrl||url.username||url.password||url.search||url.hash)throw new HostError('AUTH_REVOKED');
  return certificate;
}
/** Public bootstrap authenticates the listener and ticket issuer only. The CA
 * fingerprint MUST come from the trusted Owner view, not the imported file.
 * This is not a Host/device approval, Native pairing or execution permission. */
export function verifyPersonalHostBootstrap(input:unknown,expectedFingerprint:string,now:number=Date.now()):PersonalHostBootstrap {
  const value=decodePersonalHostBootstrap(input),certificate=authority(value,expectedFingerprint,now),{proof,...body}=value;
  const signature=Buffer.from(proof,'base64url');if(signature.toString('base64url')!==proof||!verify('sha256',Buffer.from(canonicalHost(body)),certificate.publicKey,signature))throw new HostError('AUTH_REVOKED');
  return structuredClone(value);
}
/** The installation CA signs a fixed public setup envelope. Its private key
 * remains at the Gateway; no Host key, Owner token or model credential enters. */
export function signPersonalHostBootstrap(input:Omit<PersonalHostBootstrap,'proof'>,caPrivateKey:KeyObject,now:number=Date.now()):PersonalHostBootstrap {
  const value=decodePersonalHostBootstrap({...structuredClone(input),proof:'A'.repeat(96)}),certificate=authority(value,value.caFingerprint,now);
  if(caPrivateKey.type!=='private'||!certificate.checkPrivateKey(caPrivateKey))throw new HostError('AUTH_REVOKED');
  const {proof:_placeholder,...body}=value;void _placeholder;
  return verifyPersonalHostBootstrap({...body,proof:sign('sha256',Buffer.from(canonicalHost(body)),caPrivateKey).toString('base64url')},value.caFingerprint,now);
}
