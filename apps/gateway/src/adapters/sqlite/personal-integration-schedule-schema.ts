import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';

/** Every encrypted schedule has an immutable Original Recovery event. Missing
 * ciphertext or metadata is loss, never an empty registry after restart. */
export function assertPersonalIntegrationSchedules(db:Database.Database):void{
 const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
 if(![15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
 const rows=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-schedule:*' ORDER BY id").all() as Array<{id:string;kind:string;revision:number;state:string}>;
 const events=db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-schedule:*' GROUP BY object_id ORDER BY object_id").all() as Array<{object_id:string;revision:number}>;
 if(rows.length!==events.length||rows.some((r,i)=>r.kind!=='integration'||r.state!=='active'||r.id!==events[i]!.object_id||r.revision!==events[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
}
export function migratePersonalIntegrationSchedules(db:Database.Database):void{
 db.transaction(()=>{
  const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
  if(![14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
  if(versions.length===14){
   if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-schedule:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-schedule:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
   db.exec("INSERT INTO personal_recovery_source_versions VALUES(15,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }
  assertPersonalIntegrationSchedules(db);
 }).immediate();
}
