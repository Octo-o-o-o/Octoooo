import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationAuthIndex} from './personal-integration-auth-schema.js';

export const personalIntegrationPairingObjects=[
  {table:'personal_integration_pairing_version',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_pairing_setups',content:'encrypted_reference',restore:'retain'},
]as const;
const definitions=[
 ['table','personal_integration_pairing_version','CREATE TABLE personal_integration_pairing_version(version INTEGER PRIMARY KEY CHECK(version=1))'],
 ['table','personal_integration_pairing_setups','CREATE TABLE personal_integration_pairing_setups(id TEXT PRIMARY KEY,operation_key TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))'],
 ['trigger','personal_integration_pairing_identity',`CREATE TRIGGER personal_integration_pairing_identity BEFORE UPDATE ON personal_integration_pairing_setups WHEN NEW.id IS NOT OLD.id OR NEW.operation_key IS NOT OLD.operation_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'Immutable original integration pairing identity');END`],
 ['trigger','personal_integration_pairing_retain',`CREATE TRIGGER personal_integration_pairing_retain BEFORE DELETE ON personal_integration_pairing_setups BEGIN SELECT RAISE(ABORT,'Original pairing reconciliation receipt required');END`],
]as const;
const normalize=(sql:string)=>sql.replace(/\s+/g,'').replace(/;$/,'');
/** Setup/reconciliation metadata only. A row can neither grant an operation
 * nor replace the original Personal scope or actual Native owner approval. */
export function assertPersonalIntegrationPairingIndex(db:Database.Database):void{
  const versions=db.prepare('SELECT version FROM personal_integration_pairing_version').all()as Array<{version:number}>;
  if(versions.length!==1||versions[0]?.version!==1)throw new HostError('RESTORE_QUARANTINED');
  for(const[type,name,sql]of definitions){const row=db.prepare('SELECT sql FROM sqlite_master WHERE type=? AND name=?').get(type,name)as {sql:string}|undefined;if(!row||normalize(row.sql)!==normalize(sql))throw new HostError('RESTORE_QUARANTINED');}
  const rows=db.prepare('SELECT object_id,revision FROM personal_integration_pairing_setups ORDER BY object_id').all()as Array<{object_id:string;revision:number}>,objects=db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' ORDER BY id").all()as Array<{id:string;revision:number;state:string}>;
  if(rows.length!==objects.length||rows.some((row,index)=>row.object_id!==objects[index]!.id||row.revision!==objects[index]!.revision||objects[index]!.state!=='active'))throw new HostError('RESTORE_QUARANTINED');
}
/** Forward Source10 fence. No old proposal, grant or Native result is invented
 * or backfilled. A partial/unanchored setup needs reconciliation. */
export function migratePersonalIntegrationPairing(db:Database.Database):void{
  db.transaction(()=>{
    const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
    if(![9,10,11,12,13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');assertPersonalIntegrationAuthIndex(db);
    if(versions.length>=10){assertPersonalIntegrationPairingIndex(db);return;}
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_pairing_version','personal_integration_pairing_setups','personal_integration_pairing_identity','personal_integration_pairing_retain')").get()||db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-setup:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
    for(const[,,sql]of definitions)db.exec(sql);db.exec('INSERT INTO personal_integration_pairing_version VALUES(1)');db.exec("INSERT INTO personal_recovery_source_versions VALUES(10,CAST(strftime('%s','now') AS INTEGER)*1000)");assertPersonalIntegrationPairingIndex(db);
  }).immediate();
}
