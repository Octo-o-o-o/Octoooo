import type Database from 'better-sqlite3';
/** Isolated migration fixture construction only. A new empty future technical
 * schema must not be present in an alleged old DB. Never erases a retained
 * challenge, credential fence, metadata event or any business record. */
export function removeEmptyIntegrationAuthFixtureSchema(db:Database.Database):void{
  removeEmptyIntegrationPairingFixtureSchema(db);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_auth_version'").get())return;
  if((db.prepare('SELECT count(*) n FROM personal_integration_auth_challenges').get()as {n:number}).n||db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*'").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-operation-auth:*' OR object_id GLOB 'integration-auth-credential:*'").get())throw Error('Cannot construct old fixture from retained authentication data');
  db.exec('DROP TRIGGER personal_integration_auth_identity;DROP TRIGGER personal_integration_auth_retain;DROP TABLE personal_integration_auth_challenges;DROP TABLE personal_integration_auth_version');
}
/** Explicit old-fixture construction only; refuses to remove any retained
 * setup, body, metadata or reconciliation event. Not used by product code. */
export function removeEmptyIntegrationPairingFixtureSchema(db:Database.Database):void{
  removeEmptyIntegrationConnectionFixtureSchema(db);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_pairing_version'").get())return;
  if((db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()as {n:number}).n||db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-pairing-setup:*'").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-setup:*'").get())throw Error('Cannot construct old fixture from retained pairing data');
  db.exec('DROP TRIGGER personal_integration_pairing_identity;DROP TRIGGER personal_integration_pairing_retain;DROP TABLE personal_integration_pairing_setups;DROP TABLE personal_integration_pairing_version');
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=10');
}

/** Remove only an EMPTY future connection fence in an isolated old fixture. */
export function removeEmptyIntegrationConnectionFixtureSchema(db:Database.Database):void{
  removeEmptyMemoryOwnerIntentFixtureSchema(db);
  if(db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-connection:*'").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-connection:*'").get())throw Error('Cannot construct old fixture from retained connection data');
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=11');
}

/** Explicit isolated Source11 construction, never a production downgrade. */
export function removeEmptyMemoryOwnerIntentFixtureSchema(db:Database.Database):void{
  removeEmptyIntegrationA2AFixtureSchema(db);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_memory_owner_intent_version'").get())return;
  if((db.prepare('SELECT count(*) n FROM personal_memory_owner_intents').get()as {n:number}).n||db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*'").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*'").get())throw Error('Cannot construct old fixture from retained Memory intents');
  if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-owner-control:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' LIMIT 1").get())throw Error('PUBLIC fixture control slot must be empty');
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=13');
  db.exec('DROP TRIGGER personal_memory_owner_intent_identity;DROP TRIGGER personal_memory_owner_intent_retain;DROP TABLE personal_memory_owner_intents;DROP TABLE personal_memory_owner_intent_version;DELETE FROM personal_recovery_source_versions WHERE version=12');
}

/** Only constructs an isolated OLD fixture. Refuses every retained A2A task,
 * preparation, secret digest, proof replay marker or Recovery event. */
export function removeEmptyIntegrationA2AFixtureSchema(db:Database.Database):void{
  removeEmptyIntegrationSchedulesFixtureSchema(db);
  if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a-*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-*' LIMIT 1").get())throw Error('Cannot construct old fixture from retained A2A evidence');
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_a2a_tasks_v2'").get()){
    if(db.prepare('SELECT 1 FROM personal_integration_a2a_tasks_v2 LIMIT 1').get())throw Error('Cannot construct old fixture from retained A2A tasks');
    db.exec('DROP TABLE personal_integration_a2a_tasks_v2');
  }
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=14');
}

/** Isolated pre-Source15 construction only. A schedule ciphertext or its
 * immutable Recovery event makes an old-reader fixture impossible. */
export function removeEmptyIntegrationSchedulesFixtureSchema(db:Database.Database):void{
  removeEmptyIntegrationPairingRecoveryFixtureSchema(db);
  if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-schedule:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-schedule:*' LIMIT 1").get())throw Error('Cannot construct old fixture from retained schedules');
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=15');
}

/** Isolated old-reader fixture only. A retained negative fact/child link or
 * its Recovery event is never removable to make an old candidate accept it. */
export function removeEmptyIntegrationPairingRecoveryFixtureSchema(db:Database.Database):void{
  if(db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-pairing-recovery:*' LIMIT 1").get()||db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-recovery:*' LIMIT 1").get())throw Error('Cannot construct old fixture from retained pairing recovery');
  db.exec('DELETE FROM personal_recovery_source_versions WHERE version=16');
}
