import {migratePersonalIntegrationConnections} from './personal-integration-connection-schema.js';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationPairingIndex} from './personal-integration-pairing-schema.js';

export const personalMemoryOwnerIntentObjects=[
 {table:'personal_memory_owner_intent_version',content:'metadata_only',restore:'retain'},
 {table:'personal_memory_owner_intents',content:'encrypted_reference',restore:'retain'},
]as const;
const definitions=[
 ['table','personal_memory_owner_intent_version','CREATE TABLE personal_memory_owner_intent_version(version INTEGER PRIMARY KEY CHECK(version=1))'],
 ['table','personal_memory_owner_intents','CREATE TABLE personal_memory_owner_intents(id TEXT PRIMARY KEY,identity_key TEXT NOT NULL,operation_key TEXT NOT NULL UNIQUE,conflict_key TEXT NOT NULL,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN(\'staged\',\'unknown\',\'confirmed\',\'cancelled\')))'],
 ['index','personal_memory_owner_intents_scope','CREATE INDEX personal_memory_owner_intents_scope ON personal_memory_owner_intents(identity_key,id)'],
 ['trigger','personal_memory_owner_intent_identity',`CREATE TRIGGER personal_memory_owner_intent_identity BEFORE UPDATE ON personal_memory_owner_intents WHEN NEW.id IS NOT OLD.id OR NEW.identity_key IS NOT OLD.identity_key OR NEW.operation_key IS NOT OLD.operation_key OR NEW.conflict_key IS NOT OLD.conflict_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 OR NOT((OLD.state='staged' AND NEW.state IN('unknown','cancelled')) OR (OLD.state='unknown' AND NEW.state='confirmed')) BEGIN SELECT RAISE(ABORT,'Immutable original Memory intent');END`],
 ['trigger','personal_memory_owner_intent_retain',`CREATE TRIGGER personal_memory_owner_intent_retain BEFORE DELETE ON personal_memory_owner_intents BEGIN SELECT RAISE(ABORT,'Original Memory reconciliation receipt required');END`],
]as const;
const normalize=(sql:string)=>sql.replace(/\s+/g,'').replace(/;$/,'');
export function assertPersonalMemoryOwnerIntentIndex(db:Database.Database):void{
 const versions=db.prepare('SELECT version FROM personal_memory_owner_intent_version').all()as Array<{version:number}>;
 if(versions.length!==1||versions[0]?.version!==1)throw new HostError('RESTORE_QUARANTINED');
 for(const[type,name,sql]of definitions){const row=db.prepare('SELECT sql FROM sqlite_master WHERE type=? AND name=?').get(type,name)as {sql:string}|undefined;if(!row||normalize(row.sql)!==normalize(sql))throw new HostError('RESTORE_QUARANTINED');}
 const rows=db.prepare('SELECT object_id,revision FROM personal_memory_owner_intents ORDER BY object_id').all()as Array<{object_id:string;revision:number}>,objects=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' ORDER BY id").all()as Array<{id:string;kind:string;revision:number;state:string}>;
 // Missing both index and encrypted object is still not absence: the
 // append-only Original recovery history retains every admitted intent.
 const anchors=db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' GROUP BY object_id ORDER BY object_id").all()as Array<{object_id:string;revision:number}>;
 if(rows.length!==anchors.length||rows.some((r,i)=>r.object_id!==anchors[i]!.object_id||r.revision!==anchors[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
 if(rows.length!==objects.length||rows.some((r,i)=>r.object_id!==objects[i]!.id||r.revision!==objects[i]!.revision||objects[i]!.kind!=='integration'||objects[i]!.state!=='active'))throw new HostError('RESTORE_QUARANTINED');
}
/** Source12 adds technical intent/receipt metadata only. It never recreates a
 * permission, accepted attempt or missing recovery event from stored content. */
export function migratePersonalMemoryOwnerIntents(db:Database.Database):void{
 db.transaction(()=>{
  const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
  if(![11,12,13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
  assertPersonalIntegrationPairingIndex(db);migratePersonalIntegrationConnections(db);
  if(versions.length>=12){assertPersonalMemoryOwnerIntentIndex(db);return;}
  if(definitions.some(([,name])=>db.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(name))||db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get())throw new HostError('RESTORE_QUARANTINED');
  for(const[,,sql]of definitions)db.exec(sql);
  db.exec('INSERT INTO personal_memory_owner_intent_version VALUES(1)');
  db.exec("INSERT INTO personal_recovery_source_versions VALUES(12,CAST(strftime('%s','now') AS INTEGER)*1000)");
  assertPersonalMemoryOwnerIntentIndex(db);
 }).immediate();
}
