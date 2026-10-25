import {expect,it,vi} from 'vitest';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';
import {memoryOwnerRequest} from '../apps/gateway/src/gateway/personal-memory-owner-runtime.js';
import {parsePersonalMemoryOwner} from '../apps/gateway/src/gateway/personal-integration-memory-owner-http.js';
import {PersonalMemoryOwnerIntents,type MemoryOwnerIntentPort} from '../apps/gateway/src/adapters/sqlite/personal-memory-owner-intent.js';

it('queries exact original key creation after a lost result and preserves later revocation and expiry',async()=>{
 const f=await memoryOwnerFixture();try{
  const create=f.services.signing.create.bind(f.services.signing),calls=vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{await create(...args);throw Error('PUBLIC lost key result');});
  const input={action:'memory.keys.create' as const,operationId:'PUBLIC-key-result',spaceId:'unified',notAfter:f.now()+60000},id='PUBLIC-key-result-intent';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow('PUBLIC lost key result');
  const key=(await f.services.signing.listForOwner(f.actor,'unified',null)).items[0]!;await f.services.signing.revoke(f.actor,key.id,1);f.advance(3600001);
  const actor={...f.actor,scope:{...f.actor.scope,session:{id:'PUBLIC-renewed',generation:'2'}}},done=await f.journal().reconcile(actor,id);
  expect(done).toMatchObject({state:'confirmed',revision:3,result:{kind:'memory_key',value:{id:key.id,state:'revoked',revision:2,key:{notAfter:input.notAfter}}}});expect(calls).toHaveBeenCalledOnce();
  expect(await f.ownerIntents.reconcile(actor,id)).toEqual(done);
  expect(()=>f.db.transaction(()=>f.services.signing.ownerCreationReceipt(actor,{operationId:input.operationId,spaceId:input.spaceId,notAfter:input.notAfter+1})).immediate()).toThrow('IDEMPOTENCY_CONFLICT');
 }finally{vi.restoreAllMocks();f.close();}
});

it('confirms only the exact Source preparation without compiling, renewing or reading a packet again',async()=>{
 const f=await memoryOwnerFixture();try{
  const prepare=f.sources.prepare.bind(f.sources),calls=vi.spyOn(f.sources,'prepare').mockImplementation(async(...args)=>{await prepare(...args);throw Error('PUBLIC lost Source result');});
  const id='PUBLIC-source-result-intent';await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,{action:'memory.sources.prepare',input:f.input});await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow();
  const done=await f.journal().reconcile(f.actor,id);expect(done).toMatchObject({state:'confirmed',result:{kind:'memory_source',value:{operationId:f.input.operationId,sourceMappingRevision:1,engineUse:'not_observed'}}});expect(calls).toHaveBeenCalledOnce();
  expect(()=>f.db.transaction(()=>f.sources.ownerPreparationReceipt(f.actor,f.connection.connectionId,{...f.input,entries:f.input.entries.slice(0,1)},f.actor.ownerBoundary)).immediate()).toThrow('IDEMPOTENCY_CONFLICT');
  expect(JSON.stringify(done)).not.toContain(f.records[0]!.text);
 }finally{vi.restoreAllMocks();f.close();}
});

it('keeps a no-op approval unknown even when its old Native query operation also matches',async()=>{
 const f=await memoryOwnerFixture();try{
  const approve=f.registry.approve.bind(f.registry),calls=vi.spyOn(f.registry,'approve').mockImplementation(async(...args)=>{await approve(...args);throw Error('PUBLIC lost no-op result');});
  const input={action:'memory.receivers.approve' as const,connectionId:f.connection.connectionId,operationId:'PUBLIC-original-directory',registeredRecipientId:f.receivers[0]!.registeredRecipientId,expectedRevision:1},id='PUBLIC-no-op-result';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow();
  expect(await f.journal().reconcile(f.actor,id)).toMatchObject({state:'unknown',revision:2,result:null});expect(calls).toHaveBeenCalledOnce();
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-no-op-new',f.connection.connectionId,{...input,operationId:'PUBLIC-new-operation'})).rejects.toThrow('DELIVERY_UNKNOWN');
 }finally{vi.restoreAllMocks();f.close();}
});

it('confirms an actual receiver write and cannot attribute a normal receipt to the authority branch',async()=>{
 const f=await memoryOwnerFixture();try{
  const nextRevision=String(BigInt(f.receivers[0]!.revision)+1n);f.receivers[0]!.revision=nextRevision;
  const approve=f.registry.approve.bind(f.registry),calls=vi.spyOn(f.registry,'approve').mockImplementation(async(...args)=>{await approve(...args);throw Error('PUBLIC lost approval result');});
  const input={action:'memory.receivers.approve' as const,connectionId:f.connection.connectionId,operationId:'PUBLIC-real-approval',registeredRecipientId:f.receivers[0]!.registeredRecipientId,expectedRevision:1},id='PUBLIC-approval-result';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow('PUBLIC lost approval result');
  expect(await f.journal().reconcile(f.actor,id)).toMatchObject({state:'confirmed',result:{kind:'memory_receiver',value:{revision:2,sourceOperationId:input.operationId,receiver:{revision:nextRevision}}}});expect(calls).toHaveBeenCalledOnce();
  const {integrationDigest}=await import('@anyvia/contracts/integration-digest');
  expect(f.db.transaction(()=>f.registry.ownerApprovalReceipt(f.actor,input,true,integrationDigest(f.connection))).immediate()).toBeNull();
 }finally{vi.restoreAllMocks();f.close();}
});

it('reads the original revoke stop after re-registration without claiming Native stop completion',async()=>{
 const f=await memoryOwnerFixture();try{
  const revoke=f.registry.revoke.bind(f.registry),calls=vi.spyOn(f.registry,'revoke').mockImplementation(async(...args)=>{await revoke(...args);throw Error('PUBLIC lost revoke result');});
  const input={action:'memory.receivers.revoke' as const,id:f.registered[0]!.id,expectedRevision:1,operationId:'PUBLIC-revoke-result'},id='PUBLIC-revoke-intent';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow();
  await f.approve(f.receivers[0]!,2);
  expect(await f.journal().reconcile(f.actor,id)).toMatchObject({state:'confirmed',result:{kind:'memory_receiver_revoked',operationId:input.operationId,revokedAtRevision:2,stopIntentRecorded:true,nativeStopConfirmed:false}});expect(calls).toHaveBeenCalledOnce();
  expect((await f.registry.listForOwner(f.actor,f.connection.connectionId,null)).items.find(v=>v.id===input.id)).toMatchObject({state:'active',revision:3});
 }finally{vi.restoreAllMocks();f.close();}
});

it('queries a binding edit at its original revision after later edits',async()=>{
 const f=await memoryOwnerFixture();try{
  await f.sources.prepare(f.actor,f.input);const source=await f.sources.receipt(f.actor,f.connection.connectionId,f.input.operationId);
  const bind=f.sources.bindUse.bind(f.sources),calls=vi.spyOn(f.sources,'bindUse').mockImplementation(async(...args)=>{await bind(...args);throw Error('PUBLIC lost binding result');});
  const request={operationId:'PUBLIC-bind-result',sourceAccessRef:source.identities[0]!.sourceAccessRef,principalId:f.registered[1]!.id,contextId:f.modelContexts.contexts[0]!.id,use:'model_send' as const,expectedRevision:1},id='PUBLIC-bind-intent';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,{action:'memory.sources.bind',...request});await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow();
  await bind(f.actor,{...request,operationId:'PUBLIC-next-bind',expectedRevision:2});
  expect(await f.journal().reconcile(f.actor,id)).toMatchObject({state:'confirmed',result:{kind:'memory_source_bound',sourceAccessRef:request.sourceAccessRef,revision:2}});expect(calls).toHaveBeenCalledOnce();
  expect(()=>f.db.transaction(()=>f.sources.ownerBindingReceipt(f.actor,f.connection.connectionId,{...request,contextId:f.modelContexts.contexts[1]!.id})).immediate()).toThrow('IDEMPOTENCY_CONFLICT');
 }finally{vi.restoreAllMocks();f.close();}
});

it('does not manufacture attribution for a key revocation or an absent original result',async()=>{
 const f=await memoryOwnerFixture();try{
  const key=await f.services.signing.create(f.actor,{operationId:'PUBLIC-key-before-revoke',spaceId:'unified',notAfter:f.now()+60000});
  const revoke=f.services.signing.revoke.bind(f.services.signing);vi.spyOn(f.services.signing,'revoke').mockImplementation(async(...args)=>{await revoke(...args);throw Error('PUBLIC no attributed receipt');});
  await f.ownerIntents.stage(f.actor,'PUBLIC-key-revoke',f.connection.connectionId,{action:'memory.keys.revoke',id:key.id,expectedRevision:1});await expect(f.ownerIntents.execute(f.actor,'PUBLIC-key-revoke',1)).rejects.toThrow();
  expect(await f.journal().reconcile(f.actor,'PUBLIC-key-revoke')).toMatchObject({state:'unknown',result:null});
  const calls=vi.spyOn(f.services.signing,'create').mockRejectedValue(Error('PUBLIC no key created'));
  await f.ownerIntents.stage(f.actor,'PUBLIC-absent-key',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-absent',spaceId:'unified',notAfter:f.now()+60000});await expect(f.ownerIntents.execute(f.actor,'PUBLIC-absent-key',1)).rejects.toThrow();
  expect(await f.journal().reconcile(f.actor,'PUBLIC-absent-key')).toMatchObject({state:'unknown',result:null});expect(calls).toHaveBeenCalledOnce();
 }finally{vi.restoreAllMocks();f.close();}
});

it('a late Original response and an earlier query converge once without another mutation',async()=>{
 const f=await memoryOwnerFixture();let release:()=>void=()=>{};try{
  let committed:()=>void=()=>{};const waiting=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{committed=r;}),create=f.services.signing.create.bind(f.services.signing);
  const calls=vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{const value=await create(...args);committed();await waiting;return value;});
  const id='PUBLIC-query-race';await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-racing-key',spaceId:'unified',notAfter:f.now()+60000});const executing=f.ownerIntents.execute(f.actor,id,1);
  await ready;const resolved=await f.journal().reconcile(f.actor,id);release();expect(await executing).toEqual(resolved);expect(resolved.state).toBe('confirmed');expect(calls).toHaveBeenCalledOnce();
 }finally{release();vi.restoreAllMocks();f.close();}
});

it('closed reconciliation accepts only the retained intent ID and never executes a staged intent',async()=>{
 const f=await memoryOwnerFixture();try{
  const body={action:'memory.intents.reconcile',id:'PUBLIC-not-attempted'};
  expect(parsePersonalMemoryOwner(body,body.action)).toEqual(body);expect(()=>parsePersonalMemoryOwner({...body,result:{kind:'memory_key'}},body.action)).toThrow();
  const calls=vi.spyOn(f.services.signing,'create');await f.ownerIntents.stage(f.actor,body.id,f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-not-attempted-key',spaceId:'unified',notAfter:f.now()+60000});
  expect(await memoryOwnerRequest({...f.services,ownerIntents:f.ownerIntents},f.actor,body as {action:'memory.intents.reconcile';id:string})).toMatchObject({kind:'memory_intent',value:{state:'staged',revision:1}});expect(calls).not.toHaveBeenCalled();
  await expect(f.ownerIntents.reconcile({...f.actor,scope:{...f.actor.scope,device:'PUBLIC-other-device'}},body.id)).rejects.toThrow('TENANT_MISMATCH');
 }finally{vi.restoreAllMocks();f.close();}
});

it('distinguishes authoritative absent staging from retained unknown without replay',async()=>{
 const f=await memoryOwnerFixture();try{
  const calls=vi.spyOn(f.services.signing,'create').mockRejectedValue(Error('PUBLIC unknown'));
  const input={action:'memory.keys.create' as const,operationId:'PUBLIC-lookup-key',spaceId:'unified',notAfter:f.now()+60000};
  await f.ownerIntents.stage(f.actor,'PUBLIC-retained-unknown',f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,'PUBLIC-retained-unknown',1)).rejects.toThrow();
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-rejected-stage',f.connection.connectionId,{...input,operationId:'PUBLIC-rejected-op'})).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(await f.ownerIntents.lookup(f.actor,'PUBLIC-retained-unknown')).toMatchObject({state:'unknown',revision:2});
  expect(await memoryOwnerRequest({...f.services,ownerIntents:f.ownerIntents},f.actor,{action:'memory.intents.lookup',id:'PUBLIC-rejected-stage'})).toEqual({kind:'memory_intent_absent',id:'PUBLIC-rejected-stage'});
  expect(calls).toHaveBeenCalledOnce();
  await expect(f.ownerIntents.lookup({...f.actor,scope:{...f.actor.scope,device:'PUBLIC-other'}},'PUBLIC-retained-unknown')).rejects.toThrow('TENANT_MISMATCH');
 }finally{vi.restoreAllMocks();f.close();}
});

it('does not claim absence when a retained intent index is damaged',async()=>{
 const f=await memoryOwnerFixture();try{
  await f.ownerIntents.stage(f.actor,'PUBLIC-existing-stage',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-existing-key',spaceId:'unified',notAfter:f.now()+60000});
  const sql=(f.db.prepare("SELECT sql FROM sqlite_master WHERE name='personal_memory_owner_intent_retain'").get()as {sql:string}).sql;
  f.db.exec('DROP TRIGGER personal_memory_owner_intent_retain');f.db.prepare('DELETE FROM personal_memory_owner_intents WHERE id=?').run('PUBLIC-existing-stage');f.db.exec(sql);
  await expect(f.ownerIntents.lookup(f.actor,'PUBLIC-existing-stage')).rejects.toThrow('RESTORE_QUARANTINED');
  await expect(f.ownerIntents.lookup(f.actor,'PUBLIC-never-staged')).rejects.toThrow('RESTORE_QUARANTINED');
 }finally{f.close();}
});

it('retained recovery history prevents unknown replay when both index and ciphertext are lost',async()=>{
 const f=await memoryOwnerFixture();try{
  const calls=vi.spyOn(f.services.signing,'create').mockRejectedValue(Error('PUBLIC unknown'));
  const input={action:'memory.keys.create' as const,operationId:'PUBLIC-two-missing-key',spaceId:'unified',notAfter:f.now()+60000},id='PUBLIC-two-missing';
  await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow();
  const row=f.db.prepare('SELECT object_id FROM personal_memory_owner_intents WHERE id=?').get(id)as {object_id:string},sql=(f.db.prepare("SELECT sql FROM sqlite_master WHERE name='personal_memory_owner_intent_retain'").get()as {sql:string}).sql;
  f.db.exec('DROP TRIGGER personal_memory_owner_intent_retain');f.db.prepare('DELETE FROM personal_memory_owner_intents WHERE id=?').run(id);f.db.exec(sql);f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(row.object_id);
  expect(f.db.prepare('SELECT count(*) n FROM personal_recovery_metadata_events WHERE object_id=?').get(row.object_id)).toEqual({n:2});
  await expect(f.ownerIntents.lookup(f.actor,id)).rejects.toThrow('RESTORE_QUARANTINED');await expect(f.ownerIntents.lookup(f.actor,'PUBLIC-new-lookup')).rejects.toThrow('RESTORE_QUARANTINED');
  await expect(f.ownerIntents.list(f.actor,f.connection.connectionId,null)).rejects.toThrow('RESTORE_QUARANTINED');
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-new-attempt',f.connection.connectionId,{...input,operationId:'PUBLIC-new-op'})).rejects.toThrow('RESTORE_QUARANTINED');expect(calls).toHaveBeenCalledOnce();
 }finally{vi.restoreAllMocks();f.close();}
});

it('rejects a disguised asynchronous evidence port while retaining unknown',async()=>{
 const f=await memoryOwnerFixture();try{
  const port:MemoryOwnerIntentPort={connection:()=>f.connection,assertTarget:()=>{},execute:async()=>{throw Error('PUBLIC unknown');},reconcile:(()=>Promise.reject(Error('PUBLIC async evidence')))as never};
  const journal=new PersonalMemoryOwnerIntents(f.db,f.vault,f.actors,port,f.now);
  await journal.stage(f.actor,'PUBLIC-async-query',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-async-key',spaceId:'unified',notAfter:f.now()+60000});await expect(journal.execute(f.actor,'PUBLIC-async-query',1)).rejects.toThrow();
  await expect(journal.reconcile(f.actor,'PUBLIC-async-query')).rejects.toThrow('CAPABILITY_UNVERIFIED');expect(await journal.get(f.actor,'PUBLIC-async-query')).toMatchObject({state:'unknown',revision:2});
 }finally{f.close();}
});
