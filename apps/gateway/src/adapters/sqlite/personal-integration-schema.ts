import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
export const personalIntegrationObjects=[
  {table:'personal_integration_version',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_migrations',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_operations',content:'encrypted_reference',restore:'retain'},
  {table:'personal_integration_outbox_cursors',content:'metadata_only',restore:'retain'},
] as const;
const legacy=['id','tenant_id','actor_id','connection_id','operation_id','input_digest','state','object_id'];
/** Metadata only. Unknown headers remain unclassified until the original vault
 * can read its own encrypted intent; no migration can recreate a permission. */
export function migratePersonalIntegrationIndex(db:Database.Database):void{
  db.transaction(()=>{
    const exists=(table:string)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if(!exists('personal_integration_version')){
      if(exists('personal_integration_operations')||exists('personal_integration_migrations'))throw new HostError('RESTORE_QUARANTINED');
      db.exec(`CREATE TABLE personal_integration_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_version VALUES(2);
        CREATE TABLE personal_integration_operations(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,connection_id TEXT NOT NULL,operation_id TEXT NOT NULL,input_digest TEXT NOT NULL,state TEXT NOT NULL,object_id TEXT NOT NULL,contract_version TEXT,schema_digest TEXT,UNIQUE(tenant_id,actor_id,connection_id,operation_id));
        CREATE TABLE personal_integration_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL);INSERT INTO personal_integration_migrations VALUES(2,0);`);
    }else{
      const rows=db.prepare('SELECT version FROM personal_integration_version').all() as Array<{version:number}>;
      if(rows.length!==1||![1,2].includes(rows[0]!.version))throw new HostError('RESTORE_QUARANTINED');
      const columns=(db.prepare('PRAGMA table_info(personal_integration_operations)').all() as Array<{name:string}>).map(row=>row.name);
      const expected=rows[0]!.version===1?legacy:[...legacy,'contract_version','schema_digest'];
      if(columns.join(',')!==expected.join(','))throw new HostError('RESTORE_QUARANTINED');
      if(rows[0]!.version===1){
        db.exec(`ALTER TABLE personal_integration_operations ADD COLUMN contract_version TEXT;
          ALTER TABLE personal_integration_operations ADD COLUMN schema_digest TEXT;
          DROP TABLE personal_integration_version;
          CREATE TABLE personal_integration_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_version VALUES(2);
          CREATE TABLE personal_integration_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL);INSERT INTO personal_integration_migrations VALUES(1,0),(2,0);
          UPDATE personal_integration_operations SET state='execution_attempted' WHERE state='staged';`);
      }else if(!exists('personal_integration_migrations'))throw new HostError('RESTORE_QUARANTINED');
    }
    const history=db.prepare('SELECT version FROM personal_integration_migrations ORDER BY version').all() as Array<{version:number}>;
    if(!history.some(row=>row.version===2)||history.some(row=>![1,2].includes(row.version)))throw new HostError('RESTORE_QUARANTINED');
    db.exec(`CREATE TABLE IF NOT EXISTS personal_integration_outbox_cursors(tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,connection_id TEXT NOT NULL,last_rowid INTEGER NOT NULL CHECK(last_rowid>=0),PRIMARY KEY(tenant_id,actor_id,connection_id));
      CREATE TRIGGER IF NOT EXISTS personal_integration_operation_retain BEFORE DELETE ON personal_integration_operations BEGIN SELECT RAISE(ABORT,'integration operation history required');END;
      CREATE TRIGGER IF NOT EXISTS personal_integration_operation_identity BEFORE UPDATE ON personal_integration_operations
      WHEN NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.actor_id IS NOT OLD.actor_id OR NEW.connection_id IS NOT OLD.connection_id OR NEW.operation_id IS NOT OLD.operation_id OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id
      OR OLD.contract_version IS NOT NULL AND NEW.contract_version IS NOT OLD.contract_version OR OLD.schema_digest IS NOT NULL AND NEW.schema_digest IS NOT OLD.schema_digest
      BEGIN SELECT RAISE(ABORT,'immutable integration operation identity');END;`);
    db.exec('CREATE INDEX IF NOT EXISTS personal_integration_pending_version ON personal_integration_operations(tenant_id,actor_id,connection_id,state,contract_version)');
    db.exec('CREATE INDEX IF NOT EXISTS personal_integration_object_lookup ON personal_integration_operations(object_id)');
  }).immediate();
}
