import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {removeEmptyIntegrationPairingFixtureSchema} from './helpers/integration-old-source-schema.js';

async function previous(){
  const base=new URL('./fixtures/migrations/original-memory-source9-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
  return await import(new URL('source9.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
const retained=(db:Database.Database)=>Object.fromEntries(['personal_objects','personal_recovery_source_events','personal_recovery_source_outbox','personal_recovery_metadata_events','personal_recovery_metadata_state','personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts','personal_integration_auth_challenges'].map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
it('upgrades actual captured Source9 to Source10 atomically, resumes interruption and makes the unchanged old reader refuse rollback',async()=>{
  const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC pairing schema fixture');try{
    removeEmptyIntegrationPairingFixtureSchema(db);old.migratePersonalRecoverySource(db);const before=retained(db),exec=db.exec.bind(db);
    const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(10'))throw Error('PUBLIC Source10 interrupted');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC Source10 interrupted');fault.mockRestore();expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:9});expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_pairing_version'").get()).toBeUndefined();old.migratePersonalRecoverySource(db);
    migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});expect(db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()).toEqual({n:0});
    const current=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(current)).toBe(true);migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
  }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it.each(['half','unknown','weakened','unanchored']as const)('retains %s pairing migration state for reconciliation',mode=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);try{
    if(mode==='half')db.exec('DELETE FROM personal_recovery_source_versions WHERE version=9');
    if(mode==='unknown')db.exec('INSERT INTO personal_recovery_source_versions VALUES(17,0)');
    if(mode==='weakened')db.exec('DROP TRIGGER personal_integration_pairing_retain');
    if(mode==='unanchored'){removeEmptyIntegrationPairingFixtureSchema(db);db.exec("INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES('integration-pairing-setup:"+'a'.repeat(64)+"','unified','integration',1,'active','PUBLIC-unanchored',0,0)");}
    const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow();expect(db.serialize().equals(before)).toBe(true);
  }finally{vault.dispose();db.close();}
});
