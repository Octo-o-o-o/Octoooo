import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalMemoryExchangeJournal} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-exchange-schema.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {PersonalIntegrationMemoryUses,type OriginalMemoryUseInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-uses.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';

const directory=new URL('./fixtures/migrations/original-memory-source5-use3/',import.meta.url);
async function previous(){
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',directory),'utf8')) as {files:Array<{path:string;sha256:string}>};
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,directory))).digest('hex')).toBe(file.sha256);
  return await import(new URL('source5.mjs',directory).href) as {migratePersonalRecoverySource(db:Database.Database):void};
}
// Isolated fixture reconstruction of the exact captured schema guards. This
// is never a production downgrade or an assertion that the old product ran.
function source5(db:Database.Database){removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=6;DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=3));INSERT INTO personal_integration_memory_use_version VALUES(3)');}
const versions=(db:Database.Database)=>({source:db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all(),use:db.prepare('SELECT version FROM personal_integration_memory_use_version').get()});
function retained(db:Database.Database){
  const tables=['personal_objects','personal_integration_memory_uses','personal_integration_memory_contexts','personal_integration_memory_reservations','personal_data_budget','personal_recovery_metadata_events','personal_recovery_metadata_state','personal_recovery_source_events','personal_recovery_source_outbox'];
  return Object.fromEntries(tables.map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
}
it('rolls interrupted Use4 DDL back to captured Source5, then completes the current Source15 fence without rewriting history',async()=>{
  const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);try{
    source5(db);old.migratePersonalRecoverySource(db);const before=versions(db),data=retained(db);
    const exec=db.exec.bind(db),fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('CHECK(version=4)'))throw Error('PUBLIC interrupted Use4 fence');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC interrupted Use4 fence');fault.mockRestore();expect(versions(db)).toEqual(before);expect(retained(db)).toEqual(data);old.migratePersonalRecoverySource(db);
    migratePersonalRecoverySource(db);const committed=versions(db);expect(committed).toEqual({source:[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(version=>({version})),use:{version:5}});expect(retained(db)).toEqual(data);
    migratePersonalMemoryExchangeJournal(db);expect(versions(db)).toEqual(committed);expect(retained(db)).toEqual(data);expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(versions(db)).toEqual(committed);
  }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it('preserves populated unknown uses, encrypted snapshots, accounting and recovery outbox bytes without inventing an original request',async()=>{
  const old=await previous(),x=await memorySourceFixture({withoutConnectionRegistrationForMigration:true});try{
    const input:OriginalMemoryUseInput={identity:{connectionId:x.connection.connectionId,nativeInstanceId:x.connection.instanceId,kind:'use',useOperationId:'PUBLIC-retained-unknown-use'},sourceRequestId:'PUBLIC-retained-source-request',requestDigest:integrationDigest('PUBLIC-retained-request'),spaceId:'unified',use:'model_send',recipient:x.registry.resolve(x.registered[1]!.id),contextIds:x.modelContexts.contexts.map(c=>c.id),expected:x.boundary()};
    const uses=new PersonalIntegrationMemoryUses(x.db,x.vault,x.data,x.now),receipt=uses.reserve(input);source5(x.db);old.migratePersonalRecoverySource(x.db);const data=retained(x.db),budget=x.db.prepare('SELECT * FROM personal_data_budget').all();
    migratePersonalRecoverySource(x.db);expect(retained(x.db)).toEqual(data);expect(uses.receipt(input.identity,input.requestDigest)).toEqual(receipt);expect(()=>uses.privateExchange(input.requestDigest)).toThrow('DELIVERY_UNKNOWN');expect(uses.reserve(input)).toEqual(receipt);expect(x.db.prepare('SELECT * FROM personal_data_budget').all()).toEqual(budget);
    expect(()=>old.migratePersonalRecoverySource(x.db)).toThrow('Unsupported Personal recovery source version');
  }finally{x.close();}
});
it('leaves half fences, unknown source versions and weakened original retain guards untouched',()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);try{
    db.exec('DELETE FROM personal_recovery_source_versions WHERE version=6');const partial=versions(db),data=retained(db);expect(()=>migratePersonalMemoryExchangeJournal(db)).toThrow('RESTORE_QUARANTINED');expect(versions(db)).toEqual(partial);expect(retained(db)).toEqual(data);
    source5(db);db.exec('INSERT INTO personal_recovery_source_versions VALUES(6,0);INSERT INTO personal_recovery_source_versions VALUES(7,0);INSERT INTO personal_recovery_source_versions VALUES(8,0);INSERT INTO personal_recovery_source_versions VALUES(9,0);INSERT INTO personal_recovery_source_versions VALUES(10,0);INSERT INTO personal_recovery_source_versions VALUES(11,0);INSERT INTO personal_recovery_source_versions VALUES(13,0)');const unknown=versions(db);expect(()=>migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(versions(db)).toEqual(unknown);
    db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=6;DROP TRIGGER personal_integration_memory_use_retain');const weakened=versions(db);expect(()=>migratePersonalRecoverySource(db)).toThrow('RESTORE_QUARANTINED');expect(versions(db)).toEqual(weakened);expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_memory_use_retain'").get()).toBeUndefined();
  }finally{vault.dispose();db.close();}
});
