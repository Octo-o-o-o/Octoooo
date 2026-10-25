import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {assertPersonalIntegrationPairingIndex} from './personal-integration-pairing-schema.js';

/** Locked-vault structural invariant; decrypted content is checked on every
 * connection read, and the complete metadata head by independent Recovery. */
function assertConnectionAnchors(db:Database.Database):void{
  const objects=db.prepare("SELECT id,kind,state,revision FROM personal_objects WHERE id GLOB 'integration-connection:*' ORDER BY id").all()as Array<{id:string;kind:string;state:string;revision:number}>;
  const events=db.prepare("SELECT object_id,max(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-connection:*' GROUP BY object_id ORDER BY object_id").all()as Array<{object_id:string;revision:number}>;
  if(objects.length!==events.length||objects.some((v,i)=>v.kind!=='integration'||v.state!=='active'||v.id!==events[i]!.object_id||v.revision!==events[i]!.revision))throw new HostError('RESTORE_QUARANTINED');
}

/** Source11 starts anchoring connection bindings. Never promote pre-existing
 * ciphertext into trusted recovery evidence: a legacy binding needs explicit
 * reconciliation with its original authority before this upgrade can proceed.
 * Failure preserves the entire Source10 database and its unknown outcomes. */
export function migratePersonalIntegrationConnections(db:Database.Database):void{
  db.transaction(()=>{
    const versions=db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all()as Array<{version:number}>;
    if(![10,11,12,13,14,15,16].includes(versions.length)||versions.some((v,i)=>v.version!==i+1))throw new HostError('RESTORE_QUARANTINED');
    assertPersonalIntegrationPairingIndex(db);
    if(versions.length>=11){assertConnectionAnchors(db);return;}
    if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-connection:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-connection:*' LIMIT 1").get())throw Error('Unanchored integration connection requires operator reconciliation; Source11 upgrade not applied');
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(11,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}
