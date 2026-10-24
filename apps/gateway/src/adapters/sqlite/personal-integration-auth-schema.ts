import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationMemoryUseSchema} from './personal-integration-memory-use-schema.js';

export const personalIntegrationAuthObjects=[
  {table:'personal_integration_auth_version',content:'metadata_only',restore:'retain'},
  {table:'personal_integration_auth_challenges',content:'encrypted_reference',restore:'retain'},
]as const;

const definitions=[
  ['table','personal_integration_auth_version','CREATE TABLE personal_integration_auth_version(version INTEGER PRIMARY KEY CHECK(version=1))'],
  ['table','personal_integration_auth_challenges',`CREATE TABLE personal_integration_auth_challenges(id TEXT PRIMARY KEY,operation_key TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))`],
  ['trigger','personal_integration_auth_identity',`CREATE TRIGGER personal_integration_auth_identity BEFORE UPDATE ON personal_integration_auth_challenges WHEN NEW.id IS NOT OLD.id OR NEW.operation_key IS NOT OLD.operation_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'Immutable original integration authentication identity');END`],
  ['trigger','personal_integration_auth_retain',`CREATE TRIGGER personal_integration_auth_retain BEFORE DELETE ON personal_integration_auth_challenges BEGIN SELECT RAISE(ABORT,'Original integration authentication replay receipt required');END`],
]as const;
const normalize=(value:string)=>value.replace(/\s+/g,'').replace(/;$/,'');
/** Technical challenge/consumption index only. It cannot independently grant
 * an operation: original scope, Dispatch and current Native policy still apply. */
export function assertPersonalIntegrationAuthSchema(db:Database.Database):void{
  const versions=db.prepare('SELECT version FROM personal_integration_auth_version').all()as Array<{version:number}>;
  if(versions.length!==1||versions[0]?.version!==1)throw new HostError('RESTORE_QUARANTINED');
  for(const[type,name,sql]of definitions){const row=db.prepare('SELECT sql FROM sqlite_master WHERE type=? AND name=?').get(type,name)as {sql:string}|undefined;if(!row||normalize(row.sql)!==normalize(sql))throw new HostError('RESTORE_QUARANTINED');}
}
export function assertPersonalIntegrationAuthIndex(db:Database.Database):void{
  assertPersonalIntegrationAuthSchema(db);
  const rows=db.prepare('SELECT object_id,revision FROM personal_integration_auth_challenges ORDER BY object_id').all()as Array<{object_id:string;revision:number}>;
  const objects=db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-operation-auth:*' ORDER BY id").all()as Array<{id:string;revision:number;state:string}>;
  if(rows.length!==objects.length||rows.some((row,i)=>row.object_id!==objects[i]!.id||row.revision!==objects[i]!.revision||objects[i]!.state!=='active'))throw new HostError('RESTORE_QUARANTINED');
}
/** Source9 fences new command challenges and original authentication-key
 * revocations. Existing keys/links are retained, not promoted to new UV proof. */
export function migratePersonalIntegrationAuth(db:Database.Database):void{
  db.transaction(()=>{
    const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
    if(![8,9,10,11,12,13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
    assertPersonalIntegrationMemoryUseSchema(db,5);
    if(versions.length>=9){assertPersonalIntegrationAuthIndex(db);return;}
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_auth_version','personal_integration_auth_challenges','personal_integration_auth_identity','personal_integration_auth_retain')").get()||db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*') LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-operation-auth:*' OR object_id GLOB 'integration-auth-credential:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
    for(const[,,sql]of definitions)db.exec(sql);
    db.exec('INSERT INTO personal_integration_auth_version VALUES(1)');
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(9,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalIntegrationAuthIndex(db);
  }).immediate();
}
