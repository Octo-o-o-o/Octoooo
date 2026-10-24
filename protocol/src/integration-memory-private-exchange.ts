import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import type {IntegrationPairingApproval} from './integration.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {integrationCurrentSchemaDigest,integrationArchivedVersionForSchema,integrationHistoryValidator,type IntegrationHistorySchemaName} from './integration-history-runtime.js';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,type IntegrationMemorySourceStatusObservation} from './integration-memory-source.js';
import {assertIntegrationSourceWriterController,assertIntegrationSourceWriterReceiver,isIntegrationSourceWriter} from './integration-source-writers.js';
import {assertIntegrationArtifactController,assertIntegrationMemoryProjectionCoverage,type IntegrationMemoryActualController,type IntegrationMemoryAuthorityProjection,type IntegrationMemoryClosedSnapshot} from './integration-memory-projection.js';
import {
  assertIntegrationMemoryAuthorityRegistration,assertIntegrationMemoryReceiver,integrationMemoryReceiverBindingDigest,integrationMemoryPreparedPayloadDigest,
  decodeIntegrationMemoryCompilerRegistration,
  verifyIntegrationMemoryPrivatePreflight,verifyIntegrationMemorySourceUseProof,verifyIntegrationMemoryAuthorizationStatus,authorizeIntegrationMemorySourceUse,
  IntegrationMemoryAuthorizationStatusExchange,exchangeIntegrationMemoryStatus,
  type IntegrationMemoryAuthorityTrust,type IntegrationMemoryCompilerTrust,type IntegrationMemorySubject,type IntegrationMemoryNativeReaderSubject,
  type IntegrationMemoryReceiverRegistration,type IntegrationMemoryPreparationClaims,type IntegrationMemoryPrivatePreflight,type IntegrationMemorySourceUseProof,
  type IntegrationMemoryAuthorizationStatusRequest,type IntegrationMemoryAuthorizationStatus,type IntegrationMemorySourceRefresh,type IntegrationMemorySigningKey,
} from './integration-memory-lifecycle.js';
import {assertIntegrationMemoryCloudProcessor,type IntegrationMemorySourceRequestSigner,type IntegrationMemoryCloudProcessorRegistration} from './integration-memory-source-transport.js';

/** v2 is the closed, private source profile. Legacy v1 transports do not
 * establish these guarantees and cannot satisfy this profile's verifier. */
export const INTEGRATION_MEMORY_PRIVATE_WIRE_MAX_BYTES=1024*1024;
export const INTEGRATION_MEMORY_PRIVATE_PROFILE='anyvia.integration.memory-source-exchange/2' as const;
interface Pin {contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string}
interface TransportBinding {connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;octodeskInstanceId:string}
interface ReceiverRef {registeredRecipientId:string;revision:string;configurationEpoch:string;bindingDigest:string}
export type IntegrationMemoryPrivateBoundary=
  {kind:'use';subject:IntegrationMemorySubject;receiver:ReceiverRef;purpose:string;use:IntegrationMemorySourceUseProof['use'];processingLocation:string;immutablePreparation:IntegrationMemorySourceUseProof['immutablePreparation']}|
  {kind:'preflight';subject:IntegrationMemoryNativeReaderSubject;receiver:ReceiverRef;purpose:string;compilationRef:string;preparationClaimsDigest:string};
/** The original reader supplies this from the ACTUAL pending use/config,
 * never derives its expected value from an incoming proof/request. */
export function integrationMemoryPrivateBoundaryDigest(actualBoundary:IntegrationMemoryPrivateBoundary):string{return integrationDigest(actualBoundary);}
export interface IntegrationMemoryCompilerProjection extends Pin {
  format:'anyvia.integration.memory-compiler-projection/1';compilerRegistrationId:string;compilerRegistrationRevision:string;kid:string;
  compilationRef:string;projection:IntegrationMemoryAuthorityProjection;subject:IntegrationMemoryNativeReaderSubject;purpose:string;preparation:IntegrationMemoryPreparationClaims;
  issuedAt:number;expiresAt:number;signature:string;
}
/** Opaque authorized metadata for the ORIGINAL cloud reserve. Native's
 * original compiler obtains all preflights from its complete trusted reader.
 * Cloud performs its OWN fresh nonce exchanges before creating a bodyless row. */
export interface IntegrationMemoryPrivatePreparation extends Pin {
  format:'anyvia.integration.memory-private-preparation/1';compilerRegistrationId:string;compilerRegistrationRevision:string;kid:string;
  compilationRef:string;closedSnapshotDigest:string;useBoundaryDigest:string;preparation:IntegrationMemoryPreparationClaims;
  preflights:IntegrationMemoryPrivatePreflight[];preflightsDigest:string;issuedAt:number;expiresAt:number;signature:string;
}
export type IntegrationMemoryPrivatePayload=
  {kind:'preflight';projection:IntegrationMemoryAuthorityProjection;subject:IntegrationMemoryNativeReaderSubject;receiver:ReceiverRef;purpose:string;compilerProjection:IntegrationMemoryCompilerProjection}|
  {kind:'use';projection:IntegrationMemoryAuthorityProjection;subject:IntegrationMemorySubject;receiver:ReceiverRef;purpose:string;
    use:IntegrationMemorySourceUseProof['use'];processingLocation:string;immutablePreparation:IntegrationMemorySourceUseProof['immutablePreparation']}|
  {kind:'status';projection:IntegrationMemoryAuthorityProjection;subject:IntegrationMemorySubject;receiver:ReceiverRef;purpose:string;
    caller:IntegrationMemoryActualController;originalUseRequestDigest:string;statusRequest:IntegrationMemoryAuthorizationStatusRequest};
export interface IntegrationMemoryPrivateRequest extends Pin,TransportBinding {
  format:'anyvia.integration.memory-source-request/2';sourceRequestId:string;sourceAuthorityId:string;challenge:string;payloadDigest:string;
  payload:IntegrationMemoryPrivatePayload;signer:IntegrationMemorySourceRequestSigner;issuedAt:number;expiresAt:number;signature:string;
}
export type IntegrationMemoryPrivateDecision=
  {kind:'preflight';proof:IntegrationMemoryPrivatePreflight}|
  {kind:'use';proofs:IntegrationMemorySourceUseProof[]}|
  {kind:'status';status:IntegrationMemoryAuthorizationStatus}|
  {kind:'denied';reasonCode:'not_authorized'}|{kind:'unknown';reasonCode:'reconciliation_required'};
export interface IntegrationMemoryPrivateResponse extends Pin,TransportBinding {
  format:'anyvia.integration.memory-source-response/2';sourceRequestId:string;requestDigest:string;sourceAuthorityId:string;challenge:string;
  responseId:string;revision:string;sourceRegistrationId:string;sourceRegistrationRevision:string;kid:string;
  authorityProjectionDigest:string;closedSnapshotDigest:string;decision:IntegrationMemoryPrivateDecision;issuedAt:number;expiresAt:number;signature:string;
}
/** This is signed by the ORIGINAL accepting Native/cloud database owner after
 * durable persistence. Host receipt/relay persistence cannot impersonate it. */
export interface IntegrationMemoryPrivateAck extends Pin {
  format:'anyvia.integration.memory-source-ack/2';connectionId:string;connectionEpoch:string;sourceRequestId:string;requestDigest:string;responseDigest:string;
  signer:IntegrationMemorySourceRequestSigner;persistedAt:number;signature:string;
}
export interface IntegrationMemoryPrivatePoll extends Pin {
  format:'anyvia.integration.memory-source-poll/2';connectionId:string;connectionEpoch:string;pollId:string;nonce:string;
  producer:IntegrationMemorySourceRequestSigner;cursor:{streamId:string;streamEpoch:string;sequence:string}|null;limit:number;
}
export interface IntegrationMemoryPrivatePage extends Pin {
  format:'anyvia.integration.memory-source-page/2';connectionId:string;connectionEpoch:string;pollId:string;nonce:string;streamId:string;streamEpoch:string;from:string;through:string;
  entries:Array<{kind:'request';sequence:string;request:IntegrationMemoryPrivateRequest}|{kind:'tombstone';sequence:string;sourceRequestId:string;requestDigest:string;reason:'expired'|'acknowledged'|'revoked'}>;
  more:boolean;producer:IntegrationMemorySourceRequestSigner;issuedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationMemoryPrivateTrust {
  /** All loaded from current original operator/Personal/native state, never
   * echoed request JSON. authority.registration is the Original Source policy
   * confirmed against its real Native registry receipt/current receiver. A
   * historical receipt alone is neither freshness nor a source-use grant. */
  approval:IntegrationPairingApproval;instanceKey:KeyObject;authority:IntegrationMemoryAuthorityTrust;receiver:IntegrationMemoryReceiverRegistration;
  compiler?:IntegrationMemoryCompilerTrust;
  cloudProcessor?:{registration:IntegrationMemoryCloudProcessorRegistration;keys:ReadonlyMap<string,KeyObject>};
  /** Authenticated original source/caller journal, not an echoed HTTP object.
   * Status cannot attach a real proof to an unrelated accepted operation. */
  acceptedExchange?:(requestDigest:string)=>IntegrationMemoryClosedUseBundle|null;
}
function reject():never{throw new HostError('AUTH_REVOKED');}
const equal=(a:unknown,b:unknown)=>canonicalHost(a)===canonicalHost(b);
const unsigned=(value:{signature:string})=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'));
function decode<T>(name:string,input:unknown):T {
  if(Buffer.byteLength(canonicalHost(input))>INTEGRATION_MEMORY_PRIVATE_WIRE_MAX_BYTES||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');
  return input as T;
}
export const decodeIntegrationMemoryAuthorityProjection=(input:unknown)=>decode<IntegrationMemoryAuthorityProjection>('memory-authority-projection',input);
export const decodeIntegrationMemoryClosedSnapshot=(input:unknown)=>decode<IntegrationMemoryClosedSnapshot>('memory-closed-snapshot',input);
export const decodeIntegrationMemoryCompilerProjection=(input:unknown)=>decode<IntegrationMemoryCompilerProjection>('memory-compiler-projection',input);
export const decodeIntegrationMemoryPrivatePreparation=(input:unknown)=>decode<IntegrationMemoryPrivatePreparation>('memory-private-preparation',input);
export const decodeIntegrationMemoryPrivateRequest=(input:unknown)=>decode<IntegrationMemoryPrivateRequest>('memory-private-request',input);
export const decodeIntegrationMemoryPrivateResponse=(input:unknown)=>decode<IntegrationMemoryPrivateResponse>('memory-private-response',input);
export const decodeIntegrationMemoryPrivateAck=(input:unknown)=>decode<IntegrationMemoryPrivateAck>('memory-private-ack',input);
export const decodeIntegrationMemoryPrivatePoll=(input:unknown)=>decode<IntegrationMemoryPrivatePoll>('memory-private-poll',input);
export const decodeIntegrationMemoryPrivatePage=(input:unknown)=>decode<IntegrationMemoryPrivatePage>('memory-private-page',input);
function pin(value:Pin):void{if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==integrationCurrentSchemaDigest())reject();}
function lifetime(value:{issuedAt:number;expiresAt:number},now:number,maximum:number):void {
  if(!Number.isSafeInteger(now)||now<0||value.issuedAt>now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||value.expiresAt<=now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>maximum)reject();
}
function keyFor(keys:IntegrationMemorySigningKey[],kid:string,actual:ReadonlyMap<string,KeyObject>,now:number):KeyObject {
  const registration=keys.find(value=>value.kid===kid),key=actual.get(kid),margin=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!registration||!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||registration.revokedAt!==null||registration.notBefore>now-margin||registration.notAfter<=now+margin||integrationKeyFingerprint(key)!==registration.fingerprint||integrationKeyFingerprint(createPublicKey(registration.publicKey))!==registration.fingerprint)reject();return key;
}
function signature(value:{signature:string},key:KeyObject):void{if(!verify(null,Buffer.from(canonicalHost(unsigned(value))),key,Buffer.from(value.signature,'base64url')))reject();}
function exactReceiver(ref:ReceiverRef,receiver:IntegrationMemoryReceiverRegistration):void {
  if(ref.registeredRecipientId!==receiver.registeredRecipientId||ref.revision!==receiver.revision||ref.configurationEpoch!==receiver.configurationEpoch||ref.bindingDigest!==integrationMemoryReceiverBindingDigest(receiver))reject();
}
function boundaryDigest(payload:Exclude<IntegrationMemoryPrivatePayload,{kind:'status'}>):string {
  if(payload.kind==='use')return integrationMemoryPrivateBoundaryDigest({kind:'use',subject:payload.subject,receiver:payload.receiver,purpose:payload.purpose,use:payload.use,processingLocation:payload.processingLocation,immutablePreparation:payload.immutablePreparation});
  return integrationMemoryPrivateBoundaryDigest({kind:'preflight',subject:payload.subject,receiver:payload.receiver,purpose:payload.purpose,compilationRef:payload.compilerProjection.compilationRef,preparationClaimsDigest:integrationDigest(payload.compilerProjection.preparation)});
}
function controller(controller:IntegrationMemoryActualController,requestExpiresAt:number):void {
  if(controller.kind==='cloud_memory')return;
  assertIntegrationArtifactController(controller);assertIntegrationSourceWriterController(controller);
  if(isIntegrationSourceWriter(controller)&&controller.intent.expiresAt<requestExpiresAt)reject();
  // A is bound to the actual Native caller/compiler below, independently of
  // B's transport pairing scope. Preflight can prepare a distinct cloud
  // receiver; its Original compiler registration binds Native A separately.
  if(controller.kind==='anyvia_memory_operation'||controller.kind==='native_memory_operation'){
    if(controller.lease!==null||controller.subject.namespace.ownerSystem!=='octodesk')reject();
  }else{
    if(controller.root.kind==='loop'&&controller.lease===null||controller.lease!==null&&!['loop','plan'].includes(controller.root.kind))reject();
    if(controller.lease&&(controller.lease.rootId!==controller.root.id||!equal(controller.lease.workspace,controller.workspace)||controller.lease.expiresAt<requestExpiresAt))reject();
  }
  if(controller.kind==='anyvia_operation'||controller.kind==='anyvia_memory_operation'||controller.kind==='anyvia_artifact_operation'||isIntegrationSourceWriter(controller)){
    const p=controller.parent,b=p.commandBinding;
    // Parent A is retained as verified at acceptance. B is only this request's
    // data transport; neither connection nor epoch is replaced with B's IDs.
    if(p.operationId!==b.operationId||p.grantRef!==b.grantRef||p.authorityEpoch!==b.authorityEpoch)reject();
    if(controller.kind==='anyvia_memory_operation'){
      if(b.workspaceId!==null||controller.root.id!==p.operationId||controller.root.method!==b.operation||!b.operation.startsWith('memory.')||b.octodeskInstanceId!==controller.subject.instanceId)reject();
    }else if(b.workspaceId!==controller.workspace.id||controller.lease&&controller.lease.authorityEpoch!==p.authorityEpoch)reject();
    if(b.contractVersion===INTEGRATION_CONTRACT_VERSION){if(b.schemaDigest!==integrationCurrentSchemaDigest())reject();}
    else if(integrationArchivedVersionForSchema(b.schemaDigest)!==b.contractVersion)reject();
  }
}
function projection(payload:IntegrationMemoryPrivatePayload,request:IntegrationMemoryPrivateRequest,trust:IntegrationMemoryPrivateTrust,now:number):void {
  const p=decodeIntegrationMemoryAuthorityProjection(payload.projection),r=assertIntegrationMemoryAuthorityRegistration(trust.authority.registration);
  if(p.nativeEntity.kind==='memory_operation'&&(p.controller.kind!=='anyvia_memory_operation'&&p.controller.kind!=='native_memory_operation'||p.nativeEntity.id!==p.controller.root.id||p.nativeEntity.revision!==p.controller.root.revision))reject();
  assertIntegrationArtifactController(p.controller,p.nativeEntity);assertIntegrationSourceWriterController(p.controller,p.nativeEntity);
  if(isIntegrationSourceWriter(p.controller)){
    if(payload.kind==='preflight')reject();
    const use=payload.kind==='use'?payload.use:payload.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'?payload.statusRequest.proof.use:null;
    if(use===null)reject();assertIntegrationSourceWriterReceiver(p.controller,trust.receiver,use);
    if(payload.kind==='status'&&!equal(payload.caller,p.controller))reject();
  }else if(payload.kind==='use'&&['result_export','artifact_produce','message_persist'].includes(payload.use))reject();
  if(payload.kind==='status')assertIntegrationArtifactController(payload.caller);
  if(p.controller.kind==='anyvia_artifact_operation'){
    if(payload.kind==='preflight')reject();
    const use=payload.kind==='use'?payload.use:payload.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'?payload.statusRequest.proof.use:null;
    if(use!=='read'&&use!=='host_transfer')reject();
    if(use==='read'&&trust.receiver.binding.kind!=='native_user')reject();
    if(use==='host_transfer'){
      const receiver=trust.receiver.binding,b=p.controller.parent.commandBinding;
      if(receiver.kind!=='native_host'||receiver.hostId!==b.hostId||receiver.deviceId!==b.deviceId||receiver.connectionId!==b.connectionId||receiver.connectionEpoch!==b.connectionEpoch||receiver.octodeskInstanceId!==b.octodeskInstanceId)reject();
    }
    if(payload.kind==='status'&&(payload.caller.kind!=='anyvia_artifact_operation'||!equal(payload.caller,p.controller)))reject();
  }
  if(payload.kind!=='status'&&p.useBoundaryDigest!==boundaryDigest(payload))reject();
  if(r.format!=='anyvia.integration.memory-authority-registration/3'||request.sourceAuthorityId!==r.issuerAuthorityId||p.route.sourceAuthorityId!==r.issuerAuthorityId||p.route.sourceRegistrationId!==r.registrationId||p.route.sourceRegistrationRevision!==r.revision||p.route.transport.connectionId!==request.connectionId||p.route.transport.connectionEpoch!==request.connectionEpoch||new Set(p.dependencies.map(edge=>edge.nativeSource.sourceId)).size!==p.dependencies.length)reject();
  for(const edge of p.dependencies)if(edge.originalSource.ownerSystem!=='anyvia'||!r.sourceNamespaces.some(namespace=>equal(namespace,edge.originalSource.namespace)))reject();
  if(!r.receiverRegistrations.some(value=>equal(value,trust.receiver))||!r.purposes.includes(payload.purpose))reject();
  if(r.statusTransport.kind==='host_outbox'&&(r.statusTransport.connectionId!==request.connectionId||r.statusTransport.connectionEpoch!==request.connectionEpoch))reject();
  controller(payload.kind==='status'?payload.caller:p.controller,request.expiresAt);
  if(payload.kind==='use'&&(!r.uses.includes(payload.use)||!trust.receiver.uses.includes(payload.use)||!equal(payload.subject,trust.receiver.subject)||payload.processingLocation!==trust.receiver.processingLocation))reject();
  if(payload.kind==='preflight'){
    if(!trust.compiler)reject();verifyIntegrationMemoryCompilerProjection(payload.compilerProjection,trust.compiler,trust.receiver,now);
    if(p.nativeEntity.kind!=='compilation'||payload.compilerProjection.compilationRef!==p.nativeEntity.id||!equal(payload.compilerProjection.projection,p)||!equal(payload.compilerProjection.subject,payload.subject)||payload.compilerProjection.purpose!==payload.purpose)reject();
  }
  if(payload.kind==='status'){
    const proof=payload.statusRequest.proof;
    const accepted=trust.acceptedExchange?.(payload.originalUseRequestDigest);
    if(!accepted)reject();const original=decodeIntegrationMemoryPrivateRequest(accepted.request),response=decodeIntegrationMemoryPrivateResponse(accepted.response);
    pin(original);pin(response);
    if(original.payload.kind==='status'||original.payloadDigest!==payload.originalUseRequestDigest||original.payloadDigest!==integrationMemoryPrivateRequestDigest(original)||response.requestDigest!==original.payloadDigest||!equal(original.payload.projection,p)||p.useBoundaryDigest!==boundaryDigest(original.payload)||response.authorityProjectionDigest!==integrationDigest(p)||response.closedSnapshotDigest!==p.closedSnapshotDigest)reject();
    if(response.decision.kind==='use'){if(!response.decision.proofs.some(value=>equal(value,proof)))reject();}
    else if(response.decision.kind==='preflight'){if(!equal(response.decision.proof,proof))reject();}else reject();
    signature(response,keyFor(r.keys,response.kid,trust.authority.keys,now));
    if(!equal(payload.subject,trust.receiver.subject)||proof.issuerAuthorityId!==r.issuerAuthorityId||proof.sourceRegistrationId!==r.registrationId||proof.sourceRegistrationRevision!==r.revision||payload.statusRequest.proofDigest!==integrationDigest(proof)||proof.purpose!==payload.purpose)reject();
    if(proof.format==='anyvia.integration.memory-source-use-proof/2'){
      const edge=p.dependencies.find(value=>equal(value.nativeSource,proof.nativeSource));if(!edge||proof.useOperationId!==p.useOperationId||!equal(proof.nativeEntity,p.nativeEntity)||!equal(proof.subject,payload.subject)||!equal(proof.originalSource,edge.originalSource))reject();
    }else if(proof.format==='anyvia.integration.memory-source-preflight/2'){
      if(proof.closedSnapshotDigest!==p.closedSnapshotDigest||proof.authorityProjectionDigest!==integrationDigest(p))reject();
    }else reject(); // Legacy full-graph preflight is not this private profile.
  }
}
function signerKey(signer:IntegrationMemorySourceRequestSigner,trust:IntegrationMemoryPrivateTrust,now:number,checkReceiver=true):KeyObject {
  const approval=trust.approval;pin(approval);
  if(signer.kind==='native_instance'){
    if(signer.instanceFingerprint!==approval.instanceFingerprint||integrationKeyFingerprint(trust.instanceKey)!==approval.instanceFingerprint)reject();return trust.instanceKey;
  }
  const cloud=trust.cloudProcessor,r=cloud&&assertIntegrationMemoryCloudProcessor(cloud.registration,now);
  if(!cloud||!r||r.registrationId!==signer.registrationId||r.revision!==signer.registrationRevision||checkReceiver&&!r.receiverIds.includes(trust.receiver.registeredRecipientId))reject();return keyFor(r.keys,signer.kid,cloud.keys,now);
}
function privateRequestDigest(input:object):string {
  return integrationDigest(Object.fromEntries(Object.entries(input).filter(([key])=>key!=='signature'&&key!=='payloadDigest')));
}
export function integrationMemoryPrivateRequestDigest(input:Omit<IntegrationMemoryPrivateRequest,'signature'|'payloadDigest'>|IntegrationMemoryPrivateRequest):string {return privateRequestDigest(input);}
export function signIntegrationMemoryCompilerProjection(input:Omit<IntegrationMemoryCompilerProjection,'signature'>,key:KeyObject):IntegrationMemoryCompilerProjection {
  const value=structuredClone(input);return decodeIntegrationMemoryCompilerProjection({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export function verifyIntegrationMemoryCompilerProjection(input:unknown,trust:IntegrationMemoryCompilerTrust,receiverInput:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemoryCompilerProjection {
  const value=decodeIntegrationMemoryCompilerProjection(input),r=decodeIntegrationMemoryCompilerRegistration(trust.registration),receiver=assertIntegrationMemoryReceiver(receiverInput,now),claims=value.preparation;
  pin(value);lifetime(value,now,r.maximumCompilationLifetimeMs);
  if(new Set(r.keys.map(key=>key.kid)).size!==r.keys.length||new Set(r.keys.map(key=>key.fingerprint)).size!==r.keys.length||value.compilerRegistrationId!==r.registrationId||value.compilerRegistrationRevision!==r.revision||!equal(value.subject,r.subject)||!r.targetRecipientIds.includes(receiver.registeredRecipientId)||!r.purposes.includes(value.purpose)||!receiver.purposes.includes(value.purpose)||receiver.binding.kind!=='native_cloud_memory'||!equal(claims.target,receiver.subject)||claims.registeredRecipientId!==receiver.registeredRecipientId||claims.recipientRevision!==receiver.revision||claims.configurationEpoch!==receiver.configurationEpoch||claims.preparedPayloadDigest!==integrationMemoryPreparedPayloadDigest(claims)||claims.expiresAt!==value.expiresAt||value.expiresAt>receiver.expiresAt)reject();
  const key=keyFor(r.keys,value.kid,trust.keys,now),registered=r.keys.find(k=>k.kid===value.kid)!;
  if(registered.notBefore>value.issuedAt||registered.notAfter<value.expiresAt)reject();signature(value,key);return structuredClone(value);
}
export function signIntegrationMemoryPrivateRequest(input:Omit<IntegrationMemoryPrivateRequest,'signature'|'payloadDigest'>,key:KeyObject):IntegrationMemoryPrivateRequest {
  const value=structuredClone(input),complete={...value,payloadDigest:integrationMemoryPrivateRequestDigest(value)};
  return decodeIntegrationMemoryPrivateRequest({...complete,signature:sign(null,Buffer.from(canonicalHost(complete)),key).toString('base64url')});
}
export function verifyIntegrationMemoryPrivateRequest(input:unknown,trust:IntegrationMemoryPrivateTrust,now:number):IntegrationMemoryPrivateRequest {
  const request=decodeIntegrationMemoryPrivateRequest(input),approval=trust.approval,receiver=assertIntegrationMemoryReceiver(trust.receiver,now),payload=request.payload;
  pin(request);pin(approval);lifetime(request,now,60000);exactReceiver(payload.receiver,receiver);
  for(const field of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId']as const)if(request[field]!==approval[field])reject();
  // approval.receivers contains the models selected at pairing. Native
  // allocates receiver UUIDs later; their exact current policy is r3, not B's
  // historical model-ID list. Neither value may be retagged into the other.
  if(request.payloadDigest!==integrationMemoryPrivateRequestDigest(request)||request.issuedAt<approval.approvedAt||request.expiresAt>approval.grantExpiresAt||!approval.purposes.includes(payload.purpose)||!receiver.purposes.includes(payload.purpose))reject();
  const c=payload.kind==='status'?payload.caller:payload.projection.controller;
  if((c.kind==='anyvia_artifact_operation'||isIntegrationSourceWriter(c))&&c.parent.commandBinding.octodeskInstanceId!==request.octodeskInstanceId)reject();
  if(request.signer.kind==='native_instance'){
    if(c.kind==='cloud_memory')reject();
    if(c.kind==='anyvia_memory_operation'||c.kind==='native_memory_operation'){
      if(c.subject.instanceId!==request.octodeskInstanceId||c.subject.instanceFingerprint!==approval.instanceFingerprint)reject();
      if(payload.subject.kind==='native_memory'){if(!equal(payload.subject,c.subject))reject();}
      else if(payload.kind==='preflight'||payload.subject.kind!=='cloud'||receiver.binding.kind!=='native_cloud_memory')reject();
    }else if(payload.subject.kind!=='native'||payload.subject.instanceId!==request.octodeskInstanceId||payload.subject.instanceFingerprint!==approval.instanceFingerprint||!equal(payload.subject.workspace,c.workspace)||c.kind==='native_local'&&(c.nativeAuthorizationId!==payload.subject.scopeAuthorizationId||c.nativeAuthorizationRevision!==payload.subject.scopeAuthorizationRevision))reject();
  }else{
    const r=trust.cloudProcessor?.registration;
    const use=payload.kind==='use'?payload.use:payload.kind==='status'?(payload.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'?payload.statusRequest.proof.use:'capture'):null;
    if(c.kind!=='cloud_memory'||payload.kind==='preflight'||payload.subject.kind!=='cloud'||payload.subject.namespace.ownerSystem!=='octodesk'||!equal(c.subject,payload.subject)||!r||r.serviceInstanceId!==payload.subject.serviceInstanceId||r.orgId!==payload.subject.orgId||request.expiresAt>r.expiresAt||!r.purposes.includes(payload.purpose)||use!==null&&!r.uses.includes(use)||!approval.namespaces.some(namespace=>equal(namespace,payload.subject.kind==='cloud'?payload.subject.namespace:null)))reject();
  }
  projection(payload,request,trust,now);signature(request,signerKey(request.signer,trust,now));return structuredClone(request);
}
export function signIntegrationMemoryPrivateResponse(input:Omit<IntegrationMemoryPrivateResponse,'signature'>,key:KeyObject):IntegrationMemoryPrivateResponse {
  const value=structuredClone(input);return decodeIntegrationMemoryPrivateResponse({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export function verifyIntegrationMemoryPrivateResponse(input:unknown,requestInput:IntegrationMemoryPrivateRequest,trust:IntegrationMemoryPrivateTrust,now:number,statusObservation?:IntegrationMemorySourceStatusObservation):IntegrationMemoryPrivateResponse {
  const request=verifyIntegrationMemoryPrivateRequest(requestInput,trust,now),response=decodeIntegrationMemoryPrivateResponse(input),r=assertIntegrationMemoryAuthorityRegistration(trust.authority.registration),p=request.payload;
  pin(response);lifetime(response,now,r.maximumProofLifetimeMs);
  for(const field of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','sourceRequestId','sourceAuthorityId','challenge']as const)if(request[field]!==response[field])reject();
  if(response.requestDigest!==request.payloadDigest||response.sourceRegistrationId!==r.registrationId||response.sourceRegistrationRevision!==r.revision||response.authorityProjectionDigest!==integrationDigest(p.projection)||response.closedSnapshotDigest!==p.projection.closedSnapshotDigest||response.issuedAt<request.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||response.expiresAt>request.expiresAt)reject();
  const key=keyFor(r.keys,response.kid,trust.authority.keys,now),registered=r.keys.find(k=>k.kid===response.kid)!;
  if(registered.notBefore>response.issuedAt||registered.notAfter<response.expiresAt)reject();signature(response,key);
  const decision=response.decision;
  if(decision.kind==='denied'||decision.kind==='unknown')return structuredClone(response);
  if(decision.kind!==p.kind)reject();
  if(decision.kind==='preflight'&&p.kind==='preflight'){
    const c=p.compilerProjection,proof=verifyIntegrationMemoryPrivatePreflight(decision.proof,trust.authority,{requestId:request.sourceRequestId,nonce:request.challenge,compilationRef:c.compilationRef,closedSnapshotDigest:p.projection.closedSnapshotDigest,authorityProjectionDigest:integrationDigest(p.projection),compilerProjectionDigest:integrationDigest(c),preparationClaimsDigest:integrationDigest(c.preparation),purpose:p.purpose},trust.receiver,now);
    if(proof.issuedAt<request.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||proof.expiresAt>response.expiresAt||proof.expiresAt>c.expiresAt)reject();
  }
  if(decision.kind==='use'&&p.kind==='use'){
    if(decision.proofs.length!==p.projection.dependencies.length||new Set(decision.proofs.map(value=>value.nativeSource.sourceId)).size!==decision.proofs.length)reject();
    for(const edge of p.projection.dependencies){
      const proof=decision.proofs.find(value=>equal(value.nativeSource,edge.nativeSource));if(!proof)reject();
      verifyIntegrationMemorySourceUseProof(proof,trust.authority,{...p,useOperationId:p.projection.useOperationId,nativeEntity:p.projection.nativeEntity,receiver:trust.receiver,nativeSource:edge.nativeSource,originalSource:edge.originalSource},now);
      if(proof.issuedAt<request.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||proof.expiresAt>response.expiresAt)reject();
    }
  }
  if(decision.kind==='status'&&p.kind==='status'){
    if(!statusObservation)reject();verifyIntegrationMemoryAuthorizationStatus(decision.status,trust.authority,p.statusRequest,statusObservation);
    if(decision.status.issuedAt<request.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||decision.status.expiresAt>response.expiresAt)reject();
  }
  return structuredClone(response);
}
export function signIntegrationMemoryPrivateAck(input:Omit<IntegrationMemoryPrivateAck,'signature'>,key:KeyObject):IntegrationMemoryPrivateAck {
  const value=structuredClone(input);return decodeIntegrationMemoryPrivateAck({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export function verifyIntegrationMemoryPrivateAck(input:unknown,requestInput:IntegrationMemoryPrivateRequest,responseInput:IntegrationMemoryPrivateResponse,trust:IntegrationMemoryPrivateTrust,now:number):IntegrationMemoryPrivateAck {
  const request=verifyIntegrationMemoryPrivateRequest(requestInput,trust,now),response=decodeIntegrationMemoryPrivateResponse(responseInput),ack=decodeIntegrationMemoryPrivateAck(input);pin(ack);pin(response);
  if(response.requestDigest!==request.payloadDigest||response.sourceRequestId!==request.sourceRequestId||response.connectionId!==request.connectionId||response.connectionEpoch!==request.connectionEpoch||ack.connectionId!==request.connectionId||ack.connectionEpoch!==request.connectionEpoch||ack.sourceRequestId!==request.sourceRequestId||ack.requestDigest!==request.payloadDigest||ack.responseDigest!==integrationDigest(response)||!equal(ack.signer,request.signer)||ack.persistedAt<response.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||ack.persistedAt>now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS)reject();
  // Verify source bytes as well; a requester cannot ACK a forged response.
  const r=assertIntegrationMemoryAuthorityRegistration(trust.authority.registration);if(response.sourceRegistrationId!==r.registrationId||response.sourceRegistrationRevision!==r.revision||response.sourceAuthorityId!==r.issuerAuthorityId)reject();signature(response,keyFor(r.keys,response.kid,trust.authority.keys,now));signature(ack,signerKey(ack.signer,trust,now));return structuredClone(ack);
}
/** Minimal receipt/cleanup channel after expiry/revocation. The ORIGINAL
 * authenticated journal supplies the exact accepted pair and the public key
 * verified at acceptance. This does not reauthorize work or delete business
 * idempotency receipts; a normal current-request verifier is not a cleanup API. */
export type IntegrationMemoryPrivateCleanupAck=Omit<IntegrationMemoryPrivateAck,'contractVersion'>&{contractVersion:string};
type CleanupRequest=Omit<IntegrationMemoryPrivateRequest,'contractVersion'>&{contractVersion:string};
type CleanupResponse=Omit<IntegrationMemoryPrivateResponse,'contractVersion'>&{contractVersion:string};
function cleanupValue<T>(name:IntegrationHistorySchemaName,input:unknown):T{
  if(!input||typeof input!=='object'||Array.isArray(input)||Buffer.byteLength(canonicalHost(input))>INTEGRATION_MEMORY_PRIVATE_WIRE_MAX_BYTES)throw new HostError('INVALID_REQUEST');
  const value=input as {contractVersion?:unknown;schemaDigest?:unknown};if(typeof value.contractVersion!=='string')throw new HostError('INVALID_REQUEST');
  const current=value.contractVersion===INTEGRATION_CONTRACT_VERSION,historical=current?null:integrationHistoryValidator(value.contractVersion,name),digest=current?integrationCurrentSchemaDigest():historical?.schemaDigest;
  if(!digest||value.schemaDigest!==digest)reject();
  const validate=current?schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name):historical!.validate;
  if(!validate(input))throw new HostError('INVALID_REQUEST');return structuredClone(input) as T;
}
export function verifyIntegrationMemoryPrivateCleanupAck(input:unknown,original:{request:unknown;response:unknown;acceptedSignerKey:KeyObject},now:number):IntegrationMemoryPrivateCleanupAck {
  const ack=cleanupValue<IntegrationMemoryPrivateCleanupAck>('memory-private-ack',input),request=cleanupValue<CleanupRequest>('memory-private-request',original.request),response=cleanupValue<CleanupResponse>('memory-private-response',original.response);
  if(!Number.isSafeInteger(now)||now<0||request.payloadDigest!==privateRequestDigest(request)||response.contractVersion!==request.contractVersion||response.schemaDigest!==request.schemaDigest||response.requestDigest!==request.payloadDigest||response.sourceRequestId!==request.sourceRequestId||response.connectionId!==request.connectionId||response.connectionEpoch!==request.connectionEpoch||ack.contractVersion!==request.contractVersion||ack.schemaDigest!==request.schemaDigest||ack.connectionId!==request.connectionId||ack.connectionEpoch!==request.connectionEpoch||ack.sourceRequestId!==request.sourceRequestId||ack.requestDigest!==request.payloadDigest||ack.responseDigest!==integrationDigest(response)||!equal(ack.signer,request.signer)||ack.persistedAt<response.issuedAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||ack.persistedAt>now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS)reject();
  const key=original.acceptedSignerKey;if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||ack.signer.kind==='native_instance'&&integrationKeyFingerprint(key)!==ack.signer.instanceFingerprint)reject();signature(request,key);signature(ack,key);return structuredClone(ack);
}
export function signIntegrationMemoryPrivatePage(input:Omit<IntegrationMemoryPrivatePage,'signature'>,key:KeyObject):IntegrationMemoryPrivatePage {
  const value=structuredClone(input);return decodeIntegrationMemoryPrivatePage({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export function verifyIntegrationMemoryPrivatePage(input:unknown,pollInput:IntegrationMemoryPrivatePoll,trust:IntegrationMemoryPrivateTrust,now:number):IntegrationMemoryPrivatePage {
  const page=decodeIntegrationMemoryPrivatePage(input),poll=decodeIntegrationMemoryPrivatePoll(pollInput),approval=trust.approval;pin(page);pin(poll);pin(approval);lifetime(page,now,30000);
  if(page.connectionId!==approval.connectionId||page.connectionEpoch!==approval.connectionEpoch||page.connectionId!==poll.connectionId||page.connectionEpoch!==poll.connectionEpoch||page.pollId!==poll.pollId||page.nonce!==poll.nonce||!equal(page.producer,poll.producer)||page.entries.length>poll.limit||page.expiresAt>approval.grantExpiresAt)reject();
  if(poll.cursor?(page.streamId!==poll.cursor.streamId||page.streamEpoch!==poll.cursor.streamEpoch||page.from!==poll.cursor.sequence):page.from!=='0')reject();
  let sequence=BigInt(page.from);
  for(const entry of page.entries){if(BigInt(entry.sequence)!==++sequence)reject();if(entry.kind==='request'){
    // Page authenticates complete transport bytes. Each original source
    // authorizer separately resolves its actual receiver/grants before use.
    // Do not apply one arbitrary receiver to a page containing several.
    pin(entry.request);if(entry.request.connectionId!==page.connectionId||entry.request.connectionEpoch!==page.connectionEpoch||!equal(entry.request.signer,page.producer)||entry.request.payloadDigest!==integrationMemoryPrivateRequestDigest(entry.request))reject();signature(entry.request,signerKey(page.producer,trust,now,false));
  }}
  if(sequence!==BigInt(page.through)||page.more&&page.entries.length===0)reject();signature(page,signerKey(page.producer,trust,now,false));return structuredClone(page);
}
export interface IntegrationMemoryClosedUseBundle {request:IntegrationMemoryPrivateRequest;response:IntegrationMemoryPrivateResponse}
/** Trusted ORIGINAL reader, never a tool/model/caller-supplied expected set.
 * readCurrent retains the same durable operation/snapshot nonce and includes
 * every current copy/compact/artifact ancestor and all native-owned edges.
 * assertCurrent also checks original action/scope/root/fence/lease/environment,
 * target, approvals and budgets; these cannot be granted by source proofs. */
export interface IntegrationMemoryClosedUseReader {
  readCurrent():IntegrationMemoryClosedSnapshot|Promise<IntegrationMemoryClosedSnapshot>;
  assertCurrent():void|Promise<void>;
}
export function signIntegrationMemoryPrivatePreparation(input:Omit<IntegrationMemoryPrivatePreparation,'signature'>,key:KeyObject):IntegrationMemoryPrivatePreparation {
  const value=structuredClone(input);return decodeIntegrationMemoryPrivatePreparation({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
/** Compiler signature and exact target only. Fresh source authority checks
 * and original cloud authorization still require the asynchronous authorizer. */
export function verifyIntegrationMemoryPrivatePreparationEnvelope(input:unknown,compilerTrust:IntegrationMemoryCompilerTrust,receiverInput:IntegrationMemoryReceiverRegistration,now:number):IntegrationMemoryPrivatePreparation {
  const value=decodeIntegrationMemoryPrivatePreparation(input),r=decodeIntegrationMemoryCompilerRegistration(compilerTrust.registration),receiver=assertIntegrationMemoryReceiver(receiverInput,now),p=value.preparation;
  pin(value);lifetime(value,now,15000);
  if(new Set(r.keys.map(key=>key.kid)).size!==r.keys.length||new Set(r.keys.map(key=>key.fingerprint)).size!==r.keys.length||value.compilerRegistrationId!==r.registrationId||value.compilerRegistrationRevision!==r.revision||!r.targetRecipientIds.includes(receiver.registeredRecipientId)||!equal(p.target,receiver.subject)||receiver.binding.kind!=='native_cloud_memory'||p.registeredRecipientId!==receiver.registeredRecipientId||p.recipientRevision!==receiver.revision||p.configurationEpoch!==receiver.configurationEpoch||p.preparedPayloadDigest!==integrationMemoryPreparedPayloadDigest(p)||value.expiresAt>p.expiresAt||value.expiresAt>receiver.expiresAt||value.preflightsDigest!==integrationDigest(value.preflights)||new Set(value.preflights.map(proof=>integrationDigest([proof.issuerAuthorityId,proof.sourceRegistrationId,proof.preflightId]))).size!==value.preflights.length||new Set(value.preflights.map(proof=>integrationDigest(proof))).size!==value.preflights.length)reject();
  const key=keyFor(r.keys,value.kid,compilerTrust.keys,now),registered=r.keys.find(key=>key.kid===value.kid)!;
  if(registered.notBefore>value.issuedAt||registered.notAfter<value.expiresAt)reject();signature(value,key);
  for(const proof of value.preflights){
    if(!r.purposes.includes(proof.purpose)||!receiver.purposes.includes(proof.purpose)||proof.compilationRef!==value.compilationRef||proof.closedSnapshotDigest!==value.closedSnapshotDigest||proof.preparationClaimsDigest!==integrationDigest(p)||proof.receiverBindingDigest!==integrationMemoryReceiverBindingDigest(receiver))reject();
  }
  if(new Set(value.preflights.map(p=>p.purpose)).size!==1||value.useBoundaryDigest!==integrationMemoryPrivateBoundaryDigest({kind:'preflight',subject:r.subject,receiver:{registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)},purpose:value.preflights[0]!.purpose,compilationRef:value.compilationRef,preparationClaimsDigest:integrationDigest(value.preparation)}))reject();return value;
}
/** Cloud-side metadata admission, not a body permit or review. All trust and
 * actual receiver come from its original ACL/namespace/operator authority. */
export async function authorizeIntegrationMemoryPrivatePreparation(input:unknown,options:{compilerTrust:IntegrationMemoryCompilerTrust;receiver:IntegrationMemoryReceiverRegistration;authorityFor:(authorityId:string)=>IntegrationMemoryAuthorityTrust;refresh:IntegrationMemorySourceRefresh}):Promise<{preparation:IntegrationMemoryPreparationClaims;compilationRef:string;closedSnapshotDigest:string;statuses:Array<Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>>;notAfter:number}> {
  const value=structuredClone(decodeIntegrationMemoryPrivatePreparation(input)),receiver=structuredClone(options.receiver),compilerTrust={registration:structuredClone(options.compilerTrust.registration),keys:new Map(options.compilerTrust.keys)};
  await options.refresh.assertCurrent();verifyIntegrationMemoryPrivatePreparationEnvelope(value,compilerTrust,receiver,Date.now());
  const statuses:Array<Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>>=[];
  for(const proof of value.preflights){
    const source=options.authorityFor(proof.issuerAuthorityId),trust={registration:structuredClone(source.registration),keys:new Map(source.keys)};
    verifyIntegrationMemoryPrivatePreflight(proof,trust,proof,receiver,Date.now());
    const exchange=new IntegrationMemoryAuthorizationStatusExchange(proof),response=await exchangeIntegrationMemoryStatus(trust.registration,options.refresh,exchange.request);
    await options.refresh.assertCurrent();const status=exchange.verify(response,trust);if(!status.authorized)reject();statuses.push(status);
  }
  await options.refresh.assertCurrent();const now=Date.now();
  verifyIntegrationMemoryPrivatePreparationEnvelope(value,{registration:options.compilerTrust.registration,keys:new Map(options.compilerTrust.keys)},options.receiver,now);
  if(!equal(options.receiver,receiver)||!equal(options.compilerTrust.registration,compilerTrust.registration))reject();
  for(const proof of value.preflights)verifyIntegrationMemoryPrivatePreflight(proof,options.authorityFor(proof.issuerAuthorityId),proof,options.receiver,now);
  const notAfter=Math.min(value.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,...statuses.map(value=>value.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS));if(notAfter<=now)reject();
  return{preparation:structuredClone(value.preparation),compilationRef:value.compilationRef,closedSnapshotDigest:value.closedSnapshotDigest,statuses,notAfter};
}
/** Native compiler eligibility before signing the opaque preparation above.
 * The entire original graph AND actual pending purpose/recipient/preparation
 * must remain identical across every source proof/status round trip. */
export async function authorizeIntegrationMemoryClosedPreflight(bundlesInput:IntegrationMemoryClosedUseBundle[],reader:IntegrationMemoryClosedUseReader,trustFor:(route:IntegrationMemoryAuthorityProjection['route'])=>IntegrationMemoryPrivateTrust,refresh:IntegrationMemorySourceRefresh):Promise<{snapshot:IntegrationMemoryClosedSnapshot;preparation:IntegrationMemoryPreparationClaims;preflights:IntegrationMemoryPrivatePreflight[];statuses:Array<Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>>;notAfter:number}> {
  const bundles=structuredClone(bundlesInput);await reader.assertCurrent();
  const actual=structuredClone(decodeIntegrationMemoryClosedSnapshot(await reader.readCurrent())),projections=bundles.map(bundle=>bundle.request.payload.projection);assertIntegrationMemoryProjectionCoverage(actual,projections);
  await refresh.assertCurrent();await reader.assertCurrent();
  const proofs:IntegrationMemoryPrivatePreflight[]=[],statuses:Array<Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>>=[];let preparation:IntegrationMemoryPreparationClaims|undefined;
  for(const bundle of bundles){
    const source=trustFor(bundle.request.payload.projection.route),trust={...source,receiver:structuredClone(source.receiver),authority:{registration:structuredClone(source.authority.registration),keys:new Map(source.authority.keys)}};
    const response=verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,trust,Date.now()),p=bundle.request.payload;
    if(p.kind!=='preflight'||response.decision.kind!=='preflight'||preparation&&!equal(preparation,p.compilerProjection.preparation))reject();preparation=structuredClone(p.compilerProjection.preparation);
    const proof=response.decision.proof,exchange=new IntegrationMemoryAuthorizationStatusExchange(proof),statusInput=await exchangeIntegrationMemoryStatus(trust.authority.registration,refresh,exchange.request);
    await refresh.assertCurrent();await reader.assertCurrent();const status=exchange.verify(statusInput,trust.authority);if(!status.authorized)reject();proofs.push(proof);statuses.push(status);
  }
  await refresh.assertCurrent();await reader.assertCurrent();const current=decodeIntegrationMemoryClosedSnapshot(await reader.readCurrent());
  // The original read may await a database/graph adapter. A matching graph is
  // not evidence that its original permission or recovery remained current.
  await refresh.assertCurrent();await reader.assertCurrent();
  if(!equal(current,actual)||!preparation)reject();assertIntegrationMemoryProjectionCoverage(current,projections);
  const now=Date.now();for(const bundle of bundles)verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,trustFor(bundle.request.payload.projection.route),now);
  const notAfter=Math.min(now+15000,preparation.expiresAt,...proofs.map(p=>p.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS),...statuses.map(p=>p.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS));if(notAfter<=now)reject();
  return{snapshot:structuredClone(current),preparation,preflights:proofs,statuses,notAfter};
}
/** Returns eligibility only. The original Native engine/one-use permit writer
 * must perform its final synchronous compare-and-write. No effect is replayed,
 * new operation chosen or model-use evidence generated by this verifier. */
export async function authorizeIntegrationMemoryClosedUse(bundlesInput:IntegrationMemoryClosedUseBundle[],reader:IntegrationMemoryClosedUseReader,trustFor:(route:IntegrationMemoryAuthorityProjection['route'])=>IntegrationMemoryPrivateTrust,refresh:IntegrationMemorySourceRefresh) {
  const bundles=structuredClone(bundlesInput);await reader.assertCurrent();
  const actual=structuredClone(decodeIntegrationMemoryClosedSnapshot(await reader.readCurrent())),projections=bundles.map(bundle=>bundle.request.payload.projection);
  await refresh.assertCurrent();await reader.assertCurrent();
  assertIntegrationMemoryProjectionCoverage(actual,projections);
  const trusts=bundles.map(bundle=>{const t=trustFor(structuredClone(bundle.request.payload.projection.route));return{...t,approval:structuredClone(t.approval),receiver:structuredClone(t.receiver),authority:{registration:structuredClone(t.authority.registration),keys:new Map(t.authority.keys)},...(t.compiler?{compiler:{registration:structuredClone(t.compiler.registration),keys:new Map(t.compiler.keys)}}:{}),...(t.cloudProcessor?{cloudProcessor:{registration:structuredClone(t.cloudProcessor.registration),keys:new Map(t.cloudProcessor.keys)}}:{})};});
  const verified:Array<{proof:IntegrationMemorySourceUseProof;status:Extract<IntegrationMemoryAuthorizationStatus,{authorized:true}>}>=[];
  for(const [index,bundle]of bundles.entries()){
    const trust=trusts[index]!,response=verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,trust,Date.now()),p=bundle.request.payload;
    if(p.kind!=='use'||response.decision.kind!=='use')reject();
    for(const edge of p.projection.dependencies){
      const proof=response.decision.proofs.find(proof=>equal(proof.nativeSource,edge.nativeSource));if(!proof)reject();
      verified.push(await authorizeIntegrationMemorySourceUse(proof,trust.authority,{...p,useOperationId:actual.useOperationId,nativeEntity:actual.nativeEntity,receiver:trust.receiver,nativeSource:edge.nativeSource,originalSource:edge.originalSource},{exchange:(endpoint,request)=>refresh.exchange(endpoint,request),...(refresh.exchangeHostOutbox?{exchangeHostOutbox:(transport,request)=>refresh.exchangeHostOutbox!(transport,request)}:{}),assertCurrent:async()=>{await refresh.assertCurrent();await reader.assertCurrent();}}));
    }
  }
  await refresh.assertCurrent();await reader.assertCurrent();
  const current=decodeIntegrationMemoryClosedSnapshot(await reader.readCurrent());
  await refresh.assertCurrent();await reader.assertCurrent();
  if(!equal(actual,current))reject();assertIntegrationMemoryProjectionCoverage(current,projections);
  const now=Date.now(),notAfter=Math.min(now+15000,...verified.flatMap(value=>[value.proof.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,value.status.expiresAt-INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS]));
  if(notAfter<=now||verified.length===0)reject();
  for(const bundle of bundles)verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,trustFor(structuredClone(bundle.request.payload.projection.route)),now);
  return{snapshot:structuredClone(current),authorizations:verified,notAfter};
}
