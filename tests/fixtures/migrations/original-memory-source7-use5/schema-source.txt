import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
export const personalIntegrationMemoryUseObjects=[
  {table:'personal_integration_memory_use_version',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_memory_uses',content:'encrypted_reference',restore:'retain'},
  {table:'personal_integration_memory_reservations',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_memory_contexts',content:'metadata_only',restore:'retain'},
] as const;
const definitions=[
  ['table','personal_integration_memory_uses',`CREATE TABLE personal_integration_memory_uses(id TEXT PRIMARY KEY,request_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))`],
  ['table','personal_integration_memory_reservations',`CREATE TABLE personal_integration_memory_reservations(use_id TEXT NOT NULL,context_id TEXT NOT NULL,grant_id TEXT NOT NULL,byte_length INTEGER NOT NULL CHECK(byte_length>0),PRIMARY KEY(use_id,context_id))`],
  ['table','personal_integration_memory_contexts',`CREATE TABLE personal_integration_memory_contexts(use_id TEXT NOT NULL,context_id TEXT NOT NULL,PRIMARY KEY(use_id,context_id))`],
  ['index','personal_integration_memory_context_lookup',`CREATE INDEX personal_integration_memory_context_lookup ON personal_integration_memory_contexts(context_id)`],
  ['index','personal_integration_memory_reservation_budget',`CREATE INDEX personal_integration_memory_reservation_budget ON personal_integration_memory_reservations(grant_id)`],
  ['trigger','personal_integration_memory_use_identity',`CREATE TRIGGER personal_integration_memory_use_identity BEFORE UPDATE ON personal_integration_memory_uses
    WHEN NEW.id IS NOT OLD.id OR NEW.request_digest IS NOT OLD.request_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1
    BEGIN SELECT RAISE(ABORT,'Immutable Memory business use identity');END`],
  ['trigger','personal_integration_memory_use_retain',`CREATE TRIGGER personal_integration_memory_use_retain BEFORE DELETE ON personal_integration_memory_uses BEGIN SELECT RAISE(ABORT,'Memory use replay receipt required');END`],
  ['trigger','personal_integration_memory_reservation_immutable',`CREATE TRIGGER personal_integration_memory_reservation_immutable BEFORE UPDATE ON personal_integration_memory_reservations BEGIN SELECT RAISE(ABORT,'Immutable Memory original budget reservation');END`],
  ['trigger','personal_integration_memory_reservation_retain',`CREATE TRIGGER personal_integration_memory_reservation_retain BEFORE DELETE ON personal_integration_memory_reservations BEGIN SELECT RAISE(ABORT,'Memory original budget reservation required');END`],
  ...['UPDATE','DELETE'].map(action=>['trigger','personal_integration_memory_context_'+action.toLowerCase(),`CREATE TRIGGER personal_integration_memory_context_${action.toLowerCase()} BEFORE ${action} ON personal_integration_memory_contexts BEGIN SELECT RAISE(ABORT,'Memory source context lineage required');END`]),
];
const normalize=(sql:string)=>sql.replace(/\s+/g,'').replace(/;$/,'');
/** Missing/weakened retain guards are evidence of an incomplete restore. They
 * must never be silently recreated on an existing schema. */
export function assertPersonalIntegrationMemoryUseSchema(db:Database.Database,version=2):void {
  const rows=db.prepare('SELECT version FROM personal_integration_memory_use_version').all() as Array<{version:number}>;
  if(rows.length!==1||rows[0]?.version!==version)throw new HostError('RESTORE_QUARANTINED');
  for(const [type,name,sql]of [...definitions,['table','personal_integration_memory_use_version',`CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=${version}))`]]){
    const actual=db.prepare('SELECT sql FROM sqlite_master WHERE type=? AND name=?').get(type!,name!) as {sql:string}|undefined;
    if(!actual||normalize(actual.sql)!==normalize(sql!))throw new HostError('RESTORE_QUARANTINED');
  }
}
/** Use2 requires complete encrypted accounting checks. Source4 marks the
 * incompatible recovery semantics; old runtimes must drain before downgrade. */
export function migratePersonalIntegrationMemoryUses(db:Database.Database):void {
  db.transaction(()=>{
    const exists=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_memory_use_version'").get();
    if(exists){
      const rows=db.prepare('SELECT version FROM personal_integration_memory_use_version').all() as Array<{version:number}>;
      if(rows.length!==1||![1,2].includes(rows[0]!.version))throw new HostError('RESTORE_QUARANTINED');
      assertPersonalIntegrationMemoryUseSchema(db,rows[0]!.version);
      if(rows[0]!.version===2)return;
      // Original accounting rows/objects/outbox bytes are retained verbatim.
      // Unlock and complete graph validation are still mandatory at admission.
      db.exec('DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)');
      return;
    }
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN('personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts')").get())throw new HostError('RESTORE_QUARANTINED');
    db.exec('CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)');
    for(const [, ,sql]of definitions)db.exec(sql!);
  }).immediate();
}
