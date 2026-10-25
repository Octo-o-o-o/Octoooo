var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// apps/gateway/dist/adapters/sqlite/personal-recovery-source-schema.js
var personal_recovery_source_schema_exports = {};
__export(personal_recovery_source_schema_exports, {
  migratePersonalRecoverySource: () => migratePersonalRecoverySource,
  personalRecoverySourceObjects: () => personalRecoverySourceObjects
});

// apps/gateway/dist/adapters/sqlite/personal-integration-schedule-schema.js
var personal_integration_schedule_schema_exports = {};
__export(personal_integration_schedule_schema_exports, {
  assertPersonalIntegrationSchedules: () => assertPersonalIntegrationSchedules,
  migratePersonalIntegrationSchedules: () => migratePersonalIntegrationSchedules
});
import { HostError } from "@anyvia/contracts/host";
function assertPersonalIntegrationSchedules(db) {
  const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
  if (versions.length !== 15 || versions.some((v, i) => v.version !== i + 1))
    throw new HostError("RESTORE_QUARANTINED");
  const rows = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-schedule:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-schedule:*' GROUP BY object_id ORDER BY object_id").all();
  if (rows.length !== events.length || rows.some((r, i) => r.kind !== "integration" || r.state !== "active" || r.id !== events[i].object_id || r.revision !== events[i].revision))
    throw new HostError("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationSchedules(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError("RESTORE_QUARANTINED");
    if (versions.length === 14) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-schedule:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-schedule:*' LIMIT 1").get())
        throw new HostError("RESTORE_QUARANTINED");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(15,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    assertPersonalIntegrationSchedules(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-a2a-schema.js
var personal_integration_a2a_schema_exports = {};
__export(personal_integration_a2a_schema_exports, {
  assertPersonalIntegrationA2A: () => assertPersonalIntegrationA2A,
  migratePersonalIntegrationA2A: () => migratePersonalIntegrationA2A,
  personalIntegrationA2AObjects: () => personalIntegrationA2AObjects
});
import { HostError as HostError2 } from "@anyvia/contracts/host";
var personalIntegrationA2AObjects = [{ table: "personal_integration_a2a_tasks_v2", content: "encrypted_reference", restore: "retain" }];
var legacy = (db) => {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_a2a_tasks'").get() && db.prepare("SELECT 1 FROM personal_integration_a2a_tasks LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a:*' LIMIT 1").get())
    throw new HostError2("RESTORE_QUARANTINED");
};
function assertPersonalIntegrationA2A(db) {
  const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
  if (![14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
    throw new HostError2("RESTORE_QUARANTINED");
  legacy(db);
  const columns = db.prepare("PRAGMA table_info(personal_integration_a2a_tasks_v2)").all();
  if (columns.map((c) => c.name).join(",") !== "id,node_id,tenant_id,actor_id,device_id,connection_id,scope_digest,object_id,revision")
    throw new HostError2("RESTORE_QUARANTINED");
  const objects = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' GROUP BY object_id ORDER BY object_id").all();
  if (objects.length !== events.length || objects.some((o, i) => o.kind !== "integration" || o.state !== "active" || o.id !== events[i].object_id || o.revision !== events[i].revision))
    throw new HostError2("RESTORE_QUARANTINED");
  const tasks = objects.filter((o) => o.id.startsWith("integration-a2a-task:"));
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_a2a_tasks_v2 ORDER BY object_id").all();
  if (rows.length !== tasks.length || rows.some((r, i) => r.object_id !== tasks[i].id || r.revision !== tasks[i].revision))
    throw new HostError2("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationA2A(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError2("RESTORE_QUARANTINED");
    if (versions.length === 13) {
      legacy(db);
      if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_a2a_tasks_v2'").get())
        throw new HostError2("RESTORE_QUARANTINED");
      db.exec(`CREATE TABLE personal_integration_a2a_tasks_v2(id TEXT PRIMARY KEY,node_id TEXT NOT NULL,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,device_id TEXT NOT NULL,connection_id TEXT NOT NULL,scope_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0));
    INSERT INTO personal_recovery_source_versions VALUES(14,CAST(strftime('%s','now') AS INTEGER)*1000);`);
    }
    assertPersonalIntegrationA2A(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-owner-control-schema.js
var personal_integration_owner_control_schema_exports = {};
__export(personal_integration_owner_control_schema_exports, {
  assertPersonalIntegrationOwnerControls: () => assertPersonalIntegrationOwnerControls,
  migratePersonalIntegrationOwnerControls: () => migratePersonalIntegrationOwnerControls
});
import { HostError as HostError3 } from "@anyvia/contracts/host";
function assertPersonalIntegrationOwnerControls(db) {
  const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
  if (![13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
    throw new HostError3("RESTORE_QUARANTINED");
  const rows = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-owner-control:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' GROUP BY object_id ORDER BY object_id").all();
  if (rows.length !== events.length || rows.some((r, i) => r.kind !== "integration" || r.state !== "active" || r.id !== events[i].object_id || r.revision !== events[i].revision))
    throw new HostError3("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationOwnerControls(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![12, 13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError3("RESTORE_QUARANTINED");
    if (versions.length === 12) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-owner-control:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' LIMIT 1").get())
        throw new HostError3("RESTORE_QUARANTINED");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(13,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    assertPersonalIntegrationOwnerControls(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-memory-owner-intent-schema.js
var personal_memory_owner_intent_schema_exports = {};
__export(personal_memory_owner_intent_schema_exports, {
  assertPersonalMemoryOwnerIntentIndex: () => assertPersonalMemoryOwnerIntentIndex,
  migratePersonalMemoryOwnerIntents: () => migratePersonalMemoryOwnerIntents,
  personalMemoryOwnerIntentObjects: () => personalMemoryOwnerIntentObjects
});

// apps/gateway/dist/adapters/sqlite/personal-integration-connection-schema.js
var personal_integration_connection_schema_exports = {};
__export(personal_integration_connection_schema_exports, {
  migratePersonalIntegrationConnections: () => migratePersonalIntegrationConnections
});
import { HostError as HostError7 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-pairing-schema.js
var personal_integration_pairing_schema_exports = {};
__export(personal_integration_pairing_schema_exports, {
  assertPersonalIntegrationPairingIndex: () => assertPersonalIntegrationPairingIndex,
  migratePersonalIntegrationPairing: () => migratePersonalIntegrationPairing,
  personalIntegrationPairingObjects: () => personalIntegrationPairingObjects
});
import { HostError as HostError6 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-auth-schema.js
var personal_integration_auth_schema_exports = {};
__export(personal_integration_auth_schema_exports, {
  assertPersonalIntegrationAuthIndex: () => assertPersonalIntegrationAuthIndex,
  assertPersonalIntegrationAuthSchema: () => assertPersonalIntegrationAuthSchema,
  migratePersonalIntegrationAuth: () => migratePersonalIntegrationAuth,
  personalIntegrationAuthObjects: () => personalIntegrationAuthObjects
});
import { HostError as HostError5 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-use-schema.js
var personal_integration_memory_use_schema_exports = {};
__export(personal_integration_memory_use_schema_exports, {
  assertPersonalIntegrationMemoryUseSchema: () => assertPersonalIntegrationMemoryUseSchema,
  migratePersonalIntegrationMemoryUses: () => migratePersonalIntegrationMemoryUses,
  personalIntegrationMemoryUseObjects: () => personalIntegrationMemoryUseObjects
});
import { HostError as HostError4 } from "@anyvia/contracts/host";
var personalIntegrationMemoryUseObjects = [
  { table: "personal_integration_memory_use_version", content: "metadata_only", restore: "retain" },
  { table: "personal_integration_memory_uses", content: "encrypted_reference", restore: "retain" },
  { table: "personal_integration_memory_reservations", content: "metadata_only", restore: "retain" },
  { table: "personal_integration_memory_contexts", content: "metadata_only", restore: "retain" }
];
var definitions = [
  ["table", "personal_integration_memory_uses", `CREATE TABLE personal_integration_memory_uses(id TEXT PRIMARY KEY,request_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))`],
  ["table", "personal_integration_memory_reservations", `CREATE TABLE personal_integration_memory_reservations(use_id TEXT NOT NULL,context_id TEXT NOT NULL,grant_id TEXT NOT NULL,byte_length INTEGER NOT NULL CHECK(byte_length>0),PRIMARY KEY(use_id,context_id))`],
  ["table", "personal_integration_memory_contexts", `CREATE TABLE personal_integration_memory_contexts(use_id TEXT NOT NULL,context_id TEXT NOT NULL,PRIMARY KEY(use_id,context_id))`],
  ["index", "personal_integration_memory_context_lookup", `CREATE INDEX personal_integration_memory_context_lookup ON personal_integration_memory_contexts(context_id)`],
  ["index", "personal_integration_memory_reservation_budget", `CREATE INDEX personal_integration_memory_reservation_budget ON personal_integration_memory_reservations(grant_id)`],
  ["trigger", "personal_integration_memory_use_identity", `CREATE TRIGGER personal_integration_memory_use_identity BEFORE UPDATE ON personal_integration_memory_uses
    WHEN NEW.id IS NOT OLD.id OR NEW.request_digest IS NOT OLD.request_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1
    BEGIN SELECT RAISE(ABORT,'Immutable Memory business use identity');END`],
  ["trigger", "personal_integration_memory_use_retain", `CREATE TRIGGER personal_integration_memory_use_retain BEFORE DELETE ON personal_integration_memory_uses BEGIN SELECT RAISE(ABORT,'Memory use replay receipt required');END`],
  ["trigger", "personal_integration_memory_reservation_immutable", `CREATE TRIGGER personal_integration_memory_reservation_immutable BEFORE UPDATE ON personal_integration_memory_reservations BEGIN SELECT RAISE(ABORT,'Immutable Memory original budget reservation');END`],
  ["trigger", "personal_integration_memory_reservation_retain", `CREATE TRIGGER personal_integration_memory_reservation_retain BEFORE DELETE ON personal_integration_memory_reservations BEGIN SELECT RAISE(ABORT,'Memory original budget reservation required');END`],
  ...["UPDATE", "DELETE"].map((action) => ["trigger", "personal_integration_memory_context_" + action.toLowerCase(), `CREATE TRIGGER personal_integration_memory_context_${action.toLowerCase()} BEFORE ${action} ON personal_integration_memory_contexts BEGIN SELECT RAISE(ABORT,'Memory source context lineage required');END`])
];
var normalize = (sql) => sql.replace(/\s+/g, "").replace(/;$/, "");
function assertPersonalIntegrationMemoryUseSchema(db, version = 2) {
  const rows = db.prepare("SELECT version FROM personal_integration_memory_use_version").all();
  if (rows.length !== 1 || rows[0]?.version !== version)
    throw new HostError4("RESTORE_QUARANTINED");
  for (const [type, name, sql] of [...definitions, ["table", "personal_integration_memory_use_version", `CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=${version}))`]]) {
    const actual = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!actual || normalize(actual.sql) !== normalize(sql))
      throw new HostError4("RESTORE_QUARANTINED");
  }
}
function migratePersonalIntegrationMemoryUses(db) {
  db.transaction(() => {
    const exists = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_memory_use_version'").get();
    if (exists) {
      const rows = db.prepare("SELECT version FROM personal_integration_memory_use_version").all();
      if (rows.length !== 1 || ![1, 2].includes(rows[0].version))
        throw new HostError4("RESTORE_QUARANTINED");
      assertPersonalIntegrationMemoryUseSchema(db, rows[0].version);
      if (rows[0].version === 2)
        return;
      db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)");
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN('personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts')").get())
      throw new HostError4("RESTORE_QUARANTINED");
    db.exec("CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)");
    for (const [, , sql] of definitions)
      db.exec(sql);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-auth-schema.js
var personalIntegrationAuthObjects = [
  { table: "personal_integration_auth_version", content: "metadata_only", restore: "retain" },
  { table: "personal_integration_auth_challenges", content: "encrypted_reference", restore: "retain" }
];
var definitions2 = [
  ["table", "personal_integration_auth_version", "CREATE TABLE personal_integration_auth_version(version INTEGER PRIMARY KEY CHECK(version=1))"],
  ["table", "personal_integration_auth_challenges", `CREATE TABLE personal_integration_auth_challenges(id TEXT PRIMARY KEY,operation_key TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))`],
  ["trigger", "personal_integration_auth_identity", `CREATE TRIGGER personal_integration_auth_identity BEFORE UPDATE ON personal_integration_auth_challenges WHEN NEW.id IS NOT OLD.id OR NEW.operation_key IS NOT OLD.operation_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'Immutable original integration authentication identity');END`],
  ["trigger", "personal_integration_auth_retain", `CREATE TRIGGER personal_integration_auth_retain BEFORE DELETE ON personal_integration_auth_challenges BEGIN SELECT RAISE(ABORT,'Original integration authentication replay receipt required');END`]
];
var normalize2 = (value) => value.replace(/\s+/g, "").replace(/;$/, "");
function assertPersonalIntegrationAuthSchema(db) {
  const versions = db.prepare("SELECT version FROM personal_integration_auth_version").all();
  if (versions.length !== 1 || versions[0]?.version !== 1)
    throw new HostError5("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions2) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize2(row.sql) !== normalize2(sql))
      throw new HostError5("RESTORE_QUARANTINED");
  }
}
function assertPersonalIntegrationAuthIndex(db) {
  assertPersonalIntegrationAuthSchema(db);
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_auth_challenges ORDER BY object_id").all();
  const objects = db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-operation-auth:*' ORDER BY id").all();
  if (rows.length !== objects.length || rows.some((row, i) => row.object_id !== objects[i].id || row.revision !== objects[i].revision || objects[i].state !== "active"))
    throw new HostError5("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationAuth(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![8, 9, 10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError5("RESTORE_QUARANTINED");
    assertPersonalIntegrationMemoryUseSchema(db, 5);
    if (versions.length >= 9) {
      assertPersonalIntegrationAuthIndex(db);
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_auth_version','personal_integration_auth_challenges','personal_integration_auth_identity','personal_integration_auth_retain')").get() || db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*') LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-operation-auth:*' OR object_id GLOB 'integration-auth-credential:*' LIMIT 1").get())
      throw new HostError5("RESTORE_QUARANTINED");
    for (const [, , sql] of definitions2)
      db.exec(sql);
    db.exec("INSERT INTO personal_integration_auth_version VALUES(1)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(9,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalIntegrationAuthIndex(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-pairing-schema.js
var personalIntegrationPairingObjects = [
  { table: "personal_integration_pairing_version", content: "metadata_only", restore: "retain" },
  { table: "personal_integration_pairing_setups", content: "encrypted_reference", restore: "retain" }
];
var definitions3 = [
  ["table", "personal_integration_pairing_version", "CREATE TABLE personal_integration_pairing_version(version INTEGER PRIMARY KEY CHECK(version=1))"],
  ["table", "personal_integration_pairing_setups", "CREATE TABLE personal_integration_pairing_setups(id TEXT PRIMARY KEY,operation_key TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0))"],
  ["trigger", "personal_integration_pairing_identity", `CREATE TRIGGER personal_integration_pairing_identity BEFORE UPDATE ON personal_integration_pairing_setups WHEN NEW.id IS NOT OLD.id OR NEW.operation_key IS NOT OLD.operation_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'Immutable original integration pairing identity');END`],
  ["trigger", "personal_integration_pairing_retain", `CREATE TRIGGER personal_integration_pairing_retain BEFORE DELETE ON personal_integration_pairing_setups BEGIN SELECT RAISE(ABORT,'Original pairing reconciliation receipt required');END`]
];
var normalize3 = (sql) => sql.replace(/\s+/g, "").replace(/;$/, "");
function assertPersonalIntegrationPairingIndex(db) {
  const versions = db.prepare("SELECT version FROM personal_integration_pairing_version").all();
  if (versions.length !== 1 || versions[0]?.version !== 1)
    throw new HostError6("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions3) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize3(row.sql) !== normalize3(sql))
      throw new HostError6("RESTORE_QUARANTINED");
  }
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_pairing_setups ORDER BY object_id").all(), objects = db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' ORDER BY id").all();
  if (rows.length !== objects.length || rows.some((row, index) => row.object_id !== objects[index].id || row.revision !== objects[index].revision || objects[index].state !== "active"))
    throw new HostError6("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationPairing(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![9, 10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError6("RESTORE_QUARANTINED");
    assertPersonalIntegrationAuthIndex(db);
    if (versions.length >= 10) {
      assertPersonalIntegrationPairingIndex(db);
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_pairing_version','personal_integration_pairing_setups','personal_integration_pairing_identity','personal_integration_pairing_retain')").get() || db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-setup:*' LIMIT 1").get())
      throw new HostError6("RESTORE_QUARANTINED");
    for (const [, , sql] of definitions3)
      db.exec(sql);
    db.exec("INSERT INTO personal_integration_pairing_version VALUES(1)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(10,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalIntegrationPairingIndex(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-connection-schema.js
function assertConnectionAnchors(db) {
  const objects = db.prepare("SELECT id,kind,state,revision FROM personal_objects WHERE id GLOB 'integration-connection:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,max(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-connection:*' GROUP BY object_id ORDER BY object_id").all();
  if (objects.length !== events.length || objects.some((v, i) => v.kind !== "integration" || v.state !== "active" || v.id !== events[i].object_id || v.revision !== events[i].revision))
    throw new HostError7("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationConnections(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError7("RESTORE_QUARANTINED");
    assertPersonalIntegrationPairingIndex(db);
    if (versions.length >= 11) {
      assertConnectionAnchors(db);
      return;
    }
    if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-connection:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-connection:*' LIMIT 1").get())
      throw Error("Unanchored integration connection requires operator reconciliation; Source11 upgrade not applied");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(11,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-memory-owner-intent-schema.js
import { HostError as HostError8 } from "@anyvia/contracts/host";
var personalMemoryOwnerIntentObjects = [
  { table: "personal_memory_owner_intent_version", content: "metadata_only", restore: "retain" },
  { table: "personal_memory_owner_intents", content: "encrypted_reference", restore: "retain" }
];
var definitions4 = [
  ["table", "personal_memory_owner_intent_version", "CREATE TABLE personal_memory_owner_intent_version(version INTEGER PRIMARY KEY CHECK(version=1))"],
  ["table", "personal_memory_owner_intents", "CREATE TABLE personal_memory_owner_intents(id TEXT PRIMARY KEY,identity_key TEXT NOT NULL,operation_key TEXT NOT NULL UNIQUE,conflict_key TEXT NOT NULL,input_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN('staged','unknown','confirmed','cancelled')))"],
  ["index", "personal_memory_owner_intents_scope", "CREATE INDEX personal_memory_owner_intents_scope ON personal_memory_owner_intents(identity_key,id)"],
  ["trigger", "personal_memory_owner_intent_identity", `CREATE TRIGGER personal_memory_owner_intent_identity BEFORE UPDATE ON personal_memory_owner_intents WHEN NEW.id IS NOT OLD.id OR NEW.identity_key IS NOT OLD.identity_key OR NEW.operation_key IS NOT OLD.operation_key OR NEW.conflict_key IS NOT OLD.conflict_key OR NEW.input_digest IS NOT OLD.input_digest OR NEW.object_id IS NOT OLD.object_id OR NEW.revision!=OLD.revision+1 OR NOT((OLD.state='staged' AND NEW.state IN('unknown','cancelled')) OR (OLD.state='unknown' AND NEW.state='confirmed')) BEGIN SELECT RAISE(ABORT,'Immutable original Memory intent');END`],
  ["trigger", "personal_memory_owner_intent_retain", `CREATE TRIGGER personal_memory_owner_intent_retain BEFORE DELETE ON personal_memory_owner_intents BEGIN SELECT RAISE(ABORT,'Original Memory reconciliation receipt required');END`]
];
var normalize4 = (sql) => sql.replace(/\s+/g, "").replace(/;$/, "");
function assertPersonalMemoryOwnerIntentIndex(db) {
  const versions = db.prepare("SELECT version FROM personal_memory_owner_intent_version").all();
  if (versions.length !== 1 || versions[0]?.version !== 1)
    throw new HostError8("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions4) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize4(row.sql) !== normalize4(sql))
      throw new HostError8("RESTORE_QUARANTINED");
  }
  const rows = db.prepare("SELECT object_id,revision FROM personal_memory_owner_intents ORDER BY object_id").all(), objects = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' ORDER BY id").all();
  const anchors = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' GROUP BY object_id ORDER BY object_id").all();
  if (rows.length !== anchors.length || rows.some((r, i) => r.object_id !== anchors[i].object_id || r.revision !== anchors[i].revision))
    throw new HostError8("RESTORE_QUARANTINED");
  if (rows.length !== objects.length || rows.some((r, i) => r.object_id !== objects[i].id || r.revision !== objects[i].revision || objects[i].kind !== "integration" || objects[i].state !== "active"))
    throw new HostError8("RESTORE_QUARANTINED");
}
function migratePersonalMemoryOwnerIntents(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![11, 12, 13, 14, 15].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError8("RESTORE_QUARANTINED");
    assertPersonalIntegrationPairingIndex(db);
    migratePersonalIntegrationConnections(db);
    if (versions.length >= 12) {
      assertPersonalMemoryOwnerIntentIndex(db);
      return;
    }
    if (definitions4.some(([, name]) => db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(name)) || db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get())
      throw new HostError8("RESTORE_QUARANTINED");
    for (const [, , sql] of definitions4)
      db.exec(sql);
    db.exec("INSERT INTO personal_memory_owner_intent_version VALUES(1)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(12,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalMemoryOwnerIntentIndex(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-private-schema.js
var personal_integration_memory_private_schema_exports = {};
__export(personal_integration_memory_private_schema_exports, {
  migratePersonalPrivateMemoryUses: () => migratePersonalPrivateMemoryUses
});
import { HostError as HostError9 } from "@anyvia/contracts/host";
function migratePersonalPrivateMemoryUses(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![4, 5].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError9("RESTORE_QUARANTINED");
    if (versions.length === 5) {
      assertPersonalIntegrationMemoryUseSchema(db, 3);
      return;
    }
    assertPersonalIntegrationMemoryUseSchema(db, 2);
    db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=3));INSERT INTO personal_integration_memory_use_version VALUES(3)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(5,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-exchange-schema.js
var personal_integration_memory_exchange_schema_exports = {};
__export(personal_integration_memory_exchange_schema_exports, {
  migratePersonalMemoryExchangeJournal: () => migratePersonalMemoryExchangeJournal
});
import { HostError as HostError10 } from "@anyvia/contracts/host";
function migratePersonalMemoryExchangeJournal(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError10("RESTORE_QUARANTINED");
    if (versions.length >= 7) {
      assertPersonalIntegrationMemoryUseSchema(db, 5);
      return;
    }
    if (versions.length === 6) {
      assertPersonalIntegrationMemoryUseSchema(db, 4);
      return;
    }
    assertPersonalIntegrationMemoryUseSchema(db, 3);
    db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=4));INSERT INTO personal_integration_memory_use_version VALUES(4)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(6,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-status-schema.js
var personal_integration_memory_status_schema_exports = {};
__export(personal_integration_memory_status_schema_exports, {
  migratePersonalMemoryStatusJournal: () => migratePersonalMemoryStatusJournal
});
import { HostError as HostError11 } from "@anyvia/contracts/host";
function migratePersonalMemoryStatusJournal(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError11("RESTORE_QUARANTINED");
    if (versions.length >= 7) {
      assertPersonalIntegrationMemoryUseSchema(db, 5);
      return;
    }
    assertPersonalIntegrationMemoryUseSchema(db, 4);
    db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=5));INSERT INTO personal_integration_memory_use_version VALUES(5)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(7,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-identity-schema.js
var personal_integration_identity_schema_exports = {};
__export(personal_integration_identity_schema_exports, {
  migratePersonalIntegrationIdentityFences: () => migratePersonalIntegrationIdentityFences
});
import { HostError as HostError12 } from "@anyvia/contracts/host";
function migratePersonalIntegrationIdentityFences(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![7, 8, 9, 10, 11, 12, 13, 14, 15].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError12("RESTORE_QUARANTINED");
    assertPersonalIntegrationMemoryUseSchema(db, 5);
    if (versions.length >= 8)
      return;
    if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-identity:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-identity:*' LIMIT 1").get())
      throw new HostError12("RESTORE_QUARANTINED");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(8,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-recovery-source-schema.js
var personalRecoverySourceObjects = [
  ...personalIntegrationA2AObjects,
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
    if (versions.some((row, index) => row.version !== index + 1 || row.version > 15))
      throw Error("Unsupported Personal recovery source version; drain with the matching runtime");
    if (versions.some((row) => row.version >= 3) && !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_memory_use_version'").get())
      throw Error("Missing original Memory use replay schema");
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
    if (versions.some((row) => row.version === 4))
      assertPersonalIntegrationMemoryUseSchema(db);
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
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-memory-receiver:*' OR id GLOB 'integration-memory-key:*') LIMIT 1").get())
        throw Error("Unanchored integration metadata requires operator reconciliation");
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
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-use:*' LIMIT 1").get())
        throw Error("Unanchored integration Memory use requires reconciliation");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(3,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    if (!versions.some((row) => row.version === 4)) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-source:*' LIMIT 1").get())
        throw Error("Unanchored integration Memory source requires reconciliation");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(4,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    migratePersonalPrivateMemoryUses(db);
    migratePersonalMemoryExchangeJournal(db);
    migratePersonalMemoryStatusJournal(db);
    migratePersonalIntegrationIdentityFences(db);
    migratePersonalIntegrationAuth(db);
  }).immediate();
  migratePersonalIntegrationPairing(db);
  migratePersonalIntegrationConnections(db);
  migratePersonalMemoryOwnerIntents(db);
  migratePersonalIntegrationOwnerControls(db);
  migratePersonalIntegrationA2A(db);
  migratePersonalIntegrationSchedules(db);
}

// apps/gateway/dist/adapters/sqlite/personal-recovery-source.js
var personal_recovery_source_exports = {};
__export(personal_recovery_source_exports, {
  SqlitePersonalRecoverySource: () => SqlitePersonalRecoverySource
});
import { canonicalHost, HostError as HostError18 } from "@anyvia/contracts/host";
import { integrationDigest as integrationDigest5 } from "@anyvia/contracts/integration-digest";

// apps/gateway/dist/adapters/sqlite/personal-recovery-metadata.js
var personal_recovery_metadata_exports = {};
__export(personal_recovery_metadata_exports, {
  assertPersonalIntegrationMetadata: () => assertPersonalIntegrationMetadata,
  capturePersonalIntegrationMetadata: () => capturePersonalIntegrationMetadata,
  readPersonalIntegrationMetadata: () => readPersonalIntegrationMetadata
});
import { HostError as HostError13 } from "@anyvia/contracts/host";
import { integrationDigest } from "@anyvia/contracts/integration-digest";
var reservedId = /^integration-(memory-(receiver|key|use|source|identity|owner-intent)|a2a-task|a2a-credential|a2a-proof|owner-control|schedule|operation-auth|auth-credential|pairing-setup|connection):[a-f0-9]{64}$/;
function capturePersonalIntegrationMetadata(db, id, revision, value, time) {
  if (!db.inTransaction || !reservedId.test(id) || !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(time) || time < 0)
    throw new HostError13("INVALID_REQUEST");
  const node = db.prepare("SELECT node_id,restore_quarantined FROM personal_vault WHERE singleton=1").get();
  const object = db.prepare("SELECT revision FROM personal_objects WHERE id=? AND kind='integration' AND state='active'").get(id);
  const erasure = value;
  const removalOnly = id.startsWith("integration-memory-use:") && erasure?.format === "anyvia.personal.integration-memory-use/1" && erasure.state === "revoked" && erasure.response === null;
  if (!node || node.restore_quarantined !== 0 && !removalOnly || object?.revision !== revision)
    throw new HostError13("RESTORE_QUARANTINED");
  const previous = db.prepare("SELECT * FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY object_revision DESC LIMIT 1").get(id);
  const digest = integrationDigest(value);
  if (previous?.object_revision === revision) {
    if (previous.node_id !== node.node_id || previous.value_digest !== digest)
      throw new HostError13("IDEMPOTENCY_CONFLICT");
    return;
  }
  if (revision !== (previous?.object_revision ?? 0) + 1)
    throw new HostError13("FENCE_STALE");
  db.prepare("INSERT INTO personal_recovery_metadata_events(node_id,object_id,object_revision,value_digest,created_at) VALUES(?,?,?,?,?)").run(node.node_id, id, revision, digest, time);
}
function assertPersonalIntegrationMetadata(db, id, revision, value) {
  const event = db.prepare("SELECT * FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY object_revision DESC LIMIT 1").get(id);
  if (!reservedId.test(id) || !event || event.object_revision !== revision || event.value_digest !== integrationDigest(value))
    throw new HostError13("RESTORE_QUARANTINED");
}
function readPersonalIntegrationMetadata(db, nodeId) {
  assertPersonalIntegrationAuthIndex(db);
  assertPersonalIntegrationPairingIndex(db);
  assertPersonalMemoryOwnerIntentIndex(db);
  assertPersonalIntegrationOwnerControls(db);
  assertPersonalIntegrationA2A(db);
  assertPersonalIntegrationSchedules(db);
  const versions = db.prepare("SELECT version FROM personal_integration_memory_use_version").all();
  if (versions.length !== 1 || versions[0]?.version !== 5)
    throw new HostError13("RESTORE_QUARANTINED");
  const state = db.prepare("SELECT sequence FROM personal_recovery_metadata_state WHERE singleton=1").get();
  const events = db.prepare("SELECT * FROM personal_recovery_metadata_events ORDER BY sequence").all();
  if (!state || state.sequence !== (events.at(-1)?.sequence ?? 0))
    throw new HostError13("RESTORE_QUARANTINED");
  const latest = /* @__PURE__ */ new Map();
  for (const [index, event] of events.entries()) {
    const previous = latest.get(event.object_id);
    if (event.sequence !== index + 1 || !reservedId.test(event.object_id) || event.node_id !== nodeId || event.object_revision !== (previous?.object_revision ?? 0) + 1 || !Number.isSafeInteger(event.created_at) || event.created_at < 0 || !/^sha256:[a-f0-9]{64}$/.test(event.value_digest))
      throw new HostError13("RESTORE_QUARANTINED");
    latest.set(event.object_id, event);
  }
  const objects = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-schedule:*' OR id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' OR id GLOB 'integration-owner-control:*' OR id GLOB 'integration-memory-owner-intent:*' OR id GLOB 'integration-memory-receiver:*' OR id GLOB 'integration-memory-key:*' OR id GLOB 'integration-memory-use:*' OR id GLOB 'integration-memory-source:*' OR id GLOB 'integration-memory-identity:*' OR id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*' OR id GLOB 'integration-pairing-setup:*') OR id GLOB 'integration-connection:*' ORDER BY id").all();
  if (objects.length !== latest.size || objects.some((row) => row.kind !== "integration" || row.state !== "active" || latest.get(row.id)?.object_revision !== row.revision))
    throw new HostError13("RESTORE_QUARANTINED");
  const uses = db.prepare("SELECT object_id,revision FROM personal_integration_memory_uses ORDER BY object_id").all();
  const useObjects = objects.filter((row) => row.id.startsWith("integration-memory-use:"));
  if (uses.length !== useObjects.length || uses.some((row, index) => row.object_id !== useObjects[index].id || row.revision !== useObjects[index].revision))
    throw new HostError13("RESTORE_QUARANTINED");
  return events;
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-use-integrity.js
var personal_integration_memory_use_integrity_exports = {};
__export(personal_integration_memory_use_integrity_exports, {
  assertOriginalMemoryUseIntegrity: () => assertOriginalMemoryUseIntegrity
});
import { HostError as HostError17 } from "@anyvia/contracts/host";
import { integrationDigest as integrationDigest4 } from "@anyvia/contracts/integration-digest";

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-private-binding.js
var personal_integration_memory_private_binding_exports = {};
__export(personal_integration_memory_private_binding_exports, {
  assertOriginalMemoryUseWire: () => assertOriginalMemoryUseWire,
  assertOriginalPrivateResponseBinding: () => assertOriginalPrivateResponseBinding,
  assertOriginalPrivateUseBinding: () => assertOriginalPrivateUseBinding
});
import { HostError as HostError14 } from "@anyvia/contracts/host";
import { integrationDigest as integrationDigest2 } from "@anyvia/contracts/integration-digest";
import { INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS } from "@anyvia/contracts/integration-memory-source";
import { INTEGRATION_MEMORY_PRIVATE_PROFILE, decodeIntegrationMemoryPrivateRequest, decodeIntegrationMemoryPrivateResponse, integrationMemoryPrivateRequestDigest } from "@anyvia/contracts/integration-memory-private-exchange";
function assertOriginalPrivateUseBinding(input, requestInput) {
  const request = decodeIntegrationMemoryPrivateRequest(requestInput), payload = request.payload;
  if (input.wireProfile !== INTEGRATION_MEMORY_PRIVATE_PROFILE || input.privatePurpose !== payload.purpose || payload.kind === "status" || request.payloadDigest !== integrationMemoryPrivateRequestDigest(request) || input.requestDigest !== request.payloadDigest || input.sourceRequestId !== request.sourceRequestId || input.identity.connectionId !== request.connectionId || input.identity.nativeInstanceId !== request.octodeskInstanceId || input.identity.sourceAuthorityId !== request.sourceAuthorityId || input.identity.kind !== (payload.kind === "preflight" ? "preflight" : "use") || input.identity.useOperationId !== payload.projection.useOperationId || input.recipient.sessionId !== payload.receiver.registeredRecipientId || payload.kind === "use" && input.use !== payload.use || payload.kind === "preflight" && input.use !== "capture" || payload.projection.route.sourceAuthorityId !== request.sourceAuthorityId || payload.projection.route.transport.connectionId !== request.connectionId || payload.projection.route.transport.connectionEpoch !== request.connectionEpoch)
    throw new HostError14("IDEMPOTENCY_CONFLICT");
  return request;
}
function assertOriginalPrivateResponseBinding(input, requestInput, responseInput) {
  const request = assertOriginalPrivateUseBinding(input, requestInput), response = decodeIntegrationMemoryPrivateResponse(responseInput), projection = request.payload.projection;
  for (const key of ["contractVersion", "schemaDigest", "connectionId", "connectionEpoch", "tenantId", "actorId", "deviceId", "hostId", "octodeskInstanceId", "sourceRequestId", "sourceAuthorityId", "challenge"])
    if (response[key] !== request[key])
      throw new HostError14("IDEMPOTENCY_CONFLICT");
  if (response.requestDigest !== request.payloadDigest || response.sourceRegistrationId !== projection.route.sourceRegistrationId || response.sourceRegistrationRevision !== projection.route.sourceRegistrationRevision || response.authorityProjectionDigest !== integrationDigest2(projection) || response.closedSnapshotDigest !== projection.closedSnapshotDigest || !["denied", "unknown", request.payload.kind].includes(response.decision.kind) || response.issuedAt < request.issuedAt - INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS || response.expiresAt <= response.issuedAt || response.expiresAt > request.expiresAt)
    throw new HostError14("IDEMPOTENCY_CONFLICT");
  return response;
}
function assertOriginalMemoryUseWire(input, response) {
  const privateWire = input.wireProfile === INTEGRATION_MEMORY_PRIVATE_PROFILE;
  if (Object.keys(input.identity).some((key) => !["connectionId", "nativeInstanceId", "kind", "useOperationId", "sourceAuthorityId"].includes(key)) || input.identity.sourceAuthorityId !== void 0 && (typeof input.identity.sourceAuthorityId !== "string" || input.identity.sourceAuthorityId.length < 1 || input.identity.sourceAuthorityId.length > 256 || Array.from(input.identity.sourceAuthorityId).some((character) => /\s/.test(character) || character.charCodeAt(0) < 32)))
    throw new HostError14("RESTORE_QUARANTINED");
  if (input.wireProfile !== void 0 && !privateWire || privateWire && (typeof input.privatePurpose !== "string" || input.privatePurpose.length < 1 || input.privatePurpose.length > 128) || !privateWire && input.privatePurpose !== void 0 || response && response.format !== (privateWire ? "anyvia.integration.memory-source-response/2" : "anyvia.integration.memory-source-response/1"))
    throw new HostError14("RESTORE_QUARANTINED");
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-private-journal.js
var personal_integration_memory_private_journal_exports = {};
__export(personal_integration_memory_private_journal_exports, {
  assertOriginalPrivateJournal: () => assertOriginalPrivateJournal
});
import { HostError as HostError16 } from "@anyvia/contracts/host";
import { integrationVersionForSchema as integrationVersionForSchema2 } from "@anyvia/contracts/integration-history";
import { INTEGRATION_MEMORY_PRIVATE_PROFILE as INTEGRATION_MEMORY_PRIVATE_PROFILE3, integrationMemoryPrivateRequestDigest as integrationMemoryPrivateRequestDigest3 } from "@anyvia/contracts/integration-memory-private-exchange";

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-status-binding.js
var personal_integration_memory_status_binding_exports = {};
__export(personal_integration_memory_status_binding_exports, {
  assertOriginalPrivateStatusBinding: () => assertOriginalPrivateStatusBinding,
  assertOriginalPrivateStatusJournal: () => assertOriginalPrivateStatusJournal,
  assertOriginalPrivateStatusResponse: () => assertOriginalPrivateStatusResponse,
  minimalOriginalMemoryStatus: () => minimalOriginalMemoryStatus
});
import { HostError as HostError15 } from "@anyvia/contracts/host";
import { integrationDigest as integrationDigest3 } from "@anyvia/contracts/integration-digest";
import { integrationVersionForSchema } from "@anyvia/contracts/integration-history";
import { INTEGRATION_MEMORY_PRIVATE_PROFILE as INTEGRATION_MEMORY_PRIVATE_PROFILE2, integrationMemoryPrivateRequestDigest as integrationMemoryPrivateRequestDigest2 } from "@anyvia/contracts/integration-memory-private-exchange";
var equal = (a, b) => integrationDigest3(a) === integrationDigest3(b);
function broken() {
  throw new HostError15("RESTORE_QUARANTINED");
}
function assertOriginalPrivateStatusBinding(value, request) {
  const original = value.privateRequest, response = value.response, p = request.payload;
  if (value.input.wireProfile !== INTEGRATION_MEMORY_PRIVATE_PROFILE2 || !original || !response || p.kind !== "status" || request.payloadDigest !== integrationMemoryPrivateRequestDigest2(request) || p.originalUseRequestDigest !== value.requestDigest || p.statusRequest.proofDigest !== integrationDigest3(p.statusRequest.proof) || !equal(p.projection, original.payload.projection) || !equal(p.subject, original.payload.subject) || !equal(p.receiver, original.payload.receiver) || p.purpose !== original.payload.purpose)
    throw new HostError15("IDEMPOTENCY_CONFLICT");
  for (const field of ["contractVersion", "schemaDigest", "connectionId", "connectionEpoch", "tenantId", "actorId", "deviceId", "hostId", "octodeskInstanceId", "sourceAuthorityId"])
    if (request[field] !== original[field])
      throw new HostError15("IDEMPOTENCY_CONFLICT");
  const proofs = response.decision.kind === "use" ? response.decision.proofs : response.decision.kind === "preflight" ? [response.decision.proof] : [];
  if (!proofs.some((proof) => equal(proof, p.statusRequest.proof)))
    throw new HostError15("IDEMPOTENCY_CONFLICT");
}
function assertOriginalPrivateStatusResponse(request, response) {
  for (const field of ["contractVersion", "schemaDigest", "connectionId", "connectionEpoch", "tenantId", "actorId", "deviceId", "hostId", "octodeskInstanceId", "sourceRequestId", "sourceAuthorityId", "challenge"])
    if (request[field] !== response[field])
      throw new HostError15("IDEMPOTENCY_CONFLICT");
  const p = request.payload;
  if (p.kind !== "status" || response.requestDigest !== request.payloadDigest || response.sourceRegistrationId !== p.projection.route.sourceRegistrationId || response.sourceRegistrationRevision !== p.projection.route.sourceRegistrationRevision || response.authorityProjectionDigest !== integrationDigest3(p.projection) || response.closedSnapshotDigest !== p.projection.closedSnapshotDigest || !["status", "denied", "unknown"].includes(response.decision.kind) || response.expiresAt > request.expiresAt || response.expiresAt <= response.issuedAt)
    throw new HostError15("IDEMPOTENCY_CONFLICT");
  if (response.decision.kind === "status") {
    const s = response.decision.status, r = p.statusRequest;
    if (s.requestId !== r.requestId || s.nonce !== r.nonce || s.proofDigest !== r.proofDigest || s.expiresAt > response.expiresAt)
      throw new HostError15("IDEMPOTENCY_CONFLICT");
  }
}
function assertOriginalPrivateStatusJournal(value) {
  const statuses = value.privateStatuses;
  if (statuses === void 0)
    return;
  if (value.input.wireProfile !== INTEGRATION_MEMORY_PRIVATE_PROFILE2 || !Array.isArray(statuses) || statuses.length > 128 || new Set(statuses.map((s) => s.sourceRequestId)).size !== statuses.length || statuses.some((s) => s.sourceRequestId === value.sourceRequestId))
    broken();
  for (const s of statuses) {
    if (!s || typeof s.sourceRequestId !== "string" || !s.sourceRequestId || !/^sha256:[a-f0-9]{64}$/.test(s.requestDigest) || !["reserved", "released", "revoked"].includes(s.state) || !Number.isSafeInteger(s.createdAt) || s.createdAt < 0 || s.responseDigest !== null && !/^sha256:[a-f0-9]{64}$/.test(s.responseDigest))
      broken();
    if (s.state === "revoked") {
      if (value.state !== "revoked" || s.request !== null || s.response !== null)
        broken();
      continue;
    }
    if (value.state === "revoked" || !s.request || s.request.sourceRequestId !== s.sourceRequestId || s.request.payloadDigest !== s.requestDigest || integrationVersionForSchema(s.request.schemaDigest) !== s.request.contractVersion || s.state === "reserved" && (s.response !== null || s.responseDigest !== null) || s.state === "released" && (!s.response || integrationDigest3(s.response) !== s.responseDigest))
      broken();
    assertOriginalPrivateStatusBinding(value, s.request);
    if (s.response)
      assertOriginalPrivateStatusResponse(s.request, s.response);
  }
}
function minimalOriginalMemoryStatus(s) {
  return { sourceRequestId: s.sourceRequestId, requestDigest: s.requestDigest, state: s.state, responseDigest: s.responseDigest, nativeUseEvidence: "not_observed" };
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-private-journal.js
function assertOriginalPrivateJournal(value) {
  assertOriginalPrivateStatusJournal(value);
  const request = value.privateRequest, input = value.input;
  if (request === void 0)
    return;
  if (request === null) {
    if (value.state !== "revoked")
      throw new HostError16("RESTORE_QUARANTINED");
    return;
  }
  if (input.wireProfile !== INTEGRATION_MEMORY_PRIVATE_PROFILE3 || request.format !== "anyvia.integration.memory-source-request/2" || integrationVersionForSchema2(request.schemaDigest) !== request.contractVersion || !input.identity.sourceAuthorityId || input.identity.sourceAuthorityId !== request.sourceAuthorityId || request.payloadDigest !== integrationMemoryPrivateRequestDigest3(request) || request.payloadDigest !== input.requestDigest || request.sourceRequestId !== input.sourceRequestId || request.connectionId !== input.identity.connectionId || request.octodeskInstanceId !== input.identity.nativeInstanceId || request.payload.kind === "status" || request.payload.projection.useOperationId !== input.identity.useOperationId || request.payload.purpose !== input.privatePurpose || request.payload.receiver.registeredRecipientId !== input.recipient.sessionId)
    throw new HostError16("RESTORE_QUARANTINED");
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-use-integrity.js
var prefix = "integration-memory-use:";
function broken2() {
  throw new HostError17("RESTORE_QUARANTINED");
}
var equal2 = (a, b) => integrationDigest4(a) === integrationDigest4(b);
var positive = (n) => Number.isSafeInteger(n) && Number(n) > 0;
var nonnegative = (n) => Number.isSafeInteger(n) && Number(n) >= 0;
function assertOriginalMemoryUseIntegrity(db, vault) {
  try {
    check(db, vault);
  } catch (error) {
    if (error instanceof HostError17 && error.code === "RESTORE_QUARANTINED")
      throw error;
    broken2();
  }
}
function check(db, vault) {
  assertPersonalIntegrationMemoryUseSchema(db, 5);
  const rows = db.prepare("SELECT * FROM personal_integration_memory_uses ORDER BY id").all();
  const objects = db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-use:*' ORDER BY id").all();
  if (rows.length !== objects.length || objects.some((row, index) => row.state !== "active" || row.id !== rows[index].object_id || row.revision !== rows[index].revision))
    broken2();
  if (rows.length && (!vault || !vault.usesDatabase(db)))
    broken2();
  const reservations = [], links = [];
  const floors = /* @__PURE__ */ new Map();
  const sourceRequests = /* @__PURE__ */ new Set();
  for (const row of rows) {
    const item = vault.readServiceObject("integration", row.object_id), value = item?.value;
    if (!value || value.format !== "anyvia.personal.integration-memory-use/1" || row.object_id !== prefix + row.id || value.id !== row.id || integrationDigest4(value.input.identity).slice(7) !== row.id || !positive(row.revision) || item.revision !== row.revision || value.revision !== row.revision || row.request_digest !== value.requestDigest || value.input.requestDigest !== value.requestDigest || value.inputDigest !== integrationDigest4(value.input) || value.sourceRequestId !== value.input.sourceRequestId || !["reserved", "released", "revoked"].includes(value.state) || !["preflight", "use"].includes(value.input.identity.kind) || value.input.identity.kind === "preflight" && value.input.use !== "capture" || value.response !== null && integrationDigest4(value.response) !== value.responseDigest || value.state === "revoked" && value.response !== null)
      broken2();
    assertPersonalIntegrationMetadata(db, row.object_id, row.revision, value);
    assertOriginalMemoryUseWire(value.input, value.response);
    assertOriginalPrivateJournal(value);
    for (const request of [{ sourceRequestId: value.sourceRequestId }, ...value.privateStatuses ?? []]) {
      const requestKey = integrationDigest4([value.input.identity.connectionId, value.input.identity.nativeInstanceId, request.sourceRequestId]);
      if (sourceRequests.has(requestKey))
        broken2();
      sourceRequests.add(requestKey);
    }
    if (!Array.isArray(value.contexts) || !Array.isArray(value.input.contextIds) || !value.contexts.length || value.contexts.length > 100 || value.contexts.length !== value.input.contextIds.length || new Set(value.contexts.map((c) => c.id)).size !== value.contexts.length || value.contexts.some((c) => !value.input.contextIds.includes(c.id)))
      broken2();
    for (const c of value.contexts) {
      if (!positive(c.byteLength) || !positive(c.processorGrantRevision) || !positive(c.disclosureGrantRevision))
        broken2();
      const context = db.prepare("SELECT space_id,object_id,processor_grant_id,disclosure_grant_id FROM personal_data_contexts WHERE id=?").get(c.id);
      if (!context || context.space_id !== value.input.spaceId || context.object_id !== "data-context:" + c.id || context.processor_grant_id !== c.processorGrantId || context.disclosure_grant_id !== c.disclosureGrantId)
        broken2();
      links.push({ use_id: row.id, context_id: c.id });
      if (value.input.identity.kind === "preflight")
        continue;
      reservations.push({ use_id: row.id, context_id: c.id, grant_id: c.disclosureGrantId, byte_length: c.byteLength });
      const floor = floors.get(c.disclosureGrantId) ?? { spaceId: value.input.spaceId, uses: 0, bytes: 0 };
      if (floor.spaceId !== value.input.spaceId)
        broken2();
      floor.uses++;
      floor.bytes += c.byteLength;
      if (!positive(floor.uses) || !positive(floor.bytes))
        broken2();
      floors.set(c.disclosureGrantId, floor);
    }
  }
  const compare = (a, b) => a.use_id < b.use_id ? -1 : a.use_id > b.use_id ? 1 : a.context_id < b.context_id ? -1 : a.context_id > b.context_id ? 1 : 0;
  if (!equal2(reservations.sort(compare), db.prepare("SELECT use_id,context_id,grant_id,byte_length FROM personal_integration_memory_reservations ORDER BY use_id,context_id").all()) || !equal2(links.sort(compare), db.prepare("SELECT use_id,context_id FROM personal_integration_memory_contexts ORDER BY use_id,context_id").all()))
    broken2();
  for (const [grantId, floor] of floors) {
    const columns = ["uses_reserved", "bytes_reserved", "uses_consumed", "bytes_consumed"];
    const budget = db.prepare("SELECT uses_reserved,bytes_reserved,uses_consumed,bytes_consumed FROM personal_data_budget WHERE grant_id=?").get(grantId);
    const grant = db.prepare("SELECT space_id FROM personal_data_grants WHERE id=?").get(grantId);
    const item = vault.readCaseObject(floor.spaceId, "data-budget:" + grantId);
    if (!grant || grant.space_id !== floor.spaceId || !budget || !item || item.value.grantId !== grantId || columns.some((column) => !nonnegative(budget[column]) || item.value[column] !== budget[column]) || budget.uses_reserved + budget.uses_consumed < floor.uses || budget.bytes_reserved + budget.bytes_consumed < floor.bytes)
      broken2();
  }
}

// apps/gateway/dist/adapters/sqlite/personal-recovery-source.js
var SqlitePersonalRecoverySource = class {
  db;
  vault;
  constructor(db, vault) {
    this.db = db;
    this.vault = vault;
  }
  original() {
    const versions = this.db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (versions.length !== 15 || versions.some((row, index) => row.version !== index + 1))
      throw new HostError18("RESTORE_QUARANTINED");
    assertOriginalMemoryUseIntegrity(this.db, this.vault);
    const node = this.db.prepare("SELECT node_id,owner_id,authority_epoch,vault_generation,restriction_sequence,restore_quarantined FROM personal_vault WHERE singleton=1").get();
    if (!node || node.restore_quarantined !== 0 || ![node.authority_epoch, node.vault_generation, node.restriction_sequence].every((value) => Number.isSafeInteger(value) && value >= 0))
      throw new HostError18("RESTORE_QUARANTINED");
    const restrictions = this.db.prepare("SELECT sequence,kind,object_id,authority_epoch,created_at FROM personal_restrictions ORDER BY sequence").all(), events = this.db.prepare("SELECT sequence,node_id FROM personal_recovery_source_events ORDER BY sequence").all();
    if ((restrictions.at(-1)?.sequence ?? 0) !== node.restriction_sequence || restrictions.length !== events.length || restrictions.some((row, index) => row.sequence !== events[index].sequence || events[index].node_id !== node.node_id))
      throw new HostError18("RESTORE_QUARANTINED");
    const metadata = readPersonalIntegrationMetadata(this.db, node.node_id);
    return { node, restrictions, metadata, guard: integrationDigest5({ node, restrictions, metadata }) };
  }
  value(node, restriction) {
    return restriction ? { format: "anyvia.personal.recovery-source/1", kind: "personal_source_restriction", sourceNodeId: node.node_id, restrictionSequence: String(restriction.sequence), authorityEpoch: String(restriction.authority_epoch), restrictionKind: restriction.kind, objectDigest: integrationDigest5(["original-personal-object", node.node_id, restriction.object_id]), restrictionDigest: integrationDigest5(restriction) } : { format: "anyvia.personal.recovery-source/1", kind: "personal_source_binding", sourceNodeId: node.node_id, ownerDigest: integrationDigest5(["original-personal-owner", node.node_id, node.owner_id]) };
  }
  metadataValue(event) {
    return { format: "anyvia.personal.recovery-source/1", kind: "personal_source_metadata", sourceNodeId: event.node_id, metadataSequence: String(event.sequence), objectDigest: integrationDigest5(["original-personal-object", event.node_id, event.object_id]), objectRevision: String(event.object_revision), valueDigest: event.value_digest, eventDigest: integrationDigest5(event) };
  }
  expected(original) {
    return [
      { id: "personal-source-binding", kind: "binding", sequence: 0, value: this.value(original.node) },
      ...original.restrictions.map((restriction) => ({ id: "personal-source-restriction:" + restriction.sequence, kind: "restriction", sequence: restriction.sequence, value: this.value(original.node, restriction) })),
      ...original.metadata.map((event) => ({ id: "personal-source-metadata:" + event.sequence, kind: "metadata", sequence: event.sequence, value: this.metadataValue(event) }))
    ];
  }
  rows() {
    return this.db.prepare("SELECT * FROM personal_recovery_source_outbox ORDER BY CASE source_kind WHEN 'binding' THEN 0 WHEN 'restriction' THEN 1 ELSE 2 END,source_sequence").all();
  }
  assertRows(original, rows) {
    const expected = new Map(this.expected(original).map((record) => [record.id, record]));
    for (const row of rows) {
      const record = expected.get(row.id);
      if (!record || record.kind !== row.source_kind || record.sequence !== row.source_sequence || row.value_json !== canonicalHost(record.value) || row.payload_digest !== integrationDigest5(record.value))
        throw new HostError18("RESTORE_QUARANTINED");
    }
  }
  prepare(target) {
    if (!target.tenantId || !target.installationId || !/^sha256:[a-f0-9]{64}$/.test(target.authorityFingerprint))
      throw new HostError18("AUTH_REVOKED");
    return this.db.transaction(() => {
      const original = this.original(), rows = this.rows();
      this.assertRows(original, rows);
      if (rows.some((row) => row.tenant_id !== target.tenantId || row.installation_id !== target.installationId || row.authority_fingerprint !== target.authorityFingerprint))
        throw new HostError18("RESTORE_QUARANTINED");
      for (const record of this.expected(original)) {
        if (rows.some((row) => row.id === record.id))
          continue;
        this.db.prepare("INSERT INTO personal_recovery_source_outbox VALUES(?,?,?,?,?,?,?,?,'prepared',NULL,NULL)").run(record.id, record.kind, record.sequence, target.tenantId, target.installationId, target.authorityFingerprint, canonicalHost(record.value), integrationDigest5(record.value));
      }
      return { guard: original.guard, records: this.rows().map((row) => ({ id: row.id, value: JSON.parse(row.value_json), confirmed: row.state === "confirmed" })) };
    }).immediate();
  }
  assertPrepared(id, value) {
    const original = this.original(), rows = this.rows();
    this.assertRows(original, rows);
    const row = rows.find((row2) => row2.id === id);
    if (!row || row.payload_digest !== integrationDigest5(value) || row.value_json !== canonicalHost(value))
      throw new HostError18("AUTH_REVOKED");
  }
  confirm(id, value, receipt) {
    if (!/^(0|[1-9][0-9]{0,18})$/.test(receipt.sequence) || !/^sha256:[a-f0-9]{64}$/.test(receipt.digest))
      throw new HostError18("RESTORE_QUARANTINED");
    this.db.transaction(() => {
      this.assertPrepared(id, value);
      this.db.prepare("UPDATE personal_recovery_source_outbox SET state='confirmed',anchor_sequence=?,anchor_digest=? WHERE id=? AND state='prepared'").run(receipt.sequence, receipt.digest, id);
    }).immediate();
  }
  assertGuard(guard) {
    if (this.original().guard !== guard)
      throw new HostError18("FENCE_STALE");
  }
  assertRemote(records, complete) {
    const original = this.original(), rows = this.rows();
    this.assertRows(original, rows);
    for (const record of records) {
      const kind = record.value?.kind;
      if (typeof kind === "string" && kind.startsWith("personal_source_"))
        this.assertPrepared(record.id, record.value);
    }
    if (complete) {
      for (const row of rows)
        if (!records.some((record) => record.id === row.id && integrationDigest5(record.value) === row.payload_digest))
          throw new HostError18("RESTORE_QUARANTINED");
    }
  }
};
export {
  SqlitePersonalRecoverySource,
  migratePersonalRecoverySource,
  personal_integration_a2a_schema_exports as originalSourceModule0,
  personal_integration_auth_schema_exports as originalSourceModule1,
  personal_integration_memory_use_integrity_exports as originalSourceModule10,
  personal_integration_memory_use_schema_exports as originalSourceModule11,
  personal_integration_owner_control_schema_exports as originalSourceModule12,
  personal_integration_pairing_schema_exports as originalSourceModule13,
  personal_integration_schedule_schema_exports as originalSourceModule14,
  personal_memory_owner_intent_schema_exports as originalSourceModule15,
  personal_recovery_metadata_exports as originalSourceModule16,
  personal_recovery_source_schema_exports as originalSourceModule17,
  personal_recovery_source_exports as originalSourceModule18,
  personal_integration_connection_schema_exports as originalSourceModule2,
  personal_integration_identity_schema_exports as originalSourceModule3,
  personal_integration_memory_exchange_schema_exports as originalSourceModule4,
  personal_integration_memory_private_binding_exports as originalSourceModule5,
  personal_integration_memory_private_journal_exports as originalSourceModule6,
  personal_integration_memory_private_schema_exports as originalSourceModule7,
  personal_integration_memory_status_binding_exports as originalSourceModule8,
  personal_integration_memory_status_schema_exports as originalSourceModule9,
  personalRecoverySourceObjects
};
