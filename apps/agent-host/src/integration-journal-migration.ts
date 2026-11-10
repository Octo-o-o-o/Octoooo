import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';

const version=2;
const tables={
  integration_journal_version:'version INTEGER PRIMARY KEY CHECK(version=1)',
  integration_journal_migrations:'singleton INTEGER PRIMARY KEY CHECK(singleton=1),version INTEGER NOT NULL',
  integration_inbox:'effect_id TEXT PRIMARY KEY,identity_key TEXT NOT NULL UNIQUE,payload_digest TEXT NOT NULL,phase TEXT NOT NULL,boot_id TEXT NOT NULL,data TEXT NOT NULL,receipt TEXT',
  integration_receipts:'position INTEGER PRIMARY KEY AUTOINCREMENT,effect_id TEXT NOT NULL,data TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0',
  integration_peer_cursors:"connection_id TEXT PRIMARY KEY,stream_id TEXT NOT NULL,epoch TEXT NOT NULL,sequence TEXT NOT NULL,deletion_epoch TEXT NOT NULL DEFAULT '0'",
  integration_queries:'effect_id TEXT PRIMARY KEY,identity_digest TEXT NOT NULL,receipt_revision TEXT NOT NULL,receipt_digest TEXT NOT NULL',
};
const trigger=(table:string,action:string)=>{const name=`${table}_writer_v2_${action.toLowerCase()}`;return{name,sql:`CREATE TRIGGER ${name} BEFORE ${action} ON ${table} BEGIN SELECT CASE WHEN anyvia_integration_journal_writer_version()!=2 THEN RAISE(ABORT,'integration journal writer version mismatch') END; END`};};
/** Existing-only execution opener: no schema creation, migration or repair. */
export function assertIntegrationJournalReady(db:Database.Database):void{
  const normalized=(sql:string)=>sql.replace(/\s+/g,' ').trim();
  for(const[table,body]of Object.entries(tables)){
    const row=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table) as {sql:string}|undefined;
    if(!row||normalized(row.sql)!==`CREATE TABLE ${table}(${body})`)throw new HostError('RESTORE_QUARANTINED');
    const actual=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name=? ORDER BY name").all(table)as Array<{name:string;sql:string}>;
    const expected=['INSERT','UPDATE','DELETE'].map(action=>trigger(table,action)).sort((a,b)=>a.name.localeCompare(b.name));
    if(JSON.stringify(actual)!==JSON.stringify(expected)||db.prepare("SELECT 1 FROM sqlite_temp_master WHERE type='trigger' AND tbl_name=?").get(table))throw new HostError('RESTORE_QUARANTINED');
  }
  if(JSON.stringify(db.prepare('SELECT version FROM integration_journal_version').all())!=='[{"version":1}]'||JSON.stringify(db.prepare('SELECT singleton,version FROM integration_journal_migrations').all())!=='[{"singleton":1,"version":2}]')throw new HostError('RESTORE_QUARANTINED');
}
export function registerIntegrationJournalWriter(db:Database.Database):void{
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='integration_journal_version'").get()){
    const rows=db.prepare('SELECT version FROM integration_journal_version').all() as Array<{version:number}>;
    if(rows.length!==1||rows[0]!.version!==1)throw new HostError('RESTORE_QUARANTINED');
  }
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='integration_journal_migrations'").get()){
    const rows=db.prepare('SELECT singleton,version FROM integration_journal_migrations').all() as Array<{singleton:number;version:number}>;
    if(rows.length!==1||rows[0]!.singleton!==1||rows[0]!.version!==version)throw new HostError('RESTORE_QUARANTINED');
  }
  db.function('anyvia_integration_journal_writer_version',{deterministic:true},()=>version);
}
/** Persistent guards make an older binary that ignores version rows fail on
 * its first integration write. They grant no authority and change no inbox ID,
 * ciphertext, receipt, ACK or native replay boundary. */
export function migrateIntegrationJournal(db:Database.Database):void{
  registerIntegrationJournalWriter(db);
  db.transaction(()=>{
    db.exec('CREATE TABLE IF NOT EXISTS integration_journal_migrations(singleton INTEGER PRIMARY KEY CHECK(singleton=1),version INTEGER NOT NULL)');
    const old=db.prepare('SELECT version FROM integration_journal_migrations WHERE singleton=1').get() as {version:number}|undefined;
    if(old&&old.version!==version)throw new HostError('RESTORE_QUARANTINED');
    const legacy=db.prepare('SELECT version FROM integration_journal_version').all() as Array<{version:number}>;
    if(legacy.length!==1||legacy[0]!.version!==1)throw new HostError('RESTORE_QUARANTINED');
    if(!old)db.prepare('INSERT INTO integration_journal_migrations VALUES(1,?)').run(version);
    for(const table of ['integration_journal_version','integration_journal_migrations','integration_inbox','integration_receipts','integration_queries','integration_peer_cursors'])for(const action of ['INSERT','UPDATE','DELETE']){
      const {name,sql}=trigger(table,action);
      const prior=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(name) as {sql:string}|undefined;
      if(prior&&prior.sql!==sql)throw new HostError('RESTORE_QUARANTINED');
      if(!prior)db.exec(sql);
    }
  }).immediate();
}
