import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { decodeIntegrationCommand, decodeIntegrationReceipt, decodeIntegrationEvent, decodeIntegrationSnapshot, decodeIntegrationCapabilities, decodeHost2Envelope, type IntegrationCommand } from '../protocol/src/integration.js';
import { integrationPayloadDigest, signHost2Ticket, verifyHost2Ticket, integrationContentDigest, memoryPacketDigest, assertMemoryPacket, assertIntegrationRecoveryStatus, assertMemoryPacketWatermarks } from '../protocol/src/integration-digest.js';
import { decodeTicket } from '../protocol/src/host.js';
const vectors = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8'));
const commandSchema = JSON.parse(readFileSync(new URL('../protocol/docs/contracts/integration/command.schema.json', import.meta.url), 'utf8'));
describe('integration 1 frozen wire contract', () => {
  it('validates every operation with the strict runtime decoder and canonical target/scope digest', () => {
    expect(vectors.requests).toHaveLength(104);
    const operations = vectors.requests.map((request:{operation:string})=>request.operation);
    expect(new Set(operations).size).toBe(104);
    expect([...operations].sort()).toEqual([...commandSchema.properties.operation.enum].sort());
    for(const operation of ['memory.resolveRecipients','memory.resolveProposalTarget','memory.compileProposal','memory.prepareProposal','memory.submitPreparedProposal','memory.getPreparedProposal','results.prepareExport','results.readExport','results.validateExport','results.getExport'])expect(operations).toContain(operation);
    for (const request of vectors.requests) {
      expect(decodeIntegrationCommand(request)).toEqual(request);
      expect(integrationPayloadDigest(request)).toBe(request.payloadDigest);
      expect(() => decodeIntegrationCommand({ ...request, injected: true })).toThrow();
      expect(() => decodeIntegrationCommand({ ...request, payload: { ...request.payload, injected: true } })).toThrow();
    }
  });
  it('rejects unknown major, operation, namespace mapping and incomplete payloads', () => {
    const command = vectors.requests[0];
    for (const patch of [{ protocolVersion: 'anyvia.integration/9' }, { contractVersion: '2.0.0' }, { operation: 'shell.execute' }, { tenantId: null }, { expectedRevision: 1 }]) expect(() => decodeIntegrationCommand({ ...command, ...patch })).toThrow();
    const query = vectors.requests.find((r: IntegrationCommand) => r.operation === 'memory.query');
    expect(() => decodeIntegrationCommand({ ...query, payload: { ...query.payload, namespace: { ...query.payload.namespace, scopeLabel: 'account' } } })).toThrow();
    expect(() => decodeIntegrationCapabilities({ ...vectors.capabilities, namespaces: [{ ...query.payload.namespace, scopeLabel: 'org' }] })).toThrow();
    const used = vectors.requests.find((r: IntegrationCommand) => r.operation === 'memory.contextReceipt');
    expect(() => decodeIntegrationCommand({ ...used, payload: { ...used.payload, state: 'used' } })).toThrow();
  });
  it('requires resumable bounded history and artifact manifest queries',()=>{
    for(const operation of ['task.history','session.history','loop.iterations','loop.checkpoints','schedule.history','schedule.missed','artifacts.manifest']){
      const c=vectors.requests.find((r:IntegrationCommand)=>r.operation===operation);
      expect(c.payload).toEqual({cursor:null,limit:100});
      for(const payload of [{},{cursor:null},{cursor:null,limit:101},{cursor:0,limit:1},{cursor:null,limit:1,offset:1}])expect(()=>decodeIntegrationCommand({...c,payload})).toThrow();
      expect(()=>decodeIntegrationCommand({...c,payload:{cursor:'source-bound-opaque-cursor',limit:1}})).not.toThrow();
    }
  });
  it('binds Memory invalidations to the full original namespace and requires append budgets',()=>{
    for(const operation of ['replication.tombstone','replication.permissionInvalidation']){
      const c=vectors.requests.find((r:IntegrationCommand)=>r.operation===operation);
      expect(c.payload.namespace.namespaceId).toBe('opaque-original-namespace');
      expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,namespace:null}})).toThrow();
      expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,entityType:'task'}})).toThrow();
      expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,entityType:'task',namespace:null}})).not.toThrow();
    }
    for(const operation of ['task.append','session.append']){const c=vectors.requests.find((r:IntegrationCommand)=>r.operation===operation);const {budget:_budget,...payload}=c.payload;void _budget;expect(()=>decodeIntegrationCommand({...c,payload})).toThrow();}
  });
  it('validates receipt/event/snapshot/capabilities and rejects host1/host2 confusion', () => {
    decodeIntegrationReceipt(vectors.receipt); decodeIntegrationEvent(vectors.event); decodeIntegrationSnapshot(vectors.snapshot); decodeIntegrationCapabilities(vectors.capabilities);
    for (const result of [123, 'not a schedule', { secret: 'unscoped metadata' }]) expect(() => decodeIntegrationReceipt({ ...vectors.receipt, result })).toThrow();
    expect(() => decodeIntegrationReceipt({ ...vectors.receipt, deliveryState: 'rejected', executionState: 'succeeded', evidenceDigest: null })).toThrow();
    const frame = { protocol: 'anyvia.host/2', encoding: 'anyvia-json/1', connectionEpoch: '1', stream: { id: 's', epoch: '1', sequence: '1' }, effectId: 'e', ticket: null, kind: 'command', body: vectors.requests[0] };
    decodeHost2Envelope(frame);
    expect(() => decodeHost2Envelope({ ...frame, protocol: 'anyvia.host/1' })).toThrow();
    expect(() => decodeHost2Envelope({ ...frame, body: { ...frame.body, payload: { injected: true } } })).toThrow();
    expect(() => decodeTicket(frame)).toThrow();
  });
  it('requires separate operation billing and refuses invented final or nonzero rejected charges',()=>{
    const {operationUsage:_usage,...missing}=vectors.receipt;void _usage;expect(()=>decodeIntegrationReceipt(missing)).toThrow();
    expect(()=>decodeIntegrationReceipt({...vectors.receipt,operationUsage:{...vectors.receipt.operationUsage,billingFinal:true}})).toThrow();
    const rejected={...vectors.receipt,deliveryState:'rejected',executionState:null,operationUsage:{costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:vectors.receipt.evidenceDigest}};
    expect(()=>decodeIntegrationReceipt(rejected)).not.toThrow();expect(()=>decodeIntegrationReceipt({...rejected,operationUsage:{...rejected.operationUsage,observedCostMicros:'1'}})).toThrow();
  });
  it('requires a stable trusted template for events and binds each event to its source watermark',()=>{
    const c=structuredClone(vectors.requests.find((r:IntegrationCommand)=>r.operation==='schedule.create'));
    c.payload.schedule.trigger={kind:'event',source:'registered-calendar',ruleId:'rule-a',ruleRevision:'1',effectiveWatermark:'7',debounceMs:1000,maxPerMinute:1,maxCausalDepth:1};
    c.payload.schedule.template.trustedTemplateId='calendar-meeting-prep';
    expect(()=>decodeIntegrationCommand(c)).not.toThrow();
    expect(()=>decodeIntegrationCommand({...c,payload:{schedule:{...c.payload.schedule,template:{...c.payload.schedule.template,trustedTemplateId:null}}}})).toThrow();
    const fire=vectors.requests.find((r:IntegrationCommand)=>r.operation==='schedule.fireOccurrence'),cause={kind:'trusted_event',source:'registered-calendar',ruleId:'rule-a',eventId:'event-a',sourceWatermark:'8',causationId:'cause-a',causalDepth:0};
    expect(()=>decodeIntegrationCommand({...fire,payload:{...fire.payload,cause}})).not.toThrow();
    const {sourceWatermark:_watermark,...missing}=cause;void _watermark;
    for(const invalid of [missing,{...cause,sourceWatermark:8},{...cause,sourceWatermark:'08'}])expect(()=>decodeIntegrationCommand({...fire,payload:{...fire.payload,cause:invalid}})).toThrow();
  });
  it('signs bounded Host2 tickets and rejects unknown issuer or tampering', () => {
    const keys = generateKeyPairSync('ed25519');
    const c = vectors.requests[0];
    const ticket = { format: 'anyvia.host.ticket/2' as const, effectId: 'effect', origin: { kind: 'personal_dispatch' as const, id: 'dispatch' }, tenantId: c.tenantId, actorId: c.actorId, deviceId: c.deviceId, hostId: c.hostId, connectionId: c.connectionId, connectionEpoch: c.connectionEpoch, octodeskInstanceId: c.octodeskInstanceId, workspaceId: c.workspaceId, operationId: c.operationId, grantRef: c.grantRef, authorityEpoch: c.authorityEpoch, commandDigest: c.payloadDigest, bindingDigest: c.schemaDigest, issuedAt: 1000, expiresAt: 11000 };
    const signed = signHost2Ticket(ticket, 'issuer', keys.privateKey);
    expect(verifyHost2Ticket(signed, new Map([['issuer', keys.publicKey]]))).toEqual(ticket);
    expect(() => verifyHost2Ticket(signed, new Map())).toThrow();
    expect(() => signHost2Ticket({ ...ticket, expiresAt: 11001 }, 'issuer', keys.privateKey)).toThrow();
  });
  it('describes native catalogs with missing configuration and strict readiness', () => {
    decodeIntegrationReceipt(vectors.catalogReceipt);
    expect(vectors.catalogReceipt.result.agents[0].modelId).toBeNull();
    const contradictory = structuredClone(vectors.catalogReceipt);
    contradictory.result.agents[0].availability.ready = true;
    expect(() => decodeIntegrationReceipt(contradictory)).toThrow();
    const unknown = structuredClone(vectors.catalogReceipt);
    unknown.result.agents[0].arbitraryModelKey = 'forbidden';
    expect(() => decodeIntegrationReceipt(unknown)).toThrow();
  });
  it('keeps business digest stable across RPC ID/deadline changes but binds actor/target/operation', () => {
    const c = vectors.requests[0];
    expect(integrationPayloadDigest({ ...c, deadline: c.deadline - 1 })).toBe(c.payloadDigest);
    for (const patch of [{ actorId: 'other' }, { workspaceId: 'other' }, { objectId: 'other' }, { operation: 'task.get' }]) expect(integrationPayloadDigest({ ...c, ...patch })).not.toBe(c.payloadDigest);
  });
  it('requires source-owned schedule boundaries and refuses a boundary supplied for the native authority',()=>{
    const c=structuredClone(vectors.requests.find((r:IntegrationCommand)=>r.operation==='schedule.transferPrepare'));
    expect(c.payload.sourceBoundary.sourceRevision).toBe(vectors.scheduleTransfer.fence.sourceRevision);
    expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,sourceBoundary:null}})).toThrow();
    expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,from:'octodesk',to:'anyvia'}})).toThrow();
    expect(()=>decodeIntegrationCommand({...c,payload:{...c.payload,from:'octodesk',to:'anyvia',sourceBoundary:null}})).not.toThrow();
  });
  it('pairs Memory entries by full namespace identity and validates every content/egress decision', () => {
    const base = vectors.requests.find((r: IntegrationCommand) => r.operation === 'memory.get').payload.record;
    const records = ['namespace-a', 'namespace-b'].map((namespaceId, index) => ({ ...base, recordId: 'same-native-id', namespace: { ...base.namespace, namespaceId }, contentDigest: integrationContentDigest('content-' + index), expiresAt: 1893456000000 }));
    const entries = records.map((r, i) => ({ ownerSystem: r.ownerSystem, namespaceId: r.namespace.namespaceId, recordId: r.recordId, revision: r.revision, contentDigest: r.contentDigest, content: 'content-' + i, deliveryId: 'delivery-' + i, authorizationRef: 'source-grant-' + i, sourceAccessRef:r.ownerSystem==='anyvia'?'PUBLIC-original-source-access-handle-'+i:null,allowHostTransfer: true, allowModelSend: true }));
    const packet = { packetId: 'packet', records, entries, recipient: base.recipient, purpose: base.purpose, processingLocation: base.processingLocation, expiresAt: 1893456000000, deletionEpoch: base.deletionEpoch, contentDigest: '' };
    packet.contentDigest = memoryPacketDigest(packet);
    expect(() => assertMemoryPacket(packet, 1792648800000)).not.toThrow();
    const missingSource=structuredClone(packet);missingSource.entries[0]!.sourceAccessRef=base.ownerSystem==='anyvia'?null:'PUBLIC-unexpected-source-handle';missingSource.contentDigest=memoryPacketDigest(missingSource);
    expect(()=>assertMemoryPacket(missingSource,1792648800000)).toThrow('AUTH_REVOKED');
    const forbidden = structuredClone(packet); forbidden.entries[1]!.allowModelSend = false; forbidden.contentDigest = memoryPacketDigest(forbidden);
    expect(() => assertMemoryPacket(forbidden, 1792648800000)).toThrow();
    const duplicate = structuredClone(packet); duplicate.entries[1] = duplicate.entries[0]!; duplicate.contentDigest = memoryPacketDigest(duplicate);
    expect(() => assertMemoryPacket(duplicate, 1792648800000)).toThrow();
    expect(() => decodeIntegrationReceipt({ ...vectors.receipt, result: { kind: 'packet', packet, state: 'used', nativeRunId: null, engineEvidenceDigest: null, injectedRecords: [] } })).toThrow();
    expect(() => decodeIntegrationReceipt({ ...vectors.receipt, result: { kind: 'operation', operationId: 'op', payloadDigest: vectors.receipt.payloadDigest, deliveryState: 'rejected', executionState: 'succeeded', revision: '1', nativeIds: vectors.receipt.nativeIds, evidenceDigest: null } })).toThrow();
  });
  it('keeps fresh namespace deletion heads separate from global recovery floors',()=>{
    const status=structuredClone(vectors.requests.find((r:IntegrationCommand)=>r.operation==='replication.recoveryStatus').payload),now=status.recovery.observedAt;
    expect(()=>assertIntegrationRecoveryStatus(status,now)).not.toThrow();
    expect(()=>assertIntegrationRecoveryStatus(status,now+60000)).toThrow('RESTORE_QUARANTINED');
    const base=vectors.requests.find((r:IntegrationCommand)=>r.operation==='memory.get').payload.record,head=status.namespaceWatermarks[0];
    const record={...base,ownerSystem:head.namespace.ownerSystem,namespace:head.namespace,deletionEpoch:head.deletionEpoch,contentDigest:integrationContentDigest('authorized source text')};
    const packet={packetId:'fresh-packet',records:[record],entries:[{ownerSystem:record.ownerSystem,namespaceId:record.namespace.namespaceId,recordId:record.recordId,revision:record.revision,contentDigest:record.contentDigest,content:'authorized source text',deliveryId:'original-delivery',authorizationRef:'original-source-grant',sourceAccessRef:'PUBLIC-original-source-access-handle',allowHostTransfer:true,allowModelSend:true}],recipient:record.recipient,purpose:record.purpose,processingLocation:record.processingLocation,expiresAt:record.expiresAt,deletionEpoch:record.deletionEpoch,contentDigest:''};packet.contentDigest=memoryPacketDigest(packet);
    status.minimumDeletionEpoch='9999';expect(()=>assertMemoryPacketWatermarks(packet,status,now)).not.toThrow();
    status.namespaceWatermarks=[];expect(()=>assertMemoryPacketWatermarks(packet,status,now)).toThrow('AUTH_REVOKED');
    status.namespaceWatermarks=[{...head,deletionEpoch:'5'}];expect(()=>assertMemoryPacketWatermarks(packet,status,now)).toThrow('AUTH_REVOKED');
    status.namespaceWatermarks=[head,head];expect(()=>assertIntegrationRecoveryStatus(status,now)).toThrow('RESTORE_QUARANTINED');
  });
});
