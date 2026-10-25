import {it,expect,vi} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalPrivateMemoryUses} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-private-schema.js';
import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';

const directory=new URL('./fixtures/migrations/original-memory-source4-use2/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',directory),'utf8')) as {files:Array<{path:string;sha256:string}>};
async function previous(){
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,directory))).digest('hex')).toBe(file.sha256);
  return await import(new URL('source4.mjs',directory).href) as {migratePersonalRecoverySource(db:Database.Database):void};
}
function fixture(){
  const db=new Database(':memory:'),vault=new PersonalVault(db);
  removeEmptyIntegrationAuthFixtureSchema(db);
  // This is an isolated schema fixture, never a downgrade entry point. It
  // reconstructs the exact captured old version guards without business data.
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=5;DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)');
  return{db,close:()=>{vault.dispose();db.close();}};
}
const versions=(db:Database.Database)=>({source:db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all(),use:db.prepare('SELECT version FROM personal_integration_memory_use_version').get()});
it('rolls an interrupted Source5/Use3 fence back atomically, resumes once and makes the actual captured Source4 migrator reject it',async()=>{
  const old=await previous(),x=fixture();try{
    expect(()=>old.migratePersonalRecoverySource(x.db)).not.toThrow();const before=versions(x.db),guards=x.db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'personal_integration_memory_*' AND name!='personal_integration_memory_use_version' ORDER BY name").all();
    const execute=x.db.exec.bind(x.db),fault=vi.spyOn(x.db,'exec').mockImplementation(sql=>{const result=execute(sql);if(sql.includes('CHECK(version=3)'))throw Error('PUBLIC interrupted Use3 fence');return result;});
    expect(()=>migratePersonalPrivateMemoryUses(x.db)).toThrow('PUBLIC interrupted Use3 fence');fault.mockRestore();expect(versions(x.db)).toEqual(before);expect(()=>old.migratePersonalRecoverySource(x.db)).not.toThrow();
    migratePersonalPrivateMemoryUses(x.db);const committed=versions(x.db);expect(committed).toEqual({source:[{version:1},{version:2},{version:3},{version:4},{version:5}],use:{version:3}});
    expect(x.db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'personal_integration_memory_*' AND name!='personal_integration_memory_use_version' ORDER BY name").all()).toEqual(guards);
    migratePersonalPrivateMemoryUses(x.db);expect(versions(x.db)).toEqual(committed);expect(()=>old.migratePersonalRecoverySource(x.db)).toThrow('Unsupported Personal recovery source version');expect(versions(x.db)).toEqual(committed);
  }finally{vi.restoreAllMocks();x.close();}
});
it('preserves an incomplete or unknown replay fence for reconciliation instead of silently adopting it',()=>{
  const x=fixture();try{
    x.db.exec('DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=3));INSERT INTO personal_integration_memory_use_version VALUES(3)');
    const partial=versions(x.db);expect(()=>migratePersonalPrivateMemoryUses(x.db)).toThrow('RESTORE_QUARANTINED');expect(versions(x.db)).toEqual(partial);
    x.db.exec('INSERT INTO personal_recovery_source_versions VALUES(6,0)');const unknown=versions(x.db);expect(()=>migratePersonalPrivateMemoryUses(x.db)).toThrow('RESTORE_QUARANTINED');expect(versions(x.db)).toEqual(unknown);
  }finally{x.close();}
});
