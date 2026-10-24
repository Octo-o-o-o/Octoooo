
export {INTEGRATION_MEMORY_USES} from './integration-memory-types.js';
import type {IntegrationMemoryUse,IntegrationMemorySubject,IntegrationMemoryReceiverRegistration,IntegrationMemorySigningKey,IntegrationMemoryCompilerRegistration,IntegrationMemoryAuthorityRegistration,IntegrationMemoryPreparationClaims,IntegrationMemoryCompilationEdge,IntegrationMemoryCompilation,IntegrationMemoryCompilationAttestation,SourceSignature,IntegrationMemorySourcePreflight,IntegrationMemoryPrivatePreflight,IntegrationMemorySourceUseProof,IntegrationMemoryAuthorizationProof,IntegrationMemoryAuthorizationStatusRequest,AuthorizationStatusBase,IntegrationMemoryAuthorizationStatus,IntegrationMemoryPreparedSourceView,IntegrationMemorySourcePreparation,IntegrationMemorySourceSubmissionAuthorization,IntegrationMemorySubmissionPermit} from './integration-memory-types.js';
export type {IntegrationMemoryUse,IntegrationMemoryNativeSubject,IntegrationMemoryNativeReaderSubject,IntegrationMemorySubject,IntegrationMemoryExactModel,IntegrationMemoryReceiverBinding,IntegrationMemoryReceiverRegistration,IntegrationMemorySigningKey,IntegrationMemoryCompilerRegistration,IntegrationMemoryAuthorityPolicy,IntegrationMemoryAuthorityRegistration,IntegrationMemoryProposalAction,IntegrationMemoryPreparationClaims,IntegrationMemoryCompilationEdge,IntegrationMemoryCompilation,IntegrationMemoryCompilationAttestation,SourceSignature,IntegrationMemorySourcePreflight,IntegrationMemoryPrivatePreflight,IntegrationMemorySourceUseProof,IntegrationMemoryAuthorizationProof,IntegrationMemoryAuthorizationStatusRequest,AuthorizationStatusBase,IntegrationMemoryAuthorizationStatus,IntegrationMemoryPreparedSourceView,IntegrationMemorySourcePreparation,IntegrationMemorySourceSubmissionAuthorization,IntegrationMemorySubmissionPermit} from './integration-memory-types.js';
import {assertIntegrationA2AResource} from './integration-source-writers.js';
import {createHash,createPublicKey,randomBytes,randomUUID,sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION,type MemoryRecordRef,type IntegrationNamespaceWatermark} from './integration-domain.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,type IntegrationMemoryNativeSource,type IntegrationMemorySourceTarget,type IntegrationMemorySourceStatusObservation} from './integration-memory-source.js';
import type {IntegrationMemoryStatusTransport,IntegrationMemoryNativeNamespaceSubject} from './integration-memory-boundary-types.js';
import {assertIntegrationMemoryStatusTransport} from './integration-memory-projection.js';
export type {IntegrationMemoryCloudSubject,IntegrationMemoryNativeEntity,IntegrationMemoryStatusTransport,IntegrationMemoryNativeNamespaceSubject} from './integration-memory-boundary-types.js';
export interface IntegrationMemoryAuthorityTrust {registration:IntegrationMemoryAuthorityRegistration;keys:ReadonlyMap<string,KeyObject>}
export interface IntegrationMemoryCompilerTrust {registration:IntegrationMemoryCompilerRegistration;keys:ReadonlyMap<string,KeyObject>}

function reject():never {throw new HostError('AUTH_REVOKED');}
const equal=(a:unknown,b:unknown)=>canonicalHost(a)===canonicalHost(b);
const unsigned=(value:{signature:string})=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'));
function decode<T>(name:string,input:unknown):T {
  if(Buffer.byteLength(canonicalHost(input))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');
  return input as T;
}
export const decodeIntegrationMemoryReceiver=(input:unknown)=>decode<IntegrationMemoryReceiverRegistration>('memory-receiver',input);
export const decodeIntegrationMemoryCompilerRegistration=(input:unknown)=>decode<IntegrationMemoryCompilerRegistration>('memory-compiler-registration',input);
export const decodeIntegrationMemoryAuthorityRegistration=(input:unknown)=>decode<IntegrationMemoryAuthorityRegistration>('memory-authority-registration',input);
export const decodeIntegrationMemoryCompilation=(input:unknown)=>decode<IntegrationMemoryCompilationAttestation>('memory-compilation',input);
export const decodeIntegrationMemorySourcePreflight=(input:unknown)=>decode<IntegrationMemorySourcePreflight>('memory-source-preflight',input);
export const decodeIntegrationMemoryPrivatePreflight=(input:unknown)=>decode<IntegrationMemoryPrivatePreflight>('memory-private-preflight',input);
export const decodeIntegrationMemorySourceUseProof=(input:unknown)=>decode<IntegrationMemorySourceUseProof>('memory-source-use-proof',input);
export const decodeIntegrationMemoryNativeNamespaceSubject=(input:unknown)=>decode<IntegrationMemoryNativeNamespaceSubject>('memory-native-namespace-subject',input);
export const decodeIntegrationMemoryAuthorizationStatusRequest=(input:unknown)=>decode<IntegrationMemoryAuthorizationStatusRequest>('memory-authorization-status-request',input);
export const decodeIntegrationMemoryAuthorizationStatus=(input:unknown)=>decode<IntegrationMemoryAuthorizationStatus>('memory-authorization-status',input);
export const decodeIntegrationMemorySourcePreparation=(input:unknown)=>decode<IntegrationMemorySourcePreparation>('memory-source-preparation',input);
export const decodeIntegrationMemoryPreparedSourceView=(input:unknown)=>decode<IntegrationMemoryPreparedSourceView>('memory-prepared-source-view',input);
export const decodeIntegrationMemorySourceSubmissionAuthorization=(input:unknown)=>decode<IntegrationMemorySourceSubmissionAuthorization>('memory-source-submission-authorization',input);
export const decodeIntegrationMemorySubmissionPermit=(input:unknown)=>decode<IntegrationMemorySubmissionPermit>('memory-submission-permit',input);

/** Original native JSON digest semantics, independent of native source imports. */
export function canonicalIntegrationMemoryProposal(value:unknown,depth=0):string {
  if(depth>32)throw new HostError('INVALID_REQUEST');
  if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
  if(Array.isArray(value)){
    // Sparse arrays are not JSON input and must not silently collide with [].
    if(Object.keys(value).length!==value.length)throw new HostError('INVALID_REQUEST');
    return'['+value.map(item=>canonicalIntegrationMemoryProposal(item,depth+1)).join(',')+']';
  }
  if(typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype)return'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonicalIntegrationMemoryProposal((value as Record<string,unknown>)[key],depth+1)).join(',')+'}';
  throw new HostError('INVALID_REQUEST');
}
export const integrationMemoryProposalDigest=(value:unknown)=>'sha256:'+createHash('sha256').update(canonicalIntegrationMemoryProposal(value)).digest('hex');
export function integrationMemoryPreparedPayloadDigest(value:IntegrationMemoryPreparationClaims):string {
  const {serviceInstanceId,orgId,userId,namespace}=value.target;
  return integrationMemoryProposalDigest({target:{serviceInstanceId,orgId,userId,namespaceId:namespace.namespaceId},clientRequestId:value.clientRequestId,action:value.action,targetRecordId:value.targetRecordId,expectedRevision:value.expectedRevision,contentDigest:value.contentDigest,sourceSetDigest:value.sourceSetDigest,expiresAt:value.expiresAt});
}
export const integrationMemoryCompilationBindingDigest=(compilation:IntegrationMemoryCompilation)=>integrationDigest(compilation);
export const integrationMemoryReceiverBindingDigest=(receiver:IntegrationMemoryReceiverRegistration)=>integrationDigest(receiver);
export function assertIntegrationMemoryReceiver(input:unknown,now:number):IntegrationMemoryReceiverRegistration {
  const r=decodeIntegrationMemoryReceiver(input);
  if(!Number.isSafeInteger(now)||now<0||!r.enabled||r.expiresAt<=now||BigInt(r.revision)<1n||BigInt(r.configurationEpoch)<1n||BigInt(r.locationPolicyRevision)<1n||new Set(r.uses).size!==r.uses.length||new Set(r.purposes).size!==r.purposes.length)reject();
  if(r.binding.kind==='native_cloud_memory'&&(r.subject.kind!=='cloud'||!equal(r.subject,{kind:'cloud',serviceInstanceId:r.binding.serviceInstanceId,orgId:r.binding.orgId,userId:r.binding.userId,namespace:r.binding.namespace})))reject();
  if(r.binding.kind==='native_cloud_memory'&&r.binding.namespace.ownerSystem!=='octodesk')reject();
  if(r.binding.kind!=='native_cloud_memory'&&r.subject.kind!=='native'&&r.subject.kind!=='native_memory')reject();
  if(r.subject.kind==='native'||r.subject.kind==='native_memory'){
    if(r.subject.kind==='native'&&BigInt(r.subject.scopeAuthorizationRevision)<1n||r.subject.kind==='native_memory'&&r.subject.namespace.ownerSystem!=='octodesk')reject();
    if(r.binding.kind==='native_model'&&(r.subject.kind!=='native'||r.subject.workspace.agentId!==r.binding.target.agentId||r.subject.workspace.modelId!==r.binding.target.modelId||r.binding.target.revision<=0||r.binding.target.credentialRevision<=0))reject();
    if(r.binding.kind==='native_host'&&r.subject.instanceId!==r.binding.octodeskInstanceId)reject();
    if(r.binding.kind==='native_user'&&(r.binding.instanceId!==r.subject.instanceId||r.binding.instanceFingerprint!==r.subject.instanceFingerprint))reject();
  }
  if(r.uses.includes('model_send')&&r.binding.kind!=='native_model'||r.uses.includes('host_transfer')&&r.binding.kind!=='native_host'||r.uses.includes('capture')&&r.binding.kind!=='native_cloud_memory')reject();
  if(r.binding.kind==='external_a2a_client'){
    if(r.subject.kind!=='native'||r.uses.some(use=>use!=='result_export'))reject();assertIntegrationA2AResource(r.binding.resource);
    let issuer:URL;try{issuer=new URL(r.binding.issuer);}catch{return reject();}if(issuer.origin!==r.binding.issuer||issuer.origin!==new URL(r.binding.resource).origin)reject();
  }
  if(r.binding.kind==='native_artifact_store'||r.binding.kind==='native_conversation_store'){
    if(r.subject.kind!=='native'||r.binding.instanceId!==r.subject.instanceId||r.binding.instanceFingerprint!==r.subject.instanceFingerprint||r.binding.workspaceIdentityDigest!==integrationDigest(r.subject.workspace)||r.uses.some(use=>use!==(r.binding.kind==='native_artifact_store'?'artifact_produce':'message_persist')))reject();
  }
  if(r.uses.includes('result_export')&&r.binding.kind!=='external_a2a_client'||r.uses.includes('artifact_produce')&&r.binding.kind!=='native_artifact_store'||r.uses.includes('message_persist')&&r.binding.kind!=='native_conversation_store')reject();
  return r;
}
function assertKeys(keys:IntegrationMemorySigningKey[]):void {
  if(new Set(keys.map(key=>key.kid)).size!==keys.length||new Set(keys.map(key=>key.fingerprint)).size!==keys.length)reject();
  for(const key of keys){const parsed=createPublicKey(key.publicKey);if(parsed.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(parsed)!==key.fingerprint||key.notBefore>=key.notAfter)reject();}
}
export function assertIntegrationMemoryAuthorityRegistration(input:unknown):IntegrationMemoryAuthorityRegistration {
  const r=decodeIntegrationMemoryAuthorityRegistration(input);
  assertIntegrationMemoryStatusTransport(r.format==='anyvia.integration.memory-authority-registration/2'?{kind:'https',endpoint:r.statusEndpoint}:r.statusTransport);
  if(r.contractVersion!==INTEGRATION_CONTRACT_VERSION||r.schemaDigest!==integrationCurrentSchemaDigest()||BigInt(r.revision)<1n||new Set(r.receiverRegistrations.map(item=>item.registeredRecipientId)).size!==r.receiverRegistrations.length||new Set(r.sourceNamespaces.map(item=>canonicalHost(item))).size!==r.sourceNamespaces.length||new Set(r.uses).size!==r.uses.length||new Set(r.purposes).size!==r.purposes.length)reject();
  assertKeys(r.keys);return r;
}
function verifySignature(value:{kid:string;issuedAt:number;expiresAt:number;signature:string},keys:IntegrationMemorySigningKey[],publicKeys:ReadonlyMap<string,KeyObject>,latestNow:number,earliestNow=latestNow):void {
  const registration=keys.find(key=>key.kid===value.kid),key=publicKeys.get(value.kid);
  if(!Number.isSafeInteger(latestNow)||!Number.isSafeInteger(earliestNow)||earliestNow<0||earliestNow>latestNow||!registration||registration.revokedAt!==null||registration.notBefore>earliestNow||registration.notBefore>value.issuedAt||registration.notAfter<=latestNow||registration.notAfter<value.expiresAt||value.issuedAt>latestNow||value.expiresAt<=latestNow||value.issuedAt>=value.expiresAt||!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==registration.fingerprint||!verify(null,Buffer.from(canonicalHost(unsigned(value))),key,Buffer.from(value.signature,'base64url')))reject();
}
function sourceSignature(value:SourceSignature,trust:IntegrationMemoryAuthorityTrust,now:number,earliestNow=now):IntegrationMemoryAuthorityRegistration {
  const r=assertIntegrationMemoryAuthorityRegistration(trust.registration);
  if(value.contractVersion!==r.contractVersion||value.schemaDigest!==r.schemaDigest||value.issuerAuthorityId!==r.issuerAuthorityId||value.sourceRegistrationId!==r.registrationId||value.sourceRegistrationRevision!==r.revision||value.expiresAt-value.issuedAt>r.maximumProofLifetimeMs)reject();
  verifySignature(value,r.keys,trust.keys,now,earliestNow);return r;
}
export function signIntegrationMemoryCompilation(input:Omit<IntegrationMemoryCompilationAttestation,'signature'>,key:KeyObject):IntegrationMemoryCompilationAttestation {
  return decodeIntegrationMemoryCompilation({...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')});
}
export function verifyIntegrationMemoryCompilation(input:unknown,trust:IntegrationMemoryCompilerTrust,receiver:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemoryCompilationAttestation {
  const a=decodeIntegrationMemoryCompilation(input),r=decodeIntegrationMemoryCompilerRegistration(trust.registration),c=a.compilation,p=c.preparation;
  assertKeys(r.keys);assertIntegrationMemoryReceiver(receiver,now);
  if(a.contractVersion!==INTEGRATION_CONTRACT_VERSION||a.schemaDigest!==integrationCurrentSchemaDigest()||a.compilerRegistrationId!==r.registrationId||a.compilerRegistrationRevision!==r.revision||BigInt(r.revision)<1n||!equal(c.subject,r.subject)||!r.targetRecipientIds.includes(receiver.registeredRecipientId)||!r.purposes.includes(c.purpose)||!receiver.purposes.includes(c.purpose)||receiver.binding.kind!=='native_cloud_memory'||!equal(p.target,receiver.subject)||p.registeredRecipientId!==receiver.registeredRecipientId||p.recipientRevision!==receiver.revision||p.configurationEpoch!==receiver.configurationEpoch||a.compilationBindingDigest!==integrationMemoryCompilationBindingDigest(c)||p.preparedPayloadDigest!==integrationMemoryPreparedPayloadDigest(p)||p.expiresAt!==a.expiresAt||a.expiresAt>receiver.expiresAt||a.expiresAt-a.issuedAt>r.maximumCompilationLifetimeMs||a.expiresAt-a.issuedAt>86400000||new Set(c.edges.map(edge=>edge.sourceId)).size!==c.edges.length)reject();
  const refs=c.edges.flatMap(edge=>edge.source?[integrationDigest([edge.source.ownerSystem,edge.source.namespace,edge.source.recordId])]:[]);
  if(new Set(refs).size!==refs.length)reject();
  for(const edge of c.edges)if(edge.source&&edge.source.ownerSystem!==edge.source.namespace.ownerSystem)reject();
  verifySignature(a,r.keys,trust.keys,now);return a;
}
export function signIntegrationMemorySourcePreflight(input:Omit<IntegrationMemorySourcePreflight,'signature'>,key:KeyObject):IntegrationMemorySourcePreflight {
  return decodeIntegrationMemorySourcePreflight({...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')});
}
export function signIntegrationMemoryPrivatePreflight(input:Omit<IntegrationMemoryPrivatePreflight,'signature'>,key:KeyObject):IntegrationMemoryPrivatePreflight {
  const snapshot=structuredClone(input);return decodeIntegrationMemoryPrivatePreflight({...snapshot,signature:sign(null,Buffer.from(canonicalHost(snapshot)),key).toString('base64url')});
}
export function verifyIntegrationMemoryPrivatePreflight(input:unknown,trust:IntegrationMemoryAuthorityTrust,boundary:Pick<IntegrationMemoryPrivatePreflight,'requestId'|'nonce'|'compilationRef'|'closedSnapshotDigest'|'authorityProjectionDigest'|'compilerProjectionDigest'|'preparationClaimsDigest'|'purpose'>,receiverInput:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemoryPrivatePreflight {
  const p=decodeIntegrationMemoryPrivatePreflight(input),r=sourceSignature(p,trust,now),receiver=assertIntegrationMemoryReceiver(receiverInput,now);
  if(r.format!=='anyvia.integration.memory-authority-registration/3'||!r.uses.includes('capture')||!receiver.uses.includes('capture')||!r.purposes.includes(p.purpose)||!receiver.purposes.includes(p.purpose)||!r.receiverRegistrations.some(value=>equal(value,receiver))||p.receiverBindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||p.expiresAt>receiver.expiresAt)reject();
  for(const field of ['requestId','nonce','compilationRef','closedSnapshotDigest','authorityProjectionDigest','compilerProjectionDigest','preparationClaimsDigest','purpose']as const)if(p[field]!==boundary[field])reject();
  return p;
}
export function verifyIntegrationMemorySourcePreflight(input:unknown,trust:IntegrationMemoryAuthorityTrust,attestationInput:unknown,compilerTrust:IntegrationMemoryCompilerTrust,receiver:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemorySourcePreflight {
  const attestation=verifyIntegrationMemoryCompilation(attestationInput,compilerTrust,receiver,now);
  const p=decodeIntegrationMemorySourcePreflight(input),r=sourceSignature(p,trust,now);
  assertIntegrationMemoryReceiver(receiver,now);
  if(!r.uses.includes('capture')||!receiver.uses.includes('capture')||!r.purposes.includes(p.purpose)||p.purpose!==attestation.compilation.purpose||!r.receiverRegistrations.some(value=>equal(value,receiver))||p.compilationRef!==attestation.compilation.compilationRef||p.compilationBindingDigest!==attestation.compilationBindingDigest||p.compilationAttestationDigest!==integrationDigest(attestation)||p.preparationClaimsDigest!==integrationDigest(attestation.compilation.preparation)||p.receiverBindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||p.expiresAt>attestation.expiresAt||p.expiresAt>receiver.expiresAt)reject();
  return p;
}
/** The original cloud reserve can verify digest-only metadata without first
 * receiving the attestation's source IDs/count. Its actual target/receiver is
 * resolved independently from the authenticated original cloud authority. */
export function verifyIntegrationMemorySourcePreparation(input:unknown,trust:IntegrationMemoryAuthorityTrust,receiverInput:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemorySourcePreparation {
  const value=decodeIntegrationMemorySourcePreparation(input),p=value.sourcePreflight,r=sourceSignature(p,trust,now),receiver=assertIntegrationMemoryReceiver(receiverInput,now);
  if(receiver.subject.kind!=='cloud'||receiver.binding.kind!=='native_cloud_memory')reject();
  const claims:IntegrationMemoryPreparationClaims={target:receiver.subject,registeredRecipientId:receiver.registeredRecipientId,recipientRevision:receiver.revision,configurationEpoch:receiver.configurationEpoch,clientRequestId:value.clientRequestId,action:value.action,targetRecordId:value.targetRecordId,expectedRevision:value.expectedRevision,contentDigest:value.contentDigest,sourceSetDigest:value.sourceSetDigest,preparedPayloadDigest:value.preparedPayloadDigest,expiresAt:value.expiresAt};
  if(!r.uses.includes('capture')||!receiver.uses.includes('capture')||!r.purposes.includes(p.purpose)||!receiver.purposes.includes(p.purpose)||!r.receiverRegistrations.some(item=>equal(item,receiver))||value.preparedPayloadDigest!==integrationMemoryPreparedPayloadDigest(claims)||p.compilationRef!==value.compilationRef||p.compilationBindingDigest!==value.compilationBindingDigest||p.preparationClaimsDigest!==integrationDigest(claims)||p.receiverBindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||value.expiresAt<=now||value.expiresAt>now+86400000||value.expiresAt>receiver.expiresAt||p.expiresAt>value.expiresAt)reject();
  return value;
}
/** Native reply fields are preserved. This compares the actual returned row
 * to the already durable compilation, never manufactures a cloud proposal ID. */
export function assertIntegrationMemoryPreparedSourceView(input:unknown,attestation:IntegrationMemoryCompilationAttestation):IntegrationMemoryPreparedSourceView {
  const value=decodeIntegrationMemoryPreparedSourceView(input),claims=attestation.compilation.preparation;
  if(value.proposalId===attestation.compilation.nativePendingProposalId||value.compilationRef!==attestation.compilation.compilationRef||value.compilationBindingDigest!==attestation.compilationBindingDigest||value.clientRequestId!==claims.clientRequestId||value.preparedPayloadDigest!==claims.preparedPayloadDigest||value.contentDigest!==claims.contentDigest||value.sourceSetDigest!==claims.sourceSetDigest||value.expiresAt!==claims.expiresAt||!equal(value.target,{serviceInstanceId:claims.target.serviceInstanceId,orgId:claims.target.orgId,userId:claims.target.userId,namespaceId:claims.target.namespace.namespaceId})||value.status==='prepared'&&(value.revision!==1||value.bodyState!=='absent')||['pending','accepted','applied','rejected','reverted'].includes(value.status)&&(value.revision<2||value.bodyState==='absent'))reject();
  return value;
}
export function assertIntegrationMemorySubmissionPermit(input:unknown,prepared:IntegrationMemoryPreparedSourceView,now:number):IntegrationMemorySubmissionPermit {
  const value=decodeIntegrationMemorySubmissionPermit(input);
  if(!Number.isSafeInteger(now)||now<0||value.proposalId!==prepared.proposalId||value.clientRequestId!==prepared.clientRequestId||value.preparedPayloadDigest!==prepared.preparedPayloadDigest||value.compilationRef!==prepared.compilationRef||value.compilationBindingDigest!==prepared.compilationBindingDigest||value.issuedAt>now||value.expiresAt<=now||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>15000||value.expiresAt>prepared.expiresAt||prepared.expired||prepared.status!=='prepared'||prepared.revision!==1||prepared.bodyState!=='absent')reject();
  return value;
}
export function signIntegrationMemorySourceUseProof(input:Omit<IntegrationMemorySourceUseProof,'signature'>,key:KeyObject):IntegrationMemorySourceUseProof {
  return decodeIntegrationMemorySourceUseProof({...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')});
}
const identity=(ref:MemoryRecordRef)=>Object.fromEntries(Object.entries(ref).filter(([key])=>!['recipient','purpose','processingLocation','expiresAt'].includes(key)));
export interface IntegrationMemoryUseBoundary {
  use:IntegrationMemoryUse;useOperationId:string;subject:IntegrationMemorySubject;receiver:IntegrationMemoryReceiverRegistration;purpose:string;
  immutablePreparation:IntegrationMemorySourceTarget|null;nativeEntity:IntegrationMemorySourceUseProof['nativeEntity'];nativeSource:IntegrationMemoryNativeSource;
  originalSource:MemoryRecordRef;
}
export function verifyIntegrationMemorySourceUseProof(input:unknown,trust:IntegrationMemoryAuthorityTrust,boundary:IntegrationMemoryUseBoundary,now:number,earliestNow=now):IntegrationMemorySourceUseProof {
  const p=decodeIntegrationMemorySourceUseProof(input),r=sourceSignature(p,trust,now,earliestNow),receiver=assertIntegrationMemoryReceiver(boundary.receiver,now),s=p.source;
  if(BigInt(p.revision)<1n||!r.uses.includes(p.use)||!r.purposes.includes(p.purpose)||!r.sourceNamespaces.some(ns=>equal(ns,s.namespace))||!r.receiverRegistrations.some(value=>equal(value,receiver))||!receiver.uses.includes(p.use)||!receiver.purposes.includes(p.purpose)||!equal(p.subject,boundary.subject)||!equal(p.subject,receiver.subject)||p.use!==boundary.use||p.useOperationId!==boundary.useOperationId||p.purpose!==boundary.purpose||!equal(p.immutablePreparation,boundary.immutablePreparation)||!equal(p.nativeEntity,boundary.nativeEntity)||!equal(p.nativeSource,boundary.nativeSource)||!equal(p.originalSource,boundary.originalSource)||p.originalSourceRefDigest!==integrationDigest(p.originalSource)||p.sourceRefDigest!==integrationDigest(s)||!equal(identity(s),identity(p.originalSource))||s.ownerSystem!==s.namespace.ownerSystem||p.registeredRecipientId!==receiver.registeredRecipientId||p.recipientRevision!==receiver.revision||p.configurationEpoch!==receiver.configurationEpoch||p.receiverBindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||p.processingLocation!==receiver.processingLocation||s.purpose!==p.purpose||s.recipient!==p.registeredRecipientId||s.processingLocation!==p.processingLocation||p.expiresAt>s.expiresAt||p.expiresAt>receiver.expiresAt||!equal(p.sourceWatermark.namespace,s.namespace)||p.sourceWatermark.authorityId!==r.issuerAuthorityId||p.sourceWatermark.deletionEpoch!==s.deletionEpoch)reject();
  for(const authorization of Object.values(p.authorizations))if(authorization.authorityId!==r.issuerAuthorityId||BigInt(authorization.revision)<1n||authorization.expiresAt<p.expiresAt)reject();
  // One original disclosure grant has exactly one use. Read/transfer/model or
  // reviewer grants cannot substitute for one another at this boundary.
  if(p.authorizations.recipientDisclosure.grantId!==p.authorizations.use.grantId||!equal(p.authorizations.recipientDisclosure,p.authorizations.use)||p.authorizations.use.integrationUse!==p.use||p.authorizations.processorRead.grantId===p.authorizations.use.grantId)reject();
  const metadataOnly=p.use==='query'||p.use==='forget';
  if(new Set(p.disclosure.fields).size!==p.disclosure.fields.length||metadataOnly&&(p.disclosure.mode!=='metadata_only'||p.disclosure.fields.includes('text'))||!metadataOnly&&(p.disclosure.mode!=='whole_dependency'||!p.disclosure.fields.includes('text')||p.disclosure.contentDigest!==s.contentDigest))reject();
  if(p.use==='capture'&&(!p.immutablePreparation||p.nativeEntity.kind!=='proposal'||p.nativeEntity.id!==p.immutablePreparation.proposalId||p.nativeEntity.revision!=='1'))reject();
  for(const observation of [p.sourceWatermark.observedAt,p.recovery.observedAt])if(observation>p.issuedAt||observation<p.issuedAt-30000)reject();
  return p;
}
/** Final submit coverage is derived from a verified original compiler
 * attestation. A caller-supplied expected subset is never an argument. */
export function assertIntegrationMemoryCompilationCoverage(proofs:IntegrationMemorySourceUseProof[],input:unknown,compilerTrust:IntegrationMemoryCompilerTrust,receiver:IntegrationMemoryReceiverRegistration,prepared:IntegrationMemorySourceTarget,now:number):void {
  const attestation=verifyIntegrationMemoryCompilation(input,compilerTrust,receiver,now),claims=attestation.compilation.preparation;
  if(prepared.proposalId===attestation.compilation.nativePendingProposalId||prepared.proposalRevision!=='1'||prepared.clientRequestId!==claims.clientRequestId||prepared.preparedPayloadDigest!==claims.preparedPayloadDigest||prepared.proposalContentDigest!==claims.contentDigest||prepared.sourceSetDigest!==claims.sourceSetDigest||prepared.registeredRecipientId!==claims.registeredRecipientId||!equal({kind:'cloud',serviceInstanceId:prepared.serviceInstanceId,orgId:prepared.orgId,userId:prepared.userId,namespace:prepared.namespace},claims.target))reject();
  const foreign=attestation.compilation.edges.filter((edge):edge is IntegrationMemoryCompilationEdge&{source:MemoryRecordRef}=>edge.source!==null);
  if(proofs.length!==foreign.length||new Set(proofs.map(proof=>proof.nativeSource.sourceId)).size!==proofs.length)reject();
  for(const edge of foreign){const proof=proofs.find(value=>value.nativeSource.sourceId===edge.sourceId);if(!proof||proof.use!=='capture'||!equal(proof.immutablePreparation,prepared)||!equal(proof.nativeSource,{sourceId:edge.sourceId,edgeDigest:edge.edgeDigest})||!equal(proof.originalSource,edge.source)||proof.nativeEntity.kind!=='proposal'||proof.nativeEntity.id!==prepared.proposalId||proof.nativeEntity.revision!==prepared.proposalRevision)reject();}
}
export function signIntegrationMemoryAuthorizationStatus(input:Omit<AuthorizationStatusBase,'signature'>&({authorized:false;reasonCode:'not_authorized'}|Omit<Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>,keyof AuthorizationStatusBase>),key:KeyObject):IntegrationMemoryAuthorizationStatus {
  return decodeIntegrationMemoryAuthorizationStatus({...input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')});
}
export function verifyIntegrationMemoryAuthorizationStatus(input:unknown,trust:IntegrationMemoryAuthorityTrust,request:IntegrationMemoryAuthorizationStatusRequest,observation:IntegrationMemorySourceStatusObservation):IntegrationMemoryAuthorizationStatus {
  decodeIntegrationMemoryAuthorizationStatusRequest(request);
  if(!observation||Object.keys(observation).sort().join(',')!=='monotonicElapsedMs,requestStartedAt,responseReceivedAt'||!Number.isSafeInteger(observation.requestStartedAt)||observation.requestStartedAt<0||!Number.isSafeInteger(observation.responseReceivedAt)||observation.responseReceivedAt<observation.requestStartedAt||!Number.isFinite(observation.monotonicElapsedMs)||observation.monotonicElapsedMs<0)reject();
  const status=decodeIntegrationMemoryAuthorizationStatus(input),latest=observation.responseReceivedAt+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,earliest=observation.responseReceivedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,r=sourceSignature(status,trust,latest,earliest);
  const elapsed=Math.max(observation.responseReceivedAt-observation.requestStartedAt,observation.monotonicElapsedMs);
  if(status.requestId!==request.requestId||status.nonce!==request.nonce||request.proofDigest!==integrationDigest(request.proof)||status.proofDigest!==request.proofDigest||status.checkStartedAt<observation.requestStartedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||status.checkStartedAt>status.issuedAt||status.issuedAt>latest||status.expiresAt-status.checkStartedAt>r.maximumStatusLifetimeMs||elapsed>=status.expiresAt-status.issuedAt)reject();
  if(status.authorized){
    sourceSignature(request.proof,trust,latest,earliest);
    if(status.authorizationBindingDigest!==integrationDigest(unsigned(request.proof))||status.expiresAt>request.proof.expiresAt||status.checkStartedAt<request.proof.issuedAt)reject();
    if(new Set(status.sourceWatermarks.map(value=>canonicalHost(value.namespace))).size!==status.sourceWatermarks.length)reject();
    for(const watermark of status.sourceWatermarks)if(!r.sourceNamespaces.some(ns=>equal(ns,watermark.namespace))||watermark.authorityId!==r.issuerAuthorityId||watermark.observedAt<status.checkStartedAt||watermark.observedAt>status.issuedAt)reject();
    if(status.recovery.observedAt<status.checkStartedAt||status.recovery.observedAt>status.issuedAt)reject();
    if(request.proof.format==='anyvia.integration.memory-source-use-proof/2'){
      const proof=request.proof,head=status.sourceWatermarks.find(value=>equal(value.namespace,proof.sourceWatermark.namespace));
      const core=(watermark:IntegrationNamespaceWatermark)=>Object.fromEntries(Object.entries(watermark).filter(([key])=>!['observedAt','evidenceDigest'].includes(key)));
      if(!head||!equal(core(head),core(proof.sourceWatermark))||status.recovery.authorityFingerprint!==proof.recovery.authorityFingerprint||BigInt(status.recovery.sequence)<BigInt(proof.recovery.sequence)||status.recovery.sequence===proof.recovery.sequence&&status.recovery.recordsDigest!==proof.recovery.recordsDigest)reject();
    }
  }
  return status;
}
/** Freshness is a local, single-use observation; never accept remote-reported
 * elapsed time or a consumer-supplied replay of a previous status response. */
export class IntegrationMemoryAuthorizationStatusExchange {
  readonly #request:IntegrationMemoryAuthorizationStatusRequest;readonly #startedAt:number;readonly #startedMonotonic:number;#settled=false;
  constructor(proof:IntegrationMemoryAuthorizationProof){
    const source=structuredClone(proof.format==='anyvia.integration.memory-source-preflight/1'?decodeIntegrationMemorySourcePreflight(proof):proof.format==='anyvia.integration.memory-source-preflight/2'?decodeIntegrationMemoryPrivatePreflight(proof):decodeIntegrationMemorySourceUseProof(proof));
    this.#request={format:'anyvia.integration.memory-authorization-status-request/2',requestId:randomUUID(),nonce:randomBytes(32).toString('base64url'),proofDigest:integrationDigest(source),proof:source};
    this.#startedAt=Date.now();this.#startedMonotonic=performance.now();
  }
  get request(){return structuredClone(this.#request);}
  verify(input:unknown,trust:IntegrationMemoryAuthorityTrust):IntegrationMemoryAuthorizationStatus {
    if(this.#settled)reject();this.#settled=true;
    return verifyIntegrationMemoryAuthorizationStatus(input,trust,this.#request,{requestStartedAt:this.#startedAt,responseReceivedAt:Date.now(),monotonicElapsedMs:performance.now()-this.#startedMonotonic});
  }
  verifyUse(input:unknown,trust:IntegrationMemoryAuthorityTrust,boundary:IntegrationMemoryUseBoundary):{proof:IntegrationMemorySourceUseProof;status:Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>} {
    const status=this.verify(input,trust);
    if(!status.authorized||this.#request.proof.format!=='anyvia.integration.memory-source-use-proof/2')reject();
    const now=Date.now(),proof=verifyIntegrationMemorySourceUseProof(this.#request.proof,trust,boundary,now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,now-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS);
    return{proof,status};
  }
}

export interface IntegrationMemorySourceRefresh {
  /** Implement using authenticated transport to this pinned registration
   * endpoint. Never substitute a proof/request-supplied endpoint or redirect. */
  exchange(endpoint:string,request:IntegrationMemoryAuthorizationStatusRequest):Promise<unknown>;
  /** Only the original accepting caller owns the nonce/observation. The port
   * must use this exact operator-registered Host outbox route and persist the
   * cloud/Native request and response before ACK. A relay cannot sign for it. */
  exchangeHostOutbox?(transport:Extract<IntegrationMemoryStatusTransport,{kind:'host_outbox'}>,request:IntegrationMemoryAuthorizationStatusRequest):Promise<unknown>;
  /** Original native identity/ACL/consent/config/fence, before and after awaits.
   * This is not implemented by packet flags or a source signature. */
  assertCurrent():void|Promise<void>;
}
export function exchangeIntegrationMemoryStatus(registrationInput:IntegrationMemoryAuthorityRegistration,refresh:IntegrationMemorySourceRefresh,requestInput:IntegrationMemoryAuthorizationStatusRequest):Promise<unknown> {
  const r=assertIntegrationMemoryAuthorityRegistration(structuredClone(registrationInput)),request=structuredClone(decodeIntegrationMemoryAuthorizationStatusRequest(requestInput));
  const transport=r.format==='anyvia.integration.memory-authority-registration/2'?{kind:'https' as const,endpoint:r.statusEndpoint}:r.statusTransport;
  if(transport.kind==='https')return refresh.exchange(transport.endpoint,request);
  if(!refresh.exchangeHostOutbox)reject();return refresh.exchangeHostOutbox(structuredClone(transport),request);
}
/** Revalidates actual source use immediately before one native boundary.
 * Forwarded/client statuses are never used as the receiver's fresh exchange. */
export async function authorizeIntegrationMemorySourceUse(input:unknown,trust:IntegrationMemoryAuthorityTrust,boundary:IntegrationMemoryUseBoundary,refresh:IntegrationMemorySourceRefresh) {
  // Preserve the exact request/scope across awaits; changing a caller-owned
  // object must not retarget already verified bytes or another use operation.
  input=structuredClone(input);boundary=structuredClone(boundary);trust={registration:structuredClone(trust.registration),keys:new Map(trust.keys)};
  await refresh.assertCurrent();
  const before=Date.now(),proof=verifyIntegrationMemorySourceUseProof(input,trust,boundary,before+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,before-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS),exchange=new IntegrationMemoryAuthorizationStatusExchange(proof);
  const response=await exchangeIntegrationMemoryStatus(trust.registration,refresh,exchange.request);
  await refresh.assertCurrent();
  return exchange.verifyUse(response,trust,boundary);
}
/** The output is eligibility for the ORIGINAL native service's durable one-use
 * permit. It is not a permit, data grant, review decision or body writer. */
export async function verifyIntegrationMemorySourceSubmissionAuthorization(input:unknown,inputOptions:{
  compilerTrust:IntegrationMemoryCompilerTrust;receiver:IntegrationMemoryReceiverRegistration;prepared:IntegrationMemoryPreparedSourceView;
  useOperationId:string;sourceAuthorities:ReadonlyMap<string,IntegrationMemoryAuthorityTrust>;refresh:IntegrationMemorySourceRefresh;
}) {
  const value=structuredClone(decodeIntegrationMemorySourceSubmissionAuthorization(input)),options={...inputOptions,receiver:structuredClone(inputOptions.receiver),prepared:structuredClone(inputOptions.prepared),compilerTrust:{registration:structuredClone(inputOptions.compilerTrust.registration),keys:new Map(inputOptions.compilerTrust.keys)},sourceAuthorities:new Map([...inputOptions.sourceAuthorities].map(([issuer,trust])=>[issuer,{registration:structuredClone(trust.registration),keys:new Map(trust.keys)}]))};
  await options.refresh.assertCurrent();
  const attestation=verifyIntegrationMemoryCompilation(value.nativeCompilationAttestation,options.compilerTrust,options.receiver,Date.now()),prepared=assertIntegrationMemoryPreparedSourceView(options.prepared,attestation),claims=attestation.compilation.preparation;
  if(prepared.status!=='prepared'||prepared.revision!==1||prepared.bodyState!=='absent'||prepared.expired||value.clientRequestId!==prepared.clientRequestId||value.preparedPayloadDigest!==prepared.preparedPayloadDigest||value.compilationRef!==prepared.compilationRef||value.compilationBindingDigest!==prepared.compilationBindingDigest)reject();
  const target:IntegrationMemorySourceTarget={serviceInstanceId:prepared.target.serviceInstanceId,orgId:prepared.target.orgId,userId:prepared.target.userId,namespace:claims.target.namespace,registeredRecipientId:options.receiver.registeredRecipientId,proposalId:prepared.proposalId,proposalRevision:'1',clientRequestId:prepared.clientRequestId,preparedPayloadDigest:prepared.preparedPayloadDigest,proposalContentDigest:prepared.contentDigest,sourceSetDigest:prepared.sourceSetDigest};
  assertIntegrationMemoryCompilationCoverage(value.sourceProofs,attestation,options.compilerTrust,options.receiver,target,Date.now());
  const authorizations:Array<{proof:IntegrationMemorySourceUseProof;status:Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>}>=[];
  for(const proof of value.sourceProofs){
    const trust=options.sourceAuthorities.get(proof.issuerAuthorityId),edge=attestation.compilation.edges.find(item=>item.sourceId===proof.nativeSource.sourceId);
    if(!trust||!edge?.source)reject();
    authorizations.push(await authorizeIntegrationMemorySourceUse(proof,trust,{use:'capture',useOperationId:options.useOperationId,subject:options.receiver.subject,receiver:options.receiver,purpose:attestation.compilation.purpose,immutablePreparation:target,nativeEntity:{kind:'proposal',id:prepared.proposalId,revision:'1'},nativeSource:{sourceId:edge.sourceId,edgeDigest:edge.edgeDigest},originalSource:edge.source},options.refresh));
  }
  await options.refresh.assertCurrent();
  const now=Date.now(),notAfter=Math.min(now+15000,prepared.expiresAt,options.receiver.expiresAt,attestation.expiresAt,...authorizations.flatMap(value=>[value.proof.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,value.status.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS]));
  if(notAfter<=now)reject();
  // Recheck local key/receiver bounds after all network round trips as well.
  verifyIntegrationMemoryCompilation(attestation,options.compilerTrust,options.receiver,now);
  return{attestation,prepared,authorizations,notAfter};
}
