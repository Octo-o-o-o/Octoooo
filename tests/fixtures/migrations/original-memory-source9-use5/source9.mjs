import { migratePersonalIntegrationMemoryUses, assertPersonalIntegrationMemoryUseSchema } from "./schema.mjs";
import { migratePersonalPrivateMemoryUses } from "./private5.mjs";
import { migratePersonalMemoryExchangeJournal } from "./exchange6.mjs";
import { migratePersonalMemoryStatusJournal } from "./status7.mjs";
import { migratePersonalIntegrationIdentityFences } from "./identity8.mjs";
import { migratePersonalIntegrationAuth } from "./auth9.mjs";
const personalRecoverySourceObjects = [
  { table: "personal_recovery_source_versions", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_source_events", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_source_outbox", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_metadata_events", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_metadata_state", content: "metadata_only", restore: "retain" }
];
function migratePersonalRecoverySource(db) {
  db.transaction(() => {
    db.exec("CREATE TABLE IF NOT EXISTS personal_recovery_source_versions(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)");
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (versions.some((row, index) => row.version !== index + 1 || row.version > 9)) throw Error("Unsupported Personal recovery source version; drain with the matching runtime");
    if (versions.some((row) => row.version >= 3) && !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_memory_use_version'").get()) throw Error("Missing original Memory use replay schema");
    if (versions.length >= 8) {
      migratePersonalIntegrationAuth(db);
      return;
    }
    if (versions.length === 7) {
      migratePersonalIntegrationIdentityFences(db);
      migratePersonalIntegrationAuth(db);
      return;
    }
    if (versions.length === 6) {
      assertPersonalIntegrationMemoryUseSchema(db, 4);
      migratePersonalMemoryStatusJournal(db);
      migratePersonalIntegrationIdentityFences(db);
      migratePersonalIntegrationAuth(db);
      return;
    }
    if (versions.length === 5) {
      assertPersonalIntegrationMemoryUseSchema(db, 3);
      migratePersonalMemoryExchangeJournal(db);
      migratePersonalMemoryStatusJournal(db);
      migratePersonalIntegrationIdentityFences(db);
      migratePersonalIntegrationAuth(db);
      return;
    }
    if (versions.some((row) => row.version === 4)) assertPersonalIntegrationMemoryUseSchema(db);
    migratePersonalIntegrationMemoryUses(db);
    if (!versions.length) {
      db.exec(`CREATE TABLE personal_recovery_source_events(
      sequence INTEGER PRIMARY KEY,node_id TEXT NOT NULL);
    CREATE TABLE personal_recovery_source_outbox(
      id TEXT PRIMARY KEY,restriction_sequence INTEGER NOT NULL UNIQUE CHECK(restriction_sequence>=0),
      tenant_id TEXT NOT NULL,installation_id TEXT NOT NULL,authority_fingerprint TEXT NOT NULL,
      value_json TEXT NOT NULL,payload_digest TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN('prepared','confirmed')),anchor_sequence TEXT,anchor_digest TEXT,
      CHECK((state='prepared' AND anchor_sequence IS NULL AND anchor_digest IS NULL) OR
        (state='confirmed' AND anchor_sequence IS NOT NULL AND anchor_digest IS NOT NULL)));
    CREATE TRIGGER personal_recovery_source_capture AFTER INSERT ON personal_restrictions BEGIN
      INSERT INTO personal_recovery_source_events(sequence,node_id)
        SELECT NEW.sequence,node_id FROM personal_vault WHERE singleton=1;
    END;`);
      db.exec(`INSERT INTO personal_recovery_source_events(sequence,node_id)
        SELECT r.sequence,v.node_id FROM personal_restrictions r CROSS JOIN personal_vault v WHERE v.singleton=1;
      INSERT INTO personal_recovery_source_versions VALUES(1,CAST(strftime('%s','now') AS INTEGER)*1000);`);
    }
    if (!versions.some((row) => row.version === 2)) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-memory-receiver:*' OR id GLOB 'integration-memory-key:*') LIMIT 1").get()) throw Error("Unanchored integration metadata requires operator reconciliation");
      db.exec(`CREATE TABLE personal_recovery_metadata_state(
        singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL CHECK(sequence>=0));
      INSERT INTO personal_recovery_metadata_state VALUES(1,0);
      CREATE TABLE personal_recovery_metadata_events(
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,node_id TEXT NOT NULL,
        object_id TEXT NOT NULL,object_revision INTEGER NOT NULL CHECK(object_revision>0),
        value_digest TEXT NOT NULL,created_at INTEGER NOT NULL,
        UNIQUE(object_id,object_revision));
      CREATE TRIGGER personal_recovery_metadata_capture AFTER INSERT ON personal_recovery_metadata_events BEGIN
        UPDATE personal_recovery_metadata_state SET sequence=NEW.sequence WHERE singleton=1;
      END;
      CREATE TRIGGER personal_recovery_metadata_no_update BEFORE UPDATE ON personal_recovery_metadata_events BEGIN
        SELECT RAISE(ABORT,'Immutable integration metadata event');
      END;
      CREATE TRIGGER personal_recovery_metadata_no_delete BEFORE DELETE ON personal_recovery_metadata_events BEGIN
        SELECT RAISE(ABORT,'Immutable integration metadata event');
      END;
      ALTER TABLE personal_recovery_source_outbox RENAME TO personal_recovery_source_outbox_v1;
      CREATE TABLE personal_recovery_source_outbox(
        id TEXT PRIMARY KEY,source_kind TEXT NOT NULL CHECK(source_kind IN('binding','restriction','metadata')),
        source_sequence INTEGER NOT NULL CHECK((source_kind='binding' AND source_sequence=0) OR (source_kind!='binding' AND source_sequence>0)),
        tenant_id TEXT NOT NULL,installation_id TEXT NOT NULL,authority_fingerprint TEXT NOT NULL,
        value_json TEXT NOT NULL,payload_digest TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN('prepared','confirmed')),anchor_sequence TEXT,anchor_digest TEXT,
        UNIQUE(source_kind,source_sequence),
        CHECK((state='prepared' AND anchor_sequence IS NULL AND anchor_digest IS NULL) OR
          (state='confirmed' AND anchor_sequence IS NOT NULL AND anchor_digest IS NOT NULL)));
      INSERT INTO personal_recovery_source_outbox
        SELECT id,CASE WHEN restriction_sequence=0 THEN 'binding' ELSE 'restriction' END,restriction_sequence,
          tenant_id,installation_id,authority_fingerprint,value_json,payload_digest,state,anchor_sequence,anchor_digest
          FROM personal_recovery_source_outbox_v1;
      DROP TABLE personal_recovery_source_outbox_v1;
      INSERT INTO personal_recovery_source_versions VALUES(2,CAST(strftime('%s','now') AS INTEGER)*1000);`);
    }
    if (!versions.some((row) => row.version === 3)) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-use:*' LIMIT 1").get()) throw Error("Unanchored integration Memory use requires reconciliation");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(3,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    if (!versions.some((row) => row.version === 4)) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-source:*' LIMIT 1").get()) throw Error("Unanchored integration Memory source requires reconciliation");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(4,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    migratePersonalPrivateMemoryUses(db);
    migratePersonalMemoryExchangeJournal(db);
    migratePersonalMemoryStatusJournal(db);
    migratePersonalIntegrationIdentityFences(db);
    migratePersonalIntegrationAuth(db);
  }).immediate();
}
export {
  migratePersonalRecoverySource,
  personalRecoverySourceObjects
};
