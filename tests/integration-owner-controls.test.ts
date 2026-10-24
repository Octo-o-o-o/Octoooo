import {removeEmptyIntegrationA2AFixtureSchema} from './helpers/integration-old-source-schema.js';
import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {PersonalIntegrationOwnerControls} from '../apps/gateway/src/adapters/sqlite/personal-integration-owner-control.js';
import {compileOwnerLoopCreation} from '../apps/gateway/src/modules/personal/application/integration-owner-loop.js';
import type {PersonalIntegrationLoopCreationDraft} from '@anyvia/contracts/personal-execution';
import type {IntegrationCommand} from '@anyvia/contracts/integration';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';

// Real Original/Execution SQLite stores and command service. Authentication,
// Native catalog/receipts remain synthetic; no model or joint execution.
const actors={assert:async()=>{},assertCurrent:()=>{}};
const store=(f:Awaited<ReturnType<typeof originalExecutionFixture>>)=>new PersonalIntegrationOwnerControls(f.db,f.vault,actors,f.intents,f.permissions,f.commands,()=>null,()=>f.actor.strongAuthAt);
const actor=(f:Awaited<ReturnType<typeof originalExecutionFixture>>)=>({...f.actor,scope:{...f.actor.scope,session:{id:'fixture-session',generation:'1'}}});

it('blocks a replacement ID after a real Source12 Original control lost its Execution acknowledgement',async()=>{
 const f=await originalExecutionFixture();try{
  const a=actor(f),enqueue=f.execution.enqueue.bind(f.execution);removeEmptyIntegrationA2AFixtureSchema(f.db);f.db.exec('DELETE FROM personal_recovery_source_versions WHERE version=13');
  const old=await import(new URL('./fixtures/migrations/original-memory-source12-use5/source12.mjs',import.meta.url).href);old.migratePersonalRecoverySource(f.db);
  const calls=vi.spyOn(f.execution,'enqueue').mockImplementation(async(...args)=>{await enqueue(...args);throw Error('PUBLIC old Source12 lost ACK');});
  await expect(f.commands.submit(a,f.draft('PUBLIC-legacy-unknown'))).rejects.toThrow('PUBLIC old Source12 lost ACK');migratePersonalRecoverySource(f.db);
  await expect(store(f).prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-new-after-upgrade')})).rejects.toThrow('DELIVERY_UNKNOWN');
  await f.commands.operation(a,f.connection.connectionId,'PUBLIC-legacy-unknown');expect(calls).toHaveBeenCalledOnce();expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
 }finally{vi.restoreAllMocks();await f.close();}
});
it('keeps an expired preview cancellable because Original rejection and the slot attempt commit atomically',async()=>{
 let time=1792648800000;const f=await originalExecutionFixture(time,undefined,()=>time);try{
  const a=actor(f),service=new PersonalIntegrationOwnerControls(f.db,f.vault,actors,f.intents,f.permissions,f.commands,()=>null,()=>time),prepared=await service.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-expiring-preview')}),calls=vi.spyOn(f.execution,'enqueue');time+=61000;
  await expect(service.execute(a,prepared.connectionId,prepared.id,prepared.revision)).rejects.toThrow('AUTH_REVOKED');expect(await service.get(a,prepared.connectionId)).toMatchObject({state:'prepared'});expect(f.intents.inspect(a,prepared.connectionId,prepared.id)).toBeNull();expect(calls).not.toHaveBeenCalled();expect(await service.cancel(a,prepared.connectionId,prepared.id,prepared.revision)).toMatchObject({state:'cancelled'});
 }finally{vi.restoreAllMocks();await f.close();}
});
it('does not let a restored index move an encrypted unknown command outside the connection scan',async()=>{
 const f=await originalExecutionFixture();try{
  const a=actor(f);f.intents.stage(a,f.draft('PUBLIC-wrong-restored-scope'));
  const trigger=f.db.prepare("SELECT sql FROM sqlite_master WHERE name='personal_integration_operation_identity'").get()as {sql:string};
  // Fault injection models corrupted restore bytes, not a product repair.
  f.db.exec('DROP TRIGGER personal_integration_operation_identity');f.db.exec("UPDATE personal_integration_operations SET connection_id='PUBLIC-wrong-projection'");f.db.exec(trigger.sql);
  const snapshot=f.db.serialize();await expect(store(f).prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-after-wrong-projection')})).rejects.toThrow('RESTORE_QUARANTINED');expect(f.db.serialize().equals(snapshot)).toBe(true);
 }finally{await f.close();}
});
it('rolls both Original staging and the control attempt back when the local journal commit fails',async()=>{
 const f=await originalExecutionFixture();try{
  const a=actor(f),service=store(f),prepared=await service.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-atomic-control')}),write=f.vault.writeServiceObject.bind(f.vault),calls=vi.spyOn(f.execution,'enqueue');
  const fault=vi.spyOn(f.vault,'writeServiceObject').mockImplementation((...args)=>{const result=write(...args);if(args[1].startsWith('integration-owner-control:')&&args[2]===2)throw Error('PUBLIC interrupted slot commit');return result;});
  await expect(service.execute(a,prepared.connectionId,prepared.id,prepared.revision)).rejects.toThrow('PUBLIC interrupted slot commit');fault.mockRestore();expect(f.intents.inspect(a,prepared.connectionId,prepared.id)).toBeNull();expect(await service.get(a,prepared.connectionId)).toMatchObject({state:'prepared',revision:prepared.revision});expect(calls).not.toHaveBeenCalled();
 }finally{vi.restoreAllMocks();await f.close();}
});

it('persists before enqueue and a lost acknowledgement survives reload without a new operation or second call',async()=>{
 const f=await originalExecutionFixture();try{
  const service=store(f),a=actor(f),input={action:'command.submit' as const,draft:f.draft('PUBLIC-owner-control')},prepared=await service.prepare(a,input);
  const enqueue=f.execution.enqueue.bind(f.execution),calls=vi.spyOn(f.execution,'enqueue').mockImplementation(async(...args)=>{
   expect(await service.get(a,input.draft.connectionId)).toMatchObject({id:prepared.id,state:'attempted'});await enqueue(...args);throw Error('PUBLIC lost Execution result');
  });
  await expect(service.execute(a,prepared.connectionId,prepared.id,prepared.revision)).rejects.toThrow('PUBLIC lost Execution result');
  const reloaded=store(f);expect(await reloaded.get(a,prepared.connectionId)).toMatchObject({state:'attempted',operationId:input.draft.operationId,preview:null});
  await expect(reloaded.prepare(a,{action:'command.submit',draft:{...input.draft,operationId:'PUBLIC-replacement'}})).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(await reloaded.execute(a,prepared.connectionId,prepared.id,prepared.revision)).toMatchObject({state:'attempted'});expect(calls).toHaveBeenCalledOnce();
  expect(await reloaded.reconcile(a,prepared.connectionId,prepared.id)).toMatchObject({state:'attempted',effectId:expect.any(String)});expect(calls).toHaveBeenCalledOnce();
  expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
 }finally{vi.restoreAllMocks();await f.close();}
});

it('retains a lost preparation and permits only explicit cancellation before the first attempt',async()=>{
 const f=await originalExecutionFixture();try{
  const a=actor(f),input={action:'command.submit' as const,draft:f.draft('PUBLIC-prepared-control')},first=await store(f).prepare(a,input),reloaded=store(f),calls=vi.spyOn(f.execution,'enqueue');
  expect(await reloaded.get(a,first.connectionId)).toMatchObject({id:first.id,state:'prepared',preview:null});
  expect(await reloaded.get(a,first.connectionId,true)).toMatchObject({preview:expect.stringContaining('maxCostMicros')});
  await expect(reloaded.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-new-before-cancel')})).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(await reloaded.cancel(a,first.connectionId,first.id,first.revision)).toMatchObject({state:'cancelled'});expect(await reloaded.execute(a,first.connectionId,first.id,first.revision)).toMatchObject({state:'cancelled'});expect(calls).not.toHaveBeenCalled();
  expect(await reloaded.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-after-cancel')})).toMatchObject({state:'prepared'});
 }finally{vi.restoreAllMocks();await f.close();}
});

it('does not turn a missing slot ciphertext into an absent operation or another attempt',async()=>{
 const f=await originalExecutionFixture();try{
  const a=actor(f),service=store(f),draft=f.draft('PUBLIC-lost-control-object');await service.prepare(a,{action:'command.submit',draft});
  const row=f.db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-owner-control:*'").get()as {id:string};f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(row.id);
  await expect(service.get(a,draft.connectionId)).rejects.toThrow('RESTORE_QUARANTINED');
  await expect(service.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-do-not-replace')})).rejects.toThrow('RESTORE_QUARANTINED');
 }finally{await f.close();}
});

it('rejects another device and denies preview after original business permission is revoked',async()=>{
 const f=await originalExecutionFixture();try{
  const service=store(f),a=actor(f),value=await service.prepare(a,{action:'command.submit',draft:f.draft('PUBLIC-owner-private-preview')});
  await expect(service.get({...a,scope:{...a.scope,device:'PUBLIC-other'}},value.connectionId)).rejects.toThrow();
  f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);const s=f.vault.status(),current={...a,ownerBoundary:{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence}};
  expect(await service.get(current,value.connectionId)).toMatchObject({state:'prepared',preview:null});await expect(service.get(current,value.connectionId,true)).rejects.toThrow('AUTH_REVOKED');
  expect(await service.cancel(current,value.connectionId,value.id,value.revision)).toMatchObject({state:'cancelled'});
 }finally{await f.close();}
});

it('Original allocates and persists the same pending loop identity before crossing to Execution',async()=>{
 const f=await originalExecutionFixture(undefined,['loop.create','loop.start']);try{
  const a=actor(f),vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),example=vectors.requests.find((c:IntegrationCommand)=>c.operation==='loop.create')as IntegrationCommand<'loop.create'>;
  const {rootId:_root,leaseId:_lease,...base}=example.payload.lease;void _root;void _lease;
  const input:PersonalIntegrationLoopCreationDraft={operationId:'PUBLIC-pending-loop',connectionId:f.connection.connectionId,workspaceId:f.connection.manifest.workspaces[0]!.id,operation:'loop.create',objectId:null,expectedRevision:null,payload:{...example.payload,conditions:[{kind:'human_confirmation',target:'PUBLIC/result',expected:'PUBLIC confirmed'}],lease:{...base,issuedAt:a.strongAuthAt,expiresAt:a.strongAuthAt+30000,grantRef:f.grant.id,workspace:f.connection.manifest.workspaces[0]!,operations:['loop.start'],recipients:['native-engine']}},deadline:a.strongAuthAt+30000};
  const first=compileOwnerLoopCreation(a,f.connection,input),same=compileOwnerLoopCreation(a,f.connection,structuredClone(input));expect(first).toEqual(same);
  const service=store(f),prepared=await service.prepare(a,{action:'loop.create',draft:input}),calls=vi.spyOn(f.execution,'enqueue').mockImplementation(async(_scope,command)=>{
   expect(await service.get(a,input.connectionId)).toMatchObject({state:'attempted'});expect(command.operation).toBe('loop.create');expect(command.payload).toEqual(first.payload);expect(f.intents.inspect(a,input.connectionId,input.operationId)?.command.payload).toEqual(first.payload);throw Error('PUBLIC Native boundary not called');
  });
  await expect(service.execute(a,input.connectionId,prepared.id,prepared.revision)).rejects.toThrow('PUBLIC Native boundary not called');expect(calls).toHaveBeenCalledOnce();
  await expect(store(f).prepare(a,{action:'loop.create',draft:{...input,operationId:'PUBLIC-new-root-after-unknown'}})).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(()=>compileOwnerLoopCreation(a,f.connection,{...input,payload:{...input.payload,lease:{...input.payload.lease,rootId:'PUBLIC-caller-root'}}}as PersonalIntegrationLoopCreationDraft)).toThrow('INVALID_REQUEST');
 }finally{vi.restoreAllMocks();await f.close();}
});
