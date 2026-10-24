// apps/gateway/dist/adapters/sqlite/personal-integration-a2a-schema.js
import { HostError } from "@anyvia/contracts/host";
var personalIntegrationA2AObjects = [{ table: "personal_integration_a2a_tasks_v2", content: "encrypted_reference", restore: "retain" }];
var legacy = (db) => {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_a2a_tasks'").get() && db.prepare("SELECT 1 FROM personal_integration_a2a_tasks LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a:*' LIMIT 1").get())
    throw new HostError("RESTORE_QUARANTINED");
};
function assertPersonalIntegrationA2A(db) {
  const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
  if (versions.length !== 14 || versions.some((v, i) => v.version !== i + 1))
    throw new HostError("RESTORE_QUARANTINED");
  legacy(db);
  const columns = db.prepare("PRAGMA table_info(personal_integration_a2a_tasks_v2)").all();
  if (columns.map((c) => c.name).join(",") !== "id,node_id,tenant_id,actor_id,device_id,connection_id,scope_digest,object_id,revision")
    throw new HostError("RESTORE_QUARANTINED");
  const objects = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' GROUP BY object_id ORDER BY object_id").all();
  if (objects.length !== events.length || objects.some((o, i) => o.kind !== "integration" || o.state !== "active" || o.id !== events[i].object_id || o.revision !== events[i].revision))
    throw new HostError("RESTORE_QUARANTINED");
  const tasks = objects.filter((o) => o.id.startsWith("integration-a2a-task:"));
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_a2a_tasks_v2 ORDER BY object_id").all();
  if (rows.length !== tasks.length || rows.some((r, i) => r.object_id !== tasks[i].id || r.revision !== tasks[i].revision))
    throw new HostError("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationA2A(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError("RESTORE_QUARANTINED");
    if (versions.length === 13) {
      legacy(db);
      if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-task:*' OR object_id GLOB 'integration-a2a-credential:*' OR object_id GLOB 'integration-a2a-proof:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_integration_a2a_tasks_v2'").get())
        throw new HostError("RESTORE_QUARANTINED");
      db.exec(`CREATE TABLE personal_integration_a2a_tasks_v2(id TEXT PRIMARY KEY,node_id TEXT NOT NULL,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,device_id TEXT NOT NULL,connection_id TEXT NOT NULL,scope_digest TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0));
    INSERT INTO personal_recovery_source_versions VALUES(14,CAST(strftime('%s','now') AS INTEGER)*1000);`);
    }
    assertPersonalIntegrationA2A(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-owner-control-schema.js
import { HostError as HostError2 } from "@anyvia/contracts/host";
function assertPersonalIntegrationOwnerControls(db) {
  const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
  if (![13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
    throw new HostError2("RESTORE_QUARANTINED");
  const rows = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-owner-control:*' ORDER BY id").all();
  const events = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' GROUP BY object_id ORDER BY object_id").all();
  if (rows.length !== events.length || rows.some((r, i) => r.kind !== "integration" || r.state !== "active" || r.id !== events[i].object_id || r.revision !== events[i].revision))
    throw new HostError2("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationOwnerControls(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![12, 13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError2("RESTORE_QUARANTINED");
    if (versions.length === 12) {
      if (db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-owner-control:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-control:*' LIMIT 1").get())
        throw new HostError2("RESTORE_QUARANTINED");
      db.exec("INSERT INTO personal_recovery_source_versions VALUES(13,CAST(strftime('%s','now') AS INTEGER)*1000)");
    }
    assertPersonalIntegrationOwnerControls(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-connection-schema.js
import { HostError as HostError6 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-pairing-schema.js
import { HostError as HostError5 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-auth-schema.js
import { HostError as HostError4 } from "@anyvia/contracts/host";

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-use-schema.js
import { HostError as HostError3 } from "@anyvia/contracts/host";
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
    throw new HostError3("RESTORE_QUARANTINED");
  for (const [type, name, sql] of [...definitions, ["table", "personal_integration_memory_use_version", `CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=${version}))`]]) {
    const actual = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!actual || normalize(actual.sql) !== normalize(sql))
      throw new HostError3("RESTORE_QUARANTINED");
  }
}
function migratePersonalIntegrationMemoryUses(db) {
  db.transaction(() => {
    const exists = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_integration_memory_use_version'").get();
    if (exists) {
      const rows = db.prepare("SELECT version FROM personal_integration_memory_use_version").all();
      if (rows.length !== 1 || ![1, 2].includes(rows[0].version))
        throw new HostError3("RESTORE_QUARANTINED");
      assertPersonalIntegrationMemoryUseSchema(db, rows[0].version);
      if (rows[0].version === 2)
        return;
      db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)");
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN('personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts')").get())
      throw new HostError3("RESTORE_QUARANTINED");
    db.exec("CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=2));INSERT INTO personal_integration_memory_use_version VALUES(2)");
    for (const [, , sql] of definitions)
      db.exec(sql);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-auth-schema.js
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
    throw new HostError4("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions2) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize2(row.sql) !== normalize2(sql))
      throw new HostError4("RESTORE_QUARANTINED");
  }
}
function assertPersonalIntegrationAuthIndex(db) {
  assertPersonalIntegrationAuthSchema(db);
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_auth_challenges ORDER BY object_id").all();
  const objects = db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-operation-auth:*' ORDER BY id").all();
  if (rows.length !== objects.length || rows.some((row, i) => row.object_id !== objects[i].id || row.revision !== objects[i].revision || objects[i].state !== "active"))
    throw new HostError4("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationAuth(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![8, 9, 10, 11, 12, 13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError4("RESTORE_QUARANTINED");
    assertPersonalIntegrationMemoryUseSchema(db, 5);
    if (versions.length >= 9) {
      assertPersonalIntegrationAuthIndex(db);
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_auth_version','personal_integration_auth_challenges','personal_integration_auth_identity','personal_integration_auth_retain')").get() || db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*') LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-operation-auth:*' OR object_id GLOB 'integration-auth-credential:*' LIMIT 1").get())
      throw new HostError4("RESTORE_QUARANTINED");
    for (const [, , sql] of definitions2)
      db.exec(sql);
    db.exec("INSERT INTO personal_integration_auth_version VALUES(1)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(9,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalIntegrationAuthIndex(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-pairing-schema.js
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
    throw new HostError5("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions3) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize3(row.sql) !== normalize3(sql))
      throw new HostError5("RESTORE_QUARANTINED");
  }
  const rows = db.prepare("SELECT object_id,revision FROM personal_integration_pairing_setups ORDER BY object_id").all(), objects = db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' ORDER BY id").all();
  if (rows.length !== objects.length || rows.some((row, index) => row.object_id !== objects[index].id || row.revision !== objects[index].revision || objects[index].state !== "active"))
    throw new HostError5("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationPairing(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![9, 10, 11, 12, 13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError5("RESTORE_QUARANTINED");
    assertPersonalIntegrationAuthIndex(db);
    if (versions.length >= 10) {
      assertPersonalIntegrationPairingIndex(db);
      return;
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name IN('personal_integration_pairing_version','personal_integration_pairing_setups','personal_integration_pairing_identity','personal_integration_pairing_retain')").get() || db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-pairing-setup:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-pairing-setup:*' LIMIT 1").get())
      throw new HostError5("RESTORE_QUARANTINED");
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
    throw new HostError6("RESTORE_QUARANTINED");
}
function migratePersonalIntegrationConnections(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![10, 11, 12, 13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError6("RESTORE_QUARANTINED");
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
import { HostError as HostError7 } from "@anyvia/contracts/host";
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
    throw new HostError7("RESTORE_QUARANTINED");
  for (const [type, name, sql] of definitions4) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row || normalize4(row.sql) !== normalize4(sql))
      throw new HostError7("RESTORE_QUARANTINED");
  }
  const rows = db.prepare("SELECT object_id,revision FROM personal_memory_owner_intents ORDER BY object_id").all(), objects = db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' ORDER BY id").all();
  const anchors = db.prepare("SELECT object_id,MAX(object_revision) revision FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' GROUP BY object_id ORDER BY object_id").all();
  if (rows.length !== anchors.length || rows.some((r, i) => r.object_id !== anchors[i].object_id || r.revision !== anchors[i].revision))
    throw new HostError7("RESTORE_QUARANTINED");
  if (rows.length !== objects.length || rows.some((r, i) => r.object_id !== objects[i].id || r.revision !== objects[i].revision || objects[i].kind !== "integration" || objects[i].state !== "active"))
    throw new HostError7("RESTORE_QUARANTINED");
}
function migratePersonalMemoryOwnerIntents(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![11, 12, 13, 14].includes(versions.length) || versions.some((v, i) => v.version !== i + 1))
      throw new HostError7("RESTORE_QUARANTINED");
    assertPersonalIntegrationPairingIndex(db);
    migratePersonalIntegrationConnections(db);
    if (versions.length >= 12) {
      assertPersonalMemoryOwnerIntentIndex(db);
      return;
    }
    if (definitions4.some(([, name]) => db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(name)) || db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-owner-intent:*' LIMIT 1").get())
      throw new HostError7("RESTORE_QUARANTINED");
    for (const [, , sql] of definitions4)
      db.exec(sql);
    db.exec("INSERT INTO personal_memory_owner_intent_version VALUES(1)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(12,CAST(strftime('%s','now') AS INTEGER)*1000)");
    assertPersonalMemoryOwnerIntentIndex(db);
  }).immediate();
}

// apps/gateway/dist/adapters/sqlite/personal-integration-memory-private-schema.js
import { HostError as HostError8 } from "@anyvia/contracts/host";
function migratePersonalPrivateMemoryUses(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![4, 5].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError8("RESTORE_QUARANTINED");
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
import { HostError as HostError9 } from "@anyvia/contracts/host";
function migratePersonalMemoryExchangeJournal(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![5, 6, 7, 8, 9, 10, 11, 12, 13, 14].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError9("RESTORE_QUARANTINED");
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
import { HostError as HostError10 } from "@anyvia/contracts/host";
function migratePersonalMemoryStatusJournal(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![6, 7, 8, 9, 10, 11, 12, 13, 14].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError10("RESTORE_QUARANTINED");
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
import { HostError as HostError11 } from "@anyvia/contracts/host";
function migratePersonalIntegrationIdentityFences(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![7, 8, 9, 10, 11, 12, 13, 14].includes(versions.length) || versions.some((row, index) => row.version !== index + 1))
      throw new HostError11("RESTORE_QUARANTINED");
    assertPersonalIntegrationMemoryUseSchema(db, 5);
    if (versions.length >= 8)
      return;
    if (db.prepare("SELECT 1 FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-identity:*' LIMIT 1").get() || db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-memory-identity:*' LIMIT 1").get())
      throw new HostError11("RESTORE_QUARANTINED");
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
    if (versions.some((row, index) => row.version !== index + 1 || row.version > 14))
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
}
export {
  migratePersonalRecoverySource,
  personalRecoverySourceObjects
};
