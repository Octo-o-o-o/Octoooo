import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';
import {removeEmptyIntegrationSchedulesFixtureSchema} from './helpers/integration-old-source-schema.js';

async function previous(){
 const base=new URL('./fixtures/migrations/original-memory-source13-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
 return await import(new URL('source13.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
// Synthetic fixture construction only. Every new table/prefix must be empty;
// production never downgrades or discards unknown records to open old code.
function source13(db:Database.Database){
 removeEmptyIntegrationSchedulesFixtureSchema(db);
 expect(db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-a2a-*'").get()).toEqual({n:0});
 expect(db.prepare("SELECT count(*) n FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-*'").get()).toEqual({n:0});
 expect(db.prepare('SELECT count(*) n FROM personal_integration_a2a_tasks_v2').get()).toEqual({n:0});
 db.exec('DROP TABLE personal_integration_a2a_tasks_v2');expect(db.prepare('DELETE FROM personal_recovery_source_versions WHERE version=14').run().changes).toBe(1);
}
function retained(db:Database.Database){
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN('personal_recovery_source_versions','personal_integration_a2a_tasks_v2') ORDER BY name").all()as Array<{name:string}>;
 return Object.fromEntries(tables.map(v=>[v.name,db.prepare('SELECT * FROM "'+v.name.replaceAll('"','""')+'" ORDER BY rowid').all()]));
}
it('captured Source13 upgrades atomically and the old reader rejects Source14 without changing bytes',async()=>{
 const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);try{
  source13(db);old.migratePersonalRecoverySource(db);const before=retained(db),exec=db.exec.bind(db);
  const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(14'))throw Error('PUBLIC interrupted Source14');return result;});
  expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC interrupted Source14');fault.mockRestore();
  expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:13});expect(db.prepare("SELECT name FROM sqlite_master WHERE name='personal_integration_a2a_tasks_v2'").get()).toBeUndefined();
  old.migratePersonalRecoverySource(db);migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});expect(db.prepare('SELECT count(*) n FROM personal_integration_a2a_tasks_v2').get()).toEqual({n:0});
  const snapshot=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(snapshot)).toBe(true);
  migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
 }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it('Source14 retains Original unknown mutation, encrypted grant and accounting histories',async()=>{
 const old=await previous(),f=await memoryOwnerFixture();try{
  const create=f.services.signing.create.bind(f.services.signing);vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{await create(...args);throw Error('PUBLIC lost Original acknowledgement');});
  await f.ownerIntents.stage(f.actor,'PUBLIC-Source13-unknown',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-Source13-key',spaceId:'unified',notAfter:f.now()+60000});
  await expect(f.ownerIntents.execute(f.actor,'PUBLIC-Source13-unknown',1)).rejects.toThrow('PUBLIC lost Original acknowledgement');source13(f.db);old.migratePersonalRecoverySource(f.db);const before=retained(f.db);
  migratePersonalRecoverySource(f.db);expect(retained(f.db)).toEqual(before);expect(await f.ownerIntents.get(f.actor,'PUBLIC-Source13-unknown')).toMatchObject({state:'unknown',result:null});
 }finally{vi.restoreAllMocks();f.close();}
});
it.each(['legacy-index','legacy-ciphertext','new-unanchored','unknown-version','version-gap']as const)('Source14 quarantines %s without deleting or repairing evidence',mode=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);try{
  source13(db);
  if(mode==='legacy-index')db.exec("CREATE TABLE personal_integration_a2a_tasks(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,connection_id TEXT NOT NULL,object_id TEXT NOT NULL,revision INTEGER NOT NULL);INSERT INTO personal_integration_a2a_tasks VALUES('PUBLIC-old','tenant-a','actor-a','connection-a','PUBLIC-unknown-object',1)");
  if(mode==='legacy-ciphertext'||mode==='new-unanchored')db.prepare("INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES(?,'unified','integration',1,'active','PUBLIC-unanchored',0,0)").run((mode==='legacy-ciphertext'?'integration-a2a:':'integration-a2a-task:')+'a'.repeat(64));
  if(mode==='unknown-version')db.exec('INSERT INTO personal_recovery_source_versions VALUES(14,0),(15,0),(16,0),(17,0)');
  if(mode==='version-gap')db.exec('DELETE FROM personal_recovery_source_versions WHERE version=12');
  const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow();expect(db.serialize().equals(before)).toBe(true);
 }finally{vault.dispose();db.close();}
});
