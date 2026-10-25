import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {removeEmptyIntegrationConnectionFixtureSchema} from './helpers/integration-old-source-schema.js';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

async function source10(){
 const base=new URL('./fixtures/migrations/original-memory-source10-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
 return await import(new URL('source10.mjs',base).href)as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
it('upgrades the captured Source10 reader with an atomic Source11 fence and refuses old-runtime rollback',async()=>{
 const old=await source10(),db=new Database(':memory:'),vault=new PersonalVault(db);try{
  removeEmptyIntegrationConnectionFixtureSchema(db);old.migratePersonalRecoverySource(db);const before=db.serialize(),exec=db.exec.bind(db);
  const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(11'))throw Error('PUBLIC Source11 interrupted');return result;});
  expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC Source11 interrupted');fault.mockRestore();expect(db.serialize().equals(before)).toBe(true);
  migratePersonalRecoverySource(db);expect(db.prepare('SELECT max(version) v FROM personal_recovery_source_versions').get()).toEqual({v:16});
  const after=db.serialize();expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(after)).toBe(true);migratePersonalRecoverySource(db);expect(db.serialize().equals(after)).toBe(true);
 }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
it.each(['object','event']as const)('preserves an unanchored legacy connection %s without seeding a trusted recovery anchor',async(mode)=>{
 const old=await source10(),db=new Database(':memory:'),vault=new PersonalVault(db);try{
  removeEmptyIntegrationConnectionFixtureSchema(db);old.migratePersonalRecoverySource(db);
  const id='integration-connection:'+'a'.repeat(64);
  if(mode==='object')db.prepare("INSERT INTO personal_objects(id,space_id,kind,revision,state,envelope,created_at,updated_at) VALUES(?,'unified','integration',1,'active','PUBLIC-unknown-ciphertext',0,0)").run(id);
  else db.prepare('INSERT INTO personal_recovery_metadata_events(node_id,object_id,object_revision,value_digest,created_at) VALUES(?,?,1,?,0)').run('PUBLIC-node',id,integrationDigest('PUBLIC-unknown-binding'));
  const before=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow('Unanchored integration connection requires operator reconciliation');expect(db.serialize().equals(before)).toBe(true);
 }finally{vault.dispose();db.close();}
});
it('anchors new original registrations and rejects changed binding ciphertext even at the same revision',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
  const c=f.application.intents.connectionMetadata(f.connection.connectionId),id='integration-connection:'+integrationDigest(c.connectionId).slice(7),stored=f.vault.readServiceObject('integration',id)!;
  const event=f.db.prepare('SELECT value_digest FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY object_revision DESC LIMIT 1').get(id);
  expect(event).toEqual({value_digest:integrationDigest(c)});
  // Simulate restoring validly encrypted binding bytes from a different
  // branch of the same object revision, while retaining its anchored event.
  expect(stored.revision).toBe(1);f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(id);
  f.vault.writeServiceObject('integration',id,stored.revision,{...c,execution:{...c.execution,profileId:'PUBLIC-replayed-profile'}});
  expect(()=>f.application.intents.connectionMetadata(c.connectionId)).toThrow('RESTORE_QUARANTINED');
  expect(()=>f.application.intents.stage(f.actor,f.draft('PUBLIC-replayed-binding'))).toThrow('RESTORE_QUARANTINED');
 }finally{await f.close();clock.mockRestore();}
});
it.each(['object','event']as const)('detects removal of a connection %s in the locked-vault recovery source',async(mode)=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
  const id='integration-connection:'+integrationDigest(f.connection.connectionId).slice(7),source=new SqlitePersonalRecoverySource(f.db,f.vault),target={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
  expect(source.prepare(target).records.length).toBeGreaterThan(1);
  if(mode==='object')f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(id);
  else{f.db.exec('DROP TRIGGER personal_recovery_metadata_no_delete');f.db.prepare('DELETE FROM personal_recovery_metadata_events WHERE object_id=?').run(id);}
  f.vault.lock();expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');
 }finally{await f.close();clock.mockRestore();}
});
it('never repairs a missing anchor during an identical registration retry',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
  const id='integration-connection:'+integrationDigest(f.connection.connectionId).slice(7);
  f.db.exec('DROP TRIGGER personal_recovery_metadata_no_delete');f.db.prepare('DELETE FROM personal_recovery_metadata_events WHERE object_id=?').run(id);
  const before=f.db.prepare('SELECT * FROM personal_objects WHERE id=?').get(id);
  expect(()=>f.application.intents.register(f.actor,f.connection,f.invite)).toThrow('RESTORE_QUARANTINED');
  expect(f.db.prepare('SELECT * FROM personal_objects WHERE id=?').get(id)).toEqual(before);expect(f.db.prepare('SELECT 1 FROM personal_recovery_metadata_events WHERE object_id=?').get(id)).toBeUndefined();
 }finally{await f.close();clock.mockRestore();}
});
it('rejects actual old encrypted binding bytes against their newer anchored revision',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
  const id='integration-connection:'+integrationDigest(f.connection.connectionId).slice(7),old=f.db.prepare('SELECT revision,envelope FROM personal_objects WHERE id=?').get(id)as {revision:number;envelope:string};
  f.vault.withObservedTime(()=>f.db.transaction(()=>{f.vault.writeServiceObject('integration',id,2,{...f.connection,state:'revoked'});f.vault.recordIntegrationMemoryMetadata(id,f.actor.ownerBoundary);}).immediate());
  f.db.prepare('UPDATE personal_objects SET revision=?,envelope=? WHERE id=?').run(old.revision,old.envelope,id);
  expect(()=>f.application.intents.connectionMetadata(f.connection.connectionId)).toThrow('RESTORE_QUARANTINED');
  expect(()=>f.application.intents.stage(f.actor,f.draft('PUBLIC-old-ciphertext'))).toThrow('RESTORE_QUARANTINED');
  expect(()=>migratePersonalRecoverySource(f.db)).toThrow('RESTORE_QUARANTINED');
 }finally{await f.close();clock.mockRestore();}
});
