import {sourceWriterFixtures} from './integration-source-writers-fixtures.js';
import {integrationPairingDispositionFixtures} from './integration-pairing-disposition-fixtures.js';
import {artifactSourceFixtures} from './integration-artifact-source-fixtures.js';
import {memoryWorkspaceReadFixtures} from './integration-memory-workspace-read-fixtures.js';
import {integrationStrongAuthenticationFixtures} from './integration-strong-auth-fixtures.js';
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { integrationDigest, integrationPayloadDigest, integrationFixturesDigest, integrationBindingDigest, integrationKeyFingerprint, signIntegrationPairingInvite, signIntegrationPairingApproval, integrationScheduleFenceDigest, integrationScheduleRegistryDigest,integrationReceiptDigest,integrationMinimalReceipt } from '../protocol/src/integration-digest.js';
import { INTEGRATION_EXTENSIONS, INTEGRATION_CONTRACT_VERSION, type IntegrationCommand, type IntegrationScheduleFence } from '../protocol/src/integration.js';
import {memorySourceFixtures} from './integration-memory-source-fixtures.js';
import {memoryLifecycleFixtures} from './integration-memory-lifecycle-fixtures.js';
import {memorySourceTransportFixtures,memorySourceTransportFixtureKey} from './integration-memory-source-transport-fixtures.js';
import {memoryPrivateFixtures} from './integration-memory-private-fixtures.js';
import {memoryPrivateCompatibilityFixtures} from './integration-memory-private-compatibility-fixtures.js';
import {memoryNativeScopeFixtures} from './integration-memory-native-scope-fixtures.js';
import {memoryCompilerFixtures} from './integration-memory-compiler-fixtures.js';
import {integrationNamespaceTargetFixtures} from './integration-namespace-target-fixtures.js';
import {integrationModelFamilyFromEndpoint} from '../protocol/src/integration-model-catalog.js';
import {integrationMemoryAuthorityPolicyDigest,signIntegrationMemoryAuthorityReceipt} from '../protocol/src/integration-memory-authority.js';
const root = resolve(import.meta.dirname, '..');
const folder = join(root, 'protocol/docs/contracts/integration');
const schemaHashes = Object.fromEntries(readdirSync(folder).sort().map(name => [name, createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')]));
const schemaDigest = integrationDigest(schemaHashes);
const schema = JSON.parse(readFileSync(join(folder, 'command.schema.json'), 'utf8'));
const d = integrationDigest('deterministic golden fixture');
function sample(s: Record<string, unknown>, name = ''): unknown {
  if (s.$ref) return sample(schema.$defs[String(s.$ref).split('/').at(-1)!], name);
  if (s.const !== undefined) return s.const;
  if (s.enum) return (s.enum as unknown[])[0];
  if (s.anyOf) return sample((s.anyOf as Record<string, unknown>[])[0]!, name);
  if (s.oneOf) return sample((s.oneOf as Record<string, unknown>[])[0]!, name);
  if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties as Record<string, Record<string, unknown>>).map(([key, value]) => [key, sample(value, key)]));
  if (s.type === 'array') return [];
  if (s.type === 'boolean') return false;
  if (s.type === 'integer') return name === 'endsAt' || name === 'expiresAt' ? 1893456000000 : name === 'at' || name === 'startsAt' ? 1792648800000 : s.minimum ?? 0;
  if (s.type === 'string') return s.pattern === '^sha256:[a-f0-9]{64}$' ? d : s.pattern === '^[A-Za-z0-9_-]{43}$' ? Buffer.alloc(32,1).toString('base64url') : String(s.pattern).includes('0|[1-9]') ? '1' : name === 'timezone' ? 'Asia/Shanghai' : name === 'targetRelativePath' ? 'result.txt' : name === 'expression' ? '0 * * * *' : 'fixture-' + (name || 'value');
  return null;
}
const writerVectors=sourceWriterFixtures(schemaDigest,1792648800000);
const fence: IntegrationScheduleFence = { scheduleId: 'native-object', transferId: 'golden-transfer', from: 'anyvia', to: 'octodesk', previousEpoch: '1', nextEpoch: '2', scheduledThrough: 1792648800000, eventWatermark: '7', watermark: '9', sourceRevision: '3', unresolvedOperationIds: [] };
const fenceReceiptDigest = integrationScheduleFenceDigest(fence), registryReceiptDigest = integrationScheduleRegistryDigest(fence, fenceReceiptDigest);
const requests = schema.allOf.filter((entry:{if:{properties:Record<string,unknown>}})=>Object.hasOwn(entry.if.properties,'operation')&&!Object.hasOwn(entry.if.properties,'workspaceId')).map((entry: { if: { properties: { operation: { const: string } } }; then: { properties: { payload: Record<string, unknown> } } }, i: number) => {
  const command = { ...sample(schema) as object, operation: entry.if.properties.operation.const, payload: sample(entry.then.properties.payload), protocolVersion: 'anyvia.integration/1', contractVersion: INTEGRATION_CONTRACT_VERSION, schemaDigest, operationId: 'golden-' + i, deadline: 1893456000000, objectId: 'native-object', expectedRevision: '1' } as IntegrationCommand;
  if(['task.history','session.history','loop.iterations','loop.checkpoints','schedule.history','schedule.missed','artifacts.manifest'].includes(command.operation))command.payload={cursor:null,limit:100};
  if(command.operation==='replication.tombstone'||command.operation==='replication.permissionInvalidation')command.payload={entityType:'memory',entityId:'same-native-record-id',revision:'2',deletionEpoch:'3',namespace:{ownerSystem:'octodesk',namespaceId:'opaque-original-namespace',ownerKind:'local_user',scopeLabel:'local'}};
  if (command.operation === 'schedule.transferCommit' || command.operation === 'schedule.transferActivate') command.payload = { transferId: fence.transferId, expectedEpoch: fence.previousEpoch, watermark: fence.watermark, fenceReceiptDigest, registryReceiptDigest, fence };
  if (command.operation === 'schedule.transferPrepare') command.payload = { transferId: fence.transferId, from:'anyvia', to:'octodesk', expectedEpoch: fence.previousEpoch,sourceBoundary:{scheduledThrough:fence.scheduledThrough,eventWatermark:fence.eventWatermark,sourceRevision:fence.sourceRevision} };
  if(command.operation==='replication.recoveryStatus')command.payload={minimumDeletionEpoch:'2',minimumRevocationEpoch:'3',recovery:{authorityFingerprint:d,sequence:'9',recordsDigest:d,observedAt:1792648800000,complete:true},namespaceWatermarks:[{namespace:{ownerSystem:'anyvia',namespaceId:'opaque-source-namespace-a',ownerKind:'local_user',scopeLabel:'local'},deletionEpoch:'4',permissionEpoch:'6',authorityId:'original-personal-authority',authorityEpoch:'3',observedAt:1792648800000,evidenceDigest:d}]};
  if (command.operation === 'schedule.transferFence' || command.operation === 'schedule.transferStatus') command.payload = command.operation === 'schedule.transferFence' ? { transferId: fence.transferId, expectedEpoch: fence.previousEpoch } : { transferId: fence.transferId };
  if (command.operation === 'schedule.fireOccurrence') command.payload = { scheduleId: fence.scheduleId, occurrenceId: 'golden-occurrence', authority: 'anyvia', authorityEpoch: fence.previousEpoch, scheduleRevision: fence.sourceRevision, scheduledAt: fence.scheduledThrough, expiresAt: 1893456000000, cause: { kind: 'time' } };
  if(command.operation==='results.prepareExport'){
    const intent=writerVectors.groups[0]!.prepared.intent;command.operationId=intent.exportOperationId;command.objectId=intent.originalBusinessOperationId;command.expectedRevision=null;command.payload={intent};
  }else if(command.operation==='results.readExport'||command.operation==='results.validateExport'){
    const p=writerVectors.groups[0]!.prepared;command.objectId=p.intent.exportOperationId;command.expectedRevision=p.exportRevision;
    command.payload={exportOperationId:p.intent.exportOperationId,exportRevision:p.exportRevision,originalPrepareParentDigest:p.originalPrepareParentDigest,preparedBoundaryDigest:p.preparedBoundaryDigest,...(command.operation==='results.validateExport'?{receiptDigest:integrationDigest(writerVectors.groups[0]!.receipt),writerChallenge:writerVectors.groups[0]!.final.challenge}:{})};
  }else if(command.operation==='results.getExport'){const p=writerVectors.groups[0]!.prepared;command.objectId=p.intent.exportOperationId;command.expectedRevision=null;command.payload={exportOperationId:p.intent.exportOperationId,originalPrepareParentDigest:p.originalPrepareParentDigest};}
  command.payloadDigest = integrationPayloadDigest(command); return command;
});
if(requests.length!==schema.properties.operation.enum.length||new Set(requests.map((c:IntegrationCommand)=>c.operation)).size!==schema.properties.operation.enum.length)throw Error('Complete operation vector denominator differs from schema authority');
const nativeIds = Object.fromEntries(['taskId', 'sessionId', 'runId', 'attemptId', 'planId', 'loopId', 'iterationId', 'approvalId', 'scheduleId'].map(key => [key, null]));
const command = requests.find((r: IntegrationCommand) => r.operation === 'task.create')!;
const receipt = { protocolVersion: command.protocolVersion, contractVersion: command.contractVersion, schemaDigest, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, tenantId: command.tenantId, actorId: command.actorId, operationId: command.operationId, operation: command.operation, payloadDigest: command.payloadDigest, deliveryState: 'accepted', executionState: 'queued', revision: '1', nativeIds: { ...nativeIds, taskId: 'native-task', sessionId: 'native-session' }, evidenceDigest: d, reason: 'Durable inbox only; execution has not completed', receivedAt: 1792648800000, operationUsage:{costState:'pending_reconciliation',tokens:null,estimatedCostMicros:null,observedCostMicros:null,billingFinal:false,evidenceDigest:null},resultDigest:null,result: null };
const event = { eventId: 'golden-event', connectionId: command.connectionId, tenantId: command.tenantId, streamId: 'fixture-stream', streamEpoch: '1', sequence: '1', entityType: 'task', entityId: 'native-task', entityRevision: '1', operationId: command.operationId, nativeIds: receipt.nativeIds, occurredAt: 1792648800000, receivedAt: 1792648800000, visibilityScope: [], payloadDigest: integrationDigest({ receipt, entity: null, summary: 'Durable queued work', references: [], tombstone: false }), deletionEpoch: '0', payload: { receipt, entity: null, summary: 'Durable queued work', references: [], tombstone: false } };
const snapshot = { snapshotId: 'golden-snapshot', connectionId: command.connectionId, tenantId: command.tenantId, streamId: event.streamId, streamEpoch: '1', watermark: '1', deletionEpoch: '0', permissionEpoch: '1', page: 0, pages: 1, next: null, items: [event], digest: integrationDigest([event]) };
const capabilities = { protocolVersion: command.protocolVersion, contractVersion: command.contractVersion, schemaDigest, fixturesDigest: d, minContractVersion: INTEGRATION_CONTRACT_VERSION, maxContractVersion: INTEGRATION_CONTRACT_VERSION, provider: 'octodesk', providerBuild: 'REFERENCE_PEER_NO_NATIVE_EXECUTION', instanceId: command.octodeskInstanceId, instanceFingerprint: d, bootId: 'golden-boot', revision: '1', capabilities: { observe: ['task.get'], execute: [], native_resume: false, plan_resume: false, safe_checkpoint_continuation: false, queued_append: false, steer: false, hardBudget: 'unavailable', context: 'unavailable', approvals: [] }, workspaces: [], namespaces: [], extensionUris: Object.values(INTEGRATION_EXTENSIONS) };
mkdirSync(join(root, 'protocol/fixtures/integration'), { recursive: true });
const vectors = { format: 'anyvia.integration.vectors/1', schemaDigest, requests, bindingVectors: requests.map((c: IntegrationCommand) => ({ operationId: c.operationId, commandDigest: integrationDigest(c), bindingDigest: integrationBindingDigest(c) })), scheduleTransfer: { fence, fenceReceiptDigest, registryReceiptDigest, negative: [{ ...fence, nextEpoch: '3' }, { ...fence, from: 'octodesk' }, { ...fence, unresolvedOperationIds: ['unknown-original-operation'] }] }, receipt, event, snapshot, capabilities, compatibility: { current: INTEGRATION_CONTRACT_VERSION, previousIntegrationRelease: null, previousDraft: '1.23.0', previousDraftCandidate:'1.23.0-candidate.2',previousDraftManifestSha256:'111b0c35c117d709c3b4101725650a1299aa6d5d29f31bea2688793476f8038c', previousIntegrationStatus: 'NO_PUBLISHED_RELEASE_PREVIOUS_DRAFT_INCLUDED', previousDraftStatus:'INCLUDED_ORIGINAL_STRICT_TARBALL', previousDraftPolicy: 'REJECT_WRITE_SCHEMA_MISMATCH_PRESERVE_RECEIPTS', previousHost: 'anyvia.host/1', unknownMajor: 'REJECT' } };
// Actual lease projection is explicit. Null means no admitted wire lease;
// an Owner-local lease or object revision must never be substituted for it.
const planGet=requests.find((c:IntegrationCommand)=>c.operation==='plan.get')!,planRun=requests.find((c:IntegrationCommand)=>c.operation==='plan.run')as IntegrationCommand<'plan.run'>;
const planView={...sample(schema.$defs.planView)as object,id:planGet.objectId,revision:'7',nativeIds:{...nativeIds,planId:planGet.objectId},lease:null};
const planReceipt=(lease:unknown)=>{const result={kind:'entity',entity:{...planView,lease}};return{...receipt,operation:planGet.operation,operationId:planGet.operationId,payloadDigest:planGet.payloadDigest,nativeIds:{...nativeIds,planId:planGet.objectId},result,resultDigest:integrationDigest(result)};};
Object.assign(vectors,{planLease:{meaning:'PUBLIC_PROTOCOL_FIXTURE_NO_NATIVE_EXECUTION',unstarted:planReceipt(null),running:planReceipt({...planRun.payload.lease,rootId:planGet.objectId,revision:'3'})}});
const availability = { supported: true, enabled: true, authorized: true, ready: false, reasonCode: 'MODEL_NOT_CONFIGURED', reason: 'Golden protocol vector; not an installed native resource' };
const eventSchedule=structuredClone(requests.find((c:IntegrationCommand)=>c.operation==='schedule.create')!) as IntegrationCommand<'schedule.create'>;
eventSchedule.operationId='golden-trusted-event-definition';eventSchedule.payload.schedule.trigger={kind:'event',source:'registered-calendar',ruleId:'stable-calendar-rule',ruleRevision:'2',effectiveWatermark:'7',debounceMs:1000,maxPerMinute:1,maxCausalDepth:1};eventSchedule.payload.schedule.template.trustedTemplateId='calendar-meeting-prep';eventSchedule.payloadDigest=integrationPayloadDigest(eventSchedule);
const eventOccurrence=structuredClone(requests.find((c:IntegrationCommand)=>c.operation==='schedule.fireOccurrence')!) as IntegrationCommand<'schedule.fireOccurrence'>;
eventOccurrence.operationId='golden-trusted-event-occurrence';eventOccurrence.payload.cause={kind:'trusted_event',source:'registered-calendar',ruleId:'stable-calendar-rule',eventId:'source-event-8',sourceWatermark:'8',causationId:'source-cause-8',causalDepth:0};eventOccurrence.payloadDigest=integrationPayloadDigest(eventOccurrence);
Object.assign(vectors,{scheduleEvents:{definition:eventSchedule,occurrence:eventOccurrence}});
const discoveryRequest = requests.find((r: IntegrationCommand) => r.operation === 'connection.discovery')!;
Object.assign(vectors, { catalogReceipt: { ...receipt, operation: discoveryRequest.operation, operationId: discoveryRequest.operationId, payloadDigest: discoveryRequest.payloadDigest, result: { kind: 'catalog', instanceId: command.octodeskInstanceId, revision: '1', scopeFiltered: true, cursor: null, workspaces: [{ id: 'native-workspace', name: 'Workspace', source: 'native', revision: '1', canonicalIdentity: d, agentIds: ['native-agent'], accountId: null, modelId: null, availability }], agents: [{ id: 'native-agent', name: 'Agent', source: 'native', revision: '1', workspaceIds: ['native-workspace'], accountId: null, modelId: null, providerId: null, availability }], skills: [{ id: 'native-skill', name: 'Skill', source: 'native', revision: '1', description: 'Golden catalog vector', workspaceIds: ['native-workspace'], agentIds: ['native-agent'], availability: { ...availability, ready: true, reasonCode: null, reason: '' } }] } } });
// Public synthetic crypto vectors use a separate declared signing context to
// avoid a hash/signature self-reference in the containing fixture manifest.
const fixtureKey = (name: string) => createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), createHash('sha256').update('PUBLIC SYNTHETIC FIXTURE ONLY:' + name).digest()]), format: 'der', type: 'pkcs8' });
const gatewayKey = fixtureKey('gateway'), hostKey = fixtureKey('host'), instanceKey = fixtureKey('instance');
const publicPem = (key: ReturnType<typeof fixtureKey>) => createPublicKey(key).export({ format: 'pem', type: 'spki' }).toString();
const pairingNow = 1792648800000;
const pairingInvite = signIntegrationPairingInvite({ format: 'anyvia.integration.pairing/1', contractVersion: INTEGRATION_CONTRACT_VERSION, schemaDigest, fixturesDigest: d, inviteId: 'golden-invite', connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, tenantId: command.tenantId, actorId: command.actorId, deviceId: command.deviceId, hostId: command.hostId, hostPublicKey: publicPem(hostKey), hostFingerprint: integrationKeyFingerprint(hostKey), gatewayIssuers: [{ kid: 'golden-gateway', publicKey: publicPem(gatewayKey), fingerprint: integrationKeyFingerprint(gatewayKey) }], grantRef: 'original-personal-grant', authorityEpoch: '1', octodeskInstanceId: command.octodeskInstanceId, instanceFingerprint: integrationKeyFingerprint(instanceKey), workspaces: [(command as IntegrationCommand<'task.create'>).payload.target], namespaces: [], operations: ['connection.discovery', 'task.create'], receivers: ['native-engine'], purposes: ['user-request'], maxGrantExpiresAt: pairingNow + 86400000, expiresAt: pairingNow + 600000, nonce: 'golden-nonce', strongAuthRef: 'original-strong-auth-session' }, gatewayKey, hostKey);
const pairingBody = { format: 'anyvia.integration.pairing-approval/1' as const, contractVersion: INTEGRATION_CONTRACT_VERSION, schemaDigest, fixturesDigest: d, inviteId: pairingInvite.inviteId, inviteDigest: integrationDigest(pairingInvite), connectionId: pairingInvite.connectionId, connectionEpoch: pairingInvite.connectionEpoch, tenantId: pairingInvite.tenantId, actorId: pairingInvite.actorId, deviceId: pairingInvite.deviceId, hostId: pairingInvite.hostId, octodeskInstanceId: pairingInvite.octodeskInstanceId, instanceFingerprint: pairingInvite.instanceFingerprint, hostFingerprint: pairingInvite.hostFingerprint, credentialId: pairingInvite.connectionId, publicKey: publicPem(instanceKey), grantRef: pairingInvite.grantRef, grantExpiresAt: pairingNow + 3600000, approvedAt: pairingNow + 1000, operations: pairingInvite.operations, workspaces: pairingInvite.workspaces, namespaces: [], receivers: pairingInvite.receivers, purposes: pairingInvite.purposes };
Object.assign(vectors, { pairing: { meaning: 'PUBLIC_SYNTHETIC_SIGNING_CONTEXT_NOT_AN_INSTALLATION', now: pairingNow + 2000, originalGrantExpiresAt: pairingInvite.maxGrantExpiresAt, pinnedInstanceKey: publicPem(instanceKey), pinnedHostKey: publicPem(hostKey), pinnedGatewayKey: publicPem(gatewayKey), invite: pairingInvite, approval: signIntegrationPairingApproval(pairingBody, instanceKey), negative: [
  { reason: 'scope_expansion', approval: signIntegrationPairingApproval({ ...pairingBody, purposes: ['unrequested-purpose'] }, instanceKey) },
  { reason: 'grant_expansion', approval: signIntegrationPairingApproval({ ...pairingBody, grantExpiresAt: pairingInvite.maxGrantExpiresAt + 1 }, instanceKey) },
  { reason: 'wrong_host', approval: signIntegrationPairingApproval({ ...pairingBody, hostId: 'another-host' }, instanceKey) },
  { reason: 'expired_invitation_at_approval', approval: signIntegrationPairingApproval({ ...pairingBody, approvedAt: pairingInvite.expiresAt + 1 }, instanceKey) },
] } });
const catalogReceipt=(vectors as unknown as {catalogReceipt:{result:unknown;resultDigest:string|null}}).catalogReceipt;catalogReceipt.resultDigest=integrationDigest(catalogReceipt.result);
const fullReceipt=(vectors as unknown as {catalogReceipt:Parameters<typeof integrationReceiptDigest>[0]}).catalogReceipt;
Object.assign(vectors,{namespaceTarget:integrationNamespaceTargetFixtures(requests,pairingInvite,{gateway:gatewayKey,host:hostKey,instance:instanceKey},pairingNow)});
Object.assign(vectors,{receiptIdentity:{full:fullReceipt,minimal:integrationMinimalReceipt(fullReceipt),digest:integrationReceiptDigest(fullReceipt)}});
Object.assign(vectors,{memorySource:memorySourceFixtures(schemaDigest,1792648800000)});
Object.assign(vectors,{memoryLifecycle:memoryLifecycleFixtures(schemaDigest,1792648800000)});
Object.assign(vectors,{memoryTransport:memorySourceTransportFixtures(schemaDigest,1792648800000)});
const privateMemory=memoryPrivateFixtures(schemaDigest,1792648800000);Object.assign(vectors,{memoryPrivate:privateMemory,memoryPrivateCompatibility:memoryPrivateCompatibilityFixtures(privateMemory)});
Object.assign(vectors,{memoryNativeScope:memoryNativeScopeFixtures(schemaDigest,1792648800000,requests)});
Object.assign(vectors,{strongAuthentication:integrationStrongAuthenticationFixtures(schemaDigest,1792648800000,requests)});
Object.assign(vectors,{sourceWriters:writerVectors});
Object.assign(vectors,{memoryWorkspaceRead:memoryWorkspaceReadFixtures(schemaDigest,1792648800000),artifactSource:artifactSourceFixtures(schemaDigest,1792648800000)});
Object.assign(vectors,{memoryCompiler:memoryCompilerFixtures(schemaDigest,1792648800000,requests)});
const modelReceiver=privateMemory.uses.find(use=>use.use==='model_send')!.receiver;
if(modelReceiver.subject.kind!=='native'||modelReceiver.binding.kind!=='native_model')throw Error('PUBLIC model fixture');
const modelRoute={kind:'model_route',format:'anyvia.integration.model-route/1',instanceId:modelReceiver.subject.instanceId,instanceFingerprint:modelReceiver.subject.instanceFingerprint,target:modelReceiver.subject.workspace,observedAt:1792648800000,state:'ready',reasonCode:null,receiver:modelReceiver,...integrationModelFamilyFromEndpoint({engine:modelReceiver.binding.target.engine,protocol:'https:',hostname:'api.deepseek.com',endpointBinding:modelReceiver.binding.target.endpointBinding})};
Object.assign(vectors,{modelRoute:{meaning:'PUBLIC_SYNTHETIC_ROUTE_NOT_NATIVE_CONFIGURATION',ready:modelRoute,unavailable:{...modelRoute,state:'unavailable',reasonCode:'MODEL_NOT_CONFIGURED',receiver:null,modelFamily:'unknown',familyEvidence:{kind:'unverified',reasonCode:'MODEL_NOT_CONFIGURED'}},verifyAt:1792648803000}});
const authority=privateMemory.authorities[0]!,authorityReceipts=(['import','rotate','revoke']as const).map((action,index)=>{
  const registration={...structuredClone(authority.registration),revision:String(index+1)};
  if(index>0)registration.keys=[{...registration.keys[0]!,revokedAt:1792648800000},{...privateMemory.authorities[1]!.registration.keys[0]!,kid:'PUBLIC-source-A-rotated-key'}];
  const policyDigest=integrationMemoryAuthorityPolicyDigest(registration);
  return signIntegrationMemoryAuthorityReceipt({format:'anyvia.integration.memory-authority-receipt/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest,receiptId:'PUBLIC-native-authority-receipt-'+action,operationId:'PUBLIC-native-authority-operation-'+action,payloadDigest:integrationDigest({action,policyDigest,previousRevision:index?String(index):null}),action,instanceId:authority.approval.octodeskInstanceId,instanceFingerprint:authority.approval.instanceFingerprint,connectionId:authority.approval.connectionId,connectionEpoch:authority.approval.connectionEpoch,previousRevision:index?String(index):null,state:action==='revoke'?'revoked':'active',registration,policyDigest,operatorAuthorization:{id:'PUBLIC-native-consumed-confirmation-'+action,assurance:'native_confirmation',nativeBindingDigest:'PUBLIC-original-native-confirmation-digest-'+action},committedAt:1792648801000},memorySourceTransportFixtureKey('native'));
});
const authorityState={kind:'memory_source_authority',sourceAuthorityId:authority.registration.issuerAuthorityId,state:'active',instanceId:authority.approval.octodeskInstanceId,instanceFingerprint:authority.approval.instanceFingerprint,connectionId:authority.approval.connectionId,connectionEpoch:authority.approval.connectionEpoch,observedAt:1792648802000,receipt:authorityReceipts[1]};
Object.assign(vectors,{memoryAuthority:{meaning:'PUBLIC_SYNTHETIC_NATIVE_OPERATOR_NOT_ACTUAL_UI_OR_UV',receipts:authorityReceipts,state:authorityState,notRegistered:{...authorityState,state:'not_registered',receipt:null},verifyAt:1792648803000}});
Object.assign(vectors,{pairingDisposition:integrationPairingDispositionFixtures(pairingInvite,instanceKey)});
capabilities.fixturesDigest = integrationFixturesDigest({ 'golden.json': vectors });
const output=join(root,'protocol/fixtures/integration/golden.json'),expected=JSON.stringify(vectors,null,2)+'\n';
if(process.argv.includes('--check')){if(readFileSync(output,'utf8')!==expected)throw Error('Integration generated fixture drift');}else writeFileSync(output,expected);
console.log(JSON.stringify({ schemaDigest, requests: requests.length }));
