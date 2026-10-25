import {removeEmptyIntegrationA2AFixtureSchema} from './helpers/integration-old-source-schema.js';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';

async function previous(){
 const base=new URL('./fixtures/migrations/original-memory-source12-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
 return await import(new URL('source12.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
// Only this synthetic fixture can remove an empty marker. Production never
// downgrades or deletes unknown operations to make an older reader succeed.
function source12(db:Database.Database){
 removeEmptyIntegrationA2AFixtureSchema(db);
 for(const [table,column]of [['personal_objects','id'],['personal_recovery_metadata_events','object_id']])expect(db.prepare(`SELECT count(*) n FROM ${table} WHERE ${column} GLOB 'integration-owner-control:*'`).get()).toEqual({n:0});
 expect(db.prepare('DELETE FROM personal_recovery_source_versions WHERE version=13').run().changes).toBe(1);
}
function retained(db:Database.Database){
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN('personal_recovery_source_versions','personal_integration_a2a_tasks_v2') ORDER BY name").all()as Array<{name:string}>;
 return Object.fromEntries(tables.map(v=>[v.name,db.prepare('SELECT * FROM "'+v.name.replaceAll('"','""')+'" ORDER BY rowid').all()]));
}
it('upgrades the captured Source12 atomically and the old reader refuses Source13 without writing',async()=>{
 const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);try{
  source12(db);old.migratePersonalRecoverySource(db);const before=retained(db),exec=db.exec.bind(db);
  const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(13'))throw Error('PUBLIC interrupted Source13');return result;});
  expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC interrupted Source13');fault.mockRestore();expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:12});old.migratePersonalRecoverySource(db);
  migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});const snapshot=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(snapshot)).toBe(true);
  migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
 }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it('preserves an unknown Original Memory mutation, ciphertext, grants and accounting through Source13',async()=>{
 const old=await previous(),f=await memoryOwnerFixture();try{
  const create=f.services.signing.create.bind(f.services.signing);vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{await create(...args);throw Error('PUBLIC lost Original acknowledgement');});
  await f.ownerIntents.stage(f.actor,'PUBLIC-Source12-unknown',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-Source12-key',spaceId:'unified',notAfter:f.now()+60000});
  await expect(f.ownerIntents.execute(f.actor,'PUBLIC-Source12-unknown',1)).rejects.toThrow('PUBLIC lost Original acknowledgement');source12(f.db);old.migratePersonalRecoverySource(f.db);const before=retained(f.db);
  migratePersonalRecoverySource(f.db);expect(retained(f.db)).toEqual(before);expect(await f.ownerIntents.get(f.actor,'PUBLIC-Source12-unknown')).toMatchObject({state:'unknown',result:null});
 }finally{vi.restoreAllMocks();f.close();}
});
it.each(['unknown','gap','unanchored']as const)('quarantines %s without repairing or deleting evidence',mode=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);try{
  if(mode==='unknown')db.exec('INSERT INTO personal_recovery_source_versions VALUES(17,0)');
  if(mode==='gap')db.exec('DELETE FROM personal_recovery_source_versions WHERE version=12');
  if(mode==='unanchored'){source12(db);db.exec("INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES('integration-owner-control:"+'a'.repeat(64)+"','unified','integration',1,'active','PUBLIC-unanchored',0,0)");}
  const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow();expect(db.serialize().equals(before)).toBe(true);
 }finally{vault.dispose();db.close();}
});
