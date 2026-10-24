import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { executionFixture, fixtureScope, fixtureTime } from './multi-device-fixture.js';
import { ScopedPayloadEncryption } from '../apps/gateway/src/adapters/scoped-vault.js';
import { IntegrationExecutionTransactions } from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import { IntegrationReplication } from '../apps/gateway/src/modules/execution/application/integration-replication.js';
import { integrationDigest, integrationBindingDigest, integrationPayloadDigest, signHost2Ticket,integrationContentDigest,integrationMinimalReceipt } from '../protocol/src/integration-digest.js';
import type { IntegrationCommand, IntegrationEvent, IntegrationReceipt } from '../protocol/src/integration.js';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {executionUpgrade1To2} from '../apps/gateway/src/adapters/execution-schema.js';
import {registerIntegrationFixture} from './integration-directory-fixture.js';
const f = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8'));
it('settles original operation costs once, rejects foreign epochs and retains minimal receipts while the execution vault is locked',async()=>{
  const fixture=await executionFixture(),scope=fixtureScope(),host={...scope,actor:'node-a',device:null,service:true};
  const service=new IntegrationExecutionTransactions(fixture.database,new ScopedPayloadEncryption(fixture.keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)});
  try{
    const configured=await registerIntegrationFixture(fixture),refs={...configured.refs,personalDispatchId:'op-create'};
    const usage=(cost:string)=>({costState:'observed' as const,tokens:'10',estimatedCostMicros:null,observedCostMicros:cost,billingFinal:true,evidenceDigest:integrationDigest(['PUBLIC billing fixture',cost])});
    const create={...configured.command,operationId:'create-original'};create.payload.budget.maxCostMicros='100';create.payloadDigest=integrationPayloadDigest(create);
    const first=await service.enqueue(scope,create,refs);await service.offer(host,'node-a');
    const result:IntegrationReceipt['result']={kind:'entity',entity:{entityType:'task',id:'same-native-task',revision:'1',nativeIds:f.receipt.nativeIds,updatedAt:fixtureTime,state:'succeeded',progress:{phase:'done',completed:null,total:null,updatedAt:fixtureTime,stale:false,summary:'PUBLIC fixture content requiring erasure'},usage:usage('20'),verificationState:'not_checked',continuationOf:null,contextId:'native-context',operationIds:[create.operationId],artifactRefs:[],approvalRefs:[],memoryPacketRefs:[],checkpoint:null,stopUnconfirmed:false}};
    const final:IntegrationReceipt={...f.receipt,tenantId:create.tenantId,actorId:create.actorId,connectionId:create.connectionId,connectionEpoch:create.connectionEpoch,operationId:create.operationId,operation:create.operation,payloadDigest:create.payloadDigest,revision:'1',executionState:'succeeded',operationUsage:usage('20'),result,resultDigest:integrationDigest(result)};
    await expect(service.receipt(host,'node-a',first.effectId,{...final,connectionEpoch:'2'})).rejects.toThrow('RECEIPT_CONFLICT');expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_receipts').get()).toEqual({n:0});
    await service.receipt(host,'node-a',first.effectId,final);await service.receipt(host,'node-a',first.effectId,integrationMinimalReceipt(final));
    await service.receipt(host,'node-a',first.effectId,{...final,revision:'2'});
    expect(JSON.parse((fixture.raw.prepare('SELECT data FROM collaboration_tasks WHERE id=?').get(first.effectId) as {data:string}).data)).toMatchObject({billing:'observed',observed_cost_micros:'20'});
    const control={...create,operationId:'cancel-original',operation:'task.cancel',objectId:'same-native-task',expectedRevision:'1',payload:{reason:'PUBLIC verified native stop fixture'}} as IntegrationCommand<'task.cancel'>;control.payloadDigest=integrationPayloadDigest(control);
    const second=await service.enqueue(scope,control,{...refs,personalDispatchId:'op-cancel'});await service.offer(host,'node-a');
    await service.receipt(host,'node-a',second.effectId,{...final,operationId:control.operationId,operation:control.operation,payloadDigest:control.payloadDigest,executionState:'cancelled',operationUsage:usage('0')});
    const forget={...create,operationId:'forget-original',operation:'memory.forget',payload:f.requests.find((c:IntegrationCommand)=>c.operation==='memory.forget').payload} as IntegrationCommand<'memory.forget'>;forget.payloadDigest=integrationPayloadDigest(forget);
    const third=await service.enqueue(scope,forget,{...refs,personalDispatchId:'op-forget'});await service.offer(host,'node-a');
    const tombstone:IntegrationReceipt['result']={kind:'entity',entity:{entityType:'tombstone',id:'forget-proof',revision:'1',nativeIds:f.receipt.nativeIds,updatedAt:fixtureTime,objectType:'memory',objectId:'original-record',deletionEpoch:'2',reason:'',namespace:forget.payload.namespace}};
    await service.receipt(host,'node-a',third.effectId,{...final,operationId:forget.operationId,operation:forget.operation,payloadDigest:forget.payloadDigest,operationUsage:usage('0'),result:tombstone,resultDigest:integrationDigest(tombstone)});
    expect(await service.queries(host,'node-a')).toHaveLength(0);
    const fourthCommand={...create,operationId:'rejected-original'};fourthCommand.payloadDigest=integrationPayloadDigest(fourthCommand);const fourth=await service.enqueue(scope,fourthCommand,{...refs,personalDispatchId:'op-rejected'});await service.offer(host,'node-a');
    await fixture.database.transact(scope,{reads:[{name:'v',table:'vaults',where:{id:'private:alice'}}],apply:rows=>({result:null,writes:[{table:'vaults',expectedRevision:'1',value:{...rows.get('v')![0]!,revision:'2',locked:true}}]})});fixture.keys.lock({tenant:scope.tenant,owner:scope.actor,vault:'private:alice'});
    await service.receipt(host,'node-a',fourth.effectId,{...final,operationId:fourthCommand.operationId,payloadDigest:fourthCommand.payloadDigest,deliveryState:'rejected',executionState:null,operationUsage:usage('0'),result:null,resultDigest:null});
    const retained=await service.personalReceipts(host,'node-a');expect(retained).toHaveLength(5);expect(retained.every(r=>r.receipt.result===null&&r.receipt.reason==='')).toBe(true);
    const ledger=fixture.raw.prepare("SELECT data FROM collaboration_budgets WHERE id='budget-a'").get() as {data:string};expect(JSON.parse(ledger.data)).toMatchObject({cost_reserved_micros:'0',cost_settled_micros:'20'});
    expect(JSON.stringify(fixture.raw.prepare('SELECT data FROM collaboration_receipts').all())).not.toContain('PUBLIC fixture content requiring erasure');
  }finally{await fixture.close();}
});
it('uses the original Execution effect and keeps unknown reserved until exactly one native receipt', async () => {
  const fixture = await executionFixture();
  try {
    const scope = fixtureScope();
    const configured=await registerIntegrationFixture(fixture);
    const service = new IntegrationExecutionTransactions(fixture.database, new ScopedPayloadEncryption(fixture.keys), { digest: integrationDigest, binding: integrationBindingDigest, sign: t => signHost2Ticket(t, 'key-a', fixture.signing.privateKey) });
    const command: IntegrationCommand = configured.command;
    command.payloadDigest = integrationPayloadDigest(command);
    const refs = configured.refs;
    const first = await service.enqueue(scope, command, refs);
    expect((await service.enqueue(scope, command, refs)).duplicate).toBe(true);
    await expect(service.enqueue(scope, { ...command, objectId: 'changed' }, refs)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toMatchObject({ n: 1 });
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_deliveries').get()).toMatchObject({ n: 0 });
    const host = { ...scope, actor: 'node-a', device: null, service: true };
    expect(await service.offer(host, 'node-a')).toHaveLength(1);
    expect(await service.offer(host, 'node-a')).toHaveLength(0);
    const receipt: IntegrationReceipt = { ...f.receipt, tenantId: command.tenantId, actorId: command.actorId, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, operationId: command.operationId, operation: command.operation, payloadDigest: command.payloadDigest, deliveryState: 'unknown', executionState: null, revision: '1', receivedAt: fixtureTime };
    await service.receipt(host, 'node-a', first.effectId, receipt);
    expect(await service.personalReceipts(host,'node-a')).toMatchObject([{effectId:first.effectId,dispatchId:refs.personalDispatchId,receipt:integrationMinimalReceipt(receipt)}]);
    await service.confirmPersonalReceipt(host,'node-a',first.effectId,'1');
    expect(await service.personalReceipts(host,'node-a')).toHaveLength(0);
    expect(fixture.raw.prepare('SELECT state FROM collaboration_tasks').get()).toMatchObject({state:'integration_unknown'});
    const confirmed = { ...receipt, revision: '2', deliveryState: 'accepted' as const, executionState: 'succeeded' as const, evidenceDigest: integrationDigest('native evidence') };
    await service.receipt(host, 'node-a', first.effectId, confirmed);
    await service.receipt(host, 'node-a', first.effectId, confirmed);
    await service.confirmPersonalReceipt(host,'node-a',first.effectId,'1'); // An old confirmation cannot consume the newer outbox entry.
    expect((await service.personalReceipts(host,'node-a'))[0]!.receipt.revision).toBe('2');
    await service.confirmPersonalReceipt(host,'node-a',first.effectId,'2');
    expect(await service.personalReceipts(host,'node-a')).toHaveLength(0);
    expect(await service.inspect(scope, command.operationId, command.connectionId)).toEqual(confirmed);
    const grants = await fixture.database.transact(scope, { readOnly: true, reads: [{ name: 'g', table: 'grants', where: { id: 'grant-a' } }], apply: rows => ({ result: rows.get('g')![0]!, writes: [] }) });
    expect(grants.calls_reserved).toBe('0'); expect(grants.calls_settled).toBe('1');
    expect(grants.cost_reserved_micros).toBe((command.payload as {budget:{maxCostMicros:string}}).budget.maxCostMicros);
    expect(fixture.raw.prepare('SELECT state FROM collaboration_tasks').get()).toMatchObject({state:'integration_accepted'});
    expect((await service.queries(host,'node-a'))).toHaveLength(1); // Native billing is still unknown.
    await expect(service.receipt(host, 'node-a', first.effectId, { ...confirmed, revision: '3', executionState: 'running' })).rejects.toThrow('RECEIPT_CONFLICT');
    // Recreate schema 1 by removing the additive metadata tables/index. Its
    // immutable native receipts and effect already exist in the real database.
    fixture.raw.exec('DROP TABLE collaboration_integration_receipt_outbox;DROP TABLE collaboration_integration_query_cursors;DROP INDEX integration_effect_query_scan;UPDATE collaboration_schema_version SET version=1');
    expect(()=>fixture.raw.transaction(()=>{fixture.raw.exec(executionUpgrade1To2('sqlite'));throw Error('interrupted migration');}).immediate()).toThrow('interrupted migration');
    expect(fixture.raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:1});
    expect(fixture.raw.prepare("SELECT 1 FROM sqlite_master WHERE name='collaboration_integration_receipt_outbox'").get()).toBeUndefined();
    expect(()=>new SqliteExecutionDatabase(fixture.raw)).toThrow('PROTOCOL_INCOMPATIBLE');
    new SqliteExecutionDatabase(fixture.raw,{migrate:true,wallClock:()=>fixtureTime});
    expect((await service.personalReceipts(host,'node-a')).map(r=>r.receipt.revision)).toEqual(['1','2']);
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    expect(()=>fixture.raw.prepare("UPDATE collaboration_receipts SET data=json_set(data,'$.phase','rewritten') WHERE phase='integration'").run()).toThrow('immutable_execution_identity');
  } finally { await fixture.close(); }
});
it('commits contiguous events, fences tombstones and atomically switches a complete pinned snapshot', async () => {
  const fixture = await executionFixture();
  let permission = 'permission-1';
  const replica = new IntegrationReplication(fixture.database, new ScopedPayloadEncryption(fixture.keys), integrationDigest, { assertCurrent: () => permission });
  const scope = fixtureScope(), connection = f.event.connectionId;
  const event = (sequence: number, patch: Partial<IntegrationEvent> = {}): IntegrationEvent => {
    const e = { ...structuredClone(f.event), tenantId: scope.tenant, eventId: 'event-' + sequence, sequence: String(sequence), ...patch };
    e.payloadDigest = integrationDigest(e.payload); return e;
  };
  try {
    await replica.ingest(scope, connection, [event(1)]);
    await expect(replica.ingest(scope, connection, [event(3)])).rejects.toThrow('CURSOR_EXPIRED');
    expect((await replica.view(scope, connection)).sequence).toBe('1');
    const tombstone = event(2, { entityType: 'tombstone', entityId: 'gone', deletionEpoch: '2', payload: { receipt: null, summary: 'Deleted', references: [], tombstone: true, entity: { entityType: 'tombstone', id: 'gone', revision: '1', nativeIds: f.receipt.nativeIds, updatedAt: fixtureTime, objectType: 'task', objectId: f.event.entityId, deletionEpoch: '2', reason: 'forgotten',namespace:null } } });
    await replica.ingest(scope, connection, [tombstone]);
    const base = { ...f.snapshot, tenantId: scope.tenant, snapshotId: 'snapshot-new', pages: 2, watermark: '2', deletionEpoch: '2', digest: integrationDigest([event(1), tombstone]) };
    expect((await replica.snapshotPage(scope, connection, { ...base, page: 0, next: 'page-1', items: [event(1)] })).complete).toBe(false);
    await expect(replica.snapshotPage(scope, connection, { ...base, streamId: 'other-stream', items: [tombstone], page: 1, next: null })).rejects.toThrow('INVALID_REQUEST');
    expect((await replica.snapshotPage(scope, connection, { ...base, page: 1, next: null, items: [tombstone] })).complete).toBe(true);
    expect((await replica.view(scope, connection)).tombstones['task:' + f.event.entityId]).toBeDefined();
    permission = 'permission-2'; await expect(replica.view(scope, connection)).rejects.toThrow('AUTH_REVOKED');
  } finally { await fixture.close(); }
});

it('keeps colliding Memory record IDs separate and clears controlled history and staged snapshots on forget',async()=>{
  const fixture=await executionFixture(),scope=fixtureScope(),connection=f.event.connectionId;
  const replica=new IntegrationReplication(fixture.database,new ScopedPayloadEncryption(fixture.keys),integrationDigest,{assertCurrent:()=> 'fixed-original-permission'});
  const ref=f.requests.find((r:{operation:string})=>r.operation==='memory.get').payload.record;
  const namespaces=['opaque-A','opaque-B'].map(namespaceId=>({...ref.namespace,namespaceId}));
  const memory=(sequence:number,index:number):IntegrationEvent=>{const content='PUBLIC Memory '+index,namespace=namespaces[index]!,entity={entityType:'memory' as const,id:'same-record-id',revision:'1',nativeIds:f.receipt.nativeIds,updatedAt:fixtureTime,record:{...ref,recordId:'same-record-id',namespace,contentDigest:integrationContentDigest(content)},content,lineageRefs:[],state:'active' as const,proposalRevision:null,propagation:'confirmed' as const};const e={...f.event,tenantId:scope.tenant,eventId:'memory-'+index,sequence:String(sequence),entityType:'memory' as const,entityId:entity.id,entityRevision:entity.revision,visibilityScope:[namespace],payload:{receipt:null,entity,summary:content,references:[],tombstone:false}};e.payloadDigest=integrationDigest(e.payload);return e;};
  try{
    await replica.ingest(scope,connection,[memory(1,0),memory(2,1)]);
    expect(Object.values((await replica.view(scope,connection)).entities)).toHaveLength(2);
    const staging={...f.snapshot,tenantId:scope.tenant,snapshotId:'partially-downloaded-old',pages:2,page:0,watermark:'2',next:'page-two',items:[memory(1,0)],digest:integrationDigest([memory(1,0),memory(2,1)])};
    await replica.snapshotPage(scope,connection,staging);
    const forgotten:IntegrationEvent={...f.event,tenantId:scope.tenant,eventId:'forget-A',sequence:'3',entityType:'tombstone',entityId:'delete-A',entityRevision:'2',deletionEpoch:'2',visibilityScope:[namespaces[0]!],payloadDigest:'',payload:{receipt:null,entity:{entityType:'tombstone',id:'delete-A',revision:'2',nativeIds:f.receipt.nativeIds,updatedAt:fixtureTime,objectType:'memory',objectId:'same-record-id',namespace:namespaces[0]!,deletionEpoch:'8',reason:'Original scoped forget'},summary:'',references:[],tombstone:true}};forgotten.payloadDigest=integrationDigest(forgotten.payload);
    expect((await replica.ingest(scope,connection,[forgotten])).snapshotRequired).toBe(true);
    const after=await replica.view(scope,connection);expect(after.staging).toBeNull();expect(Object.values(after.entities)).toHaveLength(1);expect(Object.values(after.entities)[0]).toMatchObject({record:{namespace:namespaces[1]}});expect(JSON.stringify(after.history)).not.toContain('PUBLIC Memory 0');expect(JSON.stringify(after.history)).toContain('PUBLIC Memory 1');
    const late=memory(4,0);late.eventId='late-A';await replica.ingest(scope,connection,[late]);expect(Object.values((await replica.view(scope,connection)).entities)).toHaveLength(1);
  }finally{await fixture.close();}
});
