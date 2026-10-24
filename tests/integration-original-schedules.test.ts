import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import type {IntegrationSchedule,IntegrationPayloads} from '../protocol/src/integration.js';
import type {IntegrationReceipt} from '@anyvia/contracts/integration';
import {IntegrationSchedules} from '../apps/gateway/src/modules/execution/application/integration-schedules.js';
import {PersonalIntegrationSchedules} from '../apps/gateway/src/adapters/sqlite/personal-integration-schedules.js';
import {PersonalIntegrationScheduleExecution} from '../apps/gateway/src/gateway/personal-integration-schedule-execution.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

// Actual isolated Original SQLite/Dispatch/Execution, synthetic identity and
// directory facts. No Native service, model, physical UV or joint acceptance.
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
async function fixture(now:()=>number=()=>fixtureTime){
 const f=await originalExecutionFixture(fixtureTime,['schedule.fireOccurrence','schedule.history'],now);
 const actorScope=structuredClone(f.actor.scope);delete actorScope.session;
 const actor={...structuredClone(f.actor),scope:actorScope,originalScopeGrantId:f.grant.id};
 const identities={assertCurrent:vi.fn()},policy={assertCurrent:()=>{},assertReplay:()=>{throw Error('PUBLIC replay requires its own Original approval');},assertEvent:()=>{throw Error('PUBLIC event requires its own Original registration');}};
 const repository=new PersonalIntegrationSchedules(f.db,f.vault,actor,f.connection.connectionId,()=>identities.assertCurrent(),now);
 const definition:IntegrationSchedule={...vectors.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,
  scheduleId:'PUBLIC-logical-schedule',revision:'1',authority:'anyvia',authorityEpoch:'1',target:f.connection.manifest.workspaces[0]!,
  scopeGrantRef:f.grant.id,startsAt:fixtureTime-1000,endsAt:fixtureTime+60000,trigger:{kind:'once',at:fixtureTime},
  enabled:true,ttlMs:30000,overlap:'forbid',maxConcurrent:1,budget:{...(f.draft('PUBLIC-budget').payload as IntegrationPayloads['task.create']).budget,maxCostMicros:'100'}};
 const source={operationId:'PUBLIC-observed-create',receiptDigest:integrationDigest('PUBLIC synthetic Native schedule entity'),receiptRevision:'1',nativeScheduleId:'PUBLIC/native/schedule/😀',connectionEpoch:'1',scopeGrantId:f.grant.id,definitionDigest:integrationDigest(definition),nativeState:'active' as const};
 repository.observeDefinition(definition,'active',source);
 const execution=new PersonalIntegrationScheduleExecution(actor,f.connection.connectionId,repository,identities,f.intents,f.commands,policy,now);
 const service=new IntegrationSchedules(repository,execution,integrationDigest,now);
 return{...f,transactions:f.execution,actor,repository,definition,source,execution,service,identities,policy};
}
it('joins the Original intent and occurrence handoff, preserving separate logical and Native IDs',async()=>{
 const f=await fixture(),enqueue=vi.spyOn(f.execution,'submit');
 try{
  await f.service.tick();const row=(await f.service.list())[0]!,occurrence=Object.values(row.occurrences)[0]!;
  const original=f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId)!;
  expect(enqueue).toHaveBeenCalledOnce();expect(enqueue.mock.calls[0]![1].state).toBe('handoff');
  expect(original.command).toMatchObject({operation:'schedule.fireOccurrence',objectId:f.definition.scheduleId,expectedRevision:'1',payload:{scheduleId:f.definition.scheduleId}});
  expect(f.repository.source(f.definition.scheduleId)?.nativeScheduleId).toBe('PUBLIC/native/schedule/😀');
  expect(original.effectId).toBeTruthy();expect(occurrence.state).toBe('unknown');
  expect(occurrence.state).not.toBe('succeeded');
 }finally{enqueue.mockRestore();await f.close();}
});
it('rolls Original staging and the handoff back together after a joined write failure',async()=>{
 const f=await fixture(),enqueue=vi.spyOn(f.commands,'continueStaged'),before=f.dispatch.inspectGrant(f.grant.id);
 const actual=f.repository.withinOriginalTransaction.bind(f.repository);
 const joined=vi.spyOn(f.repository,'withinOriginalTransaction').mockImplementation(action=>{const result=actual(action);if(f.db.prepare("SELECT 1 FROM personal_integration_operations WHERE operation_id GLOB 'schedule:*' LIMIT 1").get())throw Error('PUBLIC rollback after joined write');return result;});
 try{
  await f.service.tick();const occurrence=Object.values((await f.service.list())[0]!.occurrences)[0]!;
  expect(occurrence.state).toBe('pending');expect(f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId)).toBeNull();
  expect(enqueue).not.toHaveBeenCalled();expect(f.dispatch.inspectGrant(f.grant.id)).toEqual(before);
 }finally{joined.mockRestore();enqueue.mockRestore();await f.close();}
});
it('continues only an Original preparation proved unattempted after a crash before sending',async()=>{
 const f=await fixture(),send=vi.spyOn(f.execution,'submit').mockRejectedValueOnce(Error('PUBLIC crash before beginExecution'));
 const enqueue=vi.spyOn(f.commands,'continueStaged');
 try{
  await f.service.tick();const occurrence=Object.values((await f.service.list())[0]!.occurrences)[0]!;
  expect(f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId)).toMatchObject({state:'staged',effectId:null});
  send.mockRestore();await f.service.reconcile();await f.service.reconcile();await f.service.tick();
  expect(enqueue).toHaveBeenCalledOnce();expect(f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId)?.effectId).toBeTruthy();
  expect(Object.keys((await f.service.list())[0]!.occurrences)).toEqual([occurrence.id]);
 }finally{send.mockRestore();enqueue.mockRestore();await f.close();}
});
it('queries an attempted unknown operation without creating another Original intent or execution attempt',async()=>{
 const f=await fixture();
 const originalEnqueue=vi.spyOn(f.commands,'continueStaged');
 // The final enqueue call is independently replaceable on the real Execution
 // service; retain a durable Original execution_attempted with no mapping.
 const lost=vi.spyOn(f.transactions,'enqueue').mockRejectedValueOnce(Error('PUBLIC lost enqueue response'));
 try{
  await f.service.tick();const occurrence=Object.values((await f.service.list())[0]!.occurrences)[0]!,before=f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId);
  expect(before).toMatchObject({state:'execution_attempted',effectId:null});
  await f.service.reconcile();await f.service.tick();await f.service.reconcile();
  expect(originalEnqueue).toHaveBeenCalledOnce();expect(lost).toHaveBeenCalledOnce();
  expect(f.intents.inspect(f.actor,f.connection.connectionId,occurrence.operationId)).toEqual(before);
  expect(Object.values((await f.service.list())[0]!.occurrences)).toHaveLength(1);
 }finally{lost.mockRestore();originalEnqueue.mockRestore();await f.close();}
});
it('merges an observed definition edit with current bookkeeping and never restages its old unknown operation',async()=>{
 const f=await fixture(),send=vi.spyOn(f.execution,'submit').mockRejectedValueOnce(Error('PUBLIC crash before send'));
 const enqueue=vi.spyOn(f.commands,'continueStaged');
 try{
  await f.service.tick();const old=Object.values((await f.service.list())[0]!.occurrences)[0]!;
  const next={...f.definition,revision:'2'};
  f.repository.observeDefinition(next,'active',{...f.source,operationId:'PUBLIC-observed-edit',definitionDigest:integrationDigest(next),receiptDigest:integrationDigest('PUBLIC synthetic observed edit')});
  const current=(await f.service.list())[0]!;expect(current.definition.revision).toBe('2');expect(current.occurrences[old.id]).toEqual(old);
  await f.service.reconcile();await f.service.tick();expect(enqueue).not.toHaveBeenCalled();
  expect(Object.keys((await f.service.list())[0]!.occurrences)).toEqual([old.id]);
  expect(f.intents.inspect(f.actor,f.connection.connectionId,old.operationId)?.command.expectedRevision).toBe('1');
 }finally{send.mockRestore();enqueue.mockRestore();await f.close();}
});
it('atomically ends an expired fire preparation proved unattempted without a Native receipt or replacement occurrence',async()=>{
 let time=fixtureTime;const f=await fixture(()=>time),send=vi.spyOn(f.execution,'submit').mockRejectedValueOnce(Error('PUBLIC stopped before beginExecution'));
 try{
  await f.service.tick();const row=Object.values((await f.service.list())[0]!.occurrences)[0]!,original=f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)!;
  expect(original).toMatchObject({state:'staged',effectId:null});time+=31000;
  const before=f.dispatch.inspectBudget(f.grant.id);await f.service.reconcile();await f.service.tick();
  expect((await f.service.list())[0]!.occurrences[row.id]).toMatchObject({state:'expired',reason:'original_deadline_expired_before_attempt'});
  expect(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)).toMatchObject({state:'staged',effectId:null,preExecutionEnd:{reason:'deadline_expired',observedAt:time,commandDigest:integrationDigest(original.command)}});
  expect(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)?.receipt).toBeUndefined();
  expect(f.dispatch.inspect(original.key).state).toBe('cancelled');expect(f.dispatch.inspectBudget(f.grant.id)).toEqual(before);
  await expect(f.commands.continueStaged(f.actor,f.connection.connectionId,row.operationId)).rejects.toThrow('AUTH_REVOKED');
  expect(Object.values((await f.service.list())[0]!.occurrences)).toHaveLength(1);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
 }finally{send.mockRestore();await f.close();}
});
it('keeps an expired attempted unknown fire and its budget occupancy query-only',async()=>{
 let time=fixtureTime;const f=await fixture(()=>time),lost=vi.spyOn(f.transactions,'enqueue').mockRejectedValueOnce(Error('PUBLIC lost attempt'));
 try{
  await f.service.tick();const row=Object.values((await f.service.list())[0]!.occurrences)[0]!,before=f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)!;
  time+=31000;await f.service.reconcile();await f.service.tick();
  expect(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)).toEqual(before);expect(before.state).toBe('execution_attempted');
  expect(f.dispatch.inspect(before.key).state).toBe('pending');expect((await f.service.list())[0]!.occurrences[row.id]?.state).toBe('unknown');expect(lost).toHaveBeenCalledOnce();
 }finally{lost.mockRestore();await f.close();}
});
it('rolls an expiry marker, Dispatch cancellation and occurrence end back together on a joined failure',async()=>{
 let time=fixtureTime;const f=await fixture(()=>time),send=vi.spyOn(f.execution,'submit').mockRejectedValueOnce(Error('PUBLIC stop before attempt'));
 try{
  await f.service.tick();const row=Object.values((await f.service.list())[0]!.occurrences)[0]!,before=f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)!;
  const joined=f.repository.withinOriginalTransaction.bind(f.repository);
  const fail=vi.spyOn(f.repository,'withinOriginalTransaction').mockImplementation(action=>{const value=joined(action);if(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)?.preExecutionEnd)throw Error('PUBLIC joined expiry failure');return value;});
  time+=31000;await f.service.reconcile();fail.mockRestore();
  expect(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)).toEqual(before);expect(f.dispatch.inspect(before.key).state).toBe('pending');expect((await f.service.list())[0]!.occurrences[row.id]?.state).toBe('unknown');
  await f.service.reconcile();expect(f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)?.preExecutionEnd?.reason).toBe('deadline_expired');expect(f.dispatch.inspect(before.key).state).toBe('cancelled');
  expect((await f.service.list())[0]!.occurrences[row.id]?.state).toBe('expired');expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
 }finally{vi.restoreAllMocks();send.mockRestore();await f.close();}
});
it('replaces only a durably unattempted expired progress read while retaining its Original ID and non-execution proof',async()=>{
 let time=fixtureTime;const f=await fixture(()=>time);
 try{
  await f.service.tick();const row=Object.values((await f.service.list())[0]!.occurrences)[0]!,fire=f.intents.inspect(f.actor,f.connection.connectionId,row.operationId)!;
  const c=fire.command,receipt:IntegrationReceipt={...vectors.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,nativeIds:{...vectors.receipt.nativeIds,scheduleId:f.source.nativeScheduleId},receivedAt:fixtureTime};
  vi.spyOn(f.commands,'operation').mockImplementation(async(_actor,_connection,id)=>id===row.operationId?receipt:null);
  const continued=f.commands.continueStaged.bind(f.commands);
  const crash=vi.spyOn(f.commands,'continueStaged').mockImplementation(async(...args)=>{if(args[2].startsWith('schedule-progress:'))throw Error('PUBLIC stopped before history attempt');return continued(...args);});
  await expect(f.execution.query(row.operationId)).rejects.toThrow('PUBLIC stopped before history attempt');
  const pending=(await f.service.list())[0]!.occurrences[row.id]!.progressQuery!;
  expect(f.intents.inspect(f.actor,f.connection.connectionId,pending.operationId)).toMatchObject({state:'staged',effectId:null});crash.mockRestore();time+=31000;
  await f.execution.query(row.operationId);
  const next=(await f.service.list())[0]!.occurrences[row.id]!.progressQuery!;
  expect(next.sequence).toBe(2);expect(next.operationId).not.toBe(pending.operationId);
  const ended=f.intents.inspect(f.actor,f.connection.connectionId,pending.operationId)!;
  expect(ended).toMatchObject({state:'staged',effectId:null,preExecutionEnd:{reason:'deadline_expired'}});expect(ended.receipt).toBeUndefined();expect(f.dispatch.inspect(ended.key).state).toBe('cancelled');
  expect(f.intents.inspect(f.actor,f.connection.connectionId,next.operationId)?.effectId).toBeTruthy();
 }finally{vi.restoreAllMocks();await f.close();}
});
