import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
export const personalIntegrationA2AObjects=[{table:'personal_integration_a2a_tasks_v2',content:'encrypted_reference',restore:'retain'}] as const;
const legacy=(db:Database.Database)=>{
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_a2a_tasks'").get()&&db.prepare('SELECT 1 FROM personal_integration_a2a_tasks LIMIT 1').get()||db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
};
/** v1 projections did not retain full device identity or Recovery anchors.
 * Preserve them for their matching runtime; never infer identity or backfill. */
export function assertPersonalIntegrationA2A(db:Database.Database):void{
 const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
 if(![14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');legacy(db);
 const columns=db.prepare("PRAGMA table_info(personal_integration_a2a_tasks_v2)").all() as Array<{name:string}>;
 if(columns.map(c=>c.name).join(',')!=='id,node_id,tenant_id,actor_id,device_id,connection_id,scope_digest,object_id,revision')throw new HostError('RESTORE_QUARANTINED');
 const objects=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' ORDER BY id").all() as Array<{id:string;kind:string;revision:number;state:string}>;
 const events=db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' GROUP BY object_id ORDER BY object_id").all() as Array<{object_id:string;revision:number}>;
 if(objects.length!==events.length||objects.some((o,i)=>o.kind!=='integration'||o.state!=='active'||o.id!==events[i]!.object_id||o.revision!==events[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
 const tasks=objects.filter(o=>o.id.startsWith('integration-a2a-task:'));
 const rows=db.prepare('SELECT object_id,revision FROM personal_integration_a2a_tasks_v2 ORDER BY object_id').all() as Array<{object_id:string;revision:number}>;
 if(rows.length!==tasks.length||rows.some((r,i)=>r.object_id!==tasks[i]!.id||r.revision!==tasks[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
}
export function migratePersonalIntegrationA2A(db:Database.Database):void{
 db.transaction(()=>{
  const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
  if(![13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
  if(versions.length===13){
   legacy(db);
   if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_a2a_tasks_v2'").get())throw new HostError('RESTORE_QUARANTINED');
   db.exec(`CREATE TABLE personal_integration_a2a_tasks_v2(id TEXT PRIMARY KEY,node_id TEXT NOT NULL,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,device_id TEXT NOT NULL,connection_id TEXT NOT NULL,scope_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0));
    INSERT INTO personal_recovery_source_versions VALUES(14,CAST(strftime('%s','now') AS INTEGER)*1000);`);
  }
  assertPersonalIntegrationA2A(db);
 }).immediate();
}
