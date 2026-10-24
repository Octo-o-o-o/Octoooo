import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION,type IntegrationPairingApproval,type IntegrationWorkspace,type MemoryRecordRef,type LoopLease} from './integration.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-digest.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,type IntegrationMemoryNativeSource} from './integration-memory-source.js';
import {
  assertIntegrationMemoryAuthorityRegistration,assertIntegrationMemoryReceiver,integrationMemoryReceiverBindingDigest,
  type IntegrationMemoryAuthorityTrust,type IntegrationMemoryCompilationAttestation,type IntegrationMemoryNativeSubject,
  type IntegrationMemoryCloudSubject,type IntegrationMemorySubject,type IntegrationMemoryReceiverRegistration,
  type IntegrationMemoryUse,type IntegrationMemorySourcePreflight,type IntegrationMemorySourceUseProof,type IntegrationMemorySigningKey,
  verifyIntegrationMemorySourceUseProof,verifyIntegrationMemorySourcePreflight,type IntegrationMemoryCompilerTrust,
} from './integration-memory-lifecycle.js';

/** Authoring candidate for the next wire revision. The producer must persist
 * this snapshot at the REAL Native boundary, before submitting its outbox.
 * Transport JSON-RPC/IPC request IDs and reconnect nonces are separate. */
interface IntegrationMemorySourceNativeSnapshot {
  root:{kind:'task'|'session'|'plan'|'loop';id:string;revision:string;fence:string};
  lease:LoopLease|null;workspace:IntegrationWorkspace;
  nativeEnvironmentDigest:string;budgetSnapshotDigest:string;approvalSnapshotDigest:string;
}
export type IntegrationMemorySourceOrigin =
  (IntegrationMemorySourceNativeSnapshot&{kind:'anyvia_operation';operationId:string;payloadDigest:string;effectId:string;grantRef:string})|
  (IntegrationMemorySourceNativeSnapshot&{kind:'native_local';localOperationId:string;nativeAuthorizationId:string;nativeAuthorizationRevision:string;sourceAccessRef:string})|
  {kind:'cloud_memory';operationId:string;sourceAccessRef:string;subject:IntegrationMemoryCloudSubject;sessionBindingDigest:string;nativeAuthorizationDigest:string};
export interface IntegrationMemorySourceReceiverRef {
  registeredRecipientId:string;revision:string;configurationEpoch:string;bindingDigest:string;
}
/** Only references already present in an original controlled packet/lineage.
 * sourceAccessRef names original DataAccess contexts; it is not a new grant. */
export interface IntegrationMemorySourceDependency {
  sourceAccessRef:string;packetId:string;deliveryId:string;nativeSource:IntegrationMemoryNativeSource;originalSource:MemoryRecordRef;
}
/** The complete ordered lineage read from the ORIGINAL Native object at this
 * actual use boundary. Local-owned edges carry no body/title; foreign edges
 * carry their original immutable source ref. The original receiving Native
 * reader must compare this whole object with its current database snapshot. */
export interface IntegrationMemorySourceLineage {
  format:'anyvia.integration.memory-native-lineage/1';
  nativeEntity:IntegrationMemorySourceUseProof['nativeEntity'];
  edges:Array<{nativeSource:IntegrationMemoryNativeSource;source:MemoryRecordRef|null}>;
}
export type IntegrationMemorySourceRequestPayload =
  {kind:'preflight';subject:IntegrationMemoryNativeSubject;receiver:IntegrationMemorySourceReceiverRef;purpose:string;
    sourceAccessRefs:string[];compilationAttestation:IntegrationMemoryCompilationAttestation}|
  {kind:'use';useOperationId:string;nativeEntity:IntegrationMemorySourceUseProof['nativeEntity'];use:IntegrationMemoryUse;
    subject:IntegrationMemorySubject;receiver:IntegrationMemorySourceReceiverRef;purpose:string;processingLocation:string;
    immutablePreparation:IntegrationMemorySourceUseProof['immutablePreparation'];dependencies:IntegrationMemorySourceDependency[];
    completeNativeLineage:IntegrationMemorySourceLineage;completeNativeLineageDigest:string};
export type IntegrationMemorySourceRequestSigner =
  {kind:'native_instance';instanceFingerprint:string}|
  {kind:'cloud_processor';registrationId:string;registrationRevision:string;kid:string};
export interface IntegrationMemoryCloudProcessorRegistration {
  format:'anyvia.integration.memory-cloud-processor/1';registrationId:string;revision:string;
  serviceInstanceId:string;orgId:string;processorId:string;keys:IntegrationMemorySigningKey[];
  receiverIds:string[];purposes:string[];uses:IntegrationMemoryUse[];expiresAt:number;enabled:boolean;
}
export interface IntegrationMemorySourceRequest {
  format:'anyvia.integration.memory-source-request/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  sourceRequestId:string;sourceAuthorityId:string;challenge:string;payloadDigest:string;
  connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;octodeskInstanceId:string;authorityEpoch:string;
  origin:IntegrationMemorySourceOrigin;payload:IntegrationMemorySourceRequestPayload;signer:IntegrationMemorySourceRequestSigner;
  issuedAt:number;expiresAt:number;signature:string;
}
export type IntegrationMemorySourceDecision =
  {kind:'preflight';proof:IntegrationMemorySourcePreflight}|
  {kind:'use';proofs:IntegrationMemorySourceUseProof[]}|
  {kind:'denied';reasonCode:'not_authorized'}|
  {kind:'unknown';reasonCode:'reconciliation_required'};
export interface IntegrationMemorySourceResponse {
  format:'anyvia.integration.memory-source-response/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  sourceRequestId:string;requestDigest:string;sourceAuthorityId:string;challenge:string;
  connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;octodeskInstanceId:string;
  responseId:string;revision:string;sourceRegistrationId:string;sourceRegistrationRevision:string;kid:string;
  decision:IntegrationMemorySourceDecision;issuedAt:number;expiresAt:number;signature:string;
}
/** Native releases an outbox entry only after its ORIGINAL database durably
 * stores this exact response. This ACK is never engine-used or stop evidence. */
export interface IntegrationMemorySourceAck {
  format:'anyvia.integration.memory-source-ack/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  connectionId:string;connectionEpoch:string;sourceRequestId:string;requestDigest:string;responseDigest:string;
  instanceFingerprint:string;persistedAt:number;signature:string;
}
export interface IntegrationMemorySourcePoll {
  format:'anyvia.integration.memory-source-poll/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  connectionId:string;connectionEpoch:string;pollId:string;nonce:string;
  cursor:{streamId:string;streamEpoch:string;sequence:string}|null;limit:number;
}
export type IntegrationMemorySourcePageEntry=
  {kind:'request';sequence:string;request:IntegrationMemorySourceRequest}|
  {kind:'tombstone';sequence:string;sourceRequestId:string;requestDigest:string;reason:'expired'|'acknowledged'|'revoked'};
export interface IntegrationMemorySourcePage {
  format:'anyvia.integration.memory-source-page/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  connectionId:string;connectionEpoch:string;pollId:string;nonce:string;streamId:string;streamEpoch:string;from:string;through:string;
  entries:IntegrationMemorySourcePageEntry[];more:boolean;instanceFingerprint:string;issuedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationMemorySourceRequestTrust {
  /** Loaded from the ORIGINAL strong-approved Personal connection, never JSON. */
  approval:IntegrationPairingApproval;instanceKey:KeyObject;sourceAuthorityId:string;
  receiver:IntegrationMemoryReceiverRegistration;
  cloudProcessor?:{registration:IntegrationMemoryCloudProcessorRegistration;keys:ReadonlyMap<string,KeyObject>};
}

function reject():never{throw new HostError('AUTH_REVOKED');}
const equal=(a:unknown,b:unknown)=>canonicalHost(a)===canonicalHost(b);
const unsigned=(value:{signature:string})=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'));
function decode<T>(name:string,value:unknown):T {
  if(Buffer.byteLength(canonicalHost(value))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(value))throw new HostError('INVALID_REQUEST');
  return value as T;
}
export const decodeIntegrationMemorySourceRequest=(value:unknown)=>decode<IntegrationMemorySourceRequest>('memory-source-request',value);
export const decodeIntegrationMemorySourceResponse=(value:unknown)=>decode<IntegrationMemorySourceResponse>('memory-source-response',value);
export const decodeIntegrationMemorySourceAck=(value:unknown)=>decode<IntegrationMemorySourceAck>('memory-source-ack',value);
export const decodeIntegrationMemorySourcePage=(value:unknown)=>decode<IntegrationMemorySourcePage>('memory-source-page',value);
export const decodeIntegrationMemorySourcePoll=(value:unknown)=>decode<IntegrationMemorySourcePoll>('memory-source-poll',value);
export const decodeIntegrationMemoryCloudProcessor=(value:unknown)=>decode<IntegrationMemoryCloudProcessorRegistration>('memory-cloud-processor',value);
function currentPin(schemaDigest:string):void{if(schemaDigest!==integrationCurrentSchemaDigest())reject();}
function currentApproval(approval:IntegrationPairingApproval):void{if(approval.contractVersion!==INTEGRATION_CONTRACT_VERSION)reject();currentPin(approval.schemaDigest);}
/** Completeness relative to the signed original snapshot, never an expected
 * subset supplied separately by a caller. Authentic/current Native DB facts
 * still require the original producer and receiving reader, not this helper. */
export function assertIntegrationMemorySourceLineage(payload:Extract<IntegrationMemorySourceRequestPayload,{kind:'use'}>):void {
  const lineage=payload.completeNativeLineage;
  if(payload.completeNativeLineageDigest!==integrationDigest(lineage)||!equal(lineage.nativeEntity,payload.nativeEntity)||new Set(lineage.edges.map(edge=>edge.nativeSource.sourceId)).size!==lineage.edges.length||new Set(payload.dependencies.map(dependency=>dependency.nativeSource.sourceId)).size!==payload.dependencies.length)reject();
  const foreign=lineage.edges.filter((edge):edge is IntegrationMemorySourceLineage['edges'][number]&{source:MemoryRecordRef}=>edge.source!==null);
  if(foreign.length!==payload.dependencies.length)reject();
  for(const edge of foreign){
    const dependency=payload.dependencies.find(value=>value.nativeSource.sourceId===edge.nativeSource.sourceId);
    if(!dependency||edge.source.ownerSystem!=='anyvia'||edge.source.namespace.ownerSystem!=='anyvia'||!equal(dependency.nativeSource,edge.nativeSource)||!equal(dependency.originalSource,edge.source))reject();
  }
}
export function assertIntegrationMemoryCloudProcessor(input:unknown,now:number):IntegrationMemoryCloudProcessorRegistration {
  const r=decodeIntegrationMemoryCloudProcessor(input);
  if(!Number.isSafeInteger(now)||now<0||!r.enabled||r.expiresAt<=now+INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS||new Set(r.keys.map(k=>k.kid)).size!==r.keys.length||new Set(r.keys.map(k=>k.fingerprint)).size!==r.keys.length)reject();
  for(const key of r.keys){try{if(key.notBefore>=key.notAfter||createPublicKey(key.publicKey).asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(createPublicKey(key.publicKey))!==key.fingerprint)reject();}catch{reject();}}
  return r;
}
export function integrationMemorySourceRequestDigest(value:Omit<IntegrationMemorySourceRequest,'signature'>|IntegrationMemorySourceRequest):string {
  return integrationDigest(Object.fromEntries(Object.entries(value).filter(([key])=>key!=='signature'&&key!=='payloadDigest')));
}
export function signIntegrationMemorySourceRequest(input:Omit<IntegrationMemorySourceRequest,'signature'|'payloadDigest'>,key:KeyObject):IntegrationMemorySourceRequest {
  const snapshot=structuredClone(input),value={...snapshot,payloadDigest:integrationMemorySourceRequestDigest(snapshot as Omit<IntegrationMemorySourceRequest,'signature'>)};
  if(value.payload.kind==='use')assertIntegrationMemorySourceLineage(value.payload);
  return decodeIntegrationMemorySourceRequest({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
function lifetime(value:{issuedAt:number;expiresAt:number},now:number,max:number):void {
  const uncertainty=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!Number.isSafeInteger(now)||now<0||value.issuedAt>now+uncertainty||value.expiresAt<=now+uncertainty||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>max)reject();
}
function signingKey(keys:IntegrationMemorySigningKey[],kid:string,registered:ReadonlyMap<string,KeyObject>,now:number):KeyObject {
  const key=keys.find(key=>key.kid===kid),actual=registered.get(kid),uncertainty=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(!key||!actual||key.revokedAt!==null||key.notBefore>now-uncertainty||key.notAfter<=now+uncertainty||integrationKeyFingerprint(actual)!==key.fingerprint||integrationKeyFingerprint(createPublicKey(key.publicKey))!==key.fingerprint)reject();
  return actual;
}
/** Signature/binding verification only. Original source grants, accepted saga,
 * root/lease/budget/approval and independent recovery are checked separately in
 * the original application transaction, before any proof/body is released. */
export function verifyIntegrationMemorySourceRequest(input:unknown,trust:IntegrationMemorySourceRequestTrust,now:number):IntegrationMemorySourceRequest {
  const request=decodeIntegrationMemorySourceRequest(input),approval=trust.approval,receiver=assertIntegrationMemoryReceiver(trust.receiver,now);
  currentApproval(approval);currentPin(request.schemaDigest);
  lifetime(request,now,60000);
  if(request.contractVersion!==INTEGRATION_CONTRACT_VERSION||request.schemaDigest!==approval.schemaDigest||request.sourceAuthorityId!==trust.sourceAuthorityId||request.payloadDigest!==integrationMemorySourceRequestDigest(request)||request.issuedAt<approval.approvedAt||request.expiresAt>approval.grantExpiresAt)reject();
  for(const field of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','authorityEpoch'] as const){
    if(field==='authorityEpoch')continue; // Original Personal/Execution epochs are checked by their actual authorities.
    if(request[field]!==approval[field])reject();
  }
  const payload=request.payload,ref=payload.receiver;
  if(ref.registeredRecipientId!==receiver.registeredRecipientId||ref.revision!==receiver.revision||ref.configurationEpoch!==receiver.configurationEpoch||ref.bindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||!approval.receivers.includes(receiver.registeredRecipientId)||!approval.purposes.includes(payload.purpose)||!receiver.purposes.includes(payload.purpose))reject();
  const origin=request.origin;
  if(origin.kind!=='cloud_memory'){
    if(!approval.workspaces.some(workspace=>equal(workspace,origin.workspace)))reject();
    if(origin.kind==='anyvia_operation'&&(origin.root.kind==='loop')!==(origin.lease!==null))reject();
    if(origin.lease&&(origin.root.kind!=='loop'||origin.lease.rootId!==origin.root.id||origin.lease.authorityEpoch!==request.authorityEpoch||origin.lease.expiresAt<request.expiresAt||!equal(origin.lease.workspace,origin.workspace)))reject();
  }
  let key:KeyObject;
  if(request.signer.kind==='native_instance'){
    if(origin.kind==='cloud_memory'||payload.subject.kind!=='native'||request.signer.instanceFingerprint!==approval.instanceFingerprint||integrationKeyFingerprint(trust.instanceKey)!==approval.instanceFingerprint||payload.subject.instanceId!==request.octodeskInstanceId||payload.subject.instanceFingerprint!==approval.instanceFingerprint||!equal(payload.subject.workspace,origin.workspace))reject();
    if(origin.kind==='native_local'&&(origin.nativeAuthorizationId!==payload.subject.scopeAuthorizationId||origin.nativeAuthorizationRevision!==payload.subject.scopeAuthorizationRevision))reject();
    key=trust.instanceKey;
  }else{
    const cloud=trust.cloudProcessor,registration=cloud&&assertIntegrationMemoryCloudProcessor(cloud.registration,now);
    if(origin.kind!=='cloud_memory'||payload.kind!=='use'||payload.subject.kind!=='cloud'||payload.subject.namespace.ownerSystem!=='octodesk'||!equal(origin.subject,payload.subject)||!approval.namespaces.some(namespace=>equal(namespace,payload.subject.kind==='cloud'?payload.subject.namespace:null))||!cloud||!registration||request.expiresAt>registration.expiresAt||registration.registrationId!==request.signer.registrationId||registration.revision!==request.signer.registrationRevision||registration.serviceInstanceId!==payload.subject.serviceInstanceId||registration.orgId!==payload.subject.orgId||!registration.receiverIds.includes(receiver.registeredRecipientId)||!registration.purposes.includes(payload.purpose)||!registration.uses.includes(payload.use))reject();
    key=signingKey(registration.keys,request.signer.kid,cloud.keys,now);
  }
  if(payload.kind==='use'){
    assertIntegrationMemorySourceLineage(payload);
    if(!equal(payload.subject,receiver.subject)||!receiver.uses.includes(payload.use)||receiver.processingLocation!==payload.processingLocation||new Set(payload.dependencies.map(d=>canonicalHost(d.nativeSource))).size!==payload.dependencies.length)reject();
    for(const dependency of payload.dependencies)if(dependency.originalSource.ownerSystem!=='anyvia'||dependency.originalSource.namespace.ownerSystem!=='anyvia')reject();
  }else if(!equal(payload.subject,payload.compilationAttestation.compilation.subject)||payload.purpose!==payload.compilationAttestation.compilation.purpose)reject();
  if(!verify(null,Buffer.from(canonicalHost(unsigned(request))),key,Buffer.from(request.signature,'base64url')))reject();
  return structuredClone(request);
}
export function signIntegrationMemorySourceResponse(input:Omit<IntegrationMemorySourceResponse,'signature'>,key:KeyObject):IntegrationMemorySourceResponse {
  const snapshot=structuredClone(input);return decodeIntegrationMemorySourceResponse({...snapshot,signature:sign(null,Buffer.from(canonicalHost(snapshot)),key).toString('base64url')});
}
export function verifyIntegrationMemorySourceResponse(input:unknown,requestInput:IntegrationMemorySourceRequest,trust:IntegrationMemoryAuthorityTrust,receiverInput:IntegrationMemoryReceiverRegistration,now:number,compilerTrust?:IntegrationMemoryCompilerTrust):IntegrationMemorySourceResponse {
  const request=decodeIntegrationMemorySourceRequest(requestInput),receiver=assertIntegrationMemoryReceiver(receiverInput,now);
  const response=decodeIntegrationMemorySourceResponse(input),registration=assertIntegrationMemoryAuthorityRegistration(trust.registration);
  currentPin(request.schemaDigest);currentPin(response.schemaDigest);
  if(request.payload.kind==='use')assertIntegrationMemorySourceLineage(request.payload);
  lifetime(response,now,registration.maximumProofLifetimeMs);
  for(const field of ['sourceRequestId','sourceAuthorityId','challenge','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId'] as const)if(response[field]!==request[field])reject();
  if(request.payloadDigest!==integrationMemorySourceRequestDigest(request)||response.schemaDigest!==request.schemaDigest||response.schemaDigest!==registration.schemaDigest||response.requestDigest!==request.payloadDigest||response.sourceAuthorityId!==registration.issuerAuthorityId||response.sourceRegistrationId!==registration.registrationId||response.sourceRegistrationRevision!==registration.revision||response.issuedAt<request.issuedAt||response.expiresAt>request.expiresAt)reject();
  const ref=request.payload.receiver;
  if(ref.registeredRecipientId!==receiver.registeredRecipientId||ref.revision!==receiver.revision||ref.configurationEpoch!==receiver.configurationEpoch||ref.bindingDigest!==integrationMemoryReceiverBindingDigest(receiver))reject();
  const key=signingKey(registration.keys,response.kid,trust.keys,now);
  if(!verify(null,Buffer.from(canonicalHost(unsigned(response))),key,Buffer.from(response.signature,'base64url')))reject();
  if(response.decision.kind==='preflight'&&request.payload.kind!=='preflight'||response.decision.kind==='use'&&request.payload.kind!=='use')reject();
  if(response.decision.kind==='preflight'&&request.payload.kind==='preflight'){
    if(!compilerTrust)reject();
    const proof=verifyIntegrationMemorySourcePreflight(response.decision.proof,trust,request.payload.compilationAttestation,compilerTrust,receiver,now);
    if(proof.requestId!==request.sourceRequestId||proof.nonce!==request.challenge||proof.issuedAt<request.issuedAt||proof.expiresAt>response.expiresAt)reject();
  }
  if(response.decision.kind==='use'&&request.payload.kind==='use'){
    const payload=request.payload,proofs=response.decision.proofs;
    if(proofs.length!==payload.dependencies.length||new Set(proofs.map(p=>canonicalHost(p.nativeSource))).size!==proofs.length)reject();
    for(const dependency of payload.dependencies){
      const proof=proofs.find(p=>equal(p.nativeSource,dependency.nativeSource));if(!proof)reject();
      verifyIntegrationMemorySourceUseProof(proof,trust,{...payload,receiver,nativeSource:dependency.nativeSource,originalSource:dependency.originalSource},now);
      if(proof.issuedAt<request.issuedAt||proof.expiresAt>response.expiresAt)reject();
    }
  }
  return structuredClone(response);
}
export function signIntegrationMemorySourceAck(input:Omit<IntegrationMemorySourceAck,'signature'>,key:KeyObject):IntegrationMemorySourceAck {
  const snapshot=structuredClone(input);return decodeIntegrationMemorySourceAck({...snapshot,signature:sign(null,Buffer.from(canonicalHost(snapshot)),key).toString('base64url')});
}
export function verifyIntegrationMemorySourceAck(input:unknown,request:IntegrationMemorySourceRequest,response:IntegrationMemorySourceResponse,approval:IntegrationPairingApproval,key:KeyObject):IntegrationMemorySourceAck {
  const ack=decodeIntegrationMemorySourceAck(input);
  currentApproval(approval);currentPin(request.schemaDigest);currentPin(response.schemaDigest);currentPin(ack.schemaDigest);
  if(response.sourceRequestId!==request.sourceRequestId||response.requestDigest!==request.payloadDigest||response.connectionId!==request.connectionId||response.connectionEpoch!==request.connectionEpoch||request.payloadDigest!==integrationMemorySourceRequestDigest(request))reject();
  if(ack.schemaDigest!==request.schemaDigest||ack.connectionId!==approval.connectionId||ack.connectionEpoch!==approval.connectionEpoch||ack.connectionId!==request.connectionId||ack.connectionEpoch!==request.connectionEpoch||ack.sourceRequestId!==request.sourceRequestId||ack.requestDigest!==request.payloadDigest||ack.responseDigest!==integrationDigest(response)||ack.instanceFingerprint!==approval.instanceFingerprint||integrationKeyFingerprint(key)!==approval.instanceFingerprint||ack.persistedAt<response.issuedAt||!verify(null,Buffer.from(canonicalHost(unsigned(ack))),key,Buffer.from(ack.signature,'base64url')))reject();
  return structuredClone(ack);
}
export function signIntegrationMemorySourcePage(input:Omit<IntegrationMemorySourcePage,'signature'>,key:KeyObject):IntegrationMemorySourcePage {
  const snapshot=structuredClone(input);return decodeIntegrationMemorySourcePage({...snapshot,signature:sign(null,Buffer.from(canonicalHost(snapshot)),key).toString('base64url')});
}
/** The page signature prevents the Host from silently dropping entries while
 * advancing the original Native cursor. A stream reset needs a separate full
 * reconciliation; it is never accepted by relabeling the old cursor. */
export function verifyIntegrationMemorySourcePage(input:unknown,pollInput:IntegrationMemorySourcePoll,approval:IntegrationPairingApproval,key:KeyObject,now:number):IntegrationMemorySourcePage {
  const page=decodeIntegrationMemorySourcePage(input),poll=decodeIntegrationMemorySourcePoll(pollInput);
  currentApproval(approval);currentPin(page.schemaDigest);currentPin(poll.schemaDigest);
  lifetime(page,now,30000);
  if(page.schemaDigest!==approval.schemaDigest||page.schemaDigest!==poll.schemaDigest||page.connectionId!==approval.connectionId||page.connectionEpoch!==approval.connectionEpoch||page.connectionId!==poll.connectionId||page.connectionEpoch!==poll.connectionEpoch||page.pollId!==poll.pollId||page.nonce!==poll.nonce||page.instanceFingerprint!==approval.instanceFingerprint||integrationKeyFingerprint(key)!==approval.instanceFingerprint||page.entries.length>poll.limit||page.expiresAt>approval.grantExpiresAt)reject();
  if(poll.cursor&&(page.streamId!==poll.cursor.streamId||page.streamEpoch!==poll.cursor.streamEpoch||page.from!==poll.cursor.sequence)||!poll.cursor&&page.from!=='0')reject();
  let sequence=BigInt(page.from);
  for(const entry of page.entries){
    if(BigInt(entry.sequence)!==++sequence)reject();
    if(entry.kind==='request'&&(entry.request.connectionId!==page.connectionId||entry.request.connectionEpoch!==page.connectionEpoch||entry.request.schemaDigest!==page.schemaDigest||entry.request.payloadDigest!==integrationMemorySourceRequestDigest(entry.request)))reject();
  }
  if(sequence!==BigInt(page.through)||page.more&&page.entries.length===0||!verify(null,Buffer.from(canonicalHost(unsigned(page))),key,Buffer.from(page.signature,'base64url')))reject();
  return structuredClone(page);
}
