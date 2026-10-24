import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalMemoryOwnerIntents,type MemoryOwnerIntentPort} from '../apps/gateway/src/adapters/sqlite/personal-memory-owner-intent.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {memoryOwnerRequest} from '../apps/gateway/src/gateway/personal-memory-owner-runtime.js';
import {parsePersonalMemoryOwner} from '../apps/gateway/src/gateway/personal-integration-memory-owner-http.js';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import type {PersonalMemoryMutation} from '@anyvia/contracts/personal-execution';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';
import {removeEmptyMemoryOwnerIntentFixtureSchema} from './helpers/integration-old-source-schema.js';
import {PersonalIntegrationMemoryUses,type OriginalMemoryUseInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-uses.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';

function originalDatabaseState(db:Database.Database){
 const schema=db.prepare('SELECT * FROM sqlite_master ORDER BY name').all()as Array<{type:string;name:string}>;
 const tables=Object.fromEntries(schema.filter(v=>v.type==='table').map(v=>[v.name,db.prepare('SELECT * FROM "'+v.name.replaceAll('"','""')+'" ORDER BY rowid').all()]));
 return{schema,tables};
}

it('commits unknown before Original invocation and keeps one attempt across reopen, reauthentication, new IDs and cancellation',async()=>{
 const f=await memoryOwnerFixture();try{
  const create=f.services.signing.create.bind(f.services.signing),calls=vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{expect(f.db.prepare('SELECT state FROM personal_memory_owner_intents').get()).toEqual({state:'unknown'});await create(...args);throw Error('PUBLIC lost Original response');});
  const input={action:'memory.keys.create' as const,operationId:'PUBLIC-key-op',spaceId:'unified',notAfter:f.now()+60000},id='PUBLIC-key-intent';
  expect(await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input)).toMatchObject({state:'staged',revision:1,result:null});
  await expect(f.ownerIntents.execute(f.actor,id,1)).rejects.toThrow('PUBLIC lost Original response');expect(calls).toHaveBeenCalledOnce();
  const restored=new Database(f.db.serialize()),vault=new PersonalVault(restored,f.now);try{
   await vault.unlock('PUBLIC memory source fixture');
   const port:MemoryOwnerIntentPort={connection:()=>{throw Error('PUBLIC no new admission');},assertTarget:()=>{},execute:vi.fn(async()=>{throw Error('PUBLIC replay forbidden');})};
   const status=vault.status(),journal=new PersonalMemoryOwnerIntents(restored,vault,f.actors,port,f.now),actor={...f.actor,ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence},scope:{...f.actor.scope,session:{id:'PUBLIC-renewed-session',generation:'2'}}};
   await expect(journal.get(f.actor,id)).rejects.toThrow();
   expect(await journal.get(actor,id)).toMatchObject({state:'unknown',revision:2,result:null});
   expect(await journal.execute(actor,id,1)).toMatchObject({state:'unknown'});expect(port.execute).not.toHaveBeenCalled();
   await expect(journal.stage(actor,'PUBLIC-new-intent','PUBLIC-different-connection',{...input,operationId:'PUBLIC-new-op'})).rejects.toThrow('DELIVERY_UNKNOWN');
   await expect(journal.cancel(actor,id,2)).rejects.toThrow('DELIVERY_UNKNOWN');
   expect((await journal.list(actor,f.connection.connectionId,null)).items).toHaveLength(1);
   await expect(journal.get({...actor,scope:{...actor.scope,device:'PUBLIC-other-device'}},id)).rejects.toThrow('TENANT_MISMATCH');
  }finally{vault.dispose();restored.close();}
 }finally{vi.restoreAllMocks();f.close();}
});

it('no-op approval completion is durable and independent receivers from one Native query do not collide',async()=>{
 const f=await memoryOwnerFixture();try{
  for(const [index,r]of f.receivers.entries()){
   const input={action:'memory.receivers.approve' as const,connectionId:f.connection.connectionId,operationId:'PUBLIC-same-directory-query',registeredRecipientId:r.registeredRecipientId,expectedRevision:1},id='PUBLIC-no-op-'+index;
   await f.ownerIntents.stage(f.actor,id,f.connection.connectionId,input);const done=await f.ownerIntents.execute(f.actor,id,1);
   expect(done).toMatchObject({state:'confirmed',revision:3,result:{kind:'memory_receiver',value:{revision:1,sourceOperationId:'PUBLIC-original-directory'}}});
   expect(await f.journal().get(f.actor,id)).toEqual(done);expect(validOwnerHttpContract('personal-execution',{kind:'memory_intent',value:done})).toBe(true);
  }
  expect((await f.ownerIntents.list(f.actor,f.connection.connectionId,null)).items).toHaveLength(2);
 }finally{f.close();}
});

it('permutation of the same source selection cannot bypass an unknown preparation with a new operation',async()=>{
 const f=await memoryOwnerFixture();try{
  const prepare=f.services.sources.prepare.bind(f.services.sources),calls=vi.spyOn(f.services.sources,'prepare').mockImplementation(async(...args)=>{await prepare(...args);throw Error('PUBLIC Source commit unknown');});
  await f.ownerIntents.stage(f.actor,'PUBLIC-source-intent',f.connection.connectionId,{action:'memory.sources.prepare',input:f.input});
  await expect(f.ownerIntents.execute(f.actor,'PUBLIC-source-intent',1)).rejects.toThrow('PUBLIC Source commit unknown');
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-reordered',f.connection.connectionId,{action:'memory.sources.prepare',input:{...f.input,operationId:'PUBLIC-reordered-operation',entries:[...f.input.entries].reverse()}})).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(calls).toHaveBeenCalledOnce();
 }finally{vi.restoreAllMocks();f.close();}
});

it.each(['wrong-kind','wrong-operation']as const)('does not confirm a valid but unrelated result: %s',async scenario=>{
 const f=await memoryOwnerFixture();try{
  const key=await f.services.signing.create(f.actor,{spaceId:'unified',operationId:'PUBLIC-other-operation',notAfter:f.now()+60000});
  const source=await f.sources.prepare(f.actor,f.input),receipt=await f.sources.receipt(f.actor,source.connectionId,f.input.operationId);
  const port:MemoryOwnerIntentPort={connection:()=>structuredClone(f.connection),assertTarget:()=>{},execute:async()=>scenario==='wrong-kind'?{kind:'memory_source',value:receipt}:{kind:'memory_key',value:key}};
  const journal=new PersonalMemoryOwnerIntents(f.db,f.vault,f.actors,port,f.now);
  await journal.stage(f.actor,'PUBLIC-wrong-result',f.connection.connectionId,{action:'memory.keys.create',spaceId:'unified',operationId:'PUBLIC-intended-operation',notAfter:f.now()+60000});
  await expect(journal.execute(f.actor,'PUBLIC-wrong-result',1)).rejects.toThrow('INVALID_REQUEST');expect(await journal.get(f.actor,'PUBLIC-wrong-result')).toMatchObject({state:'unknown',result:null});
 }finally{f.close();}
});

it('checks stable target before admitting an Original mutation and refuses asynchronous target fences',async()=>{
 const f=await memoryOwnerFixture();try{
  const input:PersonalMemoryMutation={action:'memory.keys.create',spaceId:'PUBLIC-other-space',operationId:'PUBLIC-key',notAfter:f.now()+60000};
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-wrong-space',f.connection.connectionId,input)).rejects.toThrow('TENANT_MISMATCH');
  expect(f.db.prepare('SELECT count(*) n FROM personal_memory_owner_intents').get()).toEqual({n:0});
  const journal=new PersonalMemoryOwnerIntents(f.db,f.vault,f.actors,{connection:()=>f.connection,assertTarget:async()=>{},execute:async()=>{throw Error('PUBLIC forbidden');}},f.now);
  await expect(journal.stage(f.actor,'PUBLIC-async-fence',f.connection.connectionId,{...input,spaceId:'unified'})).rejects.toThrow('AUTH_REVOKED');
  expect(f.db.prepare('SELECT count(*) n FROM personal_memory_owner_intents').get()).toEqual({n:0});
 }finally{f.close();}
});

it('a current strong Owner can revoke exact old metadata after its business scope expires',async()=>{
 const f=await memoryOwnerFixture();try{
  const key=await f.services.signing.create(f.actor,{spaceId:'unified',operationId:'PUBLIC-expiring-key',notAfter:f.now()+7200000});
  f.advance(3600001);const actor={...f.actor,strongAuthAt:f.now()};
  // Explicit synthetic fresh UV port for this component; no physical ceremony.
  vi.spyOn(f.actors,'assert').mockImplementation(async current=>{if(current.scope.actor!==actor.scope.actor||current.strongAuthAt!==actor.strongAuthAt)throw Error('PUBLIC renewed UV mismatch');});
  for(const[id,input]of [['PUBLIC-revoke-old-key',{action:'memory.keys.revoke',id:key.id,expectedRevision:1}],['PUBLIC-revoke-old-receiver',{action:'memory.receivers.revoke',id:f.registered[0]!.id,expectedRevision:1,operationId:'PUBLIC-revoke-old'}]]as Array<[string,PersonalMemoryMutation]>){
   await f.ownerIntents.stage(actor,id,f.connection.connectionId,input);expect(await f.ownerIntents.execute(actor,id,1)).toMatchObject({state:'confirmed'});
  }
  await expect(f.ownerIntents.stage(actor,'PUBLIC-new-expired-key',f.connection.connectionId,{action:'memory.keys.create',spaceId:'unified',operationId:'PUBLIC-new-key',notAfter:f.now()+60000})).rejects.toThrow('AUTH_REVOKED');
 }finally{vi.restoreAllMocks();f.close();}
});

it('a corrupt projection cannot hide retained unknown operations from selection',async()=>{
 const f=await memoryOwnerFixture();try{
  vi.spyOn(f.services.signing,'create').mockRejectedValue(Error('PUBLIC unknown'));
  const input={action:'memory.keys.create' as const,spaceId:'unified',operationId:'PUBLIC-hidden-key',notAfter:f.now()+60000};
  await f.ownerIntents.stage(f.actor,'PUBLIC-hidden-intent',f.connection.connectionId,input);await expect(f.ownerIntents.execute(f.actor,'PUBLIC-hidden-intent',1)).rejects.toThrow();
  const sql=(f.db.prepare("SELECT sql FROM sqlite_master WHERE name='personal_memory_owner_intent_identity'").get()as {sql:string}).sql;
  f.db.exec('DROP TRIGGER personal_memory_owner_intent_identity');f.db.prepare('UPDATE personal_memory_owner_intents SET identity_key=?,conflict_key=?').run('PUBLIC-hidden-owner','PUBLIC-hidden-target');f.db.exec(sql);
  await expect(f.ownerIntents.list(f.actor,f.connection.connectionId,null)).rejects.toThrow('RESTORE_QUARANTINED');
  await expect(f.ownerIntents.stage(f.actor,'PUBLIC-bypass',f.connection.connectionId,{...input,operationId:'PUBLIC-new-op'})).rejects.toThrow('RESTORE_QUARANTINED');
 }finally{vi.restoreAllMocks();f.close();}
});

it('closed HTTP and runtime reject a direct mutation; staged cancellation cannot execute afterward',async()=>{
 const f=await memoryOwnerFixture();try{
  const input={action:'memory.keys.create' as const,spaceId:'unified',operationId:'PUBLIC-closed',notAfter:f.now()+60000};
  expect(()=>parsePersonalMemoryOwner(input,input.action)).toThrow('必须先保存');
  await expect(memoryOwnerRequest({...f.services,ownerIntents:f.ownerIntents},f.actor,input as never)).rejects.toThrow('INVALID_REQUEST');
  const envelope={action:'memory.intents.stage',id:'PUBLIC-staged',connectionId:f.connection.connectionId,input};
  expect(parsePersonalMemoryOwner(envelope,envelope.action)).toEqual(envelope);
  expect(()=>parsePersonalMemoryOwner({...envelope,input:{...input,csrf:'PUBLIC-hidden'}},envelope.action)).toThrow();
  await f.ownerIntents.stage(f.actor,envelope.id,envelope.connectionId,input);expect(await f.ownerIntents.cancel(f.actor,envelope.id,1)).toMatchObject({state:'cancelled',revision:2});
  const calls=vi.spyOn(f.services.signing,'create');expect(await f.ownerIntents.execute(f.actor,envelope.id,1)).toMatchObject({state:'cancelled'});expect(calls).not.toHaveBeenCalled();
 }finally{vi.restoreAllMocks();f.close();}
});

it('Source12 migration is atomic, checks captured Source11, and prevents old-reader rollback',async()=>{
 const base=new URL('./fixtures/migrations/original-memory-source11-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
 const old=await import(new URL('source11.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
 const db=new Database(':memory:'),vault=new PersonalVault(db);try{
  removeEmptyMemoryOwnerIntentFixtureSchema(db);old.migratePersonalRecoverySource(db);const before=originalDatabaseState(db),exec=db.exec.bind(db);
  const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(12'))throw Error('PUBLIC Source12 interrupted');return result;});
  // SQLite may touch unused freelist bytes during rolled-back DDL. Compare
  // every schema object and actual row, including exact ciphertext envelopes.
  expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC Source12 interrupted');fault.mockRestore();expect(originalDatabaseState(db)).toEqual(before);expect(db.pragma('integrity_check')).toEqual([{integrity_check:'ok'}]);
  migratePersonalRecoverySource(db);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});
  const after=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(after)).toBe(true);
 }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});

it('upgrades populated Source11 without changing encrypted records, quotas, anchored history or an unknown use',async()=>{
 const old=await import(new URL('./fixtures/migrations/original-memory-source11-use5/source11.mjs',import.meta.url).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
 const f=await memoryOwnerFixture();try{
  const input:OriginalMemoryUseInput={identity:{connectionId:f.connection.connectionId,nativeInstanceId:f.connection.instanceId,kind:'use',useOperationId:'PUBLIC-pre-12-unknown'},sourceRequestId:'PUBLIC-pre-12-request',requestDigest:integrationDigest('PUBLIC-pre-12-request'),spaceId:'unified',use:'model_send',recipient:f.registry.resolve(f.registered[1]!.id),contextIds:f.modelContexts.contexts.map(c=>c.id),expected:f.boundary()};
  const uses=new PersonalIntegrationMemoryUses(f.db,f.vault,f.data,f.now),receipt=uses.reserve(input);
  await f.sources.prepare(f.actor,f.input);removeEmptyMemoryOwnerIntentFixtureSchema(f.db);old.migratePersonalRecoverySource(f.db);
  const before=originalDatabaseState(f.db);migratePersonalRecoverySource(f.db);const after=originalDatabaseState(f.db);
  for(const[table,rows]of Object.entries(before.tables))if(table!=='personal_recovery_source_versions')expect(after.tables[table],table).toEqual(rows);
  for(const schema of before.schema)expect(after.schema).toContainEqual(schema);
  expect(uses.receipt(input.identity,input.requestDigest)).toEqual(receipt);expect(()=>uses.privateExchange(input.requestDigest)).toThrow('DELIVERY_UNKNOWN');
  expect(f.db.prepare('SELECT count(*) n FROM personal_memory_owner_intents').get()).toEqual({n:0});
 }finally{f.close();}
});

it.each(['object','event','index']as const)('locked recovery refuses removed intent %s rather than rebuilding evidence',async mode=>{
 const f=await memoryOwnerFixture();try{
  await f.ownerIntents.stage(f.actor,'PUBLIC-recovery-intent',f.connection.connectionId,{action:'memory.keys.create',spaceId:'unified',operationId:'PUBLIC-recovery-key',notAfter:f.now()+60000});
  const source=new SqlitePersonalRecoverySource(f.db,f.vault),target={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-install',authorityFingerprint:'sha256:'+'1'.repeat(64)};expect(source.prepare(target).records.length).toBeGreaterThan(0);
  if(mode==='object')f.db.exec("DELETE FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*'");
  if(mode==='event')f.db.exec("DROP TRIGGER personal_recovery_metadata_no_delete;DELETE FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*'");
  if(mode==='index')f.db.exec('DROP TRIGGER personal_memory_owner_intent_retain;DELETE FROM personal_memory_owner_intents');
  f.vault.lock();expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');
 }finally{f.close();}
});
