import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {removeEmptyIntegrationSchedulesFixtureSchema} from './helpers/integration-old-source-schema.js';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';

async function previous(){
 const base=new URL('./fixtures/migrations/original-memory-source14-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
 return await import(new URL('source14.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
function retained(db:Database.Database){
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name<>'personal_recovery_source_versions' ORDER BY name").all()as Array<{name:string}>;
 return Object.fromEntries(tables.map(v=>[v.name,db.prepare('SELECT * FROM "'+v.name.replaceAll('"','""')+'" ORDER BY rowid').all()]));
}
it('captured Source14 upgrades atomically through Source15 to the current Source16 and its real old reader refuses the result without writing',async()=>{
 const old=await previous(),db=new Database(':memory:'),vault=new PersonalVault(db);
 try{
  removeEmptyIntegrationSchedulesFixtureSchema(db);old.migratePersonalRecoverySource(db);const before=retained(db),exec=db.exec.bind(db);
  const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(15'))throw Error('PUBLIC interrupted Source15');return result;});
  expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC interrupted Source15');fault.mockRestore();
  expect(retained(db)).toEqual(before);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:14});
  old.migratePersonalRecoverySource(db);migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
  expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});
  const snapshot=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(snapshot)).toBe(true);
  migratePersonalRecoverySource(db);expect(retained(db)).toEqual(before);
 }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it('retains an actual Original unknown mutation, ciphertext, grant and accounting history through Source15',async()=>{
 const old=await previous(),f=await memoryOwnerFixture();
 try{
  const create=f.services.signing.create.bind(f.services.signing);vi.spyOn(f.services.signing,'create').mockImplementation(async(...args)=>{await create(...args);throw Error('PUBLIC lost Original Source14 acknowledgement');});
  await f.ownerIntents.stage(f.actor,'PUBLIC-Source14-unknown',f.connection.connectionId,{action:'memory.keys.create',operationId:'PUBLIC-Source14-key',spaceId:'unified',notAfter:f.now()+60000});
  await expect(f.ownerIntents.execute(f.actor,'PUBLIC-Source14-unknown',1)).rejects.toThrow('PUBLIC lost Original Source14 acknowledgement');
  removeEmptyIntegrationSchedulesFixtureSchema(f.db);old.migratePersonalRecoverySource(f.db);const before=retained(f.db);
  migratePersonalRecoverySource(f.db);expect(retained(f.db)).toEqual(before);expect(await f.ownerIntents.get(f.actor,'PUBLIC-Source14-unknown')).toMatchObject({state:'unknown',result:null});
 }finally{vi.restoreAllMocks();f.close();}
});
it.each(['unknown-version','version-gap','unanchored-schedule']as const)('quarantines %s without deleting or repairing its evidence',mode=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);
 try{
  removeEmptyIntegrationSchedulesFixtureSchema(db);
  if(mode==='unknown-version')db.exec('INSERT INTO personal_recovery_source_versions VALUES(17,0)');
  if(mode==='version-gap')db.exec('DELETE FROM personal_recovery_source_versions WHERE version=12');
  if(mode==='unanchored-schedule')db.prepare("INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES(?,'unified','integration',1,'active','PUBLIC-unanchored',0,0)").run('integration-schedule:'+'a'.repeat(64));
  const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow();expect(db.serialize().equals(before)).toBe(true);
 }finally{vault.dispose();db.close();}
});
