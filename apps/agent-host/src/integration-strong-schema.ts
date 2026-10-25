import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';

const tables=[
  ['integration_strong_version','CREATE TABLE integration_strong_version(singleton INTEGER PRIMARY KEY CHECK(singleton=1),version INTEGER NOT NULL CHECK(version=1))'],
  ['integration_strong_inbox',`CREATE TABLE integration_strong_inbox(id TEXT PRIMARY KEY,binding_digest TEXT NOT NULL,connection_id TEXT NOT NULL,native_instance_id TEXT NOT NULL,native_challenge_id TEXT NOT NULL,request_digest TEXT NOT NULL,request_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('pending','responded','acknowledged','expired','revoked')),request_data TEXT,response_data TEXT,response_digest TEXT,ack_data TEXT,tombstone_digest TEXT,UNIQUE(connection_id,native_instance_id,native_challenge_id))`],
  ['integration_strong_cursors','CREATE TABLE integration_strong_cursors(binding_digest TEXT PRIMARY KEY,stream_id TEXT NOT NULL,stream_epoch TEXT NOT NULL,sequence TEXT NOT NULL)'],
] as const;
const guards=[
  ['integration_strong_identity',`CREATE TRIGGER integration_strong_identity BEFORE UPDATE ON integration_strong_inbox WHEN NEW.id IS NOT OLD.id OR NEW.binding_digest IS NOT OLD.binding_digest OR NEW.connection_id IS NOT OLD.connection_id OR NEW.native_instance_id IS NOT OLD.native_instance_id OR NEW.native_challenge_id IS NOT OLD.native_challenge_id OR NEW.request_digest IS NOT OLD.request_digest OR NEW.request_hash IS NOT OLD.request_hash OR NEW.expires_at IS NOT OLD.expires_at OR OLD.response_digest IS NOT NULL AND NEW.response_digest IS NOT OLD.response_digest BEGIN SELECT RAISE(ABORT,'Immutable Strong-authentication carrier identity');END`],
  ['integration_strong_retain',`CREATE TRIGGER integration_strong_retain BEFORE DELETE ON integration_strong_inbox BEGIN SELECT RAISE(ABORT,'Strong-authentication carrier minimal receipt required');END`],
  ['integration_strong_no_rehydrate',`CREATE TRIGGER integration_strong_no_rehydrate BEFORE UPDATE ON integration_strong_inbox WHEN OLD.state IN('acknowledged','expired','revoked') AND (NEW.state NOT IN('acknowledged','expired','revoked') OR NEW.request_data IS NOT NULL OR NEW.response_data IS NOT NULL) BEGIN SELECT RAISE(ABORT,'Strong-authentication carrier payload cannot be restored');END`],
  ...tables.flatMap(([table])=>['INSERT','UPDATE','DELETE'].map(action=>[`${table}_writer_${action.toLowerCase()}`,`CREATE TRIGGER ${table}_writer_${action.toLowerCase()} BEFORE ${action} ON ${table} BEGIN SELECT CASE WHEN anyvia_strong_carrier_writer_version()!=1 THEN RAISE(ABORT,'Strong-authentication carrier writer mismatch') END;END`] as const)),
] as const;
const normalized=(sql:string)=>sql.replace(/\s+/g,'').replace(/;$/,'');
function assertSchema(db:Database.Database){
  const rows=db.prepare('SELECT singleton,version FROM integration_strong_version').all() as Array<{singleton:number;version:number}>;
  if(rows.length!==1||rows[0]!.singleton!==1||rows[0]!.version!==1)throw new HostError('RESTORE_QUARANTINED');
  for(const [name,sql] of [...tables,...guards]){
    const row=db.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(name) as {sql:string}|undefined;
    if(!row||normalized(row.sql)!==normalized(sql))throw new HostError('RESTORE_QUARANTINED');
  }
}
/** Additive Strong-authentication carrier journal v1 in the existing Host database. Its
 * version and retain guards are independent of legacy Host1/Host2 inboxes.
 * An older Host has no Strong-authentication worker and cannot consume this queue. */
export function migrateIntegrationStrongJournal(db:Database.Database,step?:(name:string)=>void){
  db.function('anyvia_strong_carrier_writer_version',{deterministic:true},()=>1);
  db.transaction(()=>{
    const present=db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'integration_strong_%'").all() as Array<{name:string}>;
    if(present.length){assertSchema(db);return;}
    for(const [name,sql]of tables){db.exec(sql);step?.(name);}
    db.prepare('INSERT INTO integration_strong_version VALUES(1,1)').run();
    for(const [name,sql]of guards){db.exec(sql);step?.(name);}
    assertSchema(db);
  }).immediate();
}
