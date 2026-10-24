import type { IntegrationCapabilityManifest, IntegrationWorkspace } from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt as IntegrationReceipt} from '@anyvia/contracts/integration-history';
import type { IntegrationActor, IntegrationDraft } from './integration.js';

export type A2AState = 'TASK_STATE_SUBMITTED' | 'TASK_STATE_WORKING' | 'TASK_STATE_COMPLETED' | 'TASK_STATE_FAILED' | 'TASK_STATE_CANCELED' | 'TASK_STATE_INPUT_REQUIRED' | 'TASK_STATE_REJECTED' | 'TASK_STATE_AUTH_REQUIRED';
export interface A2AMessage { messageId: string; contextId?: string; taskId?: string; role: 'ROLE_USER' | 'ROLE_AGENT'; parts: Array<{ text?: string; data?: unknown; raw?: string; url?: string; mediaType?: string; filename?: string; metadata?: Record<string, unknown> }>; metadata?: Record<string, unknown>; extensions?: string[]; referenceTaskIds?: string[] }
export interface A2AArtifact { artifactId: string; name: string; parts: Array<{ data: unknown; mediaType: string }>; metadata: Record<string, unknown>; extensions: string[] }
export interface A2ATask { id: string; contextId: string; status: { state: A2AState; timestamp: string; message?: A2AMessage }; history: A2AMessage[]; artifacts: A2AArtifact[]; metadata: Record<string, unknown> }
export interface A2AOperation { admission:'prepared'|'attempted'|'observed'; draft: IntegrationDraft; inputDigest: string; messageId: string; effectId: string | null; receipt: IntegrationReceipt | null }
export interface A2ATaskRecord { scopeDigest:string; task: A2ATask; operations: A2AOperation[]; revision: number; createdAt: number; continuationOf: string | null }
/** Authenticated transport identity, not a Native receiver approval. */
export interface IntegrationA2AClientScope {clientId:string;credentialId:string;credentialRevision:number;credentialEpoch:string;connectionEpoch:string;resource:string;jkt:string}
export interface IntegrationA2APrincipal { readonly client:Readonly<IntegrationA2AClientScope>; actor: IntegrationActor; connectionId: string; readonly workspace: Readonly<IntegrationWorkspace>; manifest: IntegrationCapabilityManifest; operations: string[] }
/** Projection and intent storage only. It cannot authorize or execute a command. */
export interface IntegrationA2ARepository {
  transact<T>(principal: IntegrationA2APrincipal, write: (records: Map<string, A2ATaskRecord>) => T): T;
}
export interface IntegrationA2ACompiler {
  compile(principal: IntegrationA2APrincipal, message: A2AMessage, extension: unknown): IntegrationDraft;
  cancel(principal: IntegrationA2APrincipal, record: A2ATaskRecord, operationId: string): IntegrationDraft;
}
