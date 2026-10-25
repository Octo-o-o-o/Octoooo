import type {IntegrationMemorySourceTarget,IntegrationMemoryNativeSource,IntegrationMemorySourceRights,IntegrationMemorySourceRegistration,IntegrationMemorySourceProof,IntegrationMemorySourceStatusRequest,SourceStatusBase,IntegrationMemorySourceStatus,IntegrationMemorySourceStatusObservation} from './integration-memory-types.js';
export type {IntegrationMemoryRecipient,IntegrationMemorySourceTarget,IntegrationMemoryNativeSource,IntegrationMemoryAuthorizationRef,IntegrationMemorySourceRights,IntegrationMemoryRecoveryHead,IntegrationMemorySourceRegistration,IntegrationMemorySourceProof,IntegrationMemorySourceStatusRequest,SourceStatusBase,IntegrationMemorySourceStatus,IntegrationMemorySourceStatusObservation} from './integration-memory-types.js';
import {sign,verify,type KeyObject,createPublicKey,randomBytes,randomUUID} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {INTEGRATION_CONTRACT_VERSION,type MemoryRecordRef,type IntegrationNamespaceWatermark} from './integration-domain.js';
export interface IntegrationMemorySourceTrust {registration:IntegrationMemorySourceRegistration;keys:ReadonlyMap<string,KeyObject>}
/** A bounded clock uncertainty, not an expiry grace period. Expiry is checked
 * against the latest possible source time, so uncertainty shortens validity.
 * A larger independent clock offset requires clock repair, never a fake now. */
export const INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS=5000;
const withoutSignature=(value:{signature:string})=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'));
function decode<T>(name:string,input:unknown):T{if(Buffer.byteLength(canonicalHost(input))>65536||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');return input as T;}
export const decodeIntegrationMemorySourceRegistration=(input:unknown)=>decode<IntegrationMemorySourceRegistration>('memory-source-registration',input);
export const decodeIntegrationMemorySourceProof=(input:unknown)=>decode<IntegrationMemorySourceProof>('memory-source-proof',input);
export const decodeIntegrationMemorySourceStatusRequest=(input:unknown)=>decode<IntegrationMemorySourceStatusRequest>('memory-source-status-request',input);
export const decodeIntegrationMemorySourceStatus=(input:unknown)=>decode<IntegrationMemorySourceStatus>('memory-source-status',input);
export function integrationMemoryRecordSetDigest(records:MemoryRecordRef[]):string{
  const identity=(record:MemoryRecordRef)=>canonicalHost([record.ownerSystem,record.namespace,record.recordId]);
  if(new Set(records.map(identity)).size!==records.length)throw new HostError('INVALID_REQUEST');
  return integrationDigest([...records].sort((left,right)=>{const a=identity(left),b=identity(right);return a<b?-1:a>b?1:0;}));
}
/** Expected edges come from the original prepared native row. Verify every
 * signature/fresh status separately; this only proves exact one-to-one coverage. */
export function assertIntegrationMemorySourceCoverage(proofs:IntegrationMemorySourceProof[],expected:IntegrationMemoryNativeSource[],target:IntegrationMemorySourceTarget):void{
  if(proofs.length!==expected.length||new Set(expected.map(edge=>edge.sourceId)).size!==expected.length||new Set(proofs.map(proof=>proof.nativeSource.sourceId)).size!==proofs.length)throw new HostError('AUTH_REVOKED');
  integrationMemoryRecordSetDigest(proofs.map(proof=>proof.source));
  for(const proof of proofs){decodeIntegrationMemorySourceProof(proof);if(canonicalHost(proof.target)!==canonicalHost(target)||!expected.some(edge=>canonicalHost(edge)===canonicalHost(proof.nativeSource)))throw new HostError('AUTH_REVOKED');}
}
export function assertIntegrationMemorySourceRegistration(input:unknown):IntegrationMemorySourceRegistration{
  const r=decodeIntegrationMemorySourceRegistration(input),endpoint=new URL(r.statusEndpoint);
  if(BigInt(r.revision)<1n||endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname==='/'||r.contractVersion!==INTEGRATION_CONTRACT_VERSION||new Set(r.keys.map(key=>key.kid)).size!==r.keys.length||new Set(r.keys.map(key=>key.fingerprint)).size!==r.keys.length||new Set(r.targetRecipients.map(value=>canonicalHost(value))).size!==r.targetRecipients.length||new Set(r.sourceNamespaces.map(value=>canonicalHost(value))).size!==r.sourceNamespaces.length||r.requiredRights.some(right=>!r.rights[right]))throw new HostError('AUTH_REVOKED');
  for(const key of r.keys){const publicKey=createPublicKey(key.publicKey);if(publicKey.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(publicKey)!==key.fingerprint||key.notBefore>=key.notAfter)throw new HostError('AUTH_REVOKED');}return r;
}
function trustedSignature(value:{issuerAuthorityId:string;kid:string;signature:string;sourceRegistrationId:string;sourceRegistrationRevision:string;schemaDigest:string;issuedAt:number;expiresAt:number},trust:IntegrationMemorySourceTrust,now:number){
  const r=assertIntegrationMemorySourceRegistration(trust.registration),registered=r.keys.find(key=>key.kid===value.kid),key=trust.keys.get(value.kid);
  if(value.issuerAuthorityId!==r.issuerAuthorityId||value.schemaDigest!==r.schemaDigest||value.sourceRegistrationId!==r.registrationId||value.sourceRegistrationRevision!==r.revision||!registered||registered.revokedAt!==null||registered.notBefore>value.issuedAt||registered.notAfter<=now||registered.notAfter<value.expiresAt||!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==registered.fingerprint||!verify(null,Buffer.from(canonicalHost(withoutSignature(value))),key,Buffer.from(value.signature,'base64url')))throw new HostError('AUTH_REVOKED');return r;
}
export function signIntegrationMemorySourceProof(input:Omit<IntegrationMemorySourceProof,'signature'>,key:KeyObject):IntegrationMemorySourceProof{const proof={...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')};decodeIntegrationMemorySourceProof(proof);return proof;}
/** `now` is trusted time in the source authority's clock domain. A consumer
 * uses the conservative upper bound from its independent local clock, never
 * a status response's self-reported issue time as its only expiry reference. */
export function verifyIntegrationMemorySourceProof(input:unknown,trust:IntegrationMemorySourceTrust,target:IntegrationMemorySourceTarget,now:number):IntegrationMemorySourceProof{
  if(!Number.isSafeInteger(now)||now<0)throw new HostError('AUTH_REVOKED');
  const p=decodeIntegrationMemorySourceProof(input),r=trustedSignature(p,trust,now),recipient=Object.fromEntries(Object.entries(target).filter(([key])=>['serviceInstanceId','orgId','userId','namespace','registeredRecipientId'].includes(key)));
  if(canonicalHost(p.target)!==canonicalHost(target)||!r.targetRecipients.some(value=>canonicalHost(value)===canonicalHost(recipient))||!r.sourceNamespaces.some(value=>canonicalHost(value)===canonicalHost(p.source.namespace))||!r.purposes.includes(p.purpose)||!r.processingLocations.includes(p.processingLocation)||p.issuedAt>now||p.expiresAt<=now||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>r.maximumProofLifetimeMs||p.expiresAt>p.source.expiresAt||p.sourceRefDigest!==integrationDigest(p.source)||p.source.ownerSystem!==p.source.namespace.ownerSystem||canonicalHost(p.sourceWatermark.namespace)!==canonicalHost(p.source.namespace)||p.sourceWatermark.authorityId!==p.issuerAuthorityId||p.sourceWatermark.deletionEpoch!==p.source.deletionEpoch||p.sourceWatermark.observedAt>p.issuedAt||p.sourceWatermark.observedAt<p.issuedAt-30000||p.recovery.observedAt>p.issuedAt||p.recovery.observedAt<p.issuedAt-30000||p.source.purpose!==p.purpose||p.source.recipient!==p.recipient||p.source.processingLocation!==p.processingLocation||p.recipient!==target.registeredRecipientId||BigInt(p.revision)<1n||BigInt(target.proposalRevision)<1n)throw new HostError('AUTH_REVOKED');
  if(r.requiredRights.some(right=>!p.authorizations[right]))throw new HostError('AUTH_REVOKED');
  for(const [right,authorization]of Object.entries(p.authorizations))if(authorization&&(!r.rights[right as keyof IntegrationMemorySourceRights]||authorization.authorityId!==p.issuerAuthorityId||authorization.expiresAt<p.expiresAt||BigInt(authorization.revision)<1n))throw new HostError('AUTH_REVOKED');return p;
}
export function signIntegrationMemorySourceStatus(input:Omit<SourceStatusBase,'signature'>&({authorized:false;reasonCode:'not_authorized'}|Omit<Extract<IntegrationMemorySourceStatus,{authorized:true}>,keyof SourceStatusBase>),key:KeyObject):IntegrationMemorySourceStatus{const status={...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')};decodeIntegrationMemorySourceStatus(status);return status as IntegrationMemorySourceStatus;}
export function verifyIntegrationMemorySourceStatus(input:unknown,trust:IntegrationMemorySourceTrust,request:IntegrationMemorySourceStatusRequest,observation:IntegrationMemorySourceStatusObservation):IntegrationMemorySourceStatus{
  if(!observation||Object.keys(observation).sort().join(',')!=='monotonicElapsedMs,requestStartedAt,responseReceivedAt'||!Number.isSafeInteger(observation.requestStartedAt)||observation.requestStartedAt<0||!Number.isSafeInteger(observation.responseReceivedAt)||observation.responseReceivedAt<observation.requestStartedAt||!Number.isFinite(observation.monotonicElapsedMs)||observation.monotonicElapsedMs<0)throw new HostError('AUTH_REVOKED');
  decodeIntegrationMemorySourceStatusRequest(request);const status=decodeIntegrationMemorySourceStatus(input),latestSourceNow=observation.responseReceivedAt+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,earliestSourceNow=observation.responseReceivedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!Number.isSafeInteger(latestSourceNow))throw new HostError('AUTH_REVOKED');
  const r=trustedSignature(status,trust,latestSourceNow),participatingKeys=[status.kid,...(status.authorized?[request.proof.kid]:[])];
  if(participatingKeys.some(kid=>{const key=r.keys.find(value=>value.kid===kid);return!key||key.notBefore>earliestSourceNow;}))throw new HostError('AUTH_REVOKED');
  const elapsed=Math.max(observation.responseReceivedAt-observation.requestStartedAt,observation.monotonicElapsedMs);
  if(status.requestId!==request.requestId||status.nonce!==request.nonce||status.proofDigest!==integrationDigest(request.proof)||request.proofDigest!==status.proofDigest||status.checkStartedAt<observation.requestStartedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||status.checkStartedAt>status.issuedAt||status.issuedAt>latestSourceNow||status.expiresAt<=latestSourceNow||status.expiresAt<=status.issuedAt||status.expiresAt-status.checkStartedAt>r.maximumStatusLifetimeMs||elapsed>=status.expiresAt-status.issuedAt)throw new HostError('AUTH_REVOKED');
  const heads=(watermark:IntegrationNamespaceWatermark)=>Object.fromEntries(Object.entries(watermark).filter(([key])=>!['observedAt','evidenceDigest'].includes(key)));
  if(status.authorized){verifyIntegrationMemorySourceProof(request.proof,trust,request.proof.target,latestSourceNow);if(status.checkStartedAt<request.proof.issuedAt||status.expiresAt>request.proof.expiresAt||canonicalHost(heads(status.sourceWatermark))!==canonicalHost(heads(request.proof.sourceWatermark))||status.sourceWatermark.observedAt<status.checkStartedAt||status.sourceWatermark.observedAt>status.issuedAt||status.recovery.observedAt<status.checkStartedAt||status.recovery.observedAt>status.issuedAt||status.recovery.authorityFingerprint!==request.proof.recovery.authorityFingerprint||BigInt(status.recovery.sequence)<BigInt(request.proof.recovery.sequence)||status.recovery.sequence===request.proof.recovery.sequence&&status.recovery.recordsDigest!==request.proof.recovery.recordsDigest||Object.entries(status.rights).some(([right,allowed])=>allowed!==!!request.proof.authorizations[right as keyof IntegrationMemorySourceProof['authorizations']]))throw new HostError('AUTH_REVOKED');}
  return status;
}

/** One exchange authorizes one immediate boundary check. A later read, review
 * or commit requires another exchange and original source authorization. The
 * request does not grant transport access: use the pinned operator endpoint. */
export class IntegrationMemorySourceStatusExchange {
  readonly #request:IntegrationMemorySourceStatusRequest;
  readonly #startedAt:number;
  readonly #startedMonotonic:number;
  #settled=false;
  constructor(proof:IntegrationMemorySourceProof){
    const source=structuredClone(decodeIntegrationMemorySourceProof(proof));
    this.#request={format:'anyvia.integration.memory-source-status-request/1',requestId:randomUUID(),nonce:randomBytes(32).toString('base64url'),proofDigest:integrationDigest(source),proof:source};
    this.#startedAt=Date.now();this.#startedMonotonic=performance.now();
  }
  get request():IntegrationMemorySourceStatusRequest{return structuredClone(this.#request);}
  verify(input:unknown,trust:IntegrationMemorySourceTrust):IntegrationMemorySourceStatus{
    if(this.#settled)throw new HostError('AUTH_REVOKED');this.#settled=true;
    return verifyIntegrationMemorySourceStatus(input,trust,this.#request,{requestStartedAt:this.#startedAt,responseReceivedAt:Date.now(),monotonicElapsedMs:performance.now()-this.#startedMonotonic});
  }
}
