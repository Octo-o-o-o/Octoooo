import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationMemoryUseSchema} from './personal-integration-memory-use-schema.js';

/** Source6/Use4 fences authority-scoped private business identities and the
 * original signed request cache. Old minimal uses retain every byte/quota;
 * absence of an original request cannot authorize a new status or replay. */
export function migratePersonalMemoryExchangeJournal(db:Database.Database):void {
  db.transaction(()=>{
    const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
    if(![5,6,7,8,9,10,11,12,13,14,15,16].includes(versions.length)||versions.some((row,index)=>row.version!==index+1))throw new HostError('RESTORE_QUARANTINED');
    if(versions.length>=7){assertPersonalIntegrationMemoryUseSchema(db,5);return;}
    if(versions.length===6){assertPersonalIntegrationMemoryUseSchema(db,4);return;}
    assertPersonalIntegrationMemoryUseSchema(db,3);
    db.exec('DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=4));INSERT INTO personal_integration_memory_use_version VALUES(4)');
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(6,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}
