import type { IntegrationCapabilities, IntegrationCapabilityManifest, IntegrationCommand, IntegrationEvent, IntegrationReceipt, IntegrationSnapshot,IntegrationNamespaceTarget } from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
export type IntegrationOperationHandle = Pick<IntegrationCommand, 'connectionId' | 'connectionEpoch' | 'tenantId' | 'actorId' | 'deviceId' | 'hostId' | 'octodeskInstanceId' | 'workspaceId' | 'operationId' | 'operation' | 'payloadDigest' | 'authorityEpoch'> & {contractVersion?:string;schemaDigest?:string};
export interface IntegrationConnectionBinding { connectionId: string; tenantId: string; actorId: string; deviceId: string; hostId: string; instanceId: string; instanceFingerprint: string; connectionEpoch: string; authorityEpoch: string; workspaceIdentities: Readonly<Record<string, string>>;namespaceIdentities?:Readonly<Record<string,string>>;namespaceTarget?:IntegrationNamespaceTarget }
/** Observation registration never confers mutation authority. Each admission revalidates the original grant. */
export interface IntegrationConnector {
  readonly id: string;
  readonly binding: IntegrationConnectionBinding;
  probe(): Promise<IntegrationCapabilityManifest>;
  prepare(command: IntegrationCommand, signedTicket: string): Promise<{ writeNow(finalCheck: () => void): Promise<IntegrationReceipt>; discard(): void }>;
  queryOperation(command: IntegrationOperationHandle): Promise<IntegrationHistoryReceipt | null>;
  events(cursor: { streamId: string; streamEpoch: string; afterSequence: string }): Promise<IntegrationEvent[]>;
  snapshot(cursor: { snapshotId: string | null; page: number; cursor: string | null }): Promise<IntegrationSnapshot>;
  close(): Promise<void>;
}
export interface ProviderGuarantees extends Pick<IntegrationCapabilities, 'native_resume' | 'plan_resume' | 'safe_checkpoint_continuation' | 'queued_append' | 'steer' | 'hardBudget' | 'context' | 'approvals'> {
  sourceObservation: boolean;
  execution: boolean;
  evidence: readonly string[];
}
