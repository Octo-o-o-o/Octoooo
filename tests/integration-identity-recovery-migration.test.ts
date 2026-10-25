import {expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {executionFixture,fixtureScope,fixtureTime} from './multi-device-fixture.js';
import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';

async function previous(){
  const base=new URL('./fixtures/migrations/original-memory-source7-use5/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,base))).digest('hex')).toBe(file.sha256);
  const path=new URL('source7.mjs',base).href;return await import(path) as {migratePersonalRecoverySource:typeof migratePersonalRecoverySource};
}
const retained=(db:Database.Database)=>Object.fromEntries(['personal_objects','personal_integration_memory_uses','personal_integration_memory_contexts','personal_integration_memory_reservations','personal_data_budget','personal_recovery_metadata_events','personal_recovery_metadata_state','personal_recovery_source_events','personal_recovery_source_outbox'].map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));

it('resumes an interrupted captured Source7 upgrade, retains old encrypted link revision and requires an explicit strong re-link',async()=>{
  const old=await previous(),execution=await executionFixture(),db=new Database(':memory:'),vault=new PersonalVault(db,()=>fixtureTime);await vault.initialize('PUBLIC identity migration fixture');
  try{
    const status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence},fingerprint='PUBLIC original Owner fingerprint',id='integration-owner-link:'+integrationDigest(['tenant-a','alice','device-a']).slice(7);
    // The former encrypted row shape and its actual revision are retained;
    // no missing historical metadata is fabricated during the schema upgrade.
    for(let revision=1;revision<=4;revision++)vault.writeServiceObject('integration',id,revision,{tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',ownerId:status.ownerId!,ownerAuthenticationFingerprint:fingerprint,authorityId:'authority-a',authorityEpoch:'1',revision,state:'active',expected});
    removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=8');old.migratePersonalRecoverySource(db);const data=retained(db),exec=db.exec.bind(db),fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(8'))throw Error('PUBLIC Source8 interruption');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC Source8 interruption');fault.mockRestore();expect(retained(db)).toEqual(data);expect(db.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get()).toEqual({version:7});old.migratePersonalRecoverySource(db);
    migratePersonalRecoverySource(db);expect(retained(db)).toEqual(data);expect(()=>old.migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');migratePersonalRecoverySource(db);
    expect(db.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get()).toEqual({version:16});
    const links=new PersonalIntegrationIdentities(db,vault,execution.database,()=>fingerprint,()=>fixtureTime),session={tenant:'tenant-a',actor:'alice',device:'device-a',csrf:'PUBLIC csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
    await execution.database.transact(fixtureScope(),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:rows=>({result:null,writes:[{table:'auth_sessions',expectedRevision:'1',value:{...rows.get('session')![0]!,revision:'2',strong_auth_at:fixtureTime}}]})});
    expect(links.describe({tenant:session.tenant,actor:session.actor,device:session.device})).toEqual({state:'stale',revision:4});await expect(links.actor(session,expected,'PUBLIC-old-link-denied')).rejects.toThrow('AUTH_REVOKED');
    await expect(links.link(session,expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:4})).resolves.toMatchObject({state:'active',revision:5});
    const actor=await links.actor(session,expected,'PUBLIC-explicit-relink');expect(()=>links.ownerCommitFence(actor).assertCurrent()).not.toThrow();
    const graph=new SqlitePersonalRecoverySource(db).prepare({tenantId:session.tenant,installationId:'PUBLIC migration installation',authorityFingerprint:'sha256:'+'a'.repeat(64)});expect(graph.records).toHaveLength(2);
    expect(vault.status()).toMatchObject(expected);expect(vault.readServiceObject('integration',id)?.revision).toBe(5);expect(JSON.stringify(graph.records)).not.toContain(id);expect(JSON.stringify(graph.records)).not.toContain(fingerprint);
  }finally{vi.restoreAllMocks();vault.dispose();db.close();await execution.close();}
});
it('rejects unknown, half and unanchored Source8 fences without repairing or promoting the original rows',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC unanchored identity fixture');try{
    db.exec('DELETE FROM personal_recovery_source_versions WHERE version=7');const half=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(half)).toBe(true);
    db.exec('INSERT INTO personal_recovery_source_versions VALUES(7,0);INSERT INTO personal_recovery_source_versions VALUES(17,0)');const unknown=db.serialize();expect(()=>migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');expect(db.serialize().equals(unknown)).toBe(true);
    removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=8');vault.writeServiceObject('integration','integration-memory-identity:'+'a'.repeat(64),1,{format:'PUBLIC unanchored identity candidate'});
    const before=retained(db);expect(()=>migratePersonalRecoverySource(db)).toThrow('RESTORE_QUARANTINED');expect(retained(db)).toEqual(before);
  }finally{vault.dispose();db.close();}
});
