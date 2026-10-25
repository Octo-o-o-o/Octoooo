import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationMemoryUseSchema} from './personal-integration-memory-use-schema.js';

/** Source8 adds ORIGINAL identity-link watermarks to the existing Recovery
 * metadata ledger. Old links are retained, never backfilled into approvals;
 * they need an explicit strong re-link before the new identity reader accepts
 * them. Source7 readers reject this version instead of ignoring revocations. */
export function migratePersonalIntegrationIdentityFences(db:Database.Database):void {
  db.transaction(()=>{
    const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
    if(![7,8,9,10,11,12,13,14,15,16].includes(versions.length)||versions.some((row,index)=>row.version!==index+1))throw new HostError('RESTORE_QUARANTINED');
    assertPersonalIntegrationMemoryUseSchema(db,5);if(versions.length>=8)return;
    if(db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-identity:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-identity:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(8,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}
