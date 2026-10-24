import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';

/** Source16 changes the meaning of Original pairing metadata. Older readers
 * must refuse it; the old grant, ciphertext and all receipts stay in place. */
export function assertPersonalIntegrationPairingRecovery(db:Database.Database):void{
 const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
 if(versions.length!==16||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
 const rows=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-pairing-recovery:*' ORDER BY id").all()as Array<{id:string;kind:string;revision:number;state:string}>;
 const events=db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-recovery:*' GROUP BY object_id ORDER BY object_id").all()as Array<{object_id:string;revision:number}>;
 if(rows.length!==events.length||rows.some((v,i)=>v.kind!=='integration'||v.state!=='active'||v.id!==events[i]!.object_id||v.revision!==events[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
}
export function migratePersonalIntegrationPairingRecovery(db:Database.Database):void{
 db.transaction(()=>{
  const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
  if(![15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
  if(versions.length===15){
   if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-pairing-recovery:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-recovery:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
   db.exec("INSERT INTO personal_recovery_source_versions VALUES(16,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }
  assertPersonalIntegrationPairingRecovery(db);
 }).immediate();
}
