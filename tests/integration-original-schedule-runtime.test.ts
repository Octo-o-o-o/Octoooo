import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationSchedule,IntegrationReceipt,IntegrationEntity} from '@anyvia/contracts/integration';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalIntegrationSchedules} from '../apps/gateway/src/adapters/sqlite/personal-integration-schedules.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {PersonalIntegrationScheduleRuntime} from '../apps/gateway/src/gateway/personal-integration-schedule-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Real Original identity link, delegated grant, SQLite stores and runtime
 * composition; authenticated Native directory/receipt remain synthetic. */
async function fixture(){
 const f=await originalExecutionFixture(fixtureTime,['schedule.create','schedule.get','schedule.fireOccurrence','schedule.history']);
 try{
  await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:fixtureTime}}]};}});
  const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC-worker-owner',()=>fixtureTime,f.dispatch);
  const session={tenant:f.scope.tenant,actor:f.scope.actor,device:f.scope.device!,csrf:'PUBLIC-worker-csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
  await identities.link(session,f.expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
  const actor=await identities.delegatedActor(f.grant.id,'PUBLIC-original-worker');
  const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
  const definition:IntegrationSchedule={...vectors.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,scheduleId:'PUBLIC-legacy-logical-schedule',authority:'anyvia',authorityEpoch:'1',revision:'1',target:f.connection.manifest.workspaces[0]!,scopeGrantRef:f.grant.id,startsAt:fixtureTime-1000,endsAt:fixtureTime+180000,trigger:{kind:'once',at:fixtureTime+60000},enabled:true};
  const draft={operationId:'PUBLIC-before-worker-create',connectionId:f.connection.connectionId,workspaceId:definition.target.id,operation:'schedule.create' as const,objectId:null,expectedRevision:null,payload:{schedule:definition},deadline:fixtureTime+30000};
  const sent=await application.commands.submit(actor,draft),offer=(await application.integration.offer(f.host,f.host.actor))[0]!;
  application.commands.finalOffer(offer,()=>{});const c=offer.command,nativeIds={...vectors.receipt.nativeIds,scheduleId:'PUBLIC/native/physical/schedule/😀'};
  const entity:Extract<IntegrationEntity,{entityType:'schedule'}>={entityType:'schedule',id:definition.scheduleId,revision:'1',nativeIds,updatedAt:fixtureTime,schedule:definition,state:'active',nextRunAt:fixtureTime+60000,lastWatermark:'0',missedCount:0,sourceHealthy:true};
  const result={kind:'entity' as const,entity};
  const receipt:IntegrationReceipt={...vectors.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,executionState:'succeeded',nativeIds,receivedAt:fixtureTime,reason:'PUBLIC pre-observer completed Native API fixture',operationUsage:{costState:'observed',tokens:null,estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC synthetic final no-model API usage')},result,resultDigest:integrationDigest(result)};
  await application.integration.receipt(f.host,f.host.actor,sent.effectId,receipt);
  // Acknowledged BEFORE the Source15 observer was composed: the startup
  // recovery must work without receiving this outbox item a second time.
  expect(await application.commands.reconcileReceipts(f.host,f.host.actor)).toMatchObject({confirmed:1,pending:0});
  expect(await application.integration.personalReceipts(f.host,f.host.actor)).toHaveLength(0);
  return{...f,application,identities,actor,definition,draft};
 }catch(error){await f.close();throw error;}
}
it('recovers a previously acknowledged definition from Original history with single-flight observation and no create replay',async()=>{
 const f=await fixture();let worker:PersonalIntegrationScheduleRuntime|undefined;
 try{
  const enqueue=vi.spyOn(f.application.integration,'enqueue');
  worker=new PersonalIntegrationScheduleRuntime({personalDb:f.db,personal:f.vault,intents:f.application.intents,permissions:f.application.permissions,identities:f.identities,commands:f.application.commands,now:()=>fixtureTime,lifecycle:{assertCurrent:()=>{},run:action=>Promise.resolve().then(action)}});
  const actualRead=f.application.commands.operation.bind(f.application.commands),faults:string[]=[];
  vi.spyOn(f.application.commands,'operation').mockImplementation(async(...args)=>{try{return await actualRead(...args);}catch(error){faults.push(error instanceof Error?error.stack??error.message:String(error));throw error;}});
  const first=worker.pump();expect(worker.pump()).toBe(first);await first;
  expect(faults).toEqual([]);
  expect(worker.status()).toMatchObject({state:'idle',connections:1,failures:[]});
  const repository=new PersonalIntegrationSchedules(f.db,f.vault,f.actor,f.connection.connectionId,()=>f.identities.assertCurrent(f.actor),()=>fixtureTime);
  const record=await repository.transaction(registry=>structuredClone(registry.schedules[f.definition.scheduleId]));
  expect(record).toMatchObject({definition:f.definition,state:'active',occurrences:{}});expect(repository.source(f.definition.scheduleId)?.nativeScheduleId).toBe('PUBLIC/native/physical/schedule/😀');
  expect(enqueue).not.toHaveBeenCalled();expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
  await worker.close();expect(worker.status().state).toBe('closed');await expect(worker.pump()).rejects.toThrow('AUTH_REVOKED');
 }finally{await worker?.close();vi.restoreAllMocks();await f.close();}
});
it.each(['forged-scope-index','orphan-ciphertext']as const)('bounded history authenticates %s instead of hiding it behind a scope filter',async mode=>{
 const f=await fixture();
 try{
  const record=f.application.intents.inspect(f.actor,f.connection.connectionId,f.draft.operationId)!;
  if(mode==='forged-scope-index')f.db.exec("DROP TRIGGER personal_integration_operation_identity;UPDATE personal_integration_operations SET tenant_id='PUBLIC-forged-tenant'");
  else{f.db.exec('DROP TRIGGER personal_integration_operation_retain');f.db.prepare('DELETE FROM personal_integration_operations WHERE id=?').run(record.key);}
  const before=f.db.serialize();expect(()=>f.application.intents.workerHistory(f.actor,f.connection.connectionId,null,1)).toThrow('RESTORE_QUARANTINED');expect(f.db.serialize().equals(before)).toBe(true);
 }finally{await f.close();}
});
it('closes during an in-flight receipt observer and prevents its later definition write',async()=>{
 const f=await fixture();let worker:PersonalIntegrationScheduleRuntime|undefined,release:()=>void=()=>{};
 try{
  const gate=new Promise<void>(resolve=>{release=resolve;}),original=f.identities.delegatedActor.bind(f.identities);let entered:()=>void=()=>{},calls=0;
  const inObserver=new Promise<void>(resolve=>{entered=resolve;});
  vi.spyOn(f.identities,'delegatedActor').mockImplementation(async(...args)=>{if(++calls===2){entered();await gate;}return original(...args);});
  worker=new PersonalIntegrationScheduleRuntime({personalDb:f.db,personal:f.vault,intents:f.application.intents,permissions:f.application.permissions,identities:f.identities,commands:f.application.commands,now:()=>fixtureTime,lifecycle:{assertCurrent:()=>{},run:action=>Promise.resolve().then(action)}});
  const pump=worker.pump();await inObserver;const closing=worker.close();release();await Promise.all([pump,closing]);
  expect(worker.status().state).toBe('closed');expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-schedule:*'").get()).toEqual({n:0});
  expect(f.application.intents.inspect(f.actor,f.connection.connectionId,f.draft.operationId)?.receipt?.accounting).toBe('settled');
 }finally{release();await worker?.close();vi.restoreAllMocks();await f.close();}
});
