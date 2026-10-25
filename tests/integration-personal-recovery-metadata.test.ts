import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';

const target={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
const id='integration-memory-receiver:'+integrationDigest('PUBLIC registration').slice(7);
function boundary(vault:PersonalVault){const s=vault.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};}
function write(db:Database.Database,vault:PersonalVault,revision:number,value:unknown){
  vault.withObservedTime(()=>db.transaction(()=>{vault.writeServiceObject('integration',id,revision,value);vault.recordIntegrationMemoryMetadata(id,boundary(vault));}).immediate());
}

it('atomically anchors receiver metadata revisions without invalidating the original permission boundary',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC metadata recovery fixture');
  try{
    const source=new SqlitePersonalRecoverySource(db),expected=boundary(vault),initial=source.prepare(target),value={revision:1,state:'active',secretRoute:'PUBLIC receipt-derived route'};
    expect(()=>vault.withObservedTime(()=>db.transaction(()=>{vault.writeServiceObject('integration',id,1,value);vault.recordIntegrationMemoryMetadata(id,expected);throw Error('PUBLIC rollback');})())).toThrow('PUBLIC rollback');
    expect(source.prepare(target)).toEqual(initial);expect(vault.readServiceObject('integration',id)).toBe(null);
    write(db,vault,1,value);const first=source.prepare(target);expect(first.records).toHaveLength(2);expect(boundary(vault)).toEqual(expected);vault.withObservedTime(()=>db.transaction(()=>vault.assertOwnerWriteBoundary(expected)).immediate());
    expect(first.records[1]!.value).toMatchObject({kind:'personal_source_metadata',metadataSequence:'1',objectRevision:'1',valueDigest:integrationDigest(value)});
    expect(JSON.stringify(first.records)).not.toContain(id);expect(JSON.stringify(first.records)).not.toContain(value.secretRoute);
    vault.assertIntegrationMemoryMetadata(id,1,value);expect(()=>vault.assertIntegrationMemoryMetadata(id,1,{...value,state:'revoked'})).toThrow('RESTORE_QUARANTINED');
    const oldGuard=first.guard;write(db,vault,2,{revision:2,state:'revoked'});const second=source.prepare(target);
    expect(boundary(vault)).toEqual(expected);expect(second.records).toHaveLength(3);expect(()=>source.assertGuard(oldGuard)).toThrow('FENCE_STALE');
    expect(()=>source.assertRemote(first.records,true)).toThrow('RESTORE_QUARANTINED');source.assertRemote(second.records,true);
    vault.lock();expect(source.prepare(target).records).toEqual(second.records);expect(()=>source.assertGuard(second.guard)).toThrow('FENCE_STALE');
  }finally{vault.dispose();db.close();}
});

it('rejects incomplete metadata writes, lost local fences, and a business backup older than the independent metadata head',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC metadata rollback fixture');let restored:Database.Database|undefined;
  try{
    const source=new SqlitePersonalRecoverySource(db);source.prepare(target);write(db,vault,1,{revision:1,state:'active'});source.prepare(target);const old=db.serialize();
    write(db,vault,2,{revision:2,state:'revoked'});const remote=source.prepare(target);
    restored=new Database(old);const oldSource=new SqlitePersonalRecoverySource(restored);oldSource.prepare(target);expect(()=>oldSource.assertRemote(remote.records,true)).toThrow('AUTH_REVOKED');
    expect(()=>db.prepare('DELETE FROM personal_recovery_metadata_events').run()).toThrow('Immutable');
    db.exec('DROP TRIGGER personal_recovery_metadata_no_delete; DELETE FROM personal_recovery_metadata_events WHERE sequence=2');
    expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');migratePersonalRecoverySource(db);expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');
  }finally{restored?.close();vault.dispose();db.close();}
  const incomplete=new Database(':memory:'),other=new PersonalVault(incomplete);await other.initialize('PUBLIC incomplete metadata fixture');
  try{other.writeServiceObject('integration',id,1,{revision:1});expect(()=>new SqlitePersonalRecoverySource(incomplete).prepare(target)).toThrow('RESTORE_QUARANTINED');}
  finally{other.dispose();incomplete.close();}
});

/** Reconstruct the exact former table shape while retaining its real canonical
 * values/confirmed receipts. No new metadata existed in source version 1. */
function originalV1(db:Database.Database){removeEmptyIntegrationAuthFixtureSchema(db);
  expect(db.prepare('SELECT count(*) n FROM personal_integration_memory_uses').get()).toEqual({n:0});
  db.exec(`DROP TABLE personal_recovery_metadata_events; DROP TABLE personal_recovery_metadata_state;
    DROP TABLE personal_integration_memory_contexts;DROP TABLE personal_integration_memory_reservations;DROP TABLE personal_integration_memory_uses;DROP TABLE personal_integration_memory_use_version;
    ALTER TABLE personal_recovery_source_outbox RENAME TO public_v2_outbox;
    CREATE TABLE personal_recovery_source_outbox(
      id TEXT PRIMARY KEY,restriction_sequence INTEGER NOT NULL UNIQUE CHECK(restriction_sequence>=0),
      tenant_id TEXT NOT NULL,installation_id TEXT NOT NULL,authority_fingerprint TEXT NOT NULL,
      value_json TEXT NOT NULL,payload_digest TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN('prepared','confirmed')),anchor_sequence TEXT,anchor_digest TEXT,
      CHECK((state='prepared' AND anchor_sequence IS NULL AND anchor_digest IS NULL) OR
        (state='confirmed' AND anchor_sequence IS NOT NULL AND anchor_digest IS NOT NULL)));
    INSERT INTO personal_recovery_source_outbox SELECT id,source_sequence,tenant_id,installation_id,authority_fingerprint,value_json,payload_digest,state,anchor_sequence,anchor_digest FROM public_v2_outbox;
    DROP TABLE public_v2_outbox; DELETE FROM personal_recovery_source_versions WHERE version>=2;`);
}
it('migrates source v1 receipts byte-for-byte, rolls back interrupted DDL, and never silently promotes unanchored registrations',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC source v1 migration fixture');
  try{
    const source=new SqlitePersonalRecoverySource(db),prepared=source.prepare(target),binding=prepared.records[0]!;
    source.confirm(binding.id,binding.value,{sequence:'3',digest:'sha256:'+'2'.repeat(64)});originalV1(db);
    const before=db.prepare('SELECT id,value_json,payload_digest,state,anchor_sequence,anchor_digest FROM personal_recovery_source_outbox').all(),execute=db.exec.bind(db);
    const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=execute(sql);if(sql.includes('ALTER TABLE personal_recovery_source_outbox RENAME'))throw Error('PUBLIC v2 DDL interruption');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC v2 DDL interruption');fault.mockRestore();
    expect(db.prepare('SELECT version FROM personal_recovery_source_versions').all()).toEqual([{version:1}]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='personal_recovery_metadata_events'").get()).toBeUndefined();
    migratePersonalRecoverySource(db);expect(db.prepare('SELECT id,value_json,payload_digest,state,anchor_sequence,anchor_digest FROM personal_recovery_source_outbox').all()).toEqual(before);
    expect(source.prepare(target).records).toEqual([{...binding,confirmed:true}]);migratePersonalRecoverySource(db);
    expect(db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()).toEqual([{version:1},{version:2},{version:3},{version:4},{version:5},{version:6},{version:7},{version:8},{version:9},{version:10},{version:11},{version:12},{version:13},{version:14},{version:15},{version:16}]);
    // A frozen v1 runtime's existing version rule rejects the v2 store.
    expect((db.prepare('SELECT version FROM personal_recovery_source_versions').all() as Array<{version:number}>).some(row=>row.version!==1)).toBe(true);
    originalV1(db);vault.writeServiceObject('integration',id,1,{revision:1,state:'active'});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('Unanchored integration metadata');
  }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});
