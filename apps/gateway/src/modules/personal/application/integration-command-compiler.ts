import {a2aOperationId} from './integration-a2a-scope.js';
import { identifier, HostError, closedObject } from '@anyvia/contracts/host';
import { decodeIntegrationCommand, type IntegrationBudget, type IntegrationWorkspace, type MemoryPolicy } from '@anyvia/contracts/integration';
import { integrationDigest } from '@anyvia/contracts/integration-digest';
import type { IntegrationA2APrincipal, IntegrationA2ACompiler, A2AMessage, A2ATaskRecord } from '../ports/integration-a2a.js';
import type { IntegrationDraft } from '../ports/integration.js';
export interface IntegrationCommandDefaults {
  /** Reads an explicitly selected original Personal policy. Never guesses account/model. */
  selected(principal: IntegrationA2APrincipal): { target: IntegrationWorkspace; budget: IntegrationBudget; memory: MemoryPolicy; approvalPolicy: 'ask' | 'existing_mandate'; commandTtlMs: number };
  currentNativeRevision(principal: IntegrationA2APrincipal, type: 'task' | 'plan' | 'loop' | 'session', id: string): string;
}
/** Binding-specific input compilation; all permissions remain in IntegrationCommands. */
export class IntegrationCommandCompiler implements IntegrationA2ACompiler {
  constructor(private readonly defaults: IntegrationCommandDefaults, private readonly now: () => number = Date.now) {}
  compile(p: IntegrationA2APrincipal, message: A2AMessage, extension: unknown): IntegrationDraft {
    let draft: IntegrationDraft;
    if (extension !== undefined) {
      const input = extension as Record<string, unknown>;
      closedObject(extension, ['operationId','workspaceId','operation','objectId','expectedRevision','payload','deadline', ...(Object.hasOwn(input ?? {},'continuationOf') ? ['continuationOf'] : [])]);
      if (input.continuationOf !== undefined) identifier(input.continuationOf);
      const { continuationOf: _continuation, ...body } = input; void _continuation;
      draft = { ...body, operationId:a2aOperationId(p,'extension',body.operationId as string), connectionId: p.connectionId } as unknown as IntegrationDraft;
    } else {
      const policy = this.defaults.selected(p), text = message.parts.map(part => { if (typeof part.text !== 'string' || Object.hasOwn(part,'data')) throw new HostError('INVALID_REQUEST'); return part.text; }).join('\n');
      if (!text.trim() || Buffer.byteLength(text,'utf8') > 16384 || policy.commandTtlMs <= 0 || policy.commandTtlMs > 7200000) throw new HostError('INVALID_REQUEST');
      draft = { operationId: a2aOperationId(p,'message',message.messageId), connectionId: p.connectionId, workspaceId: policy.target.id, operation: 'task.create', objectId: null, expectedRevision: null, payload: { target: policy.target, input: { text, memoryPackets: [], artifactRefs: [] }, budget: policy.budget, continuationOf: null }, deadline: this.now() + policy.commandTtlMs };
    }
    // The strict shared decoder checks every operation's payload; these fixed
    // fields are validation context only. The original command service binds real identities.
    decodeIntegrationCommand({ ...draft, protocolVersion: p.manifest.protocolVersion, contractVersion: p.manifest.contractVersion, schemaDigest: p.manifest.schemaDigest, connectionEpoch:'1',tenantId:p.actor.scope.tenant,actorId:p.actor.scope.actor,deviceId:p.actor.scope.device??'missing-device',hostId:'validation-only',octodeskInstanceId:p.manifest.instanceId,authorityEpoch:'1',grantRef:'validation-only',traceId:p.actor.scope.requestId,payloadDigest:integrationDigest(null) });
    if(draft.workspaceId!==p.workspace.id||Object.hasOwn(draft.payload,'target')&&integrationDigest((draft.payload as {target:unknown}).target)!==integrationDigest(p.workspace))throw new HostError('TARGET_CHANGED');
    return draft;
  }
  cancel(p: IntegrationA2APrincipal, record: A2ATaskRecord, operationId: string): IntegrationDraft {
    identifier(operationId);
    const origin = record.operations.find(o => ['task.create','loop.start','loop.stepOnce','plan.run','session.bind'].includes(o.draft.operation)) ?? record.operations[0];
    const ids = origin?.receipt?.nativeIds;
    if (!origin || !ids) throw new HostError('DELIVERY_UNKNOWN');
    const type = origin.draft.operation.startsWith('loop.') ? 'loop' : origin.draft.operation.startsWith('plan.') ? 'plan' : origin.draft.operation.startsWith('session.') ? 'session' : 'task';
    const objectId = ids[type === 'task' ? 'taskId' : type === 'loop' ? 'loopId' : type === 'plan' ? 'planId' : 'sessionId'];
    if (!objectId) throw new HostError('DELIVERY_UNKNOWN');
    return { operationId, connectionId:p.connectionId,workspaceId:origin.draft.workspaceId,operation:`${type}.cancel`,objectId,expectedRevision:this.defaults.currentNativeRevision(p,type,objectId),payload:{reason:'A2A user cancellation'},deadline:this.now()+60000 };
  }
}
