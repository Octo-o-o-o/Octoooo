/** Shared Memory wire data. This leaf intentionally has no Node signing or trust objects. */
import type {INTEGRATION_CONTRACT_VERSION,IntegrationWorkspace,MemoryNamespace,MemoryRecordRef,IntegrationNamespaceWatermark} from './integration-domain.js';
import type {IntegrationMemoryCloudSubject,IntegrationMemoryNativeEntity,IntegrationMemoryStatusTransport,IntegrationMemoryNativePrincipal,IntegrationMemoryNativeNamespaceSubject} from './integration-memory-boundary-types.js';

/** These are ceilings in operator registration. Only original source grants
 * can authorize an individual use. A native namespace ACL is also required. */
export const INTEGRATION_MEMORY_USES=['query','read','host_transfer','model_send','capture','review','apply','forget','result_export','artifact_produce','message_persist'] as const;
export interface IntegrationMemoryRecipient {serviceInstanceId:string;orgId:string;userId:string;namespace:MemoryNamespace;registeredRecipientId:string}
/** Digests below are the original cloud prepare values: contentDigest covers
 * canonical diff excluding top-level sources; sourceSetDigest covers the native
 * sources array. Neither is a body-text or MemoryRecordRef-set digest. */
export interface IntegrationMemorySourceTarget extends IntegrationMemoryRecipient {proposalId:string;proposalRevision:'1';clientRequestId:string;preparedPayloadDigest:string;proposalContentDigest:string;sourceSetDigest:string}
export interface IntegrationMemoryNativeSource {sourceId:string;edgeDigest:string}
export interface IntegrationMemoryAuthorizationRef {authorityId:string;grantId:string;revision:string;expiresAt:number;evidenceDigest:string}
export interface IntegrationMemorySourceRights {processorRead:true;recipientDisclosure:true;hostTransfer:boolean;modelSend:boolean;captureProposal:true;reviewProposal:boolean;forgetPropagation:boolean}
export interface IntegrationMemoryRecoveryHead {authorityFingerprint:string;sequence:string;recordsDigest:string;observedAt:number;complete:true}
/** Native operator registration is separate from source grants. Its endpoint,
 * keys, recipients and bounds never come from a proof or submission body. */
export interface IntegrationMemorySourceRegistration {
  format:'anyvia.integration.memory-source-registration/1';registrationId:string;revision:string;issuerAuthorityId:string;contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  keys:Array<{kid:string;publicKey:string;fingerprint:string;notBefore:number;notAfter:number;revokedAt:number|null}>;
  sourceNamespaces:MemoryNamespace[];targetRecipients:IntegrationMemoryRecipient[];purposes:string[];processingLocations:string[];rights:IntegrationMemorySourceRights;requiredRights:Array<keyof IntegrationMemorySourceRights>;
  maximumProofLifetimeMs:number;maximumStatusLifetimeMs:30000;statusEndpoint:string;
}
export interface IntegrationMemorySourceProof {
  format:'anyvia.integration.memory-source-proof/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;proofId:string;revision:string;issuerAuthorityId:string;kid:string;sourceRegistrationId:string;sourceRegistrationRevision:string;
  target:IntegrationMemorySourceTarget;nativeSource:IntegrationMemoryNativeSource;source:MemoryRecordRef;sourceRefDigest:string;sourceWatermark:IntegrationNamespaceWatermark;recovery:IntegrationMemoryRecoveryHead;
  purpose:string;recipient:string;processingLocation:string;
  authorizations:{processorRead:IntegrationMemoryAuthorizationRef;recipientDisclosure:IntegrationMemoryAuthorizationRef;hostTransfer:IntegrationMemoryAuthorizationRef|null;modelSend:IntegrationMemoryAuthorizationRef|null;captureProposal:IntegrationMemoryAuthorizationRef;reviewProposal:IntegrationMemoryAuthorizationRef|null;forgetPropagation:IntegrationMemoryAuthorizationRef|null};
  issuedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationMemorySourceStatusRequest {format:'anyvia.integration.memory-source-status-request/1';requestId:string;nonce:string;proofDigest:string;proof:IntegrationMemorySourceProof}
export interface SourceStatusBase {format:'anyvia.integration.memory-source-status/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;requestId:string;nonce:string;proofDigest:string;issuerAuthorityId:string;kid:string;sourceRegistrationId:string;sourceRegistrationRevision:string;checkStartedAt:number;issuedAt:number;expiresAt:number;signature:string}
export type IntegrationMemorySourceStatus=SourceStatusBase&({authorized:false;reasonCode:'not_authorized'}|{authorized:true;sourceWatermark:IntegrationNamespaceWatermark;recovery:IntegrationMemoryRecoveryHead;rights:IntegrationMemorySourceRights});
/** All three values are observations on the requesting machine. Independent
 * clocks have an explicit finite uncertainty, never assumed exact equality.
 * Production uses the single-use exchange; vectors use this explicit form. */
export interface IntegrationMemorySourceStatusObservation {requestStartedAt:number;responseReceivedAt:number;monotonicElapsedMs:number}
export type IntegrationMemoryUse=typeof INTEGRATION_MEMORY_USES[number];
export interface IntegrationMemoryNativeSubject {
  kind:'native';instanceId:string;instanceFingerprint:string;
  principal:IntegrationMemoryNativePrincipal;
  workspace:IntegrationWorkspace;scopeAuthorizationId:string;scopeAuthorizationRevision:string;
}
export type IntegrationMemoryNativeReaderSubject=IntegrationMemoryNativeSubject|IntegrationMemoryNativeNamespaceSubject;
export type IntegrationMemorySubject=IntegrationMemoryCloudSubject|IntegrationMemoryNativeReaderSubject;
export interface IntegrationMemoryExactModel {
  engine:'direct'|'proxy';modelId:string;provider:string;model:string;revision:number;fingerprint:string;
  routingSource:string;agentId:string;endpointBinding:string;credentialRef:string;credentialRevision:number;
}
import type {IntegrationExternalA2ABinding,IntegrationNativeArtifactStoreBinding,IntegrationNativeConversationStoreBinding} from './integration-source-writers-types.js';
export type IntegrationMemoryReceiverBinding=
  IntegrationExternalA2ABinding|IntegrationNativeArtifactStoreBinding|IntegrationNativeConversationStoreBinding|
  {kind:'native_host';installationId:string;hostId:string;deviceId:string;connectionId:string;connectionEpoch:string;hostPublicKeyFingerprint:string;octodeskInstanceId:string}|
  {kind:'native_model';target:IntegrationMemoryExactModel}|
  {kind:'native_cloud_memory';serviceInstanceId:string;orgId:string;userId:string;namespace:MemoryNamespace}|
  {kind:'native_user';instanceId:string;instanceFingerprint:string};
/** This record is installed/approved through the original operator boundary.
 * A request, packet, catalogue label or proof cannot register its own receiver. */
export interface IntegrationMemoryReceiverRegistration {
  format:'anyvia.integration.memory-receiver/1';registeredRecipientId:string;revision:string;configurationEpoch:string;
  subject:IntegrationMemorySubject;binding:IntegrationMemoryReceiverBinding;processingLocation:string;locationPolicyRevision:string;
  purposes:string[];uses:IntegrationMemoryUse[];expiresAt:number;enabled:boolean;
}
export interface IntegrationMemorySigningKey {kid:string;publicKey:string;fingerprint:string;notBefore:number;notAfter:number;revokedAt:number|null}
export interface IntegrationMemoryCompilerRegistration {
  format:'anyvia.integration.memory-compiler-registration/1';registrationId:string;revision:string;
  subject:IntegrationMemoryNativeReaderSubject;keys:IntegrationMemorySigningKey[];targetRecipientIds:string[];purposes:string[];maximumCompilationLifetimeMs:number;
}
export interface IntegrationMemoryAuthorityPolicy {
  contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  registrationId:string;revision:string;issuerAuthorityId:string;keys:IntegrationMemorySigningKey[];
  sourceNamespaces:MemoryNamespace[];receiverRegistrations:IntegrationMemoryReceiverRegistration[];
  purposes:string[];uses:IntegrationMemoryUse[];maximumProofLifetimeMs:number;maximumStatusLifetimeMs:30000;
}
export type IntegrationMemoryAuthorityRegistration=IntegrationMemoryAuthorityPolicy&(
  {format:'anyvia.integration.memory-authority-registration/2';statusEndpoint:string}|
  {format:'anyvia.integration.memory-authority-registration/3';statusTransport:IntegrationMemoryStatusTransport}
);
export type IntegrationMemoryProposalAction='CREATE'|'CORROBORATE'|'REFINE'|'CORRECT'|'SUPERSEDE'|'NOOP';
/** Same scalar domains as original native proposalDigest. proposalId is not
 * part of preparedPayloadDigest; the final proof separately binds its real ID. */
export interface IntegrationMemoryPreparationClaims {
  target:IntegrationMemoryCloudSubject;registeredRecipientId:string;recipientRevision:string;configurationEpoch:string;
  clientRequestId:string;action:IntegrationMemoryProposalAction;targetRecordId:string|null;expectedRevision:number|null;
  contentDigest:string;sourceSetDigest:string;preparedPayloadDigest:string;expiresAt:number;
}
export interface IntegrationMemoryCompilationEdge extends IntegrationMemoryNativeSource {source:MemoryRecordRef|null}
export interface IntegrationMemoryCompilation {
  compilationRef:string;nativePendingProposalId:string;subject:IntegrationMemoryNativeSubject;purpose:string;preparation:IntegrationMemoryPreparationClaims;
  /** Complete, ordered native source coverage, including locally owned edges.
   * Only the original compiler may supply this set, never a caller/proof list. */
  edges:IntegrationMemoryCompilationEdge[];
}
export interface IntegrationMemoryCompilationAttestation {
  format:'anyvia.integration.memory-compilation/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  compilerRegistrationId:string;compilerRegistrationRevision:string;kid:string;compilation:IntegrationMemoryCompilation;
  compilationBindingDigest:string;issuedAt:number;expiresAt:number;signature:string;
}
export interface SourceSignature {
  contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;issuerAuthorityId:string;sourceRegistrationId:string;
  sourceRegistrationRevision:string;kid:string;issuedAt:number;expiresAt:number;signature:string;
}
/** Opaque metadata authorization: deliberately has no record ID, source count,
 * title, snippet, lineage or original grant IDs. The source authorizer first
 * checks the complete trusted native compilation and all original grants. */
export interface IntegrationMemorySourcePreflight extends SourceSignature {
  format:'anyvia.integration.memory-source-preflight/1';preflightId:string;requestId:string;nonce:string;
  compilationRef:string;compilationBindingDigest:string;compilationAttestationDigest:string;preparationClaimsDigest:string;
  receiverBindingDigest:string;purpose:string;metadataDisclosure:'digest_only';
}
/** Only this source's compiler-signed projection is disclosed. No foreign
 * graph, total count, source positions or private commitment nonce. */
export interface IntegrationMemoryPrivatePreflight extends SourceSignature {
  format:'anyvia.integration.memory-source-preflight/2';preflightId:string;requestId:string;nonce:string;
  compilationRef:string;closedSnapshotDigest:string;authorityProjectionDigest:string;compilerProjectionDigest:string;
  preparationClaimsDigest:string;receiverBindingDigest:string;purpose:string;metadataDisclosure:'digest_only';
}
export interface IntegrationMemorySourceUseProof extends SourceSignature {
  format:'anyvia.integration.memory-source-use-proof/2';proofId:string;revision:string;
  immutablePreparation:IntegrationMemorySourceTarget|null;
  useOperationId:string;nativeEntity:IntegrationMemoryNativeEntity;
  nativeSource:IntegrationMemoryNativeSource;originalSource:MemoryRecordRef;source:MemoryRecordRef;
  originalSourceRefDigest:string;sourceRefDigest:string;
  use:IntegrationMemoryUse;subject:IntegrationMemorySubject;registeredRecipientId:string;recipientRevision:string;
  configurationEpoch:string;receiverBindingDigest:string;purpose:string;processingLocation:string;
  disclosure:{mode:'metadata_only'|'whole_dependency';fields:Array<'text'|'kind'|'semanticKey'|'validUntil'>;contentDigest:string};
  authorizations:{processorRead:IntegrationMemoryAuthorizationRef&{kind:'processor_read';integrationUse:null};recipientDisclosure:IntegrationMemoryAuthorizationRef&{kind:'recipient_disclosure';integrationUse:IntegrationMemoryUse};use:IntegrationMemoryAuthorizationRef&{kind:'recipient_disclosure';integrationUse:IntegrationMemoryUse}};
  sourceWatermark:IntegrationNamespaceWatermark;recovery:IntegrationMemoryRecoveryHead;
}
export type IntegrationMemoryAuthorizationProof=IntegrationMemorySourcePreflight|IntegrationMemoryPrivatePreflight|IntegrationMemorySourceUseProof;
export interface IntegrationMemoryAuthorizationStatusRequest {
  format:'anyvia.integration.memory-authorization-status-request/2';requestId:string;nonce:string;proofDigest:string;proof:IntegrationMemoryAuthorizationProof;
}
export interface AuthorizationStatusBase extends SourceSignature {
  format:'anyvia.integration.memory-authorization-status/2';requestId:string;nonce:string;proofDigest:string;checkStartedAt:number;
}
export type IntegrationMemoryAuthorizationStatus=AuthorizationStatusBase&(
  {authorized:false;reasonCode:'not_authorized'}|
  {authorized:true;authorizationBindingDigest:string;sourceWatermarks:IntegrationNamespaceWatermark[];recovery:IntegrationMemoryRecoveryHead}
);
export interface IntegrationMemoryPreparedSourceView {
  proposalId:string;revision:number;preparedRevision:1;clientRequestId:string;preparedPayloadDigest:string;contentDigest:string;sourceSetDigest:string;
  target:{serviceInstanceId:string;orgId:string;userId:string;namespaceId:string};
  status:'prepared'|'pending'|'accepted'|'applied'|'rejected'|'reverted'|'expired'|'conflict';expiresAt:number;expired:boolean;
  preparationKind:'source_digest_only_v1';bodyState:'absent'|'present'|'purged';compilationRef:string;compilationBindingDigest:string;
}
export interface IntegrationMemorySourcePreparation {
  mode:'source_digest_only_v1';clientRequestId:string;action:IntegrationMemoryProposalAction;targetRecordId:string|null;expectedRevision:number|null;
  contentDigest:string;sourceSetDigest:string;preparedPayloadDigest:string;expiresAt:number;compilationRef:string;compilationBindingDigest:string;
  sourcePreflight:IntegrationMemorySourcePreflight;
}
export interface IntegrationMemorySourceSubmissionAuthorization {
  mode:'source_body_authorization_v1';clientRequestId:string;revision:1;preparedPayloadDigest:string;compilationRef:string;compilationBindingDigest:string;
  sourceProofs:IntegrationMemorySourceUseProof[];
  /** Transport evidence only. The accepting native authority must perform its
   * OWN nonce exchange/local observation before issuing a body permit. */
  freshSourceStatuses:Array<{request:IntegrationMemoryAuthorizationStatusRequest;status:IntegrationMemoryAuthorizationStatus}>;
  nativeCompilationAttestation:IntegrationMemoryCompilationAttestation;
}
export interface IntegrationMemorySubmissionPermit {
  submissionAuthorizationId:string;submissionAuthorizationDigest:string;proposalId:string;clientRequestId:string;preparedRevision:1;
  preparedPayloadDigest:string;compilationRef:string;compilationBindingDigest:string;issuedAt:number;expiresAt:number;
}
/** Public policy only. Native assigns its real row ID/revision after original
 * operator confirmation; Anyvia never preallocates another product's IDs. */
export type IntegrationMemoryAuthorityImportPolicy=Omit<Extract<IntegrationMemoryAuthorityRegistration,{format:'anyvia.integration.memory-authority-registration/3'}>,'format'|'registrationId'|'revision'>;
export interface IntegrationMemoryAuthorityReceipt {
  format:'anyvia.integration.memory-authority-receipt/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  receiptId:string;operationId:string;payloadDigest:string;action:'import'|'rotate'|'revoke';
  instanceId:string;instanceFingerprint:string;connectionId:string;connectionEpoch:string;
  previousRevision:string|null;state:'active'|'revoked';registration:Extract<IntegrationMemoryAuthorityRegistration,{format:'anyvia.integration.memory-authority-registration/3'}>;policyDigest:string;
  /** Real consumed Native authorization row, never a supplied strongAuthRef.
   * nativeBindingDigest retains the original confirmation service's digest
   * encoding; it is not rewritten into the shared wire digest domain. */
  operatorAuthorization:{id:string;assurance:'native_confirmation';nativeBindingDigest:string};
  committedAt:number;signature:string;
}
export interface IntegrationMemoryAuthorityState {
  kind:'memory_source_authority';sourceAuthorityId:string;state:'not_registered'|'active'|'revoked';
  instanceId:string;instanceFingerprint:string;connectionId:string;connectionEpoch:string;observedAt:number;
  receipt:IntegrationMemoryAuthorityReceipt|null;
}
/** Fresh ORIGINAL Native registry observation. A paired instance signature
 * authenticates this state; it is neither a Source data grant nor operator
 * consent on the Source. The Source chooses and durably saves requestNonce
 * before its existing Personal -> Execution -> Host command is submitted. */
export interface IntegrationMemoryCompilerState {
  format:'octodesk.native.memory-compiler-state/1';contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
  state:'active'|'revoked';instanceId:string;instanceFingerprint:string;sourceAuthorityId:string;
  sourceRegistrationId:string;sourceRegistrationRevision:string;connectionId:string;connectionEpoch:string;
  compilerRegistrationId:string;compilerRegistrationRevision:string;requestNonce:string;
  registration:IntegrationMemoryCompilerRegistration|null;registeredRecipientId:string;recipientBindingDigest:string|null;
  observedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationMemoryCompilerExpected {
  instanceId:string;instanceFingerprint:string;sourceAuthorityId:string;sourceRegistrationId:string;sourceRegistrationRevision:string;
  connectionId:string;connectionEpoch:string;compilerRegistrationId:string;requestNonce:string;
  /** From the Source's ORIGINAL approved receiver/purpose, not this response. */
  receiver:IntegrationMemoryReceiverRegistration;purpose:string;
}
