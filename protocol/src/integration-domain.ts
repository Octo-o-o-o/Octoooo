/** Shared integration values and data types. Keep this module independent of wire decoders. */
export const INTEGRATION_PROTOCOL = 'anyvia.integration/1' as const;
export const INTEGRATION_CONTRACT_VERSION = '1.24.0' as const;
export const HOST2_PROTOCOL = 'anyvia.host/2' as const;
export const INTEGRATION_SCHEMA_BASE = 'https://anyvia.octoooo.com/spec/integration/1.1';
export const INTEGRATION_EXTENSIONS = Object.freeze(Object.fromEntries(
  ['durable-control', 'execution-control', 'schedules', 'memory-provenance', 'event-recovery'].map(name => [name, `https://anyvia.octoooo.com/spec/integration/1/extensions/${name}/v1`]),
) as Record<'durable-control' | 'execution-control' | 'schedules' | 'memory-provenance' | 'event-recovery', string>);
export type IntegrationJson = null | string | number | boolean | IntegrationJson[] | { [key: string]: IntegrationJson };
export type Revision = string;
export interface MemoryNamespace { ownerSystem: 'anyvia' | 'octodesk'; namespaceId: string; ownerKind: 'local_user' | 'account_user' | 'department' | 'organization'; scopeLabel: 'local' | 'account' | 'department' | 'org' }
/** Actual Original Execution resource; never a Native workspace/Task/Agent.
 * Its ID and full canonical set are fixed by the signed pairing invitation. */
export interface IntegrationNamespaceTarget {kind:'native_memory_namespace_set';targetId:string;namespaceSetDigest:string}
/** Wire eligibility only. Native must still check actual original principal,
 * Namespace ACL/consent and capability for every operation and returned byte. */
export const INTEGRATION_NAMESPACE_OPERATIONS=Object.freeze([
  'connection.probe','connection.health','connection.discovery','connection.pair','connection.approve','connection.rotate','connection.revoke','connection.drain',
  'memory.list','memory.query','memory.get','memory.sourceAuthorityGet','memory.compilerGet','memory.resolveRecipients','memory.revocations','memory.syncStatus',
  'memory.review','memory.apply','memory.correct','memory.forget','memory.resolveProposalTarget','memory.compileProposal','memory.prepareProposal','memory.submitPreparedProposal','memory.getPreparedProposal',
  'operation.get','replication.getOperation','replication.recoveryStatus','replication.subscribe','replication.resumeCursor','replication.snapshot','replication.tombstone','replication.permissionInvalidation',
] as const);
export function integrationAllowsNamespaceTarget(operation:string):boolean{return (INTEGRATION_NAMESPACE_OPERATIONS as readonly string[]).includes(operation);}
export interface IntegrationWorkspace { id: string; canonicalIdentity: string; agentId: string; accountId: string; modelId: string }
export interface IntegrationBudget { maxIterations: number; maxIdleIterations: number; maxDurationMs: number; maxTokens: string; maxCostMicros: string; maxToolCalls: number; maxParallel: number; hardCostCap: boolean }
export interface MemoryPolicy { namespaces: MemoryNamespace[]; purposes: string[]; recipients: string[]; processingLocations: string[]; allowCapture: boolean; deletionEpoch: Revision }
export interface MemoryRecordRef { ownerSystem: 'anyvia' | 'octodesk'; namespace: MemoryNamespace; recordId: string; revision: Revision; contentDigest: string; sourceRefs: string[]; classification: string; purpose: string; recipient: string; processingLocation: string; expiresAt: number; deletionEpoch: Revision }
export interface MemoryPacketEntry { ownerSystem: 'anyvia' | 'octodesk'; namespaceId: string; recordId: string; revision: Revision; contentDigest: string; content: string; deliveryId: string; authorizationRef: string; sourceAccessRef:string|null; allowHostTransfer: boolean; allowModelSend: boolean }
export interface MemoryPacket { packetId: string; records: MemoryRecordRef[]; entries: MemoryPacketEntry[]; recipient: string; purpose: string; processingLocation: string; expiresAt: number; deletionEpoch: Revision; contentDigest: string }
/** Source namespace heads are distinct from the connection recovery floor. */
export interface IntegrationNamespaceWatermark { namespace:MemoryNamespace; deletionEpoch:Revision; permissionEpoch:Revision; authorityId:string; authorityEpoch:Revision; observedAt:number; evidenceDigest:string }
export interface IntegrationRecoveryStatus { minimumDeletionEpoch:Revision; minimumRevocationEpoch:Revision; recovery:{authorityFingerprint:string;sequence:Revision;recordsDigest:string;observedAt:number;complete:true}; namespaceWatermarks:IntegrationNamespaceWatermark[] }
export interface IntegrationInput { text: string; memoryPackets: MemoryPacket[]; artifactRefs: string[] }
export interface GoalCondition { kind: 'artifact_hash' | 'test_exit' | 'human_confirmation'; target: string; expected: string }
export interface LoopLease { leaseId: string; rootId: string; revision: Revision; issuedAt: number; expiresAt: number; grantRef: string; authorityEpoch: Revision; workspace: IntegrationWorkspace; operations: string[]; allowedTools: string[]; recipients: string[]; budget: IntegrationBudget; memory: MemoryPolicy; offlinePolicy: 'finish_current_iteration' | 'stop_at_safe_point'; startNewIterationsWhileDisconnected: false }
export interface SafeCheckpoint { checkpointId: string; revision: Revision; nativeRunId: string; environmentDigest: string; memoryLineageDigest: string; deletionEpoch: Revision; approvalRevision: Revision; safePointEvidenceDigest: string }
export interface IntegrationSchedule { scheduleId: string; authority: 'anyvia' | 'octodesk'; authorityEpoch: Revision; revision: Revision; enabled: boolean; timezone: string; trigger: { kind: 'once'; at: number } | { kind: 'cron5'; expression: string } | { kind: 'event'; source: string; ruleId: string; ruleRevision: Revision; effectiveWatermark: Revision; debounceMs: number; maxPerMinute: number; maxCausalDepth: number }; startsAt: number; endsAt: number; ttlMs: number; dstRepeat: 'once'; misfire: 'skip' | 'latest' | 'bounded_all'; catchUpLimit: number; overlap: 'forbid' | 'queue'; queueLimit: number; maxConcurrent: number; target: IntegrationWorkspace; template: { kind: 'task' | 'loop'; trustedTemplateId:string|null; input: IntegrationInput; goalConditions: GoalCondition[] }; memory: MemoryPolicy; budget: IntegrationBudget; approvalPolicy: 'ask' | 'existing_mandate'; notificationPolicy: 'changes' | 'none'; scopeGrantRef: string }
export interface IntegrationApprovalDecision { nativeRequestId: string; payloadDigest: string; revision: Revision; expiresAt: number; handler: string; handlerCapability: 'remote_strong' | 'local_only'; decision: 'approve_once' | 'reject' | 'answer'; answer: string }
export interface IntegrationArtifact { artifactId: string; revision: Revision; digest: string; bytes: string; mime: string; producerRunId: string; scope: MemoryNamespace; chunkBytes: number; chunkDigests: string[]; derivedFromMemory: MemoryRecordRef[]; expiresAt: number }
