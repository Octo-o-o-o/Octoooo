import {a2aScopeDigest,a2aOperationId} from './integration-a2a-scope.js';
import { randomUUID } from 'node:crypto';
import { HostError, canonicalHost, identifier } from '@anyvia/contracts/host';
import { INTEGRATION_EXTENSIONS, requiredIntegrationExtensions, type IntegrationCommand } from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt as IntegrationReceipt} from '@anyvia/contracts/integration-history';
import { integrationDigest } from '@anyvia/contracts/integration-digest';
import type {IntegrationDraft} from '../ports/integration.js';
import type { IntegrationCommands, IntegrationActorAuthority } from './integration-commands.js';
import type { IntegrationA2ACompiler, IntegrationA2APrincipal, IntegrationA2ARepository, A2AMessage, A2ATask, A2ATaskRecord, A2AState } from '../ports/integration-a2a.js';
import {integrationReadOperation,integrationSettlement} from '../../shared/integration-settlement.js';

export class A2AError extends Error { constructor(readonly code: number, message: string, readonly data?: Record<string, unknown>) { super(message); } }
export const a2aTerminal = (state: A2AState) => ['TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_REJECTED'].includes(state);
const interrupted = (state: A2AState) => a2aTerminal(state) || state === 'TASK_STATE_INPUT_REQUIRED' || state === 'TASK_STATE_AUTH_REQUIRED';
const copy = <T>(value: T): T => structuredClone(value);
const identity = a2aScopeDigest;
function receiptState(r: IntegrationReceipt): A2AState {
  if (r.deliveryState === 'rejected') return 'TASK_STATE_REJECTED';
  if (r.deliveryState === 'unknown') return 'TASK_STATE_WORKING';
  switch (r.executionState) {
    case 'succeeded': return 'TASK_STATE_COMPLETED'; case 'failed': return 'TASK_STATE_FAILED'; case 'cancelled': return 'TASK_STATE_CANCELED';
    case 'waiting_input': return 'TASK_STATE_INPUT_REQUIRED'; case 'waiting_approval': return 'TASK_STATE_INPUT_REQUIRED'; case 'queued': return 'TASK_STATE_SUBMITTED';
    default: return r.executionState === null && integrationReadOperation.test(r.operation) && integrationSettlement(r)?.outcome==='completed' ? 'TASK_STATE_COMPLETED' : 'TASK_STATE_WORKING';
  }
}
/** Formal A2A is a view over the same original Personal command/saga service. */
export class IntegrationA2A {
  constructor(private readonly repository: IntegrationA2ARepository, private readonly commands: Pick<IntegrationCommands, 'submitWithOriginalCommit' | 'operation'>, private readonly authority: IntegrationActorAuthority, private readonly compiler: IntegrationA2ACompiler, private readonly now: () => number = Date.now) {}
  private async assert(p: IntegrationA2APrincipal, mutation: boolean) { await this.authority.assert(p.actor, mutation); a2aScopeDigest(p); if (p.manifest.instanceId === '' || p.connectionId === '') throw new HostError('AUTH_REVOKED'); }
  private find(p: IntegrationA2APrincipal, id: string): A2ATaskRecord { identifier(id); return this.repository.transact(p, records => { const value = records.get(id); if (!value) throw new A2AError(-32001, 'Task not found'); if(value.scopeDigest!==a2aScopeDigest(p)||!value.operations.length||value.operations.some(o=>!this.sameWorkspace(p,o.draft)))throw new HostError('AUTH_REVOKED'); return copy(value); }); }
  private negotiate(operation: string, payload: unknown, negotiated: ReadonlySet<string>, p: IntegrationA2APrincipal) {
    if (!p.operations.includes(operation) || !p.manifest.capabilities.execute.includes(operation) && !p.manifest.capabilities.observe.includes(operation)) throw new A2AError(-32004, 'Operation unavailable in current scope');
    for (const uri of requiredIntegrationExtensions({ operation, payload } as IntegrationCommand)) if (!negotiated.has(uri) || !p.manifest.extensionUris.includes(uri)) throw new A2AError(-32008, 'Required extension was not negotiated', { requiredExtension: uri });
  }
  private sameWorkspace(p:IntegrationA2APrincipal,draft:IntegrationDraft):boolean{
    const target=(draft.payload as {target?:unknown}).target;
    return draft.connectionId===p.connectionId&&draft.workspaceId===p.workspace.id&&(target===undefined||integrationDigest(target)===integrationDigest(p.workspace));
  }
  private canRead(p:IntegrationA2APrincipal,draft:IntegrationDraft):boolean{
    if(!this.sameWorkspace(p,draft))return false;const operation=draft.operation;
    const prefix=operation.split('.')[0]!,read=/^(task|session|plan|loop|schedule|approval)$/.test(prefix)?`${prefix}.get`:operation;
    return p.operations.includes(read)&&p.manifest.capabilities.observe.includes(read);
  }
  async send(p: IntegrationA2APrincipal, message: A2AMessage, extension: unknown, negotiated: ReadonlySet<string>): Promise<A2ATask> {
    await this.assert(p, true);
    if (message.role !== 'ROLE_USER' || !message.messageId || !Array.isArray(message.parts) || !message.parts.length || message.parts.length > 32) throw new A2AError(-32602, 'Invalid user message');
    identifier(message.messageId);
    for (const part of message.parts) {
      if (Object.keys(part).some(k => !['text','data','raw','url','mediaType','filename','metadata'].includes(k)) || ['text','data','raw','url'].filter(k => Object.hasOwn(part, k)).length !== 1 || part.raw !== undefined || part.url !== undefined) throw new A2AError(-32005, 'Only text and structured command parts are supported');
    }
    const draft = this.compiler.compile(p, message, extension);
    if (!this.sameWorkspace(p,draft)) throw new HostError('TARGET_CHANGED');
    this.negotiate(draft.operation, draft.payload, negotiated, p);
    if(!this.canRead(p,draft))throw new HostError('AUTH_REVOKED');
    const { deadline: _deadline, ...input } = draft; void _deadline;
    const inputDigest = integrationDigest({ input, message: { ...message, contextId: message.contextId ?? '', taskId: message.taskId ?? '' }, extension: extension ?? null });
    const continuationOf = typeof (extension as { continuationOf?: unknown } | null)?.continuationOf === 'string' ? (extension as { continuationOf: string }).continuationOf : null;
    const record = this.repository.transact(p, records => {
      for (const existing of records.values()) {
        if(existing.scopeDigest!==a2aScopeDigest(p)||existing.operations.some(o=>!this.sameWorkspace(p,o.draft)))continue;
        const old = existing.operations.find(o => o.draft.operationId === draft.operationId || o.messageId === message.messageId);
        if (old) { if (old.inputDigest !== inputDigest || old.draft.operationId !== draft.operationId) throw new HostError('IDEMPOTENCY_CONFLICT'); return copy(existing); }
      }
      let existing: A2ATaskRecord | undefined;
      if (message.taskId) {
        existing = records.get(message.taskId); if (!existing) throw new A2AError(-32001, 'Task not found');
        if(existing.scopeDigest!==a2aScopeDigest(p)||existing.operations.some(o=>!this.sameWorkspace(p,o.draft)))throw new HostError('AUTH_REVOKED');
        if (a2aTerminal(existing.task.status.state)) throw new A2AError(-32004, 'Terminal task requires a new task with continuationOf');
        if (message.contextId && message.contextId !== existing.task.contextId) throw new A2AError(-32602, 'Task/context mismatch');
        if (!['task.append','task.steer','plan.input','session.append','session.steer','approval.decision'].includes(draft.operation)) throw new A2AError(-32004, 'Operation does not update the referenced task');
        const native = existing.operations.map(o => o.receipt?.nativeIds).filter(Boolean);
        if (!native.some(ids => [ids!.taskId, ids!.sessionId, ids!.planId, ids!.approvalId].includes(draft.objectId))) throw new HostError('TARGET_CHANGED');
      }
      if (continuationOf) {
        const previous = records.get(continuationOf); if (!previous) throw new A2AError(-32001, 'Continuation task not found');
        if(previous.scopeDigest!==a2aScopeDigest(p)||previous.operations.some(o=>!this.sameWorkspace(p,o.draft)))throw new HostError('AUTH_REVOKED');
        if (!a2aTerminal(previous.task.status.state) || existing || message.contextId && message.contextId !== previous.task.contextId) throw new A2AError(-32602, 'Invalid continuation reference');
        if (draft.operation === 'task.create' && (draft.payload as { continuationOf?: string | null }).continuationOf !== previous.operations[0]?.receipt?.nativeIds.taskId) throw new HostError('TARGET_CHANGED');
      }
      const contextId = existing?.task.contextId ?? (continuationOf ? records.get(continuationOf)!.task.contextId : message.contextId || randomUUID());
      identifier(contextId);
      const created: A2ATaskRecord = existing ?? { scopeDigest:a2aScopeDigest(p), task: { id: randomUUID(), contextId, status: { state: 'TASK_STATE_SUBMITTED', timestamp: new Date(this.now()).toISOString() }, history: [], artifacts: [], metadata: { [INTEGRATION_EXTENSIONS['execution-control']]: { continuationOf, connectionId: p.connectionId } } }, operations: [], revision: 0, createdAt: this.now(), continuationOf };
      created.operations.push({ admission:'prepared', draft: copy(draft), inputDigest, messageId: message.messageId, effectId: null, receipt: null });
      created.task.history.push({ ...copy(message), taskId: created.task.id, contextId }); created.revision++;
      records.set(created.task.id, created); return copy(created);
    });
    return this.admit(p, record.task.id, draft.operationId);
  }
  private async admit(p: IntegrationA2APrincipal, id: string, operationId: string): Promise<A2ATask> {
    const record = this.find(p, id), op = record.operations.find(o => o.draft.operationId === operationId)!;
    if (op.admission==='prepared') {
      const accepted=await this.commands.submitWithOriginalCommit(p.actor,op.draft,()=>{
        this.repository.transact(p,records=>{
          const current=records.get(id),operation=current?.operations.find(o=>o.draft.operationId===operationId);
          if(!current||!operation||operation.admission!=='prepared'||operation.inputDigest!==op.inputDigest)throw new HostError('FENCE_STALE');
          operation.admission='attempted';current.revision++;
        });
      });
      this.repository.transact(p,records=>{const current=records.get(id)!,operation=current.operations.find(o=>o.draft.operationId===operationId)!;if(operation.effectId&&operation.effectId!==accepted.effectId)throw new HostError('IDEMPOTENCY_CONFLICT');if(operation.effectId!==accepted.effectId||operation.admission!=='observed'){operation.effectId=accepted.effectId;operation.admission='observed';current.revision++;}});
    }
    // Once Original staging commits, only query the same operation. A missing
    // return/effect mapping never permits a second submit or new operation ID.
    return this.get(p, id);
  }
  async get(p: IntegrationA2APrincipal, id: string, historyLength?: number): Promise<A2ATask> {
    await this.assert(p, false); let record = this.find(p, id);
    if(!this.canRead(p,record.operations[0]!.draft))throw new HostError('AUTH_REVOKED');
    if (!a2aTerminal(record.task.status.state)) {
      const updates = await Promise.all(record.operations.filter(o => o.admission!=='prepared'&&this.canRead(p,o.draft)).map(async o => {try{return{operationId:o.draft.operationId,receipt:await this.commands.operation(p.actor,p.connectionId,o.draft.operationId)};}catch(error){if(error instanceof HostError&&error.code==='DELIVERY_UNKNOWN')return{operationId:o.draft.operationId,receipt:null};throw error;}}));
      record = this.repository.transact(p, records => {
        const current = records.get(id)!;
        // The standard task cannot reverse after a racing terminal projection.
        if (a2aTerminal(current.task.status.state)) return copy(current);
        let changed = false;
        for (const update of updates) {
          const operation = current.operations.find(o => o.draft.operationId === update.operationId)!;
          if (!update.receipt || operation.receipt && BigInt(update.receipt.revision) <= BigInt(operation.receipt.revision)) continue;
          if (update.receipt.operationId !== operation.draft.operationId || update.receipt.operation !== operation.draft.operation || update.receipt.connectionId !== p.connectionId) throw new HostError('RECEIPT_CONFLICT');
          operation.receipt = copy(update.receipt);operation.admission='observed'; changed = true;
          if(update.receipt.result!==null){
            const artifactId='integration-result:'+integrationDigest(update.operationId).slice(7);
            const artifact={artifactId,name:update.receipt.result.kind,parts:[{data:copy(update.receipt.result),mediaType:'application/json'}],metadata:{operationId:update.operationId,nativeIds:copy(update.receipt.nativeIds),revision:update.receipt.revision,evidenceDigest:update.receipt.evidenceDigest},extensions:requiredIntegrationExtensions(operation.draft)};
            const index=current.task.artifacts.findIndex(a=>a.artifactId===artifactId);
            if(index<0)current.task.artifacts.push(artifact);else current.task.artifacts[index]=artifact;
          }
        }
        const execution = current.operations.find(o => ['task.create','plan.run','loop.start','loop.stepOnce','session.bind'].includes(o.draft.operation)) ?? current.operations[0]!;
        const receipt = execution.receipt;
        if (receipt && (changed || current.task.status.state!==receiptState(receipt))) {
          current.task.status = { state: receiptState(receipt), timestamp: new Date(receipt.receivedAt).toISOString() };changed=true;
          const pendingCancel = !a2aTerminal(current.task.status.state) && current.operations.some(o => o.draft.operation.endsWith('.cancel') && o.receipt?.deliveryState !== 'rejected');
          current.task.metadata[INTEGRATION_EXTENSIONS['execution-control']] = { continuationOf: current.continuationOf, connectionId: p.connectionId, operationId: receipt.operationId, nativeIds: receipt.nativeIds, executionState: receipt.executionState, deliveryState: receipt.deliveryState, controlState: pendingCancel ? 'cancelling' : receipt.executionState, stopUnconfirmed: pendingCancel || ['pausing','cancelling','reconciling'].includes(receipt.executionState ?? ''), revision: receipt.revision };
          current.task.metadata[INTEGRATION_EXTENSIONS['durable-control']] = { operations: current.operations.map(o => ({ operationId: o.draft.operationId, effectId: o.effectId, deliveryState: o.receipt?.deliveryState ?? 'pending' })) };
        }
        if (changed) current.revision++;
        return copy(current);
      });
    }
    const task = copy(record.task);
    task.metadata[INTEGRATION_EXTENSIONS['durable-control']]={operations:record.operations.map(o=>({operationId:o.draft.operationId,effectId:o.effectId,deliveryState:o.receipt?.deliveryState??'pending'}))};
    task.artifacts=task.artifacts.filter(a=>{const operation=record.operations.find(o=>o.draft.operationId===a.metadata.operationId);return operation&&this.canRead(p,operation.draft);});
    task.history=task.history.filter(message=>record.operations.some(o=>o.messageId===message.messageId&&this.canRead(p,o.draft)));
    if (historyLength !== undefined) { if (!Number.isSafeInteger(historyLength) || historyLength < 0 || historyLength > 1000) throw new A2AError(-32602, 'Invalid historyLength'); task.history = historyLength === 0 ? [] : task.history.slice(-historyLength); }
    return task;
  }
  async cancel(p: IntegrationA2APrincipal, id: string, operationId: string, negotiated: ReadonlySet<string>): Promise<A2ATask> {
    await this.assert(p, false); const current = this.find(p, id);
    operationId=a2aOperationId(p,'cancel',operationId);
    if(!this.canRead(p,current.operations[0]!.draft))throw new HostError('AUTH_REVOKED');
    const previous=current.operations.find(o=>o.draft.operationId===operationId);
    if(previous){if(!previous.draft.operation.endsWith('.cancel'))throw new HostError('IDEMPOTENCY_CONFLICT');if(previous.admission==='prepared'){await this.assert(p,true);this.negotiate(previous.draft.operation,previous.draft.payload,negotiated,p);}return this.admit(p,id,operationId);}
    await this.assert(p,true);
    if (a2aTerminal(current.task.status.state)) throw new A2AError(-32002, 'Task is already terminal');
    const draft = this.compiler.cancel(p, current, operationId); if(!this.sameWorkspace(p,draft))throw new HostError('TARGET_CHANGED'); this.negotiate(draft.operation, draft.payload, negotiated, p);
    if(!this.canRead(p,current.operations[0]!.draft))throw new HostError('AUTH_REVOKED');
    const digest = integrationDigest({ ...draft, deadline: 0 });
    this.repository.transact(p, records => {
      if([...records.values()].some(r=>r.task.id!==id&&r.operations.some(o=>o.draft.operationId===operationId)))throw new HostError('IDEMPOTENCY_CONFLICT');
      const record = records.get(id)!; const old = record.operations.find(o => o.draft.operationId === operationId);
      if (old) { if (old.inputDigest !== digest) throw new HostError('IDEMPOTENCY_CONFLICT'); return; }
      if (a2aTerminal(record.task.status.state)) throw new A2AError(-32002, 'Task is already terminal');
      record.operations.push({ admission:'prepared', draft, inputDigest: digest, messageId: 'cancel:' + operationId, effectId: null, receipt: null }); record.revision++;
    });
    // Native cancel acceptance is not evidence that work has stopped.
    return this.admit(p, id, operationId);
  }
  async list(p: IntegrationA2APrincipal, params: { contextId?: string | undefined; status?: A2AState | undefined; pageSize?: number | undefined; pageToken?: string | undefined; historyLength?: number | undefined; includeArtifacts?: boolean | undefined; statusTimestampAfter?: string | undefined }): Promise<{ tasks: A2ATask[]; nextPageToken: string; pageSize: number; totalSize: number }> {
    await this.assert(p, false);
    const size = params.pageSize ?? 50; if (!Number.isSafeInteger(size) || size < 1 || size > 100 || params.statusTimestampAfter && !Number.isFinite(Date.parse(params.statusTimestampAfter))) throw new A2AError(-32602, 'Invalid task filter');
    const filter = integrationDigest({ ...params, pageToken: '', pageSize: 0 }); let after = '';
    if (params.pageToken) { try { const token = JSON.parse(Buffer.from(params.pageToken, 'base64url').toString('utf8')); if (token.scope !== identity(p) || token.filter !== filter || typeof token.after !== 'string') throw new Error(); after = token.after; } catch { throw new A2AError(-32602, 'Invalid page token'); } }
    const all = this.repository.transact(p, records => [...records.values()].filter(r=>r.scopeDigest===a2aScopeDigest(p)&&r.operations.length>0&&r.operations.every(o=>this.sameWorkspace(p,o.draft))&&this.canRead(p,r.operations[0]!.draft)).sort((a,b) => a.task.id.localeCompare(b.task.id)).map(r => copy(r.task)));
    const filtered: A2ATask[] = [];
    for (const item of all) { const task = await this.get(p, item.id, params.historyLength); if ((!params.contextId || task.contextId === params.contextId) && (!params.status || task.status.state === params.status) && (!params.statusTimestampAfter || Date.parse(task.status.timestamp) >= Date.parse(params.statusTimestampAfter))) { if (!params.includeArtifacts) task.artifacts = []; filtered.push(task); } }
    const remaining = filtered.filter(t => t.id > after), tasks = remaining.slice(0, size);
    return { tasks, pageSize: size, totalSize: filtered.length, nextPageToken: remaining.length > size ? Buffer.from(canonicalHost({ scope: identity(p), filter, after: tasks.at(-1)!.id })).toString('base64url') : '' };
  }
  async wait(p: IntegrationA2APrincipal, id: string, signal: AbortSignal, maximumMs: number): Promise<A2ATask> {
    const until = this.now() + maximumMs;
    while (!signal.aborted) { const task = await this.get(p, id); if (interrupted(task.status.state)) return task; if (this.now() >= until) throw new A2AError(-32000, 'Task is still running; query the existing task', { taskId: id, actionRequired: 'GetTask' }); await this.delay(signal, 250); }
    throw new A2AError(-32000, 'Observation disconnected; query the existing task', { taskId: id, actionRequired: 'GetTask' });
  }
  async *subscribe(p: IntegrationA2APrincipal, id: string, signal: AbortSignal, allowTerminalInitial = false): AsyncGenerator<Record<string, unknown>> {
    let current = await this.get(p, id);
    if (a2aTerminal(current.status.state) && !allowTerminalInitial) throw new A2AError(-32004, 'Use GetTask for a terminal task');
    yield { task: current };
    let digest = integrationDigest(current);
    const artifacts=new Map(current.artifacts.map(a=>[a.artifactId,integrationDigest(a)]));
    while (!signal.aborted && !interrupted(current.status.state)) {
      await this.delay(signal, 500); if (signal.aborted) return;
      current = await this.get(p, id); const next = integrationDigest(current); if (next === digest) continue; digest = next;
      for(const artifact of current.artifacts){const hash=integrationDigest(artifact);if(artifacts.get(artifact.artifactId)!==hash){artifacts.set(artifact.artifactId,hash);yield{artifactUpdate:{taskId:current.id,contextId:current.contextId,artifact,append:false,lastChunk:true}};}}
      yield { statusUpdate: { taskId: current.id, contextId: current.contextId, status: current.status, metadata: current.metadata } };
    }
  }
  private delay(signal: AbortSignal, ms: number): Promise<void> { return new Promise(resolve => { if (signal.aborted) { resolve(); return; } const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }; const timer = setTimeout(done, ms); signal.addEventListener('abort', done, { once: true }); }); }
}
