import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationMemoryUses,type OriginalMemoryUseInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-uses.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {migratePersonalMemoryStatusJournal} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-status-schema.js';
import {memoryPrivateFixtures} from '../scripts/integration-memory-private-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
import type {OriginalMemoryUseRecord} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-use-types.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
async function fixture(migration=false){
  const x=await memorySourceFixture({connectionId:golden.memoryTransport.approval.connectionId,withoutConnectionRegistrationForMigration:migration}),wire=memoryPrivateFixtures(golden.schemaDigest,x.now()),bundle=wire.uses.find(v=>v.use==='model_send')!.bundles[0]!,request=bundle.request;
  const status=wire.statuses.find(v=>v.request.payload.kind==='status'&&v.request.payload.statusRequest.proof.format==='anyvia.integration.memory-source-use-proof/2'&&v.request.payload.statusRequest.proof.use==='model_send')!;
  const input:OriginalMemoryUseInput={identity:{connectionId:request.connectionId,nativeInstanceId:request.octodeskInstanceId,kind:'use',useOperationId:request.payload.projection.useOperationId,sourceAuthorityId:request.sourceAuthorityId},sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,spaceId:'unified',use:'model_send',recipient:x.registry.resolve(x.registered[1]!.id),contextIds:x.modelContexts.contexts.map(c=>c.id),expected:x.boundary()},uses=new PersonalIntegrationMemoryUses(x.db,x.vault,x.data,x.now);
  uses.reservePrivate(input,request);uses.releasePrivate(input.identity,request,bundle.response);x.advance(3000);
  return{...x,uses,input,request,response:bundle.response,status,budget:()=>x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all()};
}
/** Actual Original DataAccess/SQLite accounting; synthetic wire signatures,
 * projections and Authority facts are NOT Native admission or engine use. */
it('retains a fresh status challenge and exact signed response without recharging or renewing it on retry',async()=>{
  const x=await fixture();try{
    const budget=x.budget(),receipt=x.uses.reservePrivateStatus(x.status.request);expect(receipt).toMatchObject({state:'reserved',nativeUseEvidence:'not_observed'});expect(x.uses.reservePrivateStatus(x.status.request)).toEqual(receipt);expect(x.budget()).toEqual(budget);
    expect(x.uses.currentPrivateStatus(x.status.request).response).toBeNull();
    const released=x.uses.releasePrivateStatus(x.status.request,x.status.response);expect(released.responseDigest).toBe(integrationDigest(x.status.response));expect(x.uses.currentPrivateStatus(x.status.request).response).toEqual(x.status.response);expect(x.uses.releasePrivateStatus(x.status.request,x.status.response)).toEqual(released);expect(x.budget()).toEqual(budget);
    expect(()=>x.uses.releasePrivateStatus(x.status.request,{...x.status.response,responseId:'PUBLIC-conflicting-status-response'})).toThrow('IDEMPOTENCY_CONFLICT');
    x.advance(24000);const expired=x.uses.currentPrivateStatus(x.status.request);expect(expired.response).toBeNull();expect(expired.receipt).toEqual(released);expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('conflicts on altered input for the same Source request before another use can reserve quota',async()=>{
  const x=await fixture();try{
    x.uses.reservePrivateStatus(x.status.request);const budget=x.budget(),{signature,payloadDigest,...base}=x.status.request;void signature;void payloadDigest;
    const changed=signIntegrationMemoryPrivateRequest({...base,challenge:'Q'.repeat(43)},memorySourceTransportFixtureKey('native'));
    expect(()=>x.uses.reservePrivateStatus(changed)).toThrow('IDEMPOTENCY_CONFLICT');
    const {signature:useSignature,payloadDigest:useDigest,...useBase}=x.request;void useSignature;void useDigest;
    const other=signIntegrationMemoryPrivateRequest({...useBase,sourceRequestId:x.status.request.sourceRequestId,payload:{...useBase.payload,projection:{...useBase.payload.projection,useOperationId:'PUBLIC-another-business-use'}}},memorySourceTransportFixtureKey('native'));
    expect(()=>x.uses.reservePrivate({...x.input,identity:{...x.input.identity,useOperationId:other.payload.projection.useOperationId},sourceRequestId:other.sourceRequestId,requestDigest:other.payloadDigest},other)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('requires its exact original accepted proof and purges nested status/raw/proof caches in the original revoke transaction',async()=>{
  const x=await fixture();try{
    const {signature,payloadDigest,...base}=x.status.request;void signature;void payloadDigest;if(base.payload.kind!=='status')throw Error('PUBLIC status fixture');
    const bad=signIntegrationMemoryPrivateRequest({...base,payload:{...base.payload,originalUseRequestDigest:integrationDigest('PUBLIC-unaccepted-use')}},memorySourceTransportFixtureKey('native'));
    expect(()=>x.uses.reservePrivateStatus(bad)).toThrow('DELIVERY_UNKNOWN');
    x.uses.reservePrivateStatus(x.status.request);x.uses.releasePrivateStatus(x.status.request,x.status.response);const budget=x.budget();x.data.revoke('unified',x.modelContexts.grant.id,x.modelContexts.grant.revision,x.boundary());
    const receipt=x.uses.receipt(x.input.identity,x.input.requestDigest),object=x.vault.readServiceObject<OriginalMemoryUseRecord>('integration','integration-memory-use:'+receipt.id)!.value;
    expect(object).toMatchObject({state:'revoked',privateRequest:null,response:null,privateStatuses:[{state:'revoked',request:null,response:null,responseDigest:integrationDigest(x.status.response)}]});expect(x.budget()).toEqual(budget);expect(()=>x.uses.currentPrivateStatus(x.status.request)).toThrow();expect(()=>x.uses.reservePrivateStatus(x.status.request)).toThrow();
  }finally{x.close();}
});
const directory=new URL('./fixtures/migrations/original-memory-source6-use4/',import.meta.url);
async function previous(){
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',directory),'utf8')) as {files:Array<{path:string;sha256:string}>};
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,directory))).digest('hex')).toBe(file.sha256);
  return await import(new URL('source6.mjs',directory).href) as {migratePersonalRecoverySource(db:Database.Database):void};
}
function source6(db:Database.Database){removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=7;DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=4));INSERT INTO personal_integration_memory_use_version VALUES(4)');}
const versions=(db:Database.Database)=>({source:db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all(),use:db.prepare('SELECT version FROM personal_integration_memory_use_version').get()});
const retained=(db:Database.Database)=>Object.fromEntries(['personal_objects','personal_integration_memory_uses','personal_integration_memory_contexts','personal_integration_memory_reservations','personal_data_budget','personal_recovery_metadata_events','personal_recovery_metadata_state','personal_recovery_source_events','personal_recovery_source_outbox'].map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
it('recovers an interrupted Source7 fence from captured Source6 without rewriting ciphertext, quotas or unknown receipts',async()=>{
  const old=await previous(),x=await fixture(true);try{
    source6(x.db);old.migratePersonalRecoverySource(x.db);const before=versions(x.db),data=retained(x.db),exec=x.db.exec.bind(x.db),fault=vi.spyOn(x.db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('CHECK(version=5)'))throw Error('PUBLIC interrupted Use5 fence');return result;});
    expect(()=>migratePersonalRecoverySource(x.db)).toThrow('PUBLIC interrupted Use5 fence');fault.mockRestore();expect(versions(x.db)).toEqual(before);expect(retained(x.db)).toEqual(data);old.migratePersonalRecoverySource(x.db);
    migratePersonalRecoverySource(x.db);expect(versions(x.db)).toEqual({source:[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(version=>({version})),use:{version:5}});expect(retained(x.db)).toEqual(data);migratePersonalMemoryStatusJournal(x.db);expect(retained(x.db)).toEqual(data);expect(()=>old.migratePersonalRecoverySource(x.db)).toThrow('Unsupported Personal recovery source version');
    expect(x.uses.privateExchange(x.input.requestDigest)).toEqual({request:x.request,response:x.response});
  }finally{vi.restoreAllMocks();x.close();}
});
it('leaves half/unknown Source7 fences and weakened retain guards untouched',()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);try{
    db.exec('DELETE FROM personal_recovery_source_versions WHERE version=7');const half=versions(db),data=retained(db);expect(()=>migratePersonalMemoryStatusJournal(db)).toThrow('RESTORE_QUARANTINED');expect(versions(db)).toEqual(half);expect(retained(db)).toEqual(data);
    source6(db);db.exec('INSERT INTO personal_recovery_source_versions VALUES(7,0);INSERT INTO personal_recovery_source_versions VALUES(8,0);INSERT INTO personal_recovery_source_versions VALUES(9,0);INSERT INTO personal_recovery_source_versions VALUES(10,0);INSERT INTO personal_recovery_source_versions VALUES(11,0);INSERT INTO personal_recovery_source_versions VALUES(13,0)');const unknown=versions(db);expect(()=>migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(versions(db)).toEqual(unknown);
    source6(db);db.exec('DROP TRIGGER personal_integration_memory_use_retain');const weak=versions(db);expect(()=>migratePersonalMemoryStatusJournal(db)).toThrow('RESTORE_QUARANTINED');expect(versions(db)).toEqual(weak);
  }finally{vault.dispose();db.close();}
});
