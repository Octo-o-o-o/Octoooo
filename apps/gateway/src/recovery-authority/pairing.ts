import {createHash,createPublicKey,sign,verify,X509Certificate,type KeyObject} from 'node:crypto';
import {canonicalHost,closedObject,HostError,identifier} from '@anyvia/contracts/host';

export interface RecoveryPairRequest {
  format:'anyvia.recovery.pair-request/1';requestId:string;installationId:string;tenantId:string;actorId:string;deviceId:string;businessAuthorityId:string;origin:string;
  clientCsr:string;installationPublicKey:string;previousClientFingerprint:string|null;createdAt:number;expiresAt:number;signature:string;
}
export interface RecoveryPairBundle {
  format:'anyvia.recovery.pair-bundle/1';request:RecoveryPairRequest;endpoint:string;ca:string;certificate:string;authorityPublicKey:string;faultDomain:string;issuedAt:number;expiresAt:number;signature:string;
}
export const recoveryDigest=(value:unknown)=>'sha256:'+createHash('sha256').update(canonicalHost(value)).digest('hex');
export const recoveryPublicFingerprint=(publicKey:string)=>createHash('sha256').update(createPublicKey(publicKey).export({type:'spki',format:'der'})).digest('hex');
const unsigned=<T extends {signature:string}>(value:T)=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'));
export function signRecoveryRequest(request:Omit<RecoveryPairRequest,'signature'>,key:KeyObject):RecoveryPairRequest{return{...request,signature:sign(null,Buffer.from(canonicalHost(request)),key).toString('base64url')};}
export function parseRecoveryRequest(input:unknown):RecoveryPairRequest {
  const r=closedObject(input,['format','requestId','installationId','tenantId','actorId','deviceId','businessAuthorityId','origin','clientCsr','installationPublicKey','previousClientFingerprint','createdAt','expiresAt','signature']);
  if(r.format!=='anyvia.recovery.pair-request/1'||typeof r.clientCsr!=='string'||r.clientCsr.length>16384||!r.clientCsr.startsWith('-----BEGIN CERTIFICATE REQUEST-----')||typeof r.installationPublicKey!=='string'||r.installationPublicKey.length>1024||typeof r.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(r.signature)||!Number.isSafeInteger(r.createdAt)||!Number.isSafeInteger(r.expiresAt)||Number(r.createdAt)<0||Number(r.expiresAt)<=Number(r.createdAt)||Number(r.expiresAt)-Number(r.createdAt)>3600000||r.previousClientFingerprint!==null&&(typeof r.previousClientFingerprint!=='string'||!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(r.previousClientFingerprint)))throw new HostError('INVALID_REQUEST');
  for(const key of ['requestId','installationId','tenantId','actorId','deviceId','businessAuthorityId'])identifier(r[key]);
  if(!['requestId','installationId'].every(key=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(r[key]))))throw new HostError('INVALID_REQUEST');
  const origin=new URL(String(r.origin));if(origin.origin!==r.origin||origin.username||origin.password||!(origin.protocol==='https:'||origin.protocol==='http:'&&origin.hostname==='localhost'))throw new HostError('AUTH_REVOKED');
  const key=createPublicKey(r.installationPublicKey);if(key.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(canonicalHost(unsigned(r as unknown as RecoveryPairRequest))),key,Buffer.from(r.signature,'base64url')))throw new HostError('AUTH_REVOKED');
  return r as unknown as RecoveryPairRequest;
}
export function signRecoveryBundle(bundle:Omit<RecoveryPairBundle,'signature'>,key:KeyObject):RecoveryPairBundle{return{...bundle,signature:sign(null,Buffer.from(canonicalHost(bundle)),key).toString('base64url')};}
/** An initial pin is confirmed out of band. Subsequent bundles must match that
 * pin; a business backup cannot select a new authority to erase its watermarks. */
export function parseRecoveryBundle(input:unknown,expectedFingerprint:string):RecoveryPairBundle {
  const b=closedObject(input,['format','request','endpoint','ca','certificate','authorityPublicKey','faultDomain','issuedAt','expiresAt','signature']);parseRecoveryRequest(b.request);
  if(b.format!=='anyvia.recovery.pair-bundle/1'||!Number.isSafeInteger(b.issuedAt)||!Number.isSafeInteger(b.expiresAt)||Number(b.expiresAt)<=Number(b.issuedAt)||Number(b.expiresAt)-Number(b.issuedAt)>900000||!['ca','certificate','authorityPublicKey','faultDomain','signature'].every(key=>typeof b[key]==='string'&&String(b[key]).length>0&&String(b[key]).length<=16384)||!/^[0-9a-f]{64}$/.test(expectedFingerprint))throw new HostError('INVALID_REQUEST');
  const endpoint=new URL(String(b.endpoint));if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname!=='/')throw new HostError('AUTH_REVOKED');
  const key=createPublicKey(String(b.authorityPublicKey));if(key.asymmetricKeyType!=='ed25519'||recoveryPublicFingerprint(String(b.authorityPublicKey))!==expectedFingerprint||!verify(null,Buffer.from(canonicalHost(unsigned(b as unknown as RecoveryPairBundle))),key,Buffer.from(String(b.signature),'base64url')))throw new HostError('AUTH_REVOKED');
  const ca=new X509Certificate(String(b.ca)),cert=new X509Certificate(String(b.certificate));if(!ca.ca||cert.ca||!cert.verify(ca.publicKey)||!cert.keyUsage?.includes('1.3.6.1.5.5.7.3.2'))throw new HostError('AUTH_REVOKED');
  return b as unknown as RecoveryPairBundle;
}
export function recoveryInstallationBinding(request:RecoveryPairRequest){return{kind:'installation_enrolled',installationId:request.installationId,tenantId:request.tenantId,actorId:request.actorId,deviceId:request.deviceId,businessAuthorityId:request.businessAuthorityId,origin:request.origin,installationPublicKey:request.installationPublicKey};}
