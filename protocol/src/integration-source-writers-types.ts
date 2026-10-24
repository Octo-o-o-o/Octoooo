import type {INTEGRATION_CONTRACT_VERSION,IntegrationWorkspace} from './integration-domain.js';
import type {IntegrationMemoryOriginalCommandParent} from './integration-memory-boundary-types.js';
/** Shared writer wire data. Shapes and signatures never replace the Original
 * complete reader, Source grants or the final live writer boundary. */
export interface IntegrationExternalA2ABinding {
 kind:'external_a2a_client';issuer:string;installationId:string;
 connectionId:string;connectionEpoch:string;clientId:string;
 credentialId:string;credentialPolicyRevision:string;credentialEpoch:string;
 resource:string;dpopJkt:string;
}
export interface IntegrationA2ARequestCommitment {
 method:'POST';resource:string;dpopJkt:string;credentialEpoch:string;
 proofDigest:string;nonceDigest:string;jtiDigest:string;rpcRequestDigest:string;
}
/** Values must be read from original Native records. No Date.now, fallback 1,
 * task row presented as a conversation revision, or caller version strings. */
export interface IntegrationNativeExportObservedVersion {
 kind:'task_binding'|'task_context_body'|'message_context_body'|'conversation'|'conversation_body'|'integration_operation'|'plan_row'|'loop_goal'|'schedule_row'|'human_request'|'native_approval'|'artifact'|'paged_snapshot'|'immutable_export_snapshot';
 id:string;revision:string;revisionBasis:'original_row_revision'|'original_row_version'|'context_body_version'|'immutable_snapshot';
 parentId:string|null;deleted:boolean;
 metadataDigest:string;
}
export interface IntegrationNativeExportIntent {
 exportOperationId:string;writerId:string;
 writer:{kind:'json';eventCursor:null}|{kind:'sse';eventCursor:string};
 originalBusinessOperationId:string;
 a2aTaskId:string;a2aTaskRevision:string;
 receiver:{id:string;revision:string;configurationEpoch:string;bindingDigest:string};
 request:IntegrationA2ARequestCommitment;expiresAt:number;
}
export interface IntegrationNativeExportPrepared extends IntegrationWriterSignature {
 format:'anyvia.integration.result-export-prepared/1';
 intent:IntegrationNativeExportIntent;exportRevision:string;
 // Derived AFTER staging the actual prepare command; never input to itself.
 originalPrepareParentDigest:string;
 preparedBoundaryDigest:string;versionVector:IntegrationNativeExportObservedVersion[];
 versionVectorDigest:string;closedSnapshotDigest:string;
 // Commits selected message IDs/order, pagination/truncation and metadata.
 selectionDigest:string;preparedAt:number;
 // No content, source count, snippets or foreign Source graph on this surface.
}
export interface IntegrationNativeExportBodyReceipt extends IntegrationWriterSignature {
 format:'anyvia.integration.result-export-body-receipt/1';
 exportOperationId:string;exportRevision:string;preparedBoundaryDigest:string;
 writerId:string;receiverBindingDigest:string;requestCommitmentDigest:string;
 resultDigest:string;bytes:string;versionVectorDigest:string;
 acceptedSourceUsesDigest:string;committedAt:number;signature:string;
}
export interface IntegrationNativeExportFinalObservation extends IntegrationWriterSignature {
 format:'anyvia.integration.result-export-final-observation/1';
 exportOperationId:string;exportRevision:string;receiptDigest:string;resultDigest:string;
 writerId:string;requestCommitmentDigest:string;receiverBindingDigest:string;
 currentVersionVectorDigest:string;currentClosedSnapshotDigest:string;
 permissionEpoch:string;deletionEpoch:string;challenge:string;
 observedAt:number;expiresAt:number;signature:string;
}
export interface IntegrationNativeArtifactStoreBinding {
 kind:'native_artifact_store';instanceId:string;instanceFingerprint:string;
 storeId:string;configurationRevision:string;workspaceIdentityDigest:string;
 retentionPolicyRevision:string;
}
export interface IntegrationNativeArtifactProductionIntent {
 productionOperationId:string;producerTaskId:string;producerTaskRevision:string;
 producerExecutionId:string;producerRunId:string;producerOperationId:string;
 producerWorkspaceId:string;producerAgentId:string;producerModelId:string;
 producerConversationId:string;producerState:string;
 originalDispatchDigest:string;producerVersionVectorDigest:string;
 artifactId:string;artifactReservationId:string;artifactReservationRevision:string;receiverBindingDigest:string;
 maximumBytes:string;expiresAt:number;
}
export interface IntegrationNativeArtifactProductionCommitment extends IntegrationWriterSignature {
 format:'anyvia.integration.artifact-production-commitment/1';
 closedSnapshotDigest:string;
 productionOperationId:string;intentDigest:string;artifactId:string;
 artifactRevision:string;artifactReservationId:string;artifactReservationRevision:string;
 producerRunId:string;bytes:string;digest:string;
 immutableManifestDigest:string;acceptedSourceUsesDigest:string;
 currentVersionVectorDigest:string;committedAt:number;
}

/** Each phase is a distinct Original command. Root is the actual prepare ID. */
export interface IntegrationNativeExportPhase {
 exportOperationId:string;commandOperationId:string;
 phase:'prepare'|'read'|'validate'|'get';
 originalPrepareParentDigest:string|null;
 // A validate nonce is unique to this durable phase command, never a cache hit.
 writerChallenge:string|null;
}
/** Native M168 original Session authority; never a Drafts identity/path hash. */
export interface IntegrationNativeConversationStoreBinding {
 kind:'native_conversation_store';instanceId:string;instanceFingerprint:string;
 storeId:string;configurationRevision:string;workspaceIdentityDigest:string;
 retentionPolicyRevision:string;accessPolicyRevision:string;
}
export type IntegrationNativeMessagePersistenceIntent = {
 persistenceOperationId:string;messageReservationId:string;messageReservationRevision:string;
 messageId:string;producerTaskId:string;producerTaskRevision:string;
 producerExecutionId:string;producerOperationId:string;
 conversationId:string;conversationRevision:string;conversationBodyRevision:string;
 originalDispatchDigest:string;producerVersionVectorDigest:string;
 receiverBindingDigest:string;maximumBytes:string;expiresAt:number;
} & (
 // Null is an observed original lifecycle state, never an unknown/missing run.
 {role:'user';producerRunState:'not_created';producerRunId:null} |
 {role:'user'|'assistant';producerRunState:'existing';producerRunId:string}
);
export interface IntegrationNativeMessagePersistenceCommitment extends IntegrationWriterSignature {
 format:'anyvia.integration.message-persistence-commitment/1';
 closedSnapshotDigest:string;
 persistenceOperationId:string;intentDigest:string;messageId:string;
 messageBodyRevision:string;conversationRevision:string;conversationBodyRevision:string;
 bytes:string;digest:string;acceptedSourceUsesDigest:string;
 currentVersionVectorDigest:string;committedAt:number;
}

export interface IntegrationWriterSignature {
 contractVersion:typeof INTEGRATION_CONTRACT_VERSION;schemaDigest:string;
 instanceId:string;instanceFingerprint:string;connectionId:string;connectionEpoch:string;
 signature:string;
}
/** Persisted before first generation/body write. This attests an admission
 * observation; only original accepted Source uses authorize it. */
export interface IntegrationNativeWriterAdmission extends IntegrationWriterSignature {
 format:'anyvia.integration.source-writer-admission/1';
 kind:'artifact_production'|'message_persistence';operationId:string;intentDigest:string;
 closedSnapshotDigest:string;useBoundaryDigest:string;acceptedSourceUsesDigest:string;
 admittedAt:number;expiresAt:number;
}
interface WriterControllerBase {
 lease:null;workspace:IntegrationWorkspace;parent:IntegrationMemoryOriginalCommandParent;
 nativeAuthorizationDigest:string;nativeEnvironmentDigest:string;budgetSnapshotDigest:string;approvalSnapshotDigest:string;
}
/** The complete graph is derived AFTER this fixed controller. Never place
 * its own closedSnapshotDigest inside the controller/intent it commits. */
export type IntegrationSourceWriterController=WriterControllerBase&(
 {kind:'anyvia_result_export';root:{kind:'result_export';id:string;revision:string;fence:string;method:'results.readExport'};
  intent:IntegrationNativeExportIntent;exportRevision:string;originalPrepareParentDigest:string;versionVectorDigest:string;selectionDigest:string}|
 {kind:'native_artifact_production';root:{kind:'artifact_production';id:string;revision:string;fence:string};intent:IntegrationNativeArtifactProductionIntent}|
 {kind:'native_message_persistence';root:{kind:'message_persistence';id:string;revision:string;fence:string};intent:IntegrationNativeMessagePersistenceIntent}
);
export type IntegrationResultExportState={
 kind:'result_export_state';exportOperationId:string;state:'prepared'|'read_started'|'body_committed'|'failed'|'unknown';
 exportRevision:string;prepared:IntegrationNativeExportPrepared;receipt:IntegrationNativeExportBodyReceipt|null;
};
export type IntegrationResultExportResult=
 {kind:'result_export_prepared';prepared:IntegrationNativeExportPrepared}|
 {kind:'result_export_body';receipt:IntegrationNativeExportBodyReceipt;dataBase64:string}|
 {kind:'result_export_final';observation:IntegrationNativeExportFinalObservation}|
 IntegrationResultExportState;
