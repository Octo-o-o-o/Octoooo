import type { PersonalDispatchBinding, PersonalWriteBoundary } from '@anyvia/contracts/types';
import type { IntegrationOperation, IntegrationPayloads, IntegrationCapabilityManifest, IntegrationPairingApproval,IntegrationReceipt,IntegrationNamespaceTarget } from '@anyvia/contracts/integration';
import type {IntegrationHistoryCommand,IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type { IntegrationExecutionRefs, IntegrationOffer } from '../../execution/ports/integration.js';
import type { TxScope } from '../../execution/ports/database.js';
import type {BoundedOwnerTestReference} from '../../shared/bounded-owner-test.js';
export interface IntegrationDraft { operationId: string; connectionId: string; workspaceId: string|null; operation: IntegrationOperation; objectId: string | null; expectedRevision: string | null; payload: IntegrationPayloads[IntegrationOperation]; deadline: number }
export interface IntegrationActor { scope: TxScope; strongAuthAt: number; ownerBoundary: PersonalWriteBoundary; originalScopeGrantId?:string;boundedTestAuthorization?:BoundedOwnerTestReference }
export interface IntegrationConnectionReference { connectionId: string; connectionEpoch: string; tenantId: string; actorId: string; deviceId: string; hostId: string; instanceId: string; authorityEpoch: string; personalSpaceId:string;namespaceTarget?:IntegrationNamespaceTarget;approval:IntegrationPairingApproval;manifest: IntegrationCapabilityManifest; execution: Omit<IntegrationExecutionRefs, 'personalDispatchId'>; state: 'active' | 'draining' | 'revoked'; originalScopeRef: string }
export interface IntegrationIntentRecord { key: string; command: IntegrationHistoryCommand; refs: IntegrationExecutionRefs; binding: PersonalDispatchBinding | null; state: 'staged' | 'execution_attempted' | 'execution_recorded' | 'offered' | 'unknown'|'settled'; effectId: string | null; preExecutionEnd?:{reason:'deadline_expired';observedAt:number;commandDigest:string;dispatchRevision:number}; receipt?:{revision:string;digest:string;deliveryState:IntegrationReceipt['deliveryState'];executionState:IntegrationReceipt['executionState'];accounting:'pending'|'settled'} }
export interface OriginalIntegrationIntents {
  stage(actor: IntegrationActor, draft: IntegrationDraft): IntegrationIntentRecord;
  /** Synchronous local observer commits atomically with Original staging. */
  stageWithCommit?(actor:IntegrationActor,draft:IntegrationDraft,commit:()=>void):IntegrationIntentRecord;
  /** Local non-execution proof, distinct from a Native receipt or a refund
   * of admitted/unknown work. Joins the worker's Original bookkeeping. */
  expirePreparedWithCommit?(actor:IntegrationActor,connectionId:string,operationId:string,commit:()=>void):IntegrationIntentRecord;
  /** Durable one-time cross-store call boundary. False means query only. */
  beginExecution(actor:IntegrationActor,key:string):boolean;
  pending(actor:IntegrationActor,connectionId:string,limit: number): IntegrationIntentRecord[];
  recordEffect(key: string, effectId: string): void;
  recordReceipt(key:string,effectId:string,receipt:IntegrationHistoryReceipt):void;
  beforeOffer(offer: IntegrationOffer): void;
  withFinalDelivery(offer: IntegrationOffer, writer: () => void): void;
  inspect(actor: IntegrationActor, connectionId: string, operationId: string): IntegrationIntentRecord | null;
}
