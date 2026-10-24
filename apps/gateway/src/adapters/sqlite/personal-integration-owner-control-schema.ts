import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';

/** One encrypted active slot per original Owner/connection. The append-only
 * Recovery metadata is its index; losing ciphertext cannot become absence. */
export function assertPersonalIntegrationOwnerControls(db:Database.Database):void{
 const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;if(![13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
 const rows=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-owner-control:*' ORDER BY id").all()as Array<{id:string;kind:string;revision:number;state:string}>;
 const events=db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' GROUP BY object_id ORDER BY object_id").all()as Array<{object_id:string;revision:number}>;
 if(rows.length!==events.length||rows.some((r,i)=>r.kind!=='integration'||r.state!=='active'||r.id!==events[i]!.object_id||r.revision!==events[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
}
export function migratePersonalIntegrationOwnerControls(db:Database.Database):void{
 db.transaction(()=>{
  const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
  if(![12,13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
  if(versions.length===12){
   if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-owner-control:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
   db.exec("INSERT INTO personal_recovery_source_versions VALUES(13,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }
  assertPersonalIntegrationOwnerControls(db);
 }).immediate();
}
