// Schema authoring helper. Checked-in protocol/docs/contracts/integration files are wire authority.
import { mkdirSync, writeFileSync,readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import {integrationSourceWriterSchemas} from './integration-source-writers-schema.mjs';
import {integrationPairingDispositionSchema} from './integration-pairing-disposition-schema.mjs';
import {integrationMemoryLifecycleSchemas} from './integration-memory-lifecycle-schema.mjs';
import {integrationMemorySourceTransportSchemas} from './integration-memory-source-transport-schema.mjs';
import {integrationMemoryPrivateSchemas} from './integration-memory-private-schema.mjs';
import {integrationMemoryCompilerSchemas} from './integration-memory-compiler-schema.mjs';
import {integrationStrongAuthenticationSchemas} from './integration-strong-auth-schema.mjs';
const root = resolve(import.meta.dirname, '..');
const contractVersion=/INTEGRATION_CONTRACT_VERSION = '([^']+)'/.exec(readFileSync(join(root,'protocol/src/integration-domain.ts'),'utf8'))?.[1];
if(!contractVersion)throw Error('Integration contract version authority missing');
const check=process.argv.includes('--check');
const id = { type: 'string', minLength: 1, maxLength: 256, pattern: '^[^\\s\\u0000-\\u001f]+$' };
const digest = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' };
const decimal = { type: 'string', pattern: '^(0|[1-9][0-9]{0,18})$' };
const text = { type: 'string', maxLength: 65536 };
const time = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const bool = { type: 'boolean' };
const en = (...values) => ({ enum: values });
const arr = (items, maxItems = 100) => ({ type: 'array', items, maxItems });
const nullable = value => ({ anyOf: [value, { type: 'null' }] });
const obj = (properties, optional = []) => ({ type: 'object', properties, required: Object.keys(properties).filter(k => !optional.includes(k)), additionalProperties: false });
const ref = name => ({ $ref: '#/$defs/' + name });
const base = 'https://anyvia.octoooo.com/spec/integration/1.1';
const namespaceOperationSource=/INTEGRATION_NAMESPACE_OPERATIONS=Object.freeze\(\[([\s\S]*?)\] as const\)/.exec(readFileSync(join(root,'protocol/src/integration-domain.ts'),'utf8'))?.[1];
if(!namespaceOperationSource)throw Error('Namespace operation authority missing');
const namespaceOperations=[...namespaceOperationSource.matchAll(/'([A-Za-z.]+)'/g)].map(m=>m[1]);
if(!namespaceOperations.length||new Set(namespaceOperations).size!==namespaceOperations.length)throw Error('Invalid Namespace operation authority');
const namespaceTarget=obj({kind:{const:'native_memory_namespace_set'},targetId:id,namespaceSetDigest:digest});
const packetEntry={...obj({ownerSystem:en('anyvia','octodesk'),namespaceId:id,recordId:id,revision:decimal,contentDigest:digest,content:{type:'string',maxLength:16384},deliveryId:id,authorizationRef:id,sourceAccessRef:nullable(id),allowHostTransfer:bool,allowModelSend:bool}),allOf:[
  {if:{properties:{ownerSystem:{const:'anyvia'}},required:['ownerSystem']},then:{properties:{sourceAccessRef:id}},else:{properties:{sourceAccessRef:{type:'null'}}}},
]};
const defs = {
  nativeIds: obj(Object.fromEntries(['taskId', 'sessionId', 'runId', 'attemptId', 'planId', 'loopId', 'iterationId', 'approvalId', 'scheduleId'].map(k => [k, nullable(id)]))),
  scope: obj({ ownerSystem: en('anyvia', 'octodesk'), namespaceId: id, ownerKind: en('local_user', 'account_user', 'department', 'organization'), scopeLabel: en('local', 'account', 'department', 'org') }),
  workspace: obj({ id, canonicalIdentity: digest, agentId: id, accountId: id, modelId: id }),
  budget: obj({ maxIterations: { type: 'integer', minimum: 1, maximum: 10000 }, maxIdleIterations: { type: 'integer', minimum: 0, maximum: 100 }, maxDurationMs: { type: 'integer', minimum: 1, maximum: 2678400000 }, maxTokens: decimal, maxCostMicros: decimal, maxToolCalls: { type: 'integer', minimum: 0, maximum: 100000 }, maxParallel: { type: 'integer', minimum: 1, maximum: 64 }, hardCostCap: bool }),
  memoryPolicy: obj({ namespaces: arr(ref('scope'), 32), purposes: arr(id, 16), recipients: arr(id, 16), processingLocations: arr(id, 16), allowCapture: bool, deletionEpoch: decimal }),
  record: obj({ ownerSystem: en('anyvia', 'octodesk'), namespace: ref('scope'), recordId: id, revision: decimal, contentDigest: digest, sourceRefs: arr(id), classification: id, purpose: id, recipient: id, processingLocation: id, expiresAt: time, deletionEpoch: decimal }),
  packet: obj({ packetId: id, records: arr(ref('record')), entries: arr(packetEntry), recipient: id, purpose: id, processingLocation: id, expiresAt: time, deletionEpoch: decimal, contentDigest: digest }),
  lease: obj({ leaseId: id, rootId: id, revision: decimal, issuedAt: time, expiresAt: time, grantRef: id, authorityEpoch: decimal, workspace: ref('workspace'), operations: arr(id, 64), allowedTools: arr(id, 64), recipients: arr(id, 16), budget: ref('budget'), memory: ref('memoryPolicy'), offlinePolicy: en('finish_current_iteration', 'stop_at_safe_point'), startNewIterationsWhileDisconnected: { const: false } }),
  condition: obj({ kind: en('artifact_hash', 'test_exit', 'human_confirmation'), target: id, expected: text }),
  input: obj({ text, memoryPackets: arr(ref('packet'), 16), artifactRefs: arr(id, 32) }),
  schedule: obj({ scheduleId: id, authority: en('anyvia', 'octodesk'), authorityEpoch: decimal, revision: decimal, enabled: bool, timezone: id, trigger: { oneOf: [obj({ kind: { const: 'once' }, at: time }), obj({ kind: { const: 'cron5' }, expression: { type: 'string', minLength: 9, maxLength: 128 } }), obj({ kind: { const: 'event' }, source: id, ruleId: id, ruleRevision: decimal, effectiveWatermark: decimal, debounceMs: time, maxPerMinute: { type: 'integer', minimum: 1, maximum: 60 }, maxCausalDepth: { type: 'integer', minimum: 1, maximum: 16 } })] }, startsAt: time, endsAt: time, ttlMs: { type: 'integer', minimum: 1, maximum: 2678400000 }, dstRepeat: { const: 'once' }, misfire: en('skip', 'latest', 'bounded_all'), catchUpLimit: { type: 'integer', minimum: 1, maximum: 100 }, overlap: en('forbid', 'queue'), queueLimit: { type: 'integer', minimum: 0, maximum: 100 }, maxConcurrent: { type: 'integer', minimum: 1, maximum: 16 }, target: ref('workspace'), template: obj({ kind: en('task', 'loop'), input: ref('input'), goalConditions: arr(ref('condition'), 16) }), memory: ref('memoryPolicy'), budget: ref('budget'), approvalPolicy: en('ask', 'existing_mandate'), notificationPolicy: en('changes', 'none'), scopeGrantRef: id }),
  checkpoint: obj({ checkpointId: id, revision: decimal, nativeRunId: id, environmentDigest: digest, memoryLineageDigest: digest, deletionEpoch: decimal, approvalRevision: decimal, safePointEvidenceDigest: digest }),
  approval: obj({ nativeRequestId: id, payloadDigest: digest, revision: decimal, expiresAt: time, handler: id, handlerCapability: en('remote_strong', 'local_only'), decision: en('approve_once', 'reject', 'answer'), answer: text }),
  artifact: obj({ artifactId: id, revision: decimal, digest, bytes: decimal, mime: id, producerRunId: id, scope: ref('scope'), chunkBytes: { type: 'integer', minimum: 1, maximum: 1048576 }, chunkDigests: arr(digest, 4096), derivedFromMemory: arr(ref('record')), expiresAt: time }),
  capabilities: obj({ observe: arr(id, 128), execute: arr(id, 128), native_resume: bool, plan_resume: bool, safe_checkpoint_continuation: bool, queued_append: bool, steer: bool, hardBudget: en('enforced', 'estimated_only', 'unavailable'), context: en('engine_injection_evidence', 'recipient_report_only', 'unavailable'), approvals: arr(obj({ handler: id, guarantee: en('native_unique_confirmation', 'local_only') }), 64) }),
};
const payloads = {};
defs.schedule.properties.template.properties.trustedTemplateId=nullable(id);
defs.schedule.properties.template.required.push('trustedTemplateId');
defs.schedule.allOf=[{if:{properties:{trigger:{type:'object',properties:{kind:{const:'event'}},required:['kind']}},required:['trigger']},then:{properties:{template:{type:'object',properties:{trustedTemplateId:id},required:['trustedTemplateId']}}}}];
defs.scheduleFence = obj({ scheduleId: id, transferId: id, from: en('anyvia', 'octodesk'), to: en('anyvia', 'octodesk'), previousEpoch: decimal, nextEpoch: decimal, scheduledThrough: time, eventWatermark: decimal, watermark: decimal, sourceRevision: decimal, unresolvedOperationIds: arr(id, 128) });
defs.scheduleSourceBoundary = obj({scheduledThrough:time,eventWatermark:decimal,sourceRevision:decimal});
defs.occurrenceCause = { oneOf: [obj({ kind: { const: 'time' } }), obj({ kind: { const: 'trusted_event' }, source: id, ruleId: id, eventId: id, sourceWatermark:decimal, causationId: id, causalDepth: { type: 'integer', minimum: 0, maximum: 16 } }), obj({ kind: { const: 'replay' }, replayIntentId: id, originalOccurrenceId: nullable(id) })] };
defs.patchSource = { oneOf: [obj({ kind: { const: 'registered_artifact' }, artifactId: id, revision: decimal, digest, format: en('whole_file', 'unified_diff_utf8') }), obj({ kind: { const: 'inline_unified_diff' }, text: { type: 'string', minLength: 1, maxLength: 16384 } })] };
// Catalogs describe real, scope-filtered native resources, including unavailable
// resources. Execution targets remain fully bound and never use invented IDs.
defs.availability = { ...obj({ supported: bool, enabled: bool, authorized: bool, ready: bool, reasonCode: nullable(id), reason: { type: 'string', maxLength: 4096 } }), allOf: [{ if: { properties: { ready: { const: true } }, required: ['ready'] }, then: { properties: { supported: { const: true }, enabled: { const: true }, authorized: { const: true }, reasonCode: { type: 'null' } } } }] };
const catalogBase = { id, name: { type: 'string', maxLength: 512 }, source: id, revision: decimal, availability: ref('availability') };
defs.catalogWorkspace = obj({ ...catalogBase, canonicalIdentity: digest, agentIds: arr(id), accountId: nullable(id), modelId: nullable(id) });
defs.catalogAgent = obj({ ...catalogBase, workspaceIds: arr(id), accountId: nullable(id), modelId: nullable(id), providerId: nullable(id) });
defs.catalogSkill = obj({ ...catalogBase, description: { type: 'string', maxLength: 4096 }, workspaceIds: arr(id), agentIds: arr(id) });
defs.catalog = obj({ kind: { const: 'catalog' }, instanceId: id, revision: decimal, workspaces: arr(ref('catalogWorkspace')), agents: arr(ref('catalogAgent')), skills: arr(ref('catalogSkill')), cursor: nullable(id), scopeFiltered: { const: true } });
defs.record.allOf = ['anyvia', 'octodesk'].map(owner => ({ if: { properties: { ownerSystem: { const: owner } }, required: ['ownerSystem'] }, then: { properties: { namespace: { type: 'object', properties: { ownerSystem: { const: owner } }, required: ['ownerSystem'] } } } }));
defs.scope.allOf = Object.entries({ local: 'local_user', account: 'account_user', department: 'department', org: 'organization' }).map(([label, kind]) => ({ if: { properties: { scopeLabel: { const: label } }, required: ['scopeLabel'] }, then: { properties: { ownerKind: { const: kind } } } }));
const state = en('queued', 'running', 'waiting_input', 'waiting_approval', 'pausing', 'paused', 'cancelling', 'cancelled', 'succeeded', 'failed', 'reconciling');
defs.usage = obj({ costState: en('estimated', 'observed', 'pending_reconciliation'), tokens: nullable(decimal), estimatedCostMicros: nullable(decimal), observedCostMicros: nullable(decimal), billingFinal: bool, evidenceDigest: nullable(digest) });
defs.usage.allOf=[{if:{properties:{billingFinal:{const:true}},required:['billingFinal']},then:{properties:{costState:{const:'observed'},observedCostMicros:decimal,evidenceDigest:digest}}}];
defs.progress = obj({ phase: text, completed: nullable(time), total: nullable(time), updatedAt: time, stale: bool, summary: text });
const entityBase = { id, revision: decimal, nativeIds: ref('nativeIds'), updatedAt: time };
defs.taskView = obj({ ...entityBase, entityType: en('task', 'session'), state, progress: ref('progress'), usage: ref('usage'), verificationState: en('not_checked', 'supported', 'needs_human', 'unsupported'), continuationOf: nullable(id), contextId: id, operationIds: arr(id), artifactRefs: arr(id), approvalRefs: arr(id), memoryPacketRefs: arr(id), checkpoint:nullable(ref('checkpoint')),stopUnconfirmed: bool });
defs.planView = obj({ ...entityBase, entityType: { const: 'plan' }, lease: nullable(ref('lease')), title: text, state, steps: arr(obj({ stepId: id, state, dependsOn: arr(id, 32), requiresHumanInput: bool, conditions: arr(ref('condition'), 16), artifactRefs: arr(id), summary: text })), budget: ref('budget'), progress: ref('progress'), checkpoint: nullable(ref('checkpoint')), stopUnconfirmed: bool });
defs.loopView = obj({ ...entityBase, entityType: { const: 'loop' }, goal: text, conditions: arr(ref('condition'), 16), state, lease: ref('lease'), iterationCount: time, idleIterations: time, iterationRefs: arr(id, 10000), checkpoint: nullable(ref('checkpoint')), usage: ref('usage'), verificationState: en('not_checked', 'supported', 'needs_human', 'unsupported'), manuallyPaused: bool, stopUnconfirmed: bool });
defs.approvalView = obj({ ...entityBase, entityType: { const: 'approval' }, nativeRequestId: id, payloadDigest: digest, requestRevision: decimal, expiresAt: time, handler: id, handlerCapability: en('remote_strong', 'local_only'), state: en('pending', 'decision_recorded', 'confirmed', 'rejected', 'expired', 'replaced', 'unknown'), preview: text, options: arr(obj({ id, label: text })), localActionRef: nullable(id), confirmedDecisionDigest: nullable(digest) });
defs.scheduleView = obj({ ...entityBase, entityType: { const: 'schedule' }, schedule: ref('schedule'), state: en('active', 'disabled', 'draining', 'fenced', 'transferring', 'deleted', 'unavailable'), nextRunAt: nullable(time), lastWatermark: decimal, missedCount: time, sourceHealthy: bool });
defs.occurrenceView = obj({ ...entityBase, entityType: { const: 'occurrence' }, scheduleId: id, authority: en('anyvia', 'octodesk'), authorityEpoch: decimal, scheduleRevision: decimal, scheduledAt: time, expiresAt: time, state: en('pending', 'queued', 'admitted', 'running', 'succeeded', 'failed', 'unknown', 'missed', 'skipped', 'expired'), operationId: nullable(id), replayIntentId: nullable(id), cause: nullable(id), reason: text });
defs.memoryView = obj({ ...entityBase, entityType: { const: 'memory' }, record: ref('record'), content: text, lineageRefs: arr(id), state: en('active', 'proposal', 'rejected', 'suppressed', 'forgotten', 'revoked'), proposalRevision: nullable(decimal), propagation: en('pending', 'confirmed', 'unknown', 'third_party_sent') });
defs.artifactView = obj({ ...entityBase, entityType: { const: 'artifact' }, manifest: ref('artifact'), state: en('generated', 'verified', 'delivered', 'deleted', 'unknown'), downloadRef: nullable(id) });
defs.connectionView = obj({ ...entityBase, entityType: { const: 'connection' }, state: en('pairing', 'active', 'offline', 'draining', 'revoked', 'stop_unconfirmed', 'incompatible'), instanceFingerprint: digest, hostId: id, capabilities: ref('capabilities'), lastSeenAt: nullable(time), reason: text });
const memoryNamespaceCondition=property=>({if:{properties:{[property]:{const:'memory'}},required:[property]},then:{properties:{namespace:ref('scope')}},else:{properties:{namespace:{type:'null'}}}});
defs.tombstoneView = {...obj({ ...entityBase, entityType: en('tombstone', 'permission'), objectType: id, objectId: id, deletionEpoch: decimal, reason: text,namespace:nullable(ref('scope')) }),allOf:[memoryNamespaceCondition('objectType')]};
defs.entity = { oneOf: ['taskView', 'planView', 'loopView', 'approvalView', 'scheduleView', 'occurrenceView', 'memoryView', 'artifactView', 'connectionView', 'tombstoneView'].map(ref) };
defs.safeHistory = obj({ eventId: id, occurredAt: time, entityId: id, revision: decimal, kind: id, summary: text, nativeIds: ref('nativeIds'), artifactRefs: arr(id), evidenceDigest: nullable(digest) });
defs.result = { oneOf: [
  { type: 'null' },
  obj({ kind: { const: 'entity' }, entity: ref('entity') }),
  obj({ kind: { const: 'list' }, items: arr(ref('entity')), cursor: nullable(id) }),
  obj({ kind: { const: 'history' }, events: arr(ref('safeHistory')), cursor: nullable(id) }),
  obj({ kind: { const: 'capabilities' }, manifest: { $ref: base + '/capabilities' } }),
  ref('catalog'),
  obj({ kind: { const: 'health' }, healthy: bool, state: en('active', 'offline', 'draining', 'revoked', 'incompatible', 'quarantined'), lastSeenAt: nullable(time), reason: text, pendingReceipts: time, recoverySequence: decimal, deletionEpoch: decimal, revocationEpoch: decimal }),
  obj({ kind: { const: 'operation' }, operationId: id, payloadDigest: digest, deliveryState: en('accepted', 'rejected', 'unknown'), executionState: nullable(state), revision: decimal, nativeIds: ref('nativeIds'), evidenceDigest: nullable(digest) }),
  obj({ kind: { const: 'transfer' }, transferId: id, state: en('prepared', 'fenced', 'reconciling', 'committed', 'active', 'failed'), previousEpoch: decimal, nextEpoch: decimal, watermark: decimal, unresolvedOperationIds: arr(id), fenceReceiptDigest: nullable(digest), registryReceiptDigest: nullable(digest) }),
  obj({ kind: { const: 'packet' }, packet: ref('packet'), state: en('requested', 'prepared', 'sent', 'used', 'failed', 'unknown'), nativeRunId: nullable(id), engineEvidenceDigest: nullable(digest), injectedRecords: arr(ref('record')) }),
  obj({ kind: { const: 'artifact_chunk' }, artifactId: id, revision: decimal, manifestDigest: digest, offset: time, bytes: { type: 'integer', minimum: 0, maximum: 524288 }, dataBase64: { type: 'string', maxLength: 699052, pattern: '^[A-Za-z0-9+/]*={0,2}$' }, chunkDigest: digest, eof: bool }),
  obj({ kind: { const: 'usage' }, usage: ref('usage') }),
  obj({ kind: { const: 'events' }, events: arr({ $ref: base + '/event' }), cursor: decimal }),
  obj({ kind: { const: 'snapshot' }, snapshot: { $ref: base + '/snapshot' } }),
  obj({ kind: { const: 'revocations' }, namespace: ref('scope'), deletionEpoch: decimal, revokedRecordIds: arr(id), complete: bool, propagation: en('pending', 'confirmed', 'unknown', 'third_party_sent') }),
  obj({ kind: { const: 'pairing' }, pairingId: id, state: en('pending', 'approved', 'expired', 'revoked'), instanceFingerprint: digest, hostFingerprint: digest, expiresAt: time, credentialId: nullable(id), publicKey: nullable(text) }),
] };
const usedCondition = { if: { properties: { state: { const: 'used' } }, required: ['state'] }, then: { properties: { nativeRunId: id, engineEvidenceDigest: digest, injectedRecords: { ...arr(ref('record')), minItems: 1 } } } };
defs.result.oneOf.find(s => s.properties?.kind?.const === 'packet').allOf = [usedCondition];
defs.result.oneOf.find(s => s.properties?.kind?.const === 'operation').allOf = [
  { if: { properties: { deliveryState: { const: 'rejected' } }, required: ['deliveryState'] }, then: { properties: { executionState: { type: 'null' } } } },
  { if: { properties: { executionState: en('succeeded', 'failed', 'cancelled') }, required: ['executionState'] }, then: { properties: { deliveryState: { const: 'accepted' }, evidenceDigest: digest } } },
];
const transferResult = defs.result.oneOf.find(s => s.properties?.kind?.const === 'transfer');
Object.assign(transferResult.properties, { scheduleId: id, from: en('anyvia', 'octodesk'), to: en('anyvia', 'octodesk'), scheduledThrough: time, eventWatermark: decimal, sourceRevision: decimal });
transferResult.required.push('scheduleId','from','to','scheduledThrough','eventWatermark','sourceRevision');
transferResult.allOf = [{ if: { properties: { state: en('fenced','committed','active') }, required: ['state'] }, then: { properties: { fenceReceiptDigest: digest, unresolvedOperationIds: { type: 'array', maxItems: 0 } } } }, { if: { properties: { state: en('committed','active') }, required: ['state'] }, then: { properties: { registryReceiptDigest: digest } } }];
const ops = (names, schema) => { for (const name of names.split(' ')) payloads[name] = schema; };
ops('connection.probe connection.health', obj({}));
ops('connection.discovery', obj({ cursor: nullable(id), limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['cursor', 'limit']));
ops('connection.pair', obj({ pairingId: id, instanceFingerprint: digest, hostFingerprint: digest, challenge: id, requestedOperations: arr(id, 128), namespaces: arr(ref('scope'), 32), workspaces: arr(ref('workspace'), 32), expiresAt: time }));
ops('connection.approve', obj({ pairingId: id, challenge: id, instanceFingerprint: digest, hostFingerprint: digest, strongAuthRef: id }));
ops('connection.rotate', obj({ credentialId: id, publicKey: text, strongAuthRef: id }));
ops('connection.revoke connection.drain', obj({ reason: text, managedPolicy: en('pause', 'cancel', 'finish_current'), strongAuthRef: id }));
ops('task.create', obj({ input: ref('input'), target: ref('workspace'), budget: ref('budget'), continuationOf: nullable(id) }));
ops('task.get session.get plan.get loop.get approval.get approval.decisionStatus schedule.get usage.get', obj({}));
ops('task.history session.history loop.iterations loop.checkpoints schedule.history schedule.missed artifacts.manifest',obj({cursor:nullable(id),limit:{type:'integer',minimum:1,maximum:100}}));
ops('task.list session.list plan.list loop.list approval.list schedule.list memory.list', obj({ cursor: nullable(id), limit: { type: 'integer', minimum: 1, maximum: 100 }, namespace: nullable(ref('scope')) }));
ops('session.bind', obj({ nativeSessionId: id, target: ref('workspace'), strongAuthRef: id }));
ops('task.append session.append', obj({ input: ref('input'), mode: en('queued_append', 'safe_checkpoint_continuation', 'native_resume'), checkpoint: nullable(ref('checkpoint')),budget:ref('budget') }));
ops('task.steer session.steer', obj({ input: ref('input'), nativeRunId: id }));
ops('task.cancel session.cancel plan.cancel loop.cancel', obj({ reason: text }));
ops('plan.create plan.revise', obj({ title: text, input: ref('input'), steps: arr(obj({ stepId: id, input: ref('input'), dependsOn: arr(id, 32), requiresHumanInput: bool, conditions: arr(ref('condition'), 16) }), 100), budget: ref('budget') }));
ops('plan.input', obj({ stepId: id, input: ref('input') }));
ops('plan.run', obj({ lease: ref('lease') }));
ops('plan.pause loop.pause', obj({ reason: text }));
ops('plan.resume loop.resume', obj({ checkpoint: ref('checkpoint'), lease: ref('lease'), strongAuthRef: id }));
ops('loop.create loop.reviseGoal', obj({ goal: text, conditions: arr(ref('condition'), 16), lease: ref('lease'), input: ref('input') }));
ops('loop.start loop.stepOnce loop.renewLease', obj({ lease: ref('lease') }));
ops('loop.reviseBudgets', obj({ budget: ref('budget'), strongAuthRef: id }));
ops('schedule.create schedule.update schedule.import', obj({ schedule: ref('schedule') }));
ops('schedule.enable schedule.disable schedule.delete', obj({ reason: text }));
ops('schedule.runNow', obj({ replayIntentId: id }));
ops('schedule.fireOccurrence', obj({ scheduleId: id, occurrenceId: id, authority: { const: 'anyvia' }, authorityEpoch: decimal, scheduleRevision: decimal, scheduledAt: time, expiresAt: time, cause: ref('occurrenceCause') }));
ops('schedule.catchUp', obj({ occurrenceIds: arr(id, 100), replayIntentId: id, strongAuthRef: id }));
ops('schedule.transferPrepare', {oneOf:[obj({ transferId:id,from:{const:'anyvia'},to:{const:'octodesk'},expectedEpoch:decimal,sourceBoundary:ref('scheduleSourceBoundary')}),obj({transferId:id,from:{const:'octodesk'},to:{const:'anyvia'},expectedEpoch:decimal,sourceBoundary:{type:'null'}})]});
ops('schedule.transferFence', obj({ transferId: id, expectedEpoch: decimal }));
ops('schedule.transferCommit schedule.transferActivate', obj({ transferId: id, expectedEpoch: decimal, watermark: decimal, fenceReceiptDigest: digest, registryReceiptDigest: digest, fence: ref('scheduleFence') }));
ops('schedule.transferStatus', obj({ transferId: id }));
ops('approval.decision', ref('approval'));
ops('memory.query', obj({ namespace: ref('scope'), query: text, purpose: id, limit: { type: 'integer', minimum: 1, maximum: 100 }, maxBytes: { type: 'integer', minimum: 1, maximum: 65536 } }));
ops('memory.get', obj({ record: ref('record') }));
ops('memory.prepareContext', obj({ packet: ref('packet'), nativeRunId: nullable(id) }));
ops('memory.contextReceipt', { ...obj({ packetId: id, state: en('requested', 'prepared', 'sent', 'used', 'failed', 'unknown'), nativeRunId: nullable(id), engineEvidenceDigest: nullable(digest), injectedRecords: arr(ref('record')) }), allOf: [{ if: { properties: { state: { const: 'used' } }, required: ['state'] }, then: { properties: { nativeRunId: id, engineEvidenceDigest: digest, injectedRecords: { ...arr(ref('record')), minItems: 1 } } } }] });
// Original local proposal compatibility remains. Foreign source proposals must
// use the real native compilation/digest-only reserve/body gate, never raw text.
ops('memory.propose', obj({ proposalId: id, namespace: ref('scope'), sourceRunId: id, content: text, contentDigest: digest, sourceRecords: arr({allOf:[ref('record'),{type:'object',properties:{ownerSystem:{const:'octodesk'}},required:['ownerSystem']}]}) }));
ops('memory.review memory.apply', obj({ proposalId: id, revision: decimal, decision: en('accept', 'reject'), strongAuthRef: id }));
ops('memory.correct', obj({ record: ref('record'), content: text, contentDigest: digest, strongAuthRef: id }));
ops('memory.forget', obj({ namespace: ref('scope'), recordIds: arr(id), deletionEpoch: decimal, reason: text, strongAuthRef: id }));
ops('memory.revocations memory.syncStatus', obj({ namespace: ref('scope'), afterEpoch: decimal }));
ops('artifacts.read', obj({ artifactId: id, revision: decimal, digest, offset: time, length: { type: 'integer', minimum: 1, maximum: 1048576 } }));
ops('artifacts.patch', obj({ artifact: ref('artifact'), baseDigest: digest, targetRelativePath: { type: 'string', maxLength: 1024, pattern: '^(?![/\\\\])(?!.*(?:^|[/\\\\])\\.\\.(?:[/\\\\]|$))[^:\\u0000%]+$' }, patchDigest: digest, strongAuthRef: id }));
payloads['artifacts.patch'].properties.source = ref('patchSource'); payloads['artifacts.patch'].required.push('source');
ops('artifacts.deliveryReceipt', obj({ artifactId: id, revision: decimal, digest, bytes: decimal, receiver: id, receiptDigest: digest, state: { const: 'recipient_verified' } }));
ops('replication.subscribe replication.resumeCursor', obj({ streamId: id, streamEpoch: decimal, afterSequence: decimal }));
ops('replication.snapshot', obj({ snapshotId: nullable(id), page: { type: 'integer', minimum: 0, maximum: 100000 }, cursor: nullable(id) }));
ops('operation.get replication.getOperation', obj({ operationId: id }));
ops('replication.tombstone replication.permissionInvalidation', {...obj({ entityType: id, entityId: id, revision: decimal, deletionEpoch: decimal,namespace:nullable(ref('scope')) }),allOf:[memoryNamespaceCondition('entityType')]});
ops('replication.recoveryStatus', obj({ minimumDeletionEpoch: decimal, minimumRevocationEpoch: decimal, recovery:obj({authorityFingerprint:digest,sequence:decimal,recordsDigest:digest,observedAt:time,complete:{const:true}}),namespaceWatermarks:arr(obj({namespace:ref('scope'),deletionEpoch:decimal,permissionEpoch:decimal,authorityId:id,authorityEpoch:decimal,observedAt:time,evidenceDigest:digest}),100) }));
const memoryLifecycle=integrationMemoryLifecycleSchemas({contractVersion,base,defs,id,digest,decimal,time,bool,text,en,arr,nullable,obj,ref});
Object.assign(payloads,memoryLifecycle.payloads);defs.result.oneOf.push(...memoryLifecycle.results);
const endpointBinding={type:'string',pattern:'^[a-f0-9]{64}$'};
const unknownFamily=obj({kind:{const:'unverified'},reasonCode:id});
const endpointFamily=obj({kind:{const:'native_exact_endpoint'},protocol:{const:'https:'},hostname:{type:'string',minLength:1,maxLength:253,pattern:'^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$'},endpointBinding});
const modelRoute=obj({kind:{const:'model_route'},format:{const:'anyvia.integration.model-route/1'},instanceId:id,instanceFingerprint:digest,target:ref('workspace'),observedAt:time,state:en('ready','unavailable'),reasonCode:nullable(id),receiver:nullable(ref('memoryLcReceiver')),modelFamily:en('deepseek','unknown'),familyEvidence:{oneOf:[endpointFamily,unknownFamily]}});
modelRoute.allOf=[
  {if:{properties:{state:{const:'ready'}},required:['state']},then:{properties:{reasonCode:{type:'null'},receiver:ref('memoryLcReceiver')}},else:{properties:{reasonCode:id,receiver:{type:'null'},modelFamily:{const:'unknown'},familyEvidence:unknownFamily}}},
  {if:{properties:{modelFamily:{const:'deepseek'}},required:['modelFamily']},then:{properties:{state:{const:'ready'},familyEvidence:obj({kind:{const:'native_exact_endpoint'},protocol:{const:'https:'},hostname:{const:'api.deepseek.com'},endpointBinding})}}}
];
payloads['connection.modelRoute']=obj({target:ref('workspace')});defs.result.oneOf.push(modelRoute);
const modelRouteSchema={$schema:'https://json-schema.org/draft/2020-12/schema',$id:base+'/model-route',...modelRoute,$defs:{scope:defs.scope,workspace:defs.workspace,record:defs.record,...Object.fromEntries(Object.entries(defs).filter(([name])=>name.startsWith('memoryLc')))}};
const memorySourceTransport=integrationMemorySourceTransportSchemas({contractVersion,base,defs,legacyLifecycleDefs:memoryLifecycle.legacyLifecycleDefs,id,digest,decimal,time,bool,en,arr,nullable,obj,ref});
const memoryPrivate=integrationMemoryPrivateSchemas({contractVersion,base,defs,id,digest,decimal,time,bool,en,arr,nullable,obj,ref});
payloads['memory.sourceAuthorityGet']=obj({sourceAuthorityId:id,registrationId:nullable(id)});defs.result.oneOf.push(memoryPrivate.authorityState);
const memoryCompiler=integrationMemoryCompilerSchemas({contractVersion,base,defs,id,digest,decimal,time,obj,ref,nullable,en});
payloads['memory.compilerGet']=obj({sourceAuthorityId:id,compilerRegistrationId:id,requestNonce:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'}});defs.result.oneOf.push(memoryCompiler.result);
const sourceWriters=integrationSourceWriterSchemas({contractVersion,base,defs,id,digest,decimal,time,bool,en,arr,nullable,obj,ref});
Object.assign(payloads,sourceWriters.payloads);defs.result.oneOf.push(...sourceWriters.results);
for(const schema of [...Object.values(memoryLifecycle.schemas),...Object.values(memoryPrivate.schemas),...Object.values(memoryCompiler.schemas)])Object.assign(schema.$defs,Object.fromEntries(Object.entries(sourceWriters.definitions).filter(([name])=>name.startsWith('sourceW')||name==='memoryPvParent')));
const common = { protocolVersion: { const: 'anyvia.integration/1' }, contractVersion: { const: contractVersion }, schemaDigest: digest, connectionId: id, connectionEpoch: decimal, tenantId: id, actorId: id, deviceId: id, hostId: id, octodeskInstanceId: id, workspaceId: nullable(id), operationId: id, payloadDigest: digest, objectId: nullable(id), expectedRevision: nullable(decimal), authorityEpoch: decimal, deadline: time, grantRef: id, traceId: id };
const command = { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: base + '/command', ...obj({ ...common, operation: en(...Object.keys(payloads)), payload: {} }), $defs: defs, allOf: Object.entries(payloads).map(([operation, payload]) => ({ if: { properties: { operation: { const: operation } }, required: ['operation'] }, then: { properties: { payload } } })) };
if(namespaceOperations.some(op=>!Object.hasOwn(payloads,op)))throw Error('Unknown Namespace operation');
command.allOf.push({if:{properties:{workspaceId:{type:'null'}},required:['workspaceId']},then:{properties:{operation:en(...namespaceOperations)}}});
command.allOf.push({if:{properties:{workspaceId:{type:'null'},operation:{const:'connection.pair'}},required:['workspaceId','operation']},then:{properties:{payload:{type:'object',properties:{workspaces:{type:'array',maxItems:0}},required:['workspaces']}}}});
const receipt = { $schema: command.$schema, $id: base + '/receipt', ...obj({ protocolVersion: common.protocolVersion, contractVersion: common.contractVersion, schemaDigest: digest, connectionId: id, connectionEpoch: decimal, tenantId: id, actorId: id, operationId: id, operation: en(...Object.keys(payloads)), payloadDigest: digest, deliveryState: en('accepted', 'rejected', 'unknown'), executionState: nullable(state), revision: decimal, nativeIds: ref('nativeIds'), evidenceDigest: nullable(digest), reason: text, receivedAt: time, result: ref('result') }), $defs: defs, allOf: [
  { if: { properties: { deliveryState: { const: 'rejected' } }, required: ['deliveryState'] }, then: { properties: { executionState: { type: 'null' } } } },
  { if: { properties: { executionState: en('succeeded', 'failed', 'cancelled') }, required: ['executionState'] }, then: { properties: { deliveryState: { const: 'accepted' }, evidenceDigest: digest } } },
] };
receipt.properties.operationUsage=ref('usage');receipt.required.push('operationUsage');
receipt.properties.resultDigest=nullable(digest);receipt.required.push('resultDigest');
receipt.allOf.push({if:{properties:{result:{not:{type:'null'}}},required:['result']},then:{properties:{resultDigest:digest}}});
receipt.allOf.push({if:{properties:{deliveryState:{const:'rejected'}},required:['deliveryState']},then:{properties:{operationUsage:{type:'object',properties:{costState:{const:'observed'},observedCostMicros:{const:'0'},billingFinal:{const:true},evidenceDigest:digest},required:['costState','observedCostMicros','billingFinal','evidenceDigest']}}}});
const event = { $schema: command.$schema, $id: base + '/event', ...obj({ eventId: id, connectionId: id, tenantId: id, streamId: id, streamEpoch: decimal, sequence: decimal, entityType: en('connection', 'task', 'session', 'plan', 'loop', 'approval', 'schedule', 'occurrence', 'memory', 'artifact', 'usage', 'tombstone', 'permission'), entityId: id, entityRevision: decimal, operationId: nullable(id), nativeIds: ref('nativeIds'), occurredAt: time, receivedAt: time, visibilityScope: arr(ref('scope'), 32), payloadDigest: digest, deletionEpoch: decimal, payload: obj({ receipt: nullable({ $ref: base + '/receipt' }), entity: nullable(ref('entity')), summary: text, references: arr(id), tombstone: bool }) }), $defs: defs };
const snapshot = { $schema: command.$schema, $id: base + '/snapshot', ...obj({ snapshotId: id, connectionId: id, tenantId: id, streamId: id, streamEpoch: decimal, watermark: decimal, deletionEpoch: decimal, permissionEpoch: decimal, page: { type: 'integer', minimum: 0, maximum: 100000 }, pages: { type: 'integer', minimum: 1, maximum: 100000 }, next: nullable(id), items: arr({ $ref: base + '/event' }), digest }), $defs: defs };
const manifest = { $schema: command.$schema, $id: base + '/capabilities', ...obj({ protocolVersion: common.protocolVersion, contractVersion: common.contractVersion, schemaDigest: digest, fixturesDigest: digest, minContractVersion: { const: contractVersion }, maxContractVersion: { const: contractVersion }, provider: { const: 'octodesk' }, providerBuild: id, instanceId: id, instanceFingerprint: digest, bootId: id, revision: decimal, capabilities: ref('capabilities'), workspaces: arr(ref('workspace'), 100), namespaces: arr(ref('scope'), 100), extensionUris: arr({ type: 'string', format: 'uri' }, 5) }), $defs: defs };
const host2 = { $schema: command.$schema, $id: base + '/host2', ...obj({ protocol: { const: 'anyvia.host/2' }, encoding: { const: 'anyvia-json/1' }, connectionEpoch: decimal, stream: obj({ id, epoch: decimal, sequence: decimal }), effectId: id, ticket: nullable(text), kind: en('hello', 'command', 'receipt', 'event', 'snapshot', 'ack'), body: {} }), allOf: [['command', command.$id], ['receipt', receipt.$id], ['event', event.$id], ['snapshot', snapshot.$id]].map(([kind, schema]) => ({ if: { properties: { kind: { const: kind } }, required: ['kind'] }, then: { properties: { body: { $ref: schema } } } })) };
const ticket2 = { $schema: command.$schema, $id: base + '/ticket2', ...obj({ format: { const: 'anyvia.host.ticket/2' }, effectId: id, origin: obj({ kind: { const: 'personal_dispatch' }, id }), tenantId: id, actorId: id, deviceId: id, hostId: id, connectionId: id, connectionEpoch: decimal, octodeskInstanceId: id, workspaceId: nullable(id),namespaceTarget, operationId: id, grantRef: id, authorityEpoch: decimal, commandDigest: digest, bindingDigest: digest, issuedAt: time, expiresAt: time },['namespaceTarget']),allOf:[{if:{properties:{workspaceId:{type:'null'}},required:['workspaceId']},then:{properties:{namespaceTarget},required:['namespaceTarget']},else:{not:{properties:{namespaceTarget},required:['namespaceTarget']}}}] };
const ipc = { $schema: command.$schema, $id: base + '/ipc', ...obj({ protocol: { const: 'anyvia.integration.ipc/1' }, profile: { const: 'anyvia-integration' }, requestId: id, credentialId: id, nonce: id, issuedAt: time, method: en('probe', 'command', 'queryOperation', 'events', 'snapshot', 'ack','sourceRequests','sourceResponse','privateSourceRequests','privateSourceResponse','strongRequests','strongResponse'), body: {}, proof: { type: 'string', pattern: '^[A-Za-z0-9_-]{86}$' } }), allOf: [
  { if: { properties: { method: { const: 'command' } }, required: ['method'] }, then: { properties: { body: obj({ command: { $ref: command.$id }, signedTicket: text }) } } },
  { if: { properties: { method: { const: 'queryOperation' } }, required: ['method'] }, then: { properties: { body: obj({ connectionId: id, connectionEpoch: decimal, tenantId: id, actorId: id, operationId: id, payloadDigest: digest }) } } },
  { if: { properties: { method: { const: 'probe' } }, required: ['method'] }, then: { properties: { body: obj({ connectionId: id, instanceFingerprint: digest }) } } },
  ...['events', 'snapshot', 'ack'].map(method => ({ if: { properties: { method: { const: method } }, required: ['method'] }, then: { properties: { body: method === 'snapshot' ? payloads['replication.snapshot'] : payloads['replication.subscribe'] } } })),
  ...[['sourceRequests','memory-source-poll'],['sourceResponse','memory-source-response']].map(([method,name])=>({if:{properties:{method:{const:method}},required:['method']},then:{properties:{body:{$ref:base+'/'+name}}}})),
  ...[['privateSourceRequests','memory-private-poll'],['privateSourceResponse','memory-private-response'],['strongRequests','strong-poll'],['strongResponse','strong-response']].map(([method,name])=>({if:{properties:{method:{const:method}},required:['method']},then:{properties:{body:{$ref:base+'/'+name}}}})),
] };
host2.allOf.push({ if: { properties: { kind: { const: 'hello' } }, required: ['kind'] }, then: { properties: { body: obj({ tenantId: id, hostId: id, bootId: id, contractVersion: { const: contractVersion }, schemaDigest: digest, manifestDigest: digest, protocols: arr(en('anyvia.host/1', 'anyvia.host/2'), 2) }) } } });
host2.allOf.push({ if: { properties: { kind: { const: 'ack' } }, required: ['kind'] }, then: { properties: { body: obj({ durableThrough: decimal, deletionEpoch: decimal }) } } });
const ipcResponse = { $schema: command.$schema, $id: base + '/ipc-response', ...obj({ protocol: { const: 'anyvia.integration.ipc/1' }, requestId: id, requestNonce: id, result: {}, error: nullable(obj({ code: id, message: text })), proof: { type: 'string', pattern: '^[A-Za-z0-9_-]{86}$' } }) };
const pairingInvite = { $schema: command.$schema, $id: base + '/pairing-invite', ...obj({ format: { const: 'anyvia.integration.pairing/1' }, contractVersion: { const: contractVersion }, schemaDigest: digest, fixturesDigest: digest, inviteId: id, connectionId: id, connectionEpoch: decimal, tenantId: id, actorId: id, deviceId: id, hostId: id, hostPublicKey: text, hostFingerprint: digest, gatewayIssuers: arr(obj({ kid: id, publicKey: text, fingerprint: digest }), 4), grantRef: id, authorityEpoch: decimal, octodeskInstanceId: id, instanceFingerprint: digest, workspaces: arr(ref('workspace'), 32), namespaces: arr(ref('scope'), 32), operations: arr(en(...Object.keys(payloads)), 128), expiresAt: time, nonce: id, strongAuthRef: id, gatewayProof: text, hostProof: text }), $defs: defs };
Object.assign(pairingInvite.properties, { receivers: arr(id, 32), purposes: arr(id, 32), maxGrantExpiresAt: time });
pairingInvite.required.push('receivers', 'purposes', 'maxGrantExpiresAt');
pairingInvite.properties.namespaceTarget=namespaceTarget;
pairingInvite.allOf=[{if:{properties:{workspaces:{type:'array',maxItems:0}},required:['workspaces']},then:{required:['namespaceTarget'],properties:{namespaceTarget,namespaces:{type:'array',minItems:1},operations:{type:'array',items:en(...namespaceOperations)}}},else:{not:{properties:{namespaceTarget},required:['namespaceTarget']}}}];
const pairingApproval = { $schema: command.$schema, $id: base + '/pairing-approval', ...obj({ format: { const: 'anyvia.integration.pairing-approval/1' }, contractVersion: common.contractVersion, schemaDigest: digest, fixturesDigest: digest, inviteId: id, inviteDigest: digest, connectionId: id, connectionEpoch: decimal, tenantId: id, actorId: id, deviceId: id, hostId: id, octodeskInstanceId: id, instanceFingerprint: digest, hostFingerprint: digest, credentialId: id, publicKey: text, grantRef: id, grantExpiresAt: time, approvedAt: time, operations: arr(en(...Object.keys(payloads)), 128), workspaces: arr(ref('workspace'), 32), namespaces: arr(ref('scope'), 32), receivers: arr(id, 32), purposes: arr(id, 32), scopeDigest: digest, bindingDigest: digest, proof: { type: 'string', pattern: '^[A-Za-z0-9_-]{86}$' } }), $defs: defs };
const memoryRecovery=obj({authorityFingerprint:digest,sequence:decimal,recordsDigest:digest,observedAt:time,complete:{const:true}});
const memoryWatermark=obj({namespace:ref('scope'),deletionEpoch:decimal,permissionEpoch:decimal,authorityId:id,authorityEpoch:decimal,observedAt:time,evidenceDigest:digest});
const memoryRights=obj({processorRead:{const:true},recipientDisclosure:{const:true},hostTransfer:bool,modelSend:bool,captureProposal:{const:true},reviewProposal:bool,forgetPropagation:bool});
const memoryRecipient=obj({serviceInstanceId:id,orgId:id,userId:id,namespace:ref('scope'),registeredRecipientId:id});
const memoryTarget=obj({...memoryRecipient.properties,proposalId:id,proposalRevision:{const:'1'},clientRequestId:{type:'string',minLength:1,maxLength:128,pattern:'^[A-Za-z0-9][A-Za-z0-9_.:-]*$'},preparedPayloadDigest:digest,proposalContentDigest:digest,sourceSetDigest:digest});
const memoryNativeSource=obj({sourceId:id,edgeDigest:digest});
const memoryAuthorization=obj({authorityId:id,grantId:id,revision:decimal,expiresAt:time,evidenceDigest:digest});
const memorySignature={type:'string',pattern:'^[A-Za-z0-9_-]{86}$'};
const memoryProof=obj({format:{const:'anyvia.integration.memory-source-proof/1'},contractVersion:common.contractVersion,schemaDigest:digest,proofId:id,revision:decimal,issuerAuthorityId:id,kid:id,sourceRegistrationId:id,sourceRegistrationRevision:decimal,target:ref('memoryTarget'),nativeSource:ref('memoryNativeSource'),source:ref('record'),sourceRefDigest:digest,sourceWatermark:ref('memoryWatermark'),recovery:ref('memoryRecovery'),purpose:id,recipient:id,processingLocation:id,authorizations:obj({processorRead:ref('memoryAuthorization'),recipientDisclosure:ref('memoryAuthorization'),hostTransfer:nullable(ref('memoryAuthorization')),modelSend:nullable(ref('memoryAuthorization')),captureProposal:ref('memoryAuthorization'),reviewProposal:nullable(ref('memoryAuthorization')),forgetPropagation:nullable(ref('memoryAuthorization'))}),issuedAt:time,expiresAt:time,signature:memorySignature});
const memoryDefs={scope:defs.scope,record:defs.record,memoryTarget,memoryNativeSource,memoryAuthorization,memoryRecipient,memoryRecovery,memoryWatermark,memoryProof};
const nonempty=(items,max=128)=>({...arr(items,max),minItems:1});
const memoryRegistration={$schema:command.$schema,$id:base+'/memory-source-registration',...obj({format:{const:'anyvia.integration.memory-source-registration/1'},contractVersion:common.contractVersion,schemaDigest:digest,registrationId:id,revision:decimal,issuerAuthorityId:id,keys:nonempty(obj({kid:id,publicKey:{type:'string',minLength:80,maxLength:4096,pattern:'^-----BEGIN PUBLIC KEY-----\\r?\\n[A-Za-z0-9+/=\\r\\n]+-----END PUBLIC KEY-----\\r?\\n?$'},fingerprint:digest,notBefore:time,notAfter:time,revokedAt:nullable(time)}),8),sourceNamespaces:nonempty(ref('scope')),targetRecipients:nonempty(ref('memoryRecipient')),purposes:nonempty(id,32),processingLocations:nonempty(id,32),rights:memoryRights,requiredRights:{...arr(en(...Object.keys(memoryRights.properties)),7),uniqueItems:true},maximumProofLifetimeMs:{type:'integer',minimum:1,maximum:300000},maximumStatusLifetimeMs:{const:30000},statusEndpoint:{type:'string',format:'uri',maxLength:2048}}),$defs:memoryDefs};
const memoryProofSchema={$schema:command.$schema,$id:base+'/memory-source-proof',...memoryProof,$defs:memoryDefs};
const memoryStatusRequest={$schema:command.$schema,$id:base+'/memory-source-status-request',...obj({format:{const:'anyvia.integration.memory-source-status-request/1'},requestId:id,nonce:id,proofDigest:digest,proof:ref('memoryProof')}),$defs:memoryDefs};
const memoryStatusCommon={format:{const:'anyvia.integration.memory-source-status/1'},contractVersion:common.contractVersion,schemaDigest:digest,requestId:id,nonce:id,proofDigest:digest,issuerAuthorityId:id,kid:id,sourceRegistrationId:id,sourceRegistrationRevision:decimal,checkStartedAt:time,issuedAt:time,expiresAt:time,signature:memorySignature};
const memoryStatus={$schema:command.$schema,$id:base+'/memory-source-status',oneOf:[obj({...memoryStatusCommon,authorized:{const:false},reasonCode:{const:'not_authorized'}}),obj({...memoryStatusCommon,authorized:{const:true},sourceWatermark:ref('memoryWatermark'),recovery:ref('memoryRecovery'),rights:memoryRights})],$defs:memoryDefs};
const strongSource=readFileSync(join(root,'protocol/src/integration-strong-auth-types.ts'),'utf8');
const strongOperations=[...(/INTEGRATION_STRONG_OPERATIONS=\[([^\]]+)\]/.exec(strongSource)?.[1]??'').matchAll(/'([^']+)'/g)].map(m=>m[1]);
if(strongOperations.length!==14)throw Error('Strong operation authority missing');
const strongSchemas=integrationStrongAuthenticationSchemas({contractVersion,base,id,digest,decimal,time,obj,nullable,en,arr},strongOperations);
const schemas = { ...sourceWriters.schemas,...strongSchemas, command, receipt, event, snapshot, capabilities: manifest, host2, ticket2, ipc, 'ipc-response': ipcResponse, 'pairing-invite': pairingInvite, 'pairing-approval': pairingApproval,'memory-source-registration':memoryRegistration,'memory-source-proof':memoryProofSchema,'memory-source-status-request':memoryStatusRequest,'memory-source-status':memoryStatus,...memoryLifecycle.schemas,...memorySourceTransport.schemas,...memoryPrivate.schemas,...memoryCompiler.schemas,'model-route':modelRouteSchema };
schemas['pairing-disposition']=integrationPairingDispositionSchema({base,id,digest,decimal,time,obj,en});
for (const [name, schema] of Object.entries(schemas)) {
  for (const folder of ['protocol/docs/contracts/integration', 'docs/contracts/integration']) {
    const path=join(root,folder,name+'.schema.json'),expected=JSON.stringify(schema,null,2)+'\n';
    if(check){if(readFileSync(path,'utf8')!==expected)throw Error('Integration generated schema drift: '+path);}
    else{mkdirSync(join(root, folder), { recursive: true });writeFileSync(path,expected);}
  }
}
console.log(JSON.stringify({ schemas: Object.keys(schemas), operations: Object.keys(payloads).length }));
