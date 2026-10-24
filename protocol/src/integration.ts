import { schemaValidatorFor } from './schema-runtime.js';
import { canonicalHost, HostError } from './host.js';
import type {IntegrationMemoryPreparedSourceView,IntegrationMemoryReceiverRegistration,IntegrationMemoryUse} from './integration-memory-types.js';
import type {IntegrationModelRoute} from './integration-model-catalog.js';
import type {IntegrationMemoryAuthorityState} from './integration-memory-types.js';
import type {IntegrationMemoryCompilerState} from './integration-memory-types.js';
import type {IntegrationNamespaceTarget} from './integration-domain.js';

import {type INTEGRATION_PROTOCOL, type INTEGRATION_CONTRACT_VERSION, type HOST2_PROTOCOL, INTEGRATION_SCHEMA_BASE, INTEGRATION_EXTENSIONS, type Revision, type MemoryNamespace, type IntegrationWorkspace, type IntegrationBudget, type MemoryRecordRef, type MemoryPacket, type IntegrationRecoveryStatus, type IntegrationInput, type GoalCondition, type LoopLease, type SafeCheckpoint, type IntegrationSchedule, type IntegrationApprovalDecision, type IntegrationArtifact} from './integration-domain.js';
export * from './integration-domain.js';
type Empty = Record<string, never>;
type List = { cursor: string | null; limit: number; namespace: MemoryNamespace | null };
type Page = { cursor: string | null; limit: number };
type Reason = { reason: string };
type Plan = { title: string; input: IntegrationInput; steps: Array<{ stepId: string; input: IntegrationInput; dependsOn: string[]; requiresHumanInput: boolean; conditions: GoalCondition[] }>; budget: IntegrationBudget };
type Goal = { goal: string; conditions: GoalCondition[]; lease: LoopLease; input: IntegrationInput };
type Resume = { checkpoint: SafeCheckpoint; lease: LoopLease; strongAuthRef: string };
type Append = { input: IntegrationInput; mode: 'queued_append' | 'safe_checkpoint_continuation' | 'native_resume'; checkpoint: SafeCheckpoint | null;budget:IntegrationBudget };
type Steer = { input: IntegrationInput; nativeRunId: string };
type Revocations = { namespace: MemoryNamespace; afterEpoch: Revision };
export interface IntegrationScheduleFence { scheduleId: string; transferId: string; from: 'anyvia' | 'octodesk'; to: 'anyvia' | 'octodesk'; previousEpoch: Revision; nextEpoch: Revision; scheduledThrough: number; eventWatermark: Revision; watermark: Revision; sourceRevision: Revision; unresolvedOperationIds: string[] }
export interface IntegrationScheduleSourceBoundary {scheduledThrough:number;eventWatermark:Revision;sourceRevision:Revision}
export type IntegrationOccurrenceCause = { kind: 'time' } | { kind: 'trusted_event'; source: string; ruleId: string; eventId: string; sourceWatermark:Revision; causationId: string; causalDepth: number } | { kind: 'replay'; replayIntentId: string; originalOccurrenceId: string | null };
export type IntegrationPatchSource = { kind: 'registered_artifact'; artifactId: string; revision: Revision; digest: string; format: 'whole_file' | 'unified_diff_utf8' } | { kind: 'inline_unified_diff'; text: string };
type TransferCommit = { transferId: string; expectedEpoch: Revision; watermark: Revision; fenceReceiptDigest: string; registryReceiptDigest: string; fence: IntegrationScheduleFence };
import type {IntegrationNativeExportIntent,IntegrationResultExportResult} from './integration-source-writers-types.js';
export interface IntegrationPayloads {
  'results.prepareExport':{intent:IntegrationNativeExportIntent};
  'results.readExport':{exportOperationId:string;exportRevision:string;originalPrepareParentDigest:string;preparedBoundaryDigest:string};
  'results.validateExport':IntegrationPayloads['results.readExport']&{receiptDigest:string;writerChallenge:string};
  'results.getExport':{exportOperationId:string;originalPrepareParentDigest:string|null};
  'connection.probe': Empty; 'connection.health': Empty; 'connection.discovery': { cursor?: string | null; limit?: number };'connection.modelRoute':{target:IntegrationWorkspace};
  'memory.sourceAuthorityGet':{sourceAuthorityId:string;registrationId:string|null};
  'memory.compilerGet':{sourceAuthorityId:string;compilerRegistrationId:string;requestNonce:string};
  'connection.pair': { pairingId: string; instanceFingerprint: string; hostFingerprint: string; challenge: string; requestedOperations: string[]; namespaces: MemoryNamespace[]; workspaces: IntegrationWorkspace[]; expiresAt: number };
  'connection.approve': { pairingId: string; challenge: string; instanceFingerprint: string; hostFingerprint: string; strongAuthRef: string };
  'connection.rotate': { credentialId: string; publicKey: string; strongAuthRef: string };
  'connection.revoke': Reason & { managedPolicy: 'pause' | 'cancel' | 'finish_current'; strongAuthRef: string }; 'connection.drain': IntegrationPayloads['connection.revoke'];
  'task.create': { input: IntegrationInput; target: IntegrationWorkspace; budget: IntegrationBudget; continuationOf: string | null };
  'task.get': Empty; 'task.list': List; 'task.history': Page; 'task.append': Append; 'task.steer': Steer; 'task.cancel': Reason;
  'session.get': Empty; 'session.list': List; 'session.history': Page; 'session.bind': { nativeSessionId: string; target: IntegrationWorkspace; strongAuthRef: string }; 'session.append': Append; 'session.steer': Steer; 'session.cancel': Reason;
  'plan.create': Plan; 'plan.revise': Plan; 'plan.get': Empty; 'plan.list': List; 'plan.input': { stepId: string; input: IntegrationInput }; 'plan.run': { lease: LoopLease }; 'plan.pause': Reason; 'plan.resume': Resume; 'plan.cancel': Reason;
  'loop.create': Goal; 'loop.reviseGoal': Goal; 'loop.get': Empty; 'loop.list': List; 'loop.start': { lease: LoopLease }; 'loop.stepOnce': { lease: LoopLease }; 'loop.renewLease': { lease: LoopLease }; 'loop.pause': Reason; 'loop.resume': Resume; 'loop.cancel': Reason; 'loop.reviseBudgets': { budget: IntegrationBudget; strongAuthRef: string }; 'loop.iterations': Page; 'loop.checkpoints': Page;
  'schedule.create': { schedule: IntegrationSchedule }; 'schedule.update': IntegrationPayloads['schedule.create']; 'schedule.import': IntegrationPayloads['schedule.create']; 'schedule.get': Empty; 'schedule.list': List; 'schedule.history': Page; 'schedule.missed': Page; 'schedule.enable': Reason; 'schedule.disable': Reason; 'schedule.delete': Reason; 'schedule.runNow': { replayIntentId: string }; 'schedule.fireOccurrence': { scheduleId: string; occurrenceId: string; authority: 'anyvia'; authorityEpoch: Revision; scheduleRevision: Revision; scheduledAt: number; expiresAt: number; cause: IntegrationOccurrenceCause }; 'schedule.catchUp': { occurrenceIds: string[]; replayIntentId: string; strongAuthRef: string };
  'schedule.transferPrepare': { transferId: string; from: 'anyvia'; to: 'octodesk'; expectedEpoch: Revision;sourceBoundary:IntegrationScheduleSourceBoundary }|{transferId:string;from:'octodesk';to:'anyvia';expectedEpoch:Revision;sourceBoundary:null}; 'schedule.transferFence': { transferId: string; expectedEpoch: Revision }; 'schedule.transferCommit': TransferCommit; 'schedule.transferActivate': TransferCommit; 'schedule.transferStatus': { transferId: string };
  'approval.get': Empty; 'approval.list': List; 'approval.decisionStatus': Empty; 'approval.decision': IntegrationApprovalDecision;
  'memory.list': List; 'memory.query': { namespace: MemoryNamespace; query: string; purpose: string; limit: number; maxBytes: number }; 'memory.get': { record: MemoryRecordRef }; 'memory.prepareContext': { packet: MemoryPacket; nativeRunId: string | null }; 'memory.contextReceipt': { packetId: string; state: 'requested' | 'prepared' | 'sent' | 'used' | 'failed' | 'unknown'; nativeRunId: string | null; engineEvidenceDigest: string | null; injectedRecords: MemoryRecordRef[] };
  'memory.propose': { proposalId: string; namespace: MemoryNamespace; sourceRunId: string; content: string; contentDigest: string; sourceRecords: Array<MemoryRecordRef&{ownerSystem:'octodesk'}> }; 'memory.review': { proposalId: string; revision: Revision; decision: 'accept' | 'reject'; strongAuthRef: string }; 'memory.apply': IntegrationPayloads['memory.review']; 'memory.correct': { record: MemoryRecordRef; content: string; contentDigest: string; strongAuthRef: string }; 'memory.forget': { namespace: MemoryNamespace; recordIds: string[]; deletionEpoch: Revision; reason: string; strongAuthRef: string }; 'memory.revocations': Revocations; 'memory.syncStatus': Revocations;
  'memory.resolveRecipients':{use:IntegrationMemoryUse;cursor:string|null;limit:number};
  'memory.resolveProposalTarget':{namespace:MemoryNamespace};
  'memory.compileProposal':{resolvedTargetRef:string;clientRequestId:string;expiresAt:number;source:
    {kind:'native_pending_proposal';nativeProposalId:string;expectedNativeRevision:number;expectedDiffDigest:string}|
    {kind:'native_run_artifact';nativeRunId:string;artifact:{artifactId:string;revision:Revision;digest:string}}};
  'memory.prepareProposal':{compilationRef:string;compilationBindingDigest:string};
  'memory.submitPreparedProposal':{compilationRef:string;compilationBindingDigest:string;proposalId:string;preparedPayloadDigest:string};
  'memory.getPreparedProposal':{compilationRef:string;compilationBindingDigest:string;proposalId:string|null;clientRequestId:string};
  'artifacts.manifest': Page; 'artifacts.read': { artifactId: string; revision: Revision; digest: string; offset: number; length: number }; 'artifacts.patch': { artifact: IntegrationArtifact; baseDigest: string; targetRelativePath: string; patchDigest: string; strongAuthRef: string; source: IntegrationPatchSource }; 'artifacts.deliveryReceipt': { artifactId: string; revision: Revision; digest: string; bytes: string; receiver: string; receiptDigest: string; state: 'recipient_verified' }; 'usage.get': Empty;
  'replication.subscribe': { streamId: string; streamEpoch: Revision; afterSequence: Revision }; 'replication.resumeCursor': IntegrationPayloads['replication.subscribe']; 'replication.snapshot': { snapshotId: string | null; page: number; cursor: string | null }; 'operation.get': { operationId: string }; 'replication.getOperation': IntegrationPayloads['operation.get']; 'replication.tombstone': { entityType: string; entityId: string; revision: Revision; deletionEpoch: Revision;namespace:MemoryNamespace|null }; 'replication.permissionInvalidation': IntegrationPayloads['replication.tombstone']; 'replication.recoveryStatus': IntegrationRecoveryStatus;
}
export type IntegrationOperation = keyof IntegrationPayloads;
export interface IntegrationBinding<V extends string = typeof INTEGRATION_CONTRACT_VERSION> { protocolVersion: typeof INTEGRATION_PROTOCOL; contractVersion: V; schemaDigest: string; connectionId: string; connectionEpoch: Revision; tenantId: string; actorId: string; deviceId: string; hostId: string; octodeskInstanceId: string; workspaceId: string|null; operationId: string; payloadDigest: string; objectId: string | null; expectedRevision: Revision | null; authorityEpoch: Revision; deadline: number; grantRef: string; traceId: string }
export type IntegrationCommand<K extends IntegrationOperation = IntegrationOperation,V extends string = typeof INTEGRATION_CONTRACT_VERSION> = IntegrationBinding<V> & { operation: K; payload: IntegrationPayloads[K] };
export type NativeIds = Record<'taskId' | 'sessionId' | 'runId' | 'attemptId' | 'planId' | 'loopId' | 'iterationId' | 'approvalId' | 'scheduleId', string | null>;
export type IntegrationExecutionState = 'queued' | 'running' | 'waiting_input' | 'waiting_approval' | 'pausing' | 'paused' | 'cancelling' | 'cancelled' | 'succeeded' | 'failed' | 'reconciling';
export interface IntegrationUsage { costState: 'estimated' | 'observed' | 'pending_reconciliation'; tokens: string | null; estimatedCostMicros: string | null; observedCostMicros: string | null; billingFinal: boolean; evidenceDigest: string | null }
export interface IntegrationProgress { phase: string; completed: number | null; total: number | null; updatedAt: number; stale: boolean; summary: string }
export interface IntegrationEntityBase { id: string; revision: Revision; nativeIds: NativeIds; updatedAt: number }
export type IntegrationEntity = IntegrationEntityBase & (
  { entityType: 'task' | 'session'; state: IntegrationExecutionState; progress: IntegrationProgress; usage: IntegrationUsage; verificationState: 'not_checked' | 'supported' | 'needs_human' | 'unsupported'; continuationOf: string | null; contextId: string; operationIds: string[]; artifactRefs: string[]; approvalRefs: string[]; memoryPacketRefs: string[]; checkpoint:SafeCheckpoint|null; stopUnconfirmed: boolean } |
  { entityType: 'plan'; lease: LoopLease|null; title: string; state: IntegrationExecutionState; steps: Array<{ stepId: string; state: IntegrationExecutionState; dependsOn: string[]; requiresHumanInput: boolean; conditions: GoalCondition[]; artifactRefs: string[]; summary: string }>; budget: IntegrationBudget; progress: IntegrationProgress; checkpoint: SafeCheckpoint | null; stopUnconfirmed: boolean } |
  { entityType: 'loop'; goal: string; conditions: GoalCondition[]; state: IntegrationExecutionState; lease: LoopLease; iterationCount: number; idleIterations: number; iterationRefs: string[]; checkpoint: SafeCheckpoint | null; usage: IntegrationUsage; verificationState: 'not_checked' | 'supported' | 'needs_human' | 'unsupported'; manuallyPaused: boolean; stopUnconfirmed: boolean } |
  { entityType: 'approval'; nativeRequestId: string; payloadDigest: string; requestRevision: Revision; expiresAt: number; handler: string; handlerCapability: 'remote_strong' | 'local_only'; state: 'pending' | 'decision_recorded' | 'confirmed' | 'rejected' | 'expired' | 'replaced' | 'unknown'; preview: string; options: Array<{ id: string; label: string }>; localActionRef: string | null; confirmedDecisionDigest: string | null } |
  { entityType: 'schedule'; schedule: IntegrationSchedule; state: 'active' | 'disabled' | 'draining' | 'fenced' | 'transferring' | 'deleted' | 'unavailable'; nextRunAt: number | null; lastWatermark: Revision; missedCount: number; sourceHealthy: boolean } |
  { entityType: 'occurrence'; scheduleId: string; authority: 'anyvia' | 'octodesk'; authorityEpoch: Revision; scheduleRevision: Revision; scheduledAt: number; expiresAt: number; state: 'pending' | 'queued' | 'admitted' | 'running' | 'succeeded' | 'failed' | 'unknown' | 'missed' | 'skipped' | 'expired'; operationId: string | null; replayIntentId: string | null; cause: string | null; reason: string } |
  { entityType: 'memory'; record: MemoryRecordRef; content: string; lineageRefs: string[]; state: 'active' | 'proposal' | 'rejected' | 'suppressed' | 'forgotten' | 'revoked'; proposalRevision: Revision | null; propagation: 'pending' | 'confirmed' | 'unknown' | 'third_party_sent' } |
  { entityType: 'artifact'; manifest: IntegrationArtifact; state: 'generated' | 'verified' | 'delivered' | 'deleted' | 'unknown'; downloadRef: string | null } |
  { entityType: 'connection'; state: 'pairing' | 'active' | 'offline' | 'draining' | 'revoked' | 'stop_unconfirmed' | 'incompatible'; instanceFingerprint: string; hostId: string; capabilities: IntegrationCapabilities; lastSeenAt: number | null; reason: string } |
  { entityType: 'tombstone' | 'permission'; objectType: string; objectId: string; deletionEpoch: Revision; reason: string;namespace:MemoryNamespace|null }
);
export interface IntegrationHistoryEntry { eventId: string; occurredAt: number; entityId: string; revision: Revision; kind: string; summary: string; nativeIds: NativeIds; artifactRefs: string[]; evidenceDigest: string | null }
export interface IntegrationAvailability { supported: boolean; enabled: boolean; authorized: boolean; ready: boolean; reasonCode: string | null; reason: string }
export interface IntegrationCatalogItem { id: string; name: string; source: string; revision: Revision; availability: IntegrationAvailability }
export interface IntegrationCatalog {
  kind: 'catalog'; instanceId: string; revision: Revision; scopeFiltered: true; cursor: string | null;
  workspaces: Array<IntegrationCatalogItem & { canonicalIdentity: string; agentIds: string[]; accountId: string | null; modelId: string | null }>;
  agents: Array<IntegrationCatalogItem & { workspaceIds: string[]; accountId: string | null; modelId: string | null; providerId: string | null }>;
  skills: Array<IntegrationCatalogItem & { description: string; workspaceIds: string[]; agentIds: string[] }>;
}
export type IntegrationResult<V extends string = typeof INTEGRATION_CONTRACT_VERSION> = null | IntegrationResultExportResult |
  IntegrationCatalog | IntegrationModelRoute | IntegrationMemoryAuthorityState | {kind:'memory_compiler';compiler:IntegrationMemoryCompilerState} |
  { kind: 'entity'; entity: IntegrationEntity } | { kind: 'list'; items: IntegrationEntity[]; cursor: string | null } |
  { kind: 'history'; events: IntegrationHistoryEntry[]; cursor: string | null } | { kind: 'capabilities'; manifest: IntegrationCapabilityManifest<V> } |
  { kind: 'health'; healthy: boolean; state: 'active' | 'offline' | 'draining' | 'revoked' | 'incompatible' | 'quarantined'; lastSeenAt: number | null; reason: string; pendingReceipts: number; recoverySequence: Revision; deletionEpoch: Revision; revocationEpoch: Revision } |
  { kind: 'operation'; operationId: string; payloadDigest: string; deliveryState: 'accepted' | 'rejected' | 'unknown'; executionState: IntegrationExecutionState | null; revision: Revision; nativeIds: NativeIds; evidenceDigest: string | null } |
  (IntegrationScheduleFence & { kind: 'transfer'; transferId: string; state: 'prepared' | 'fenced' | 'reconciling' | 'committed' | 'active' | 'failed'; previousEpoch: Revision; nextEpoch: Revision; watermark: Revision; unresolvedOperationIds: string[]; fenceReceiptDigest: string | null; registryReceiptDigest: string | null }) |
  { kind: 'packet'; packet: MemoryPacket; state: 'requested' | 'prepared' | 'sent' | 'used' | 'failed' | 'unknown'; nativeRunId: string | null; engineEvidenceDigest: string | null; injectedRecords: MemoryRecordRef[] } |
  { kind: 'artifact_chunk'; artifactId: string; revision: Revision; manifestDigest: string; offset: number; bytes: number; dataBase64: string; chunkDigest: string; eof: boolean } |
  { kind: 'usage'; usage: IntegrationUsage } | { kind: 'events'; events: IntegrationEvent<V>[]; cursor: Revision } | { kind: 'snapshot'; snapshot: IntegrationSnapshot<V> } |
  { kind: 'revocations'; namespace: MemoryNamespace; deletionEpoch: Revision; revokedRecordIds: string[]; complete: boolean; propagation: 'pending' | 'confirmed' | 'unknown' | 'third_party_sent' } |
  {kind:'memory_recipients';receivers:IntegrationMemoryReceiverRegistration[];cursor:string|null}|
  {kind:'memory_proposal_target';resolvedTargetRef:string;localNamespace:MemoryNamespace;receiver:IntegrationMemoryReceiverRegistration;expiresAt:number}|
  {kind:'memory_compilation';compilationRef:string;compilationBindingDigest:string;nativePendingProposalId:string;clientRequestId:string;preparedPayloadDigest:string;expiresAt:number}|
  {kind:'memory_prepared_proposal';prepared:IntegrationMemoryPreparedSourceView}|
  { kind: 'pairing'; pairingId: string; state: 'pending' | 'approved' | 'expired' | 'revoked'; instanceFingerprint: string; hostFingerprint: string; expiresAt: number; credentialId: string | null; publicKey: string | null };
export interface IntegrationReceipt<V extends string = typeof INTEGRATION_CONTRACT_VERSION> { protocolVersion: typeof INTEGRATION_PROTOCOL; contractVersion: V; schemaDigest: string; connectionId: string; connectionEpoch: Revision; tenantId: string; actorId: string; operationId: string; operation: IntegrationOperation; payloadDigest: string; deliveryState: 'accepted' | 'rejected' | 'unknown'; executionState: IntegrationExecutionState | null; revision: Revision; nativeIds: NativeIds; evidenceDigest: string | null; reason: string; receivedAt: number; operationUsage:IntegrationUsage;resultDigest:string|null; result: IntegrationResult<V> }
export interface IntegrationEvent<V extends string = typeof INTEGRATION_CONTRACT_VERSION> { eventId: string; connectionId: string; tenantId: string; streamId: string; streamEpoch: Revision; sequence: Revision; entityType: 'connection' | 'task' | 'session' | 'plan' | 'loop' | 'approval' | 'schedule' | 'occurrence' | 'memory' | 'artifact' | 'usage' | 'tombstone' | 'permission'; entityId: string; entityRevision: Revision; operationId: string | null; nativeIds: NativeIds; occurredAt: number; receivedAt: number; visibilityScope: MemoryNamespace[]; payloadDigest: string; deletionEpoch: Revision; payload: { receipt: IntegrationReceipt<V> | null; entity: IntegrationEntity | null; summary: string; references: string[]; tombstone: boolean } }
export interface IntegrationSnapshot<V extends string = typeof INTEGRATION_CONTRACT_VERSION> { snapshotId: string; connectionId: string; tenantId: string; streamId: string; streamEpoch: Revision; watermark: Revision; deletionEpoch: Revision; permissionEpoch: Revision; page: number; pages: number; next: string | null; items: IntegrationEvent<V>[]; digest: string }
export interface IntegrationCapabilities { observe: string[]; execute: string[]; native_resume: boolean; plan_resume: boolean; safe_checkpoint_continuation: boolean; queued_append: boolean; steer: boolean; hardBudget: 'enforced' | 'estimated_only' | 'unavailable'; context: 'engine_injection_evidence' | 'recipient_report_only' | 'unavailable'; approvals: Array<{ handler: string; guarantee: 'native_unique_confirmation' | 'local_only' }> }
export interface IntegrationCapabilityManifest<V extends string = typeof INTEGRATION_CONTRACT_VERSION> { protocolVersion: typeof INTEGRATION_PROTOCOL; contractVersion: V; schemaDigest: string; fixturesDigest: string; minContractVersion: string; maxContractVersion: string; provider: 'octodesk'; providerBuild: string; instanceId: string; instanceFingerprint: string; bootId: string; revision: Revision; capabilities: IntegrationCapabilities; workspaces: IntegrationWorkspace[]; namespaces: MemoryNamespace[]; extensionUris: string[] }
/** Negotiation requirements apply before a command is written on any binding. */
export function requiredIntegrationExtensions(command: Pick<IntegrationCommand, 'operation' | 'payload'>): string[] {
  const required = new Set<string>();
  if (!['connection.probe', 'connection.health', 'connection.discovery', 'operation.get'].includes(command.operation)) required.add(INTEGRATION_EXTENSIONS['durable-control']);
  if (/^(task|session|plan|loop|approval|artifacts|usage|results)\./.test(command.operation)) required.add(INTEGRATION_EXTENSIONS['execution-control']);
  if (command.operation.startsWith('schedule.')) required.add(INTEGRATION_EXTENSIONS.schedules);
  if (command.operation.startsWith('replication.')) required.add(INTEGRATION_EXTENSIONS['event-recovery']);
  const containsPacket = (value: unknown): boolean => !!value && typeof value === 'object' && (Array.isArray(value) ? value.some(containsPacket) : Object.entries(value).some(([k, v]) => k === 'packet' || k === 'memoryPackets' && Array.isArray(v) && v.length > 0 || containsPacket(v)));
  if (command.operation.startsWith('results.') || command.operation.startsWith('memory.') || containsPacket(command.payload)) required.add(INTEGRATION_EXTENSIONS['memory-provenance']);
  return [...required];
}
export interface Host2Envelope { protocol: typeof HOST2_PROTOCOL; encoding: 'anyvia-json/1'; connectionEpoch: Revision; stream: { id: string; epoch: Revision; sequence: Revision }; effectId: string; ticket: string | null; kind: 'hello' | 'command' | 'receipt' | 'event' | 'snapshot' | 'ack'; body: unknown }
function decode<T>(name: string, value: unknown): T {
  canonicalHost(value);
  if (!schemaValidatorFor(`${INTEGRATION_SCHEMA_BASE}/${name}`)(value)) throw new HostError('INVALID_REQUEST');
  return value as T;
}
export function decodeIntegrationCommand(value: unknown): IntegrationCommand {
  const command = decode<IntegrationCommand>('command', value);
  // Labels do not create new namespace identities or ownership.
  const expected = { local: 'local_user', account: 'account_user', department: 'department', org: 'organization' };
  const walk = (v: unknown, depth = 0): void => {
    if (depth > 24) throw new HostError('INVALID_REQUEST');
    if (v && typeof v === 'object') {
      const r = v as Record<string, unknown>;
      if (typeof r.scopeLabel === 'string' && r.ownerKind !== expected[r.scopeLabel as keyof typeof expected]) throw new HostError('INVALID_REQUEST');
      for (const item of Object.values(r)) walk(item, depth + 1);
    }
  };
  walk(command.payload);
  if(command.operation==='results.prepareExport'){
    const {intent}=command.payload as IntegrationPayloads['results.prepareExport'];
    if(command.workspaceId===null||command.operationId!==intent.exportOperationId||intent.originalBusinessOperationId===intent.exportOperationId||command.objectId!==intent.originalBusinessOperationId||command.expectedRevision!==null||intent.expiresAt>command.deadline)throw new HostError('INVALID_REQUEST');
  }else if(command.operation==='results.readExport'||command.operation==='results.validateExport'){
    const p=command.payload as IntegrationPayloads['results.readExport'];
    if(command.workspaceId===null||command.operationId===p.exportOperationId||command.objectId!==p.exportOperationId||command.expectedRevision!==p.exportRevision)throw new HostError('INVALID_REQUEST');
  }else if(command.operation==='results.getExport'){
    const p=command.payload as IntegrationPayloads['results.getExport'];
    if(command.workspaceId===null||command.operationId===p.exportOperationId||command.objectId!==p.exportOperationId||command.expectedRevision!==null)throw new HostError('INVALID_REQUEST');
  }
  return command;
}
export const decodeIntegrationReceipt = (value: unknown): IntegrationReceipt => decode('receipt', value);
export const decodeIntegrationEvent = (value: unknown): IntegrationEvent => decode('event', value);
export const decodeIntegrationSnapshot = (value: unknown): IntegrationSnapshot => decode('snapshot', value);
export const decodeIntegrationCapabilities = (value: unknown): IntegrationCapabilityManifest => decode('capabilities', value);
export const decodeHost2Envelope = (value: unknown): Host2Envelope => decode('host2', value);
export interface Host2ExecutionTicket { format: 'anyvia.host.ticket/2'; effectId: string; origin: { kind: 'personal_dispatch'; id: string }; tenantId: string; actorId: string; deviceId: string; hostId: string; connectionId: string; connectionEpoch: string; octodeskInstanceId: string; workspaceId: string|null; namespaceTarget?:IntegrationNamespaceTarget; operationId: string; grantRef: string; authorityEpoch: string; commandDigest: string; bindingDigest: string; issuedAt: number; expiresAt: number }
export interface IntegrationIpcRequest { protocol: 'anyvia.integration.ipc/1'; profile: 'anyvia-integration'; requestId: string; credentialId: string; nonce: string; issuedAt: number; method: 'probe' | 'command' | 'queryOperation' | 'events' | 'snapshot' | 'ack' | 'sourceRequests' | 'sourceResponse' | 'privateSourceRequests' | 'privateSourceResponse' | 'strongRequests' | 'strongResponse'; body: unknown; proof: string }
export const decodeIntegrationIpcRequest = (value: unknown): IntegrationIpcRequest => decode('ipc', value);
export interface IntegrationIpcResponse { protocol: 'anyvia.integration.ipc/1'; requestId: string; requestNonce: string; result: unknown; error: { code: string; message: string } | null; proof: string }
export const decodeIntegrationIpcResponse = (value: unknown): IntegrationIpcResponse => decode('ipc-response', value);
export interface IntegrationPairingInvite { format: 'anyvia.integration.pairing/1'; contractVersion: typeof INTEGRATION_CONTRACT_VERSION; schemaDigest: string; fixturesDigest: string; inviteId: string; connectionId: string; connectionEpoch: Revision; tenantId: string; actorId: string; deviceId: string; hostId: string; hostPublicKey: string; hostFingerprint: string; gatewayIssuers: Array<{ kid: string; publicKey: string; fingerprint: string }>; grantRef: string; authorityEpoch: Revision; octodeskInstanceId: string; instanceFingerprint: string; workspaces: IntegrationWorkspace[]; namespaces: MemoryNamespace[];namespaceTarget?:IntegrationNamespaceTarget; operations: IntegrationOperation[]; receivers: string[]; purposes: string[]; maxGrantExpiresAt: number; expiresAt: number; nonce: string; strongAuthRef: string; gatewayProof: string; hostProof: string }
export const decodeIntegrationPairingInvite = (value: unknown): IntegrationPairingInvite => decode('pairing-invite', value);
export interface IntegrationPairingApproval {
  format: 'anyvia.integration.pairing-approval/1'; contractVersion: typeof INTEGRATION_CONTRACT_VERSION; schemaDigest: string; fixturesDigest: string;
  inviteId: string; inviteDigest: string; connectionId: string; connectionEpoch: Revision; tenantId: string; actorId: string; deviceId: string; hostId: string; octodeskInstanceId: string;
  instanceFingerprint: string; hostFingerprint: string; credentialId: string; publicKey: string; grantRef: string; grantExpiresAt: number; approvedAt: number;
  operations: IntegrationOperation[]; workspaces: IntegrationWorkspace[]; namespaces: MemoryNamespace[]; receivers: string[]; purposes: string[]; scopeDigest: string; bindingDigest: string; proof: string;
}
export const decodeIntegrationPairingApproval = (value: unknown): IntegrationPairingApproval => decode('pairing-approval', value);
export function decodeHost2Ticket(value: unknown): Host2ExecutionTicket {
  const ticket = decode<Host2ExecutionTicket>('ticket2', value);
  if (ticket.expiresAt <= ticket.issuedAt || ticket.expiresAt - ticket.issuedAt > 10000) throw new HostError('INVALID_REQUEST');
  return ticket;
}
