import Database from 'better-sqlite3';
import {it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';

async function previous(){
  const base=new URL('./fixtures/migrations/original-memory-source8-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
  return await import(new URL('source8.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
const retained=(db:Database.Database)=>Object.fromEntries(['personal_objects','personal_recovery_source_events','personal_recovery_source_outbox','personal_recovery_metadata_events','personal_recovery_metadata_state','personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts'].map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
it('resumes the actual Source8-to-9 interruption and completes the current Source10 fence without rewriting history',async()=>{
  const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC operation auth schema fixture');try{
    removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DELETE FROM personal_recovery_source_versions WHERE version=9');old.migratePersonalRecoverySource(db);const before=retained(db),exec=db.exec.bind(db);
    const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(9'))throw Error('PUBLIC Source9 interrupted');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC Source9 interrupted');fault.mockRestore();expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:8});expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_auth_version'").get()).toBeUndefined();old.migratePersonalRecoverySource(db);
    migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});expect(db.prepare('SELECT count(*) n FROM personal_integration_auth_challenges').get()).toEqual({n:0});
    expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
  }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it('retains incomplete, unknown, weakened and unanchored authentication migrations for reconciliation',()=>{
  for(const mode of ['half','unknown','weakened','unanchored']as const){const db=new Database(':memory:'),vault=new PersonalVault(db);try{
    if(mode==='half')db.exec('DELETE FROM personal_recovery_source_versions WHERE version=8');
    if(mode==='unknown')db.exec('INSERT INTO personal_recovery_source_versions VALUES(17,0)');
    if(mode==='weakened')db.exec('DROP TRIGGER personal_integration_auth_retain');
    if(mode==='unanchored'){removeEmptyIntegrationAuthFixtureSchema(db);db.exec("DELETE FROM personal_recovery_source_versions WHERE version=9;INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES('integration-operation-auth:"+'a'.repeat(64)+"','unified','integration',1,'active','PUBLIC-unanchored',0,0)");}
    const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow();expect(db.serialize().equals(before)).toBe(true);
  }finally{vault.dispose();db.close();}}
});
