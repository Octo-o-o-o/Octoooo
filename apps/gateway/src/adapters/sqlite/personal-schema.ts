import {personalMemoryOwnerIntentObjects} from './personal-memory-owner-intent-schema.js';
import {personalSaydoBusinessDDL} from './personal-saydo-business-schema.js';
import {migratePersonalFollowups} from './personal-followup-schema.js';
import {migratePersonalMaintenance} from './personal-maintenance-schema.js';
import {migratePersonalDeviceArtifacts} from "./personal-device-artifacts-schema.js";
import {migratePersonalArtifacts,personalArtifactObjects} from "./personal-artifacts-schema.js";
import {migrateOpenClawInvocations} from "./personal-openclaw-invocations-schema.js";
import {migrateSaydoEvents} from './personal-saydo-event-schema.js';
import {migratePersonalDeviceMedia} from "./personal-device-media-schema.js";
import {migratePersonalAttention,personalAttentionObjects} from "./personal-attention-schema.js";
import {migratePersonalDevices} from "./personal-device-schema.js";
import {migrateOpenCodeInvocations} from "./personal-opencode-invocations-schema.js";
import {migrateClaudeInvocations} from "./personal-claude-invocations-schema.js";
import {migratePersonalWorkspace,personalWorkspaceObjects} from "./personal-workspace-schema.js";
import {migrateProductConnections} from "./personal-product-connections-schema.js";
import {migrateAcpInvocations} from "./personal-acp-invocations-schema.js";
import {migratePersonalConnections} from "./personal-connections-schema.js";
import {personalKeyRotationObjects} from "./personal-key-rotation-schema.js";
import {migratePersonalToolSchema} from "./personal-tool-schema.js";
import {migratePersonalMcpIdentity} from "./personal-mcp-identity-schema.js";
import {migrateNativeStatus} from "./personal-native-status-schema.js";
import {migratePersonalDataOwner} from "./personal-data-owner-schema.js";
import {migratePersonalAuthMaintenance} from "./personal-auth-maintenance-schema.js";
import {migratePersonalRecoverySource,personalRecoverySourceObjects} from './personal-recovery-source-schema.js';
import {migratePersonalIntegrationIndex,personalIntegrationObjects} from './personal-integration-schema.js';
import {personalIntegrationMemoryUseObjects} from './personal-integration-memory-use-schema.js';
import {personalIntegrationAuthObjects} from './personal-integration-auth-schema.js';
import {personalIntegrationPairingObjects} from './personal-integration-pairing-schema.js';
import { migrateMandateReviewSchema } from "./mandate-review-schema.js";
import type Database from "better-sqlite3";
import {detachRestoredUpgradeWatermark} from "../../upgrade-write-watermark.js";

/** Registry is also the restore policy. Payloads and user labels live only in AEAD objects. */
export const personalObjects = [
 ...personalRecoverySourceObjects,
 ...personalIntegrationObjects,
 ...personalIntegrationMemoryUseObjects,
 ...personalIntegrationAuthObjects,
 ...personalIntegrationPairingObjects,
 ...personalMemoryOwnerIntentObjects,
 {table:"personal_followup_compilers",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_maintenance_jobs",content:"encrypted_reference",restore:"quarantine"},
 ...personalArtifactObjects,
 {table:"personal_device_artifact_grants",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_mandate_responses",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_device_media_policies",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_device_media_policy_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_device_media_sessions",content:"encrypted_reference",restore:"quarantine"},
 ...personalAttentionObjects,
 {table:"personal_device_input_permissions",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_device_input_permission_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_device_input_submissions",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_device_grants",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_device_grant_versions",content:"encrypted_reference",restore:"retain"},
  {table:"personal_backup_witness_stamp",content:"metadata_only",restore:"retain"},
  {table:"anyvia_upgrade_write_watermark",content:"metadata_only",restore:"quarantine"},
 ...personalWorkspaceObjects,
 {table:"personal_openclaw_history",content:"encrypted_reference",restore:"retain"},
 {table:"personal_openclaw_invocations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_opencode_history",content:"encrypted_reference",restore:"retain"},
 {table:"personal_opencode_history_cursors",content:"metadata",restore:"retain"},
 {table:"personal_opencode_invocations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_claude_invocations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_acp_invocations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_connection_trials",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_product_connections",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_product_connection_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_product_connection_state",content:"metadata",restore:"retain"},
 // Bridge indexes retain history; authority always comes from the quarantined parent connection and original boundary.
 {table:"personal_product_bridge_objects",content:"encrypted_reference",restore:"retain"},
 {table:"personal_connections",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_connection_attempts",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_connection_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_connection_state",content:"metadata_only",restore:"retain"},
 ...personalKeyRotationObjects,
 {table:"personal_candidate_permissions",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_candidate_events",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_data_recipient_reports",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_mcp_gc_state",content:"metadata_only",restore:"retain"},
 {table:"personal_mcp_installations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_mcp_authorizations",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_mcp_families",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_mcp_tokens",content:"encrypted_reference",restore:"quarantine"},

 {table:"personal_saydo_business_jobs",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_saydo_event_mappings",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_saydo_event_receipts",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_saydo_event_state",content:"metadata_only",restore:"retain"},
 {table:"personal_native_status_compilers",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_native_status_attempts",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_data_owner_migrations",content:"metadata_only",restore:"retain"},
 {table:"personal_data_history_heads",content:"encrypted_reference",restore:"retain"},
 {table:"personal_data_grant_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_mandate_challenges",content:"encrypted_reference",restore:"quarantine"},
{table:"personal_auth_gc_sequence",content:"metadata_only",restore:"retain"},
{table:"personal_auth_gc_state",content:"metadata_only",restore:"retain"},
{table:"personal_auth_gc_nodes",content:"metadata_only",restore:"retain"},
{table:"personal_auth_gc_edges",content:"metadata_only",restore:"retain"},

 {table:"personal_human_drafts",content:"encrypted_reference",restore:"retain"},
 {table:"personal_recovery_confirmation",content:"metadata_only",restore:"retain"},
 {table:"personal_auth_credentials",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_auth_ceremonies",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_human_requests",content:"encrypted_reference",restore:"retain"},
 {table:"personal_human_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_human_presentations",content:"encrypted_reference",restore:"retain"},
 {table:"personal_human_challenges",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_human_attempts",content:"encrypted_reference",restore:"retain"},
 {table:"personal_human_state",content:"metadata_only",restore:"retain"},
 {table:"personal_human_sources",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_decision_sessions",content:"encrypted_reference",restore:"quarantine"},
{table:"personal_data_grants",content:"encrypted_reference",restore:"quarantine"},
{table:"personal_data_grant_records",content:"encrypted_reference",restore:"retain"},
{table:"personal_data_contexts",content:"encrypted_reference",restore:"quarantine"},
{table:"personal_data_context_records",content:"encrypted_reference",restore:"retain"},
{table:"personal_data_context_dispatches",content:"encrypted_reference",restore:"retain"},
{table:"personal_data_budget",content:"encrypted_reference",restore:"retain"},
{table:"personal_data_reservations",content:"encrypted_reference",restore:"retain"},
{table:"personal_data_state",content:"metadata_only",restore:"retain"},

 {table:"personal_mandate_activations",content:"encrypted_reference",restore:"retain"},
 {table:"personal_mandate_state",content:"metadata_only",restore:"retain"},
 {table:"personal_mandates",content:"encrypted_reference",restore:"retain"},
 {table:"personal_mandate_versions",content:"encrypted_reference",restore:"retain"},
 {table:"personal_mandate_dispatches",content:"encrypted_reference",restore:"retain"},
 {table:"personal_mandate_triggers",content:"metadata_only",restore:"retain"},
  { table: "personal_local_os_registration", content: "wrapped_key", restore: "quarantine" },
  { table: "personal_local_os_materials", content: "metadata_only", restore: "quarantine" },
 {table:"personal_closure_witnesses",content:"encrypted_reference",restore:"quarantine"},
  {table:"personal_obligations",content:"encrypted_reference",restore:"retain"},
  {table:"personal_obligation_versions",content:"encrypted_reference",restore:"retain"},
  {table:"personal_case_decisions",content:"encrypted_reference",restore:"retain"},
  {table:"personal_obligation_state",content:"metadata_only",restore:"retain"},
  { table: "personal_cases", content: "metadata_only", restore: "retain" },
  { table: "personal_case_revisions", content: "metadata_only", restore: "retain" },
  { table: "personal_case_grants", content: "metadata_only", restore: "retain" },
  { table: "personal_case_dispatches", content: "metadata_only", restore: "retain" },
  { table: "personal_case_state", content: "metadata_only", restore: "retain" },

  { table: "personal_local_unlock", content: "metadata_only", restore: "quarantine" },
  { table: "personal_vault", content: "wrapped_key", restore: "quarantine" },
  { table: "personal_objects", content: "encrypted", restore: "retain" },
  { table: "personal_restored_grants", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_runtimes", content: "metadata_only", restore: "retain" },
  { table: "personal_recovery_attention", content: "encrypted_reference", restore: "retain" },
  { table: "personal_sources", content: "keyed_digest", restore: "retain" },
  { table: "personal_restrictions", content: "metadata_only", restore: "retain" },
  { table: "personal_audit", content: "metadata_only", restore: "retain" },
  { table: "personal_dispatches", content: "encrypted_reference", restore: "unknown" },
  { table: "personal_dispatch_clock", content: "metadata_only", restore: "retain" },
  { table: "personal_vault_clock", content: "metadata_only", restore: "retain" },
  { table: "personal_record_versions", content: "encrypted", restore: "retain" },
  { table: "personal_history_migrations", content: "metadata_only", restore: "retain" },
  { table: "personal_search_state", content: "metadata_only", restore: "retain" },
  { table: "personal_attachments", content: "encrypted_reference", restore: "retain" },
  { table: "personal_attachment_pins", content: "metadata_only", restore: "retain" },
  { table: "personal_attachment_refs", content: "metadata_only", restore: "retain" },
  { table: "personal_attachment_files", content: "metadata_only", restore: "retain" },
  { table: "personal_attachment_state", content: "metadata_only", restore: "retain" },
] as const;

function migrateRecoveryMetadata(db:Database.Database):void {
  db.exec("CREATE TABLE IF NOT EXISTS personal_restored_grants(grant_id TEXT PRIMARY KEY)");
  db.exec(`CREATE TABLE IF NOT EXISTS personal_recovery_runtimes(id TEXT PRIMARY KEY,current INTEGER NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL,activated_at INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS personal_recovery_current ON personal_recovery_runtimes(current) WHERE current=1;
    CREATE TABLE IF NOT EXISTS personal_recovery_attention(runtime_id TEXT NOT NULL,space_id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL,PRIMARY KEY(runtime_id,space_id));`);
}
export function migratePersonalSchema(db: Database.Database): void {
  migrateRecoveryMetadata(db);
  db.exec(`CREATE TABLE IF NOT EXISTS personal_local_os_registration(singleton INTEGER PRIMARY KEY CHECK(singleton=1),registration_id TEXT,revision INTEGER NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),envelope TEXT,node_id TEXT);
      INSERT INTO personal_local_os_registration VALUES(1,NULL,0,0,NULL,NULL) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS personal_local_os_materials(registration_id TEXT PRIMARY KEY,node_id TEXT NOT NULL,owner_id TEXT NOT NULL,provider TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN('prepared','active','revoked','cleanup_unknown','removed')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_cases (
      id TEXT PRIMARY KEY, space_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=1),
      state TEXT NOT NULL CHECK(state IN ('open','active','waiting','paused','closed','abandoned','deleted')),
      control_generation INTEGER NOT NULL CHECK(control_generation>=1), hard_constraints_revision INTEGER NOT NULL CHECK(hard_constraints_revision>=1),
      hard_constraints_count INTEGER NOT NULL CHECK(hard_constraints_count BETWEEN 0 AND 64), created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,input_digest TEXT NOT NULL CHECK(length(input_digest)=64)
    );
    CREATE INDEX IF NOT EXISTS personal_cases_scope ON personal_cases(space_id,id);
    CREATE TABLE IF NOT EXISTS personal_case_revisions(case_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),object_id TEXT NOT NULL UNIQUE,recorded_at INTEGER NOT NULL,PRIMARY KEY(case_id,revision));
    CREATE TABLE IF NOT EXISTS personal_case_grants(grant_id TEXT PRIMARY KEY,case_id TEXT NOT NULL,space_id TEXT NOT NULL,control_generation INTEGER NOT NULL,hard_constraints_revision INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS personal_case_grants_case ON personal_case_grants(case_id,grant_id);
    CREATE TABLE IF NOT EXISTS personal_case_dispatches(dispatch_id TEXT PRIMARY KEY,case_id TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS personal_case_dispatches_case ON personal_case_dispatches(case_id,dispatch_id);
    CREATE TABLE IF NOT EXISTS personal_case_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL CHECK(sequence>=0 AND sequence<=9007199254740991));
    INSERT INTO personal_case_state VALUES(1,0) ON CONFLICT(singleton) DO NOTHING;
    CREATE TRIGGER IF NOT EXISTS personal_cases_insert AFTER INSERT ON personal_cases BEGIN UPDATE personal_case_state SET sequence=sequence+1 WHERE singleton=1; END;
    CREATE TRIGGER IF NOT EXISTS personal_cases_update AFTER UPDATE ON personal_cases BEGIN UPDATE personal_case_state SET sequence=sequence+1 WHERE singleton=1; END;
    CREATE TRIGGER IF NOT EXISTS personal_cases_no_resurrection BEFORE UPDATE ON personal_cases WHEN OLD.state='deleted' OR NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.input_digest!=OLD.input_digest OR NEW.created_at!=OLD.created_at BEGIN SELECT RAISE(ABORT,'immutable case identity/tombstone'); END;
    CREATE TRIGGER IF NOT EXISTS personal_cases_no_delete BEFORE DELETE ON personal_cases BEGIN SELECT RAISE(ABORT,'case submission tombstone required'); END;
    CREATE TABLE IF NOT EXISTS personal_local_unlock (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), registration_id TEXT NOT NULL,
      node_id TEXT NOT NULL, owner_id TEXT NOT NULL, revision INTEGER NOT NULL,
      enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS personal_vault_clock (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), high_water INTEGER NOT NULL CHECK(high_water>=0)
    );
    INSERT INTO personal_vault_clock(singleton,high_water) VALUES(1,0) ON CONFLICT(singleton) DO NOTHING;
    CREATE TABLE IF NOT EXISTS personal_dispatch_clock (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), high_water INTEGER NOT NULL CHECK(high_water>=0)
    );
    INSERT INTO personal_dispatch_clock(singleton,high_water) VALUES(1,0) ON CONFLICT(singleton) DO NOTHING;
    CREATE TABLE IF NOT EXISTS personal_vault (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), schema_version INTEGER NOT NULL CHECK(schema_version=1),
      node_id TEXT NOT NULL, owner_id TEXT NOT NULL, salt TEXT NOT NULL, wrapped_key TEXT NOT NULL,
      authority_epoch INTEGER NOT NULL, vault_generation INTEGER NOT NULL,
      restriction_sequence INTEGER NOT NULL DEFAULT 0, restore_quarantined INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS personal_mandate_challenges(id TEXT PRIMARY KEY,mandate_id TEXT NOT NULL,space_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,consumed INTEGER NOT NULL CHECK(consumed IN(0,1)),quarantined INTEGER NOT NULL CHECK(quarantined IN(0,1)),expires_at INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS mandate_challenge_immutable BEFORE UPDATE ON personal_mandate_challenges WHEN NEW.id!=OLD.id OR NEW.mandate_id!=OLD.mandate_id OR NEW.space_id!=OLD.space_id OR NEW.object_id!=OLD.object_id OR NEW.expires_at!=OLD.expires_at OR NEW.consumed<OLD.consumed OR NEW.quarantined<OLD.quarantined OR NEW.revision<OLD.revision BEGIN SELECT RAISE(ABORT,'mandate activation identity cannot revive'); END;
    CREATE TABLE IF NOT EXISTS personal_objects (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, space_id TEXT NOT NULL, revision INTEGER NOT NULL,
      state TEXT NOT NULL, envelope TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS personal_objects_scope ON personal_objects(space_id,kind,state,id);
    CREATE INDEX IF NOT EXISTS personal_objects_record_scan ON personal_objects(space_id,id) WHERE kind='record' AND state!='deleted';
    CREATE TABLE IF NOT EXISTS personal_search_state (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), change_sequence INTEGER NOT NULL CHECK(change_sequence>=0 AND change_sequence<=9007199254740991)
    );
    INSERT INTO personal_search_state(singleton,change_sequence) VALUES(1,0) ON CONFLICT(singleton) DO NOTHING;
    CREATE TRIGGER IF NOT EXISTS personal_search_insert AFTER INSERT ON personal_objects WHEN NEW.kind='record'
      BEGIN UPDATE personal_search_state SET change_sequence=change_sequence+1 WHERE singleton=1; END;
    CREATE TRIGGER IF NOT EXISTS personal_search_update AFTER UPDATE ON personal_objects WHEN NEW.kind='record' OR OLD.kind='record'
      BEGIN UPDATE personal_search_state SET change_sequence=change_sequence+1 WHERE singleton=1; END;
    CREATE TRIGGER IF NOT EXISTS personal_search_delete AFTER DELETE ON personal_objects WHEN OLD.kind='record'
      BEGIN UPDATE personal_search_state SET change_sequence=change_sequence+1 WHERE singleton=1; END;
    CREATE TABLE IF NOT EXISTS personal_sources (
      digest TEXT PRIMARY KEY, record_id TEXT, suppressed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS personal_attachments (
      id TEXT PRIMARY KEY, space_id TEXT NOT NULL, revision INTEGER NOT NULL, upload_id TEXT NOT NULL UNIQUE,
      state TEXT NOT NULL CHECK(state IN ('pending','ready','deleted')), blob_id TEXT, created_at INTEGER NOT NULL,
      chunk_count INTEGER
    );
    CREATE TABLE IF NOT EXISTS personal_attachment_pins (
      pin_id TEXT NOT NULL, blob_id TEXT NOT NULL, PRIMARY KEY(pin_id,blob_id)
    );
    CREATE TABLE IF NOT EXISTS personal_attachment_refs (
      record_id TEXT NOT NULL, attachment_id TEXT NOT NULL, PRIMARY KEY(record_id,attachment_id)
    );
    CREATE INDEX IF NOT EXISTS personal_attachment_refs_by_attachment ON personal_attachment_refs(attachment_id,record_id);
    CREATE TABLE IF NOT EXISTS personal_attachment_files (
      blob_id TEXT NOT NULL, chunk_index INTEGER NOT NULL, byte_length INTEGER NOT NULL, sha256 TEXT NOT NULL,
      PRIMARY KEY(blob_id,chunk_index)
    );
    CREATE TABLE IF NOT EXISTS personal_attachment_state (singleton INTEGER PRIMARY KEY CHECK(singleton=1), sequence INTEGER NOT NULL);
    INSERT INTO personal_attachment_state VALUES(1,0) ON CONFLICT DO NOTHING;
    CREATE TRIGGER IF NOT EXISTS attachment_sequence_insert AFTER INSERT ON personal_attachments BEGIN UPDATE personal_attachment_state SET sequence=sequence+1; END;
    CREATE TRIGGER IF NOT EXISTS attachment_sequence_update AFTER UPDATE ON personal_attachments BEGIN UPDATE personal_attachment_state SET sequence=sequence+1; END;
    CREATE TRIGGER IF NOT EXISTS attachment_refs_sequence_insert AFTER INSERT ON personal_attachment_refs BEGIN UPDATE personal_attachment_state SET sequence=sequence+1; END;
    CREATE TRIGGER IF NOT EXISTS attachment_refs_sequence_delete AFTER DELETE ON personal_attachment_refs BEGIN UPDATE personal_attachment_state SET sequence=sequence+1; END;
    CREATE TRIGGER IF NOT EXISTS attachment_refs_sequence_update AFTER UPDATE ON personal_attachment_refs BEGIN UPDATE personal_attachment_state SET sequence=sequence+1; END;
    CREATE TABLE IF NOT EXISTS personal_restrictions (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, object_id TEXT NOT NULL,
      authority_epoch INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS personal_audit (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, operation TEXT NOT NULL, object_id TEXT NOT NULL,
      revision INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS personal_dispatches (
      id TEXT PRIMARY KEY, object_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN
      ('pending','admitted','acknowledged','unknown','cancelled','failed')),
      revision INTEGER NOT NULL, admitted_at INTEGER, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS personal_dispatches_pending ON personal_dispatches(id) WHERE state='pending';
  CREATE TABLE IF NOT EXISTS personal_data_grants(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('processor_read','recipient_disclosure')),space_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('active','revoked')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
CREATE TABLE IF NOT EXISTS personal_data_grant_records(grant_id TEXT NOT NULL,record_id TEXT NOT NULL,record_revision INTEGER NOT NULL,PRIMARY KEY(grant_id,record_id));
CREATE INDEX IF NOT EXISTS personal_data_grant_record_lookup ON personal_data_grant_records(record_id,grant_id);
CREATE TABLE IF NOT EXISTS personal_data_contexts(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,processor_grant_id TEXT NOT NULL,disclosure_grant_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN('ready','erased')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
CREATE TABLE IF NOT EXISTS personal_data_context_records(context_id TEXT NOT NULL,record_id TEXT NOT NULL,record_revision INTEGER NOT NULL,PRIMARY KEY(context_id,record_id));
CREATE INDEX IF NOT EXISTS personal_data_context_record_lookup ON personal_data_context_records(record_id,context_id);
CREATE TABLE IF NOT EXISTS personal_data_context_dispatches(dispatch_id TEXT PRIMARY KEY,context_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS personal_data_context_dispatch_lookup ON personal_data_context_dispatches(context_id,dispatch_id);
CREATE TRIGGER IF NOT EXISTS personal_data_context_dispatch_no_update BEFORE UPDATE ON personal_data_context_dispatches BEGIN SELECT RAISE(ABORT,'data disclosure history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_data_context_dispatch_no_delete BEFORE DELETE ON personal_data_context_dispatches BEGIN SELECT RAISE(ABORT,'data disclosure history must remain'); END;
CREATE TABLE IF NOT EXISTS personal_data_budget(grant_id TEXT PRIMARY KEY,uses_reserved INTEGER NOT NULL DEFAULT 0,bytes_reserved INTEGER NOT NULL DEFAULT 0,uses_consumed INTEGER NOT NULL DEFAULT 0,bytes_consumed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personal_data_reservations(dispatch_id TEXT PRIMARY KEY,context_id TEXT NOT NULL,grant_id TEXT NOT NULL,byte_length INTEGER NOT NULL,consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN(0,1)));
CREATE TABLE IF NOT EXISTS personal_data_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL);
INSERT OR IGNORE INTO personal_data_state VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS personal_data_grant_identity BEFORE UPDATE ON personal_data_grants WHEN NEW.id!=OLD.id OR NEW.kind!=OLD.kind OR NEW.space_id!=OLD.space_id OR NEW.object_id!=OLD.object_id OR OLD.state='revoked' AND NEW.state!='revoked' OR NEW.quarantined<OLD.quarantined BEGIN SELECT RAISE(ABORT,'data grant identity cannot change or revive'); END;
CREATE TRIGGER IF NOT EXISTS personal_data_grant_no_delete BEFORE DELETE ON personal_data_grants BEGIN SELECT RAISE(ABORT,'data grant revocation ledger must remain'); END;
CREATE TRIGGER IF NOT EXISTS personal_data_context_identity BEFORE UPDATE ON personal_data_contexts WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.case_id!=OLD.case_id OR NEW.object_id!=OLD.object_id OR NEW.processor_grant_id!=OLD.processor_grant_id OR NEW.disclosure_grant_id!=OLD.disclosure_grant_id OR OLD.state='erased' AND NEW.state!='erased' OR NEW.quarantined<OLD.quarantined BEGIN SELECT RAISE(ABORT,'data context identity cannot change or revive'); END;

`);
  if (!(db.pragma("table_info(personal_attachments)") as Array<{ name: string }>).some(column => column.name === "chunk_count")) db.exec("ALTER TABLE personal_attachments ADD COLUMN chunk_count INTEGER");
  // Existing durable observations are evidence, even when the predecessor had no vault clock.
  let floor = personalClockFloor(db);
  for (const [table, columns] of [
    ["personal_objects", ["created_at", "updated_at"]], ["personal_audit", ["created_at"]],
    ["personal_restrictions", ["created_at"]], ["personal_dispatches", ["admitted_at", "updated_at"]],
  ] as const) {
    for (const column of columns) {
      const invalid = db.prepare(`SELECT 1 FROM ${table} WHERE ${column} IS NOT NULL AND (typeof(${column})!='integer' OR ${column}<0 OR ${column}>9007199254740991) LIMIT 1`).get();
      if (invalid) throw new Error("资料时钟损坏：持久时间无效");
      const row = db.prepare(`SELECT MAX(${column}) AS value FROM ${table}`).get() as { value: number | null };
      floor = Math.max(floor, row.value ?? 0);
    }
  }
  db.prepare("UPDATE personal_vault_clock SET high_water=? WHERE singleton=1 AND high_water<?").run(floor, floor);
  migratePersonalHistory(db);
  migratePersonalDataOwner(db);
  migratePersonalMcpIdentity(db);
  migratePersonalToolSchema(db);
  migrateSaydoEvents(db);
  db.exec(personalSaydoBusinessDDL);
  migratePersonalArtifacts(db);
  migratePersonalWorkspace(db);
  migratePersonalAttention(db);
  db.transaction(()=>{migratePersonalConnections(db);migrateProductConnections(db);migratePersonalDevices(db);migratePersonalDeviceMedia(db);migratePersonalDeviceArtifacts(db);}).immediate();
  db.transaction(()=>migrateAcpInvocations(db)).immediate();
  db.transaction(()=>migrateClaudeInvocations(db)).immediate();
  db.transaction(()=>migrateOpenCodeInvocations(db)).immediate();
  db.transaction(()=>migrateOpenClawInvocations(db)).immediate();
  migratePersonalRecoverySource(db);
  migratePersonalIntegrationIndex(db);
}

function migratePersonalHistory(db: Database.Database): void {
  const installHumanReviewWatermark = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='personal_human_object_delete_watermark'").get();
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS personal_record_versions (
        record_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=1), space_id TEXT NOT NULL,
        envelope TEXT NOT NULL, recorded_at INTEGER NOT NULL, first_revision INTEGER NOT NULL CHECK(first_revision>=1 AND first_revision<=revision),
        evidence_kind TEXT NOT NULL CHECK(evidence_kind IN ('observed_write','migrated_snapshot')),
        erased_at INTEGER, PRIMARY KEY(record_id,revision),
        CHECK((erased_at IS NULL AND envelope!='') OR (erased_at IS NOT NULL AND envelope=''))
      );
      CREATE TABLE IF NOT EXISTS personal_history_migrations (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1)
      );
    `);
    const marker = db.prepare("SELECT version FROM personal_history_migrations WHERE singleton=1").get();
    if (!marker) {
      const mismatch = db.prepare(`SELECT 1 FROM personal_record_versions h LEFT JOIN personal_objects o ON o.id=h.record_id
        WHERE o.id IS NULL OR o.kind!='record' OR o.state='deleted' OR h.revision!=o.revision OR h.space_id!=o.space_id
          OR h.envelope!=o.envelope OR h.recorded_at!=o.updated_at OR h.first_revision!=o.revision OR h.evidence_kind!='migrated_snapshot' OR h.erased_at IS NOT NULL LIMIT 1`).get();
      if (mismatch) throw new Error("资料历史迁移内容不一致");
      db.exec(`INSERT INTO personal_record_versions(record_id,revision,space_id,envelope,recorded_at,first_revision,evidence_kind)
        SELECT id,revision,space_id,envelope,updated_at,revision,'migrated_snapshot' FROM personal_objects o
        WHERE kind='record' AND state!='deleted' AND NOT EXISTS
          (SELECT 1 FROM personal_record_versions h WHERE h.record_id=o.id AND h.revision=o.revision);
        INSERT INTO personal_history_migrations(singleton,version) VALUES(1,1);`);
    }
    const broken = db.prepare(`SELECT 1 FROM personal_objects o WHERE o.kind='record' AND o.state!='deleted' AND (
      NOT EXISTS(SELECT 1 FROM personal_record_versions h WHERE h.record_id=o.id AND h.revision=o.revision
        AND h.space_id=o.space_id AND h.envelope=o.envelope AND h.recorded_at=o.updated_at AND h.erased_at IS NULL)
      OR (SELECT COUNT(*) FROM personal_record_versions h WHERE h.record_id=o.id AND h.erased_at IS NULL)
        != o.revision-(SELECT first_revision FROM personal_record_versions h WHERE h.record_id=o.id AND h.revision=o.revision)+1
      OR EXISTS(SELECT 1 FROM personal_record_versions h WHERE h.record_id=o.id AND
        (h.space_id!=o.space_id OR h.revision>o.revision OR h.erased_at IS NOT NULL OR h.first_revision!=
          (SELECT first_revision FROM personal_record_versions head WHERE head.record_id=o.id AND head.revision=o.revision)))) LIMIT 1`).get();
    if (broken) throw new Error("资料历史不完整，不能自动补造版本");
    const retained = db.prepare(`SELECT 1 FROM personal_record_versions h LEFT JOIN personal_objects o ON o.id=h.record_id
      WHERE h.erased_at IS NULL AND (o.id IS NULL OR o.kind!='record' OR o.state='deleted') LIMIT 1`).get();
    if (retained) throw new Error("已删除资料仍有历史正文，不能忽略删除限制");
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS personal_history_immutable BEFORE UPDATE ON personal_record_versions
      WHEN NOT (OLD.envelope!='' AND OLD.erased_at IS NULL AND NEW.envelope='' AND NEW.erased_at IS NOT NULL
        AND typeof(NEW.erased_at)='integer' AND NEW.erased_at>=0
        AND NEW.record_id=OLD.record_id AND NEW.revision=OLD.revision AND NEW.space_id=OLD.space_id
        AND NEW.recorded_at=OLD.recorded_at AND NEW.evidence_kind=OLD.evidence_kind AND NEW.first_revision=OLD.first_revision)
      BEGIN SELECT RAISE(ABORT,'immutable personal history'); END;
      CREATE TRIGGER IF NOT EXISTS personal_history_no_delete BEFORE DELETE ON personal_record_versions
      BEGIN SELECT RAISE(ABORT,'immutable personal history'); END;
      CREATE TRIGGER IF NOT EXISTS personal_history_project_insert BEFORE INSERT ON personal_objects
      WHEN NEW.kind='record' AND NEW.state!='deleted' AND NOT EXISTS
        (SELECT 1 FROM personal_record_versions h WHERE h.record_id=NEW.id AND h.revision=NEW.revision
          AND h.space_id=NEW.space_id AND h.envelope=NEW.envelope AND h.recorded_at=NEW.updated_at AND h.erased_at IS NULL)
      BEGIN SELECT RAISE(ABORT,'record history required'); END;
      CREATE TRIGGER IF NOT EXISTS personal_history_project_update BEFORE UPDATE ON personal_objects
      WHEN NEW.kind='record' AND NEW.state!='deleted' AND NOT EXISTS
        (SELECT 1 FROM personal_record_versions h WHERE h.record_id=NEW.id AND h.revision=NEW.revision
          AND h.space_id=NEW.space_id AND h.envelope=NEW.envelope AND h.recorded_at=NEW.updated_at AND h.erased_at IS NULL)
      BEGIN SELECT RAISE(ABORT,'record history required'); END;
      CREATE TRIGGER IF NOT EXISTS personal_history_project_erase BEFORE UPDATE ON personal_objects
      WHEN OLD.kind='record' AND (NEW.state='deleted' OR NEW.kind!='record' OR NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id)
        AND EXISTS(SELECT 1 FROM personal_record_versions h WHERE h.record_id=OLD.id AND h.erased_at IS NULL)
      BEGIN SELECT RAISE(ABORT,'record history erasure required'); END;
      CREATE TRIGGER IF NOT EXISTS personal_history_project_remove BEFORE DELETE ON personal_objects
      WHEN OLD.kind='record' AND EXISTS(SELECT 1 FROM personal_record_versions h WHERE h.record_id=OLD.id AND h.erased_at IS NULL)
      BEGIN SELECT RAISE(ABORT,'record history erasure required'); END;
    `);
  })();
  db.transaction(() => {
  const hadContentWatermark = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='personal_obligation_content_update'").get();
  db.exec(`
-- Merge into migratePersonalSchema and personalObjects registry before any production use.
-- encrypted references only; all user text and responsibility/source labels remain in personal_objects.
CREATE TABLE IF NOT EXISTS personal_obligations (
 id TEXT PRIMARY KEY,case_id TEXT NOT NULL,space_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),
 object_id TEXT NOT NULL UNIQUE,state TEXT NOT NULL CHECK(state IN ('waiting_other','waiting_acceptance','resolved','deferred','abandoned','disputed')),
 erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN (0,1)), input_digest TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS personal_obligations_case ON personal_obligations(space_id,case_id,id);
CREATE INDEX IF NOT EXISTS personal_obligations_live ON personal_obligations(space_id,case_id,erased,id);
CREATE TABLE IF NOT EXISTS personal_obligation_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,recorded_at INTEGER NOT NULL,PRIMARY KEY(id,revision));
-- Registry: obligations encrypted_reference/retain, versions encrypted_reference/retain.
-- Case deletion must wipe both current/version envelopes, keep per-id tombstones (do not allow same ID recreation).

CREATE TABLE IF NOT EXISTS personal_case_decisions(case_id TEXT NOT NULL,case_revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(case_id,case_revision));
-- Registry decisions encrypted_reference/retain; deletion erases every referenced envelope.

CREATE TABLE IF NOT EXISTS personal_obligation_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL CHECK(sequence>=0 AND sequence<=9007199254740991));
INSERT OR IGNORE INTO personal_obligation_state VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS personal_obligation_insert AFTER INSERT ON personal_obligations BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_update AFTER UPDATE ON personal_obligations BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
-- Watermark every responsibility reference and encrypted body mutation, including legacy writers.
CREATE TRIGGER IF NOT EXISTS personal_obligation_version_insert AFTER INSERT ON personal_obligation_versions BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_version_update AFTER UPDATE ON personal_obligation_versions BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_version_delete AFTER DELETE ON personal_obligation_versions BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_content_insert AFTER INSERT ON personal_objects
WHEN NEW.id GLOB 'case-obligation:*' OR NEW.id GLOB 'case-revision:obligation:*'
BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_content_update AFTER UPDATE ON personal_objects
WHEN OLD.id GLOB 'case-obligation:*' OR OLD.id GLOB 'case-revision:obligation:*' OR NEW.id GLOB 'case-obligation:*' OR NEW.id GLOB 'case-revision:obligation:*'
BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_content_delete AFTER DELETE ON personal_objects
WHEN OLD.id GLOB 'case-obligation:*' OR OLD.id GLOB 'case-revision:obligation:*'
BEGIN UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1; END;
DROP TRIGGER IF EXISTS personal_obligation_no_revival;
CREATE TRIGGER personal_obligation_no_revival BEFORE UPDATE ON personal_obligations WHEN OLD.erased=1 OR NEW.id!=OLD.id OR NEW.case_id!=OLD.case_id OR NEW.space_id!=OLD.space_id OR NEW.input_digest!=OLD.input_digest OR NEW.object_id!=OLD.object_id BEGIN SELECT RAISE(ABORT,'obligation identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_obligation_tombstone BEFORE DELETE ON personal_obligations BEGIN SELECT RAISE(ABORT,'obligation tombstone required'); END;
CREATE TABLE IF NOT EXISTS personal_closure_witnesses(id TEXT PRIMARY KEY,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL,consumed INTEGER NOT NULL CHECK(consumed IN (0,1)));
CREATE INDEX IF NOT EXISTS personal_closure_case ON personal_closure_witnesses(case_id,consumed,expires_at);
DROP TRIGGER IF EXISTS personal_case_children_erased;
CREATE TRIGGER personal_case_children_erased BEFORE UPDATE OF state ON personal_cases
WHEN NEW.state='deleted' AND (EXISTS(SELECT 1 FROM personal_obligations WHERE case_id=OLD.id AND erased=0) OR EXISTS(SELECT 1 FROM personal_obligations r JOIN personal_objects o ON o.id=r.object_id WHERE r.case_id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_obligation_versions v JOIN personal_obligations r ON r.id=v.id JOIN personal_objects o ON o.id=v.object_id WHERE r.case_id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_obligations r JOIN personal_objects o ON o.id='case-obligation:'||r.id OR (o.id>='case-revision:obligation:'||r.id||':' AND o.id<'case-revision:obligation:'||r.id||';') WHERE r.case_id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_case_decisions d JOIN personal_objects o ON o.id=d.object_id WHERE d.case_id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_closure_witnesses w JOIN personal_objects o ON o.id=w.object_id WHERE w.case_id=OLD.id AND o.envelope!=''))
BEGIN SELECT RAISE(ABORT,'case children must be erased first'); END;

  `);
  // Previously prepared proofs did not cover content/reference writes. Invalidate them once.
  if (!hadContentWatermark) db.prepare("UPDATE personal_obligation_state SET sequence=sequence+1 WHERE singleton=1").run();
 db.exec(`
CREATE TABLE IF NOT EXISTS personal_mandates(id TEXT PRIMARY KEY,case_id TEXT NOT NULL,space_id TEXT NOT NULL,revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('draft','active','suspended','revoked','expired')),object_id TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN (0,1)));
CREATE INDEX IF NOT EXISTS personal_mandates_case ON personal_mandates(case_id,id);

CREATE TABLE IF NOT EXISTS personal_mandate_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO personal_mandate_state VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS personal_mandate_sequence_insert AFTER INSERT ON personal_mandates BEGIN UPDATE personal_mandate_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_mandate_sequence_update AFTER UPDATE ON personal_mandates BEGIN UPDATE personal_mandate_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TABLE IF NOT EXISTS personal_mandate_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(id,revision));
CREATE TABLE IF NOT EXISTS personal_mandate_dispatches(dispatch_id TEXT PRIMARY KEY,mandate_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE);
CREATE INDEX IF NOT EXISTS personal_mandate_dispatch_scope ON personal_mandate_dispatches(mandate_id,dispatch_id);
-- All payloads, budgets, reservations and native refs are vault AEAD Case objects; metadata only here.
-- Registry mandates/versions/dispatches/hosts encrypted_reference; restore keeps historical objects but invalidates active Mandate through authority epoch/gen/restr binding.

CREATE TABLE IF NOT EXISTS personal_mandate_triggers(mandate_id TEXT NOT NULL,trigger_digest TEXT NOT NULL,action_id TEXT NOT NULL,dispatch_id TEXT NOT NULL UNIQUE,PRIMARY KEY(mandate_id,trigger_digest,action_id));

CREATE TRIGGER IF NOT EXISTS personal_mandate_tombstone BEFORE DELETE ON personal_mandates BEGIN SELECT RAISE(ABORT,'mandate tombstone required'); END;
CREATE TRIGGER IF NOT EXISTS personal_mandate_identity BEFORE UPDATE ON personal_mandates WHEN OLD.erased=1 OR NEW.id!=OLD.id OR NEW.case_id!=OLD.case_id OR NEW.space_id!=OLD.space_id OR NEW.input_digest!=OLD.input_digest BEGIN SELECT RAISE(ABORT,'mandate identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_case_mandates_erased BEFORE UPDATE OF state ON personal_cases WHEN NEW.state='deleted' AND EXISTS(SELECT 1 FROM personal_mandates WHERE case_id=OLD.id AND erased=0) BEGIN SELECT RAISE(ABORT,'mandate payloads must be erased first'); END;

 `);
 db.exec(`
CREATE TABLE IF NOT EXISTS personal_human_requests(id TEXT PRIMARY KEY,case_id TEXT NOT NULL,space_id TEXT NOT NULL,source_key TEXT NOT NULL UNIQUE,source_registration_id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)));
CREATE INDEX IF NOT EXISTS personal_human_case ON personal_human_requests(case_id,id);
CREATE TABLE IF NOT EXISTS personal_human_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(id,revision));
CREATE TABLE IF NOT EXISTS personal_human_presentations(id TEXT PRIMARY KEY,request_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS personal_human_challenges(id TEXT PRIMARY KEY,request_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,consumed INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personal_human_attempts(dispatch_id TEXT PRIMARY KEY,request_id TEXT NOT NULL,decision_id TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS personal_human_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL);
INSERT OR IGNORE INTO personal_human_state VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS personal_human_insert_sequence AFTER INSERT ON personal_human_requests BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_update_sequence AFTER UPDATE ON personal_human_requests BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_no_remove BEFORE DELETE ON personal_human_requests BEGIN SELECT RAISE(ABORT,'human request source suppression must remain'); END;

CREATE TABLE IF NOT EXISTS personal_human_sources(id TEXT PRIMARY KEY,case_id TEXT NOT NULL,space_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,quarantined INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personal_decision_sessions(session_id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,object_id TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS personal_human_identity BEFORE UPDATE ON personal_human_requests WHEN OLD.erased=1 OR NEW.id!=OLD.id OR NEW.case_id!=OLD.case_id OR NEW.space_id!=OLD.space_id OR NEW.source_key!=OLD.source_key OR NEW.source_registration_id!=OLD.source_registration_id OR NEW.object_id!=OLD.object_id BEGIN SELECT RAISE(ABORT,'human source identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_history_immutable BEFORE UPDATE ON personal_human_versions BEGIN SELECT RAISE(ABORT,'human history immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_case_humans_erased BEFORE UPDATE OF state ON personal_cases WHEN NEW.state='deleted' AND (EXISTS(SELECT 1 FROM personal_human_requests WHERE case_id=OLD.id AND erased=0) OR EXISTS(SELECT 1 FROM personal_human_sources s JOIN personal_objects o ON o.id=s.object_id WHERE s.case_id=OLD.id AND o.envelope!='')) BEGIN SELECT RAISE(ABORT,'human request children must be erased first'); END;

CREATE INDEX IF NOT EXISTS personal_human_source_requests ON personal_human_requests(source_registration_id,id);
CREATE TRIGGER IF NOT EXISTS personal_human_object_watermark AFTER UPDATE ON personal_objects WHEN NEW.kind='case' AND (EXISTS(SELECT 1 FROM personal_human_requests WHERE object_id=NEW.id) OR EXISTS(SELECT 1 FROM personal_human_versions WHERE object_id=NEW.id)) BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_source_watermark AFTER UPDATE ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_erasure_guard BEFORE UPDATE OF erased ON personal_human_requests WHEN NEW.erased=1 AND (EXISTS(SELECT 1 FROM personal_objects WHERE id=OLD.object_id AND envelope!='') OR EXISTS(SELECT 1 FROM personal_human_versions v JOIN personal_objects o ON o.id=v.object_id WHERE v.id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_human_presentations p JOIN personal_objects o ON o.id=p.object_id WHERE p.request_id=OLD.id AND o.envelope!='') OR EXISTS(SELECT 1 FROM personal_human_challenges c JOIN personal_objects o ON o.id=c.object_id WHERE c.request_id=OLD.id AND o.envelope!='')) BEGIN SELECT RAISE(ABORT,'human current and derived history must be erased first'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_history_no_remove BEFORE DELETE ON personal_human_versions BEGIN SELECT RAISE(ABORT,'human history identity must remain'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_presentation_immutable BEFORE UPDATE ON personal_human_presentations BEGIN SELECT RAISE(ABORT,'human presentation identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_presentation_no_remove BEFORE DELETE ON personal_human_presentations BEGIN SELECT RAISE(ABORT,'human presentation erasure reference must remain'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_challenge_identity BEFORE UPDATE ON personal_human_challenges WHEN NEW.id!=OLD.id OR NEW.request_id!=OLD.request_id OR NEW.object_id!=OLD.object_id OR NEW.consumed<OLD.consumed OR NEW.quarantined<OLD.quarantined BEGIN SELECT RAISE(ABORT,'human challenge cannot revive or change identity'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_challenge_no_remove BEFORE DELETE ON personal_human_challenges BEGIN SELECT RAISE(ABORT,'human challenge erasure reference must remain'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_dispatch_watermark AFTER UPDATE ON personal_dispatches WHEN EXISTS(SELECT 1 FROM personal_human_attempts WHERE dispatch_id=NEW.id) BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;

DROP TRIGGER IF EXISTS personal_human_object_watermark;
DROP TRIGGER IF EXISTS personal_case_humans_erased;
CREATE TRIGGER personal_case_humans_erased BEFORE UPDATE OF state ON personal_cases WHEN NEW.state='deleted' AND (
 EXISTS(SELECT 1 FROM personal_human_requests WHERE case_id=OLD.id AND erased=0) OR
 EXISTS(SELECT 1 FROM personal_human_requests r JOIN personal_objects o ON o.id='human:'||r.id OR (o.id>='case-revision:human:'||r.id||':' AND o.id<'case-revision:human:'||r.id||';') WHERE r.case_id=OLD.id AND o.envelope!='') OR
 EXISTS(SELECT 1 FROM personal_human_presentations p JOIN personal_human_requests r ON r.id=p.request_id JOIN personal_objects o ON o.id=p.object_id WHERE r.case_id=OLD.id AND o.envelope!='') OR
 EXISTS(SELECT 1 FROM personal_human_challenges c JOIN personal_human_requests r ON r.id=c.request_id JOIN personal_objects o ON o.id=c.object_id WHERE r.case_id=OLD.id AND o.envelope!='') OR
 EXISTS(SELECT 1 FROM personal_human_sources s JOIN personal_objects o ON o.id=s.object_id WHERE s.case_id=OLD.id AND o.envelope!=''))
 BEGIN SELECT RAISE(ABORT,'human bodies must be erased before case deletion'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_object_insert_watermark AFTER INSERT ON personal_objects
WHEN NEW.id GLOB 'human:*' OR NEW.id GLOB 'human-challenge:*' OR NEW.id GLOB 'human-source:*' OR NEW.id GLOB 'case-revision:human:*' OR NEW.id GLOB 'case-revision:human-presentation:*'
BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_object_all_update_watermark AFTER UPDATE ON personal_objects
WHEN OLD.id GLOB 'human:*' OR OLD.id GLOB 'human-challenge:*' OR OLD.id GLOB 'human-source:*' OR OLD.id GLOB 'case-revision:human:*' OR OLD.id GLOB 'case-revision:human-presentation:*' OR NEW.id GLOB 'human:*' OR NEW.id GLOB 'human-challenge:*' OR NEW.id GLOB 'human-source:*' OR NEW.id GLOB 'case-revision:human:*' OR NEW.id GLOB 'case-revision:human-presentation:*'
BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_object_delete_watermark AFTER DELETE ON personal_objects
WHEN OLD.id GLOB 'human:*' OR OLD.id GLOB 'human-challenge:*' OR OLD.id GLOB 'human-source:*' OR OLD.id GLOB 'case-revision:human:*' OR OLD.id GLOB 'case-revision:human-presentation:*'
BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_versions_insert_watermark AFTER INSERT ON personal_human_versions BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_versions_update_watermark AFTER UPDATE ON personal_human_versions BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_versions_delete_watermark AFTER DELETE ON personal_human_versions BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_presentations_insert_watermark AFTER INSERT ON personal_human_presentations BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_presentations_update_watermark AFTER UPDATE ON personal_human_presentations BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_presentations_delete_watermark AFTER DELETE ON personal_human_presentations BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_challenges_insert_watermark AFTER INSERT ON personal_human_challenges BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_challenges_update_watermark AFTER UPDATE ON personal_human_challenges BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_challenges_delete_watermark AFTER DELETE ON personal_human_challenges BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_sources_insert_watermark AFTER INSERT ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_sources_update_watermark AFTER UPDATE ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_sources_delete_watermark AFTER DELETE ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_attempts_insert_watermark AFTER INSERT ON personal_human_attempts BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_attempts_update_watermark AFTER UPDATE ON personal_human_attempts BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_attempts_delete_watermark AFTER DELETE ON personal_human_attempts BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
${installHumanReviewWatermark ? "UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1;" : ""}

`);
  db.exec(`CREATE TABLE IF NOT EXISTS personal_recovery_confirmation(singleton INTEGER PRIMARY KEY CHECK(singleton=1),attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO personal_recovery_confirmation VALUES(1,0,0);
CREATE TABLE IF NOT EXISTS personal_auth_credentials(id TEXT PRIMARY KEY,credential_hash TEXT NOT NULL UNIQUE,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,active INTEGER NOT NULL CHECK(active IN(0,1)));
CREATE TABLE IF NOT EXISTS personal_auth_ceremonies(id TEXT PRIMARY KEY,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('pending','verified','quarantined')),expires_at INTEGER NOT NULL,case_id TEXT);
CREATE INDEX IF NOT EXISTS personal_auth_ceremony_expiry ON personal_auth_ceremonies(state,expires_at);
CREATE TRIGGER IF NOT EXISTS personal_auth_credential_identity BEFORE UPDATE ON personal_auth_credentials WHEN NEW.id!=OLD.id OR NEW.credential_hash!=OLD.credential_hash OR NEW.object_id!=OLD.object_id OR NEW.active>OLD.active BEGIN SELECT RAISE(ABORT,'authentication credential identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_auth_ceremony_identity BEFORE UPDATE ON personal_auth_ceremonies WHEN NEW.id!=OLD.id OR NEW.object_id!=OLD.object_id OR NEW.expires_at!=OLD.expires_at OR NEW.case_id IS NOT OLD.case_id OR OLD.state='quarantined' AND NEW.state!='quarantined' OR OLD.state='verified' AND NEW.state='pending' BEGIN SELECT RAISE(ABORT,'authentication ceremony cannot revive'); END;
CREATE TRIGGER IF NOT EXISTS personal_case_auth_erased BEFORE UPDATE OF state ON personal_cases WHEN NEW.state='deleted' AND EXISTS(SELECT 1 FROM personal_auth_ceremonies c JOIN personal_objects o ON o.id=c.object_id WHERE c.case_id=OLD.id AND o.envelope!='') BEGIN SELECT RAISE(ABORT,'operation authentication payload must be erased first'); END;
CREATE TABLE IF NOT EXISTS personal_human_drafts(request_id TEXT PRIMARY KEY,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,input_digest TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS personal_human_draft_identity BEFORE UPDATE ON personal_human_drafts WHEN NEW.request_id!=OLD.request_id OR NEW.object_id!=OLD.object_id BEGIN SELECT RAISE(ABORT,'response draft identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS personal_human_draft_erased BEFORE UPDATE OF erased ON personal_human_requests WHEN NEW.erased=1 AND EXISTS(SELECT 1 FROM personal_human_drafts d JOIN personal_objects o ON o.id=d.object_id WHERE d.request_id=OLD.id AND o.envelope!='') BEGIN SELECT RAISE(ABORT,'response draft must be erased first'); END;

CREATE TRIGGER IF NOT EXISTS personal_human_source_auth_page_insert AFTER INSERT ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_source_auth_page_update AFTER UPDATE ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS personal_human_source_auth_page_delete AFTER DELETE ON personal_human_sources BEGIN UPDATE personal_human_state SET sequence=sequence+1 WHERE singleton=1; END;
`);
  migrateMandateReviewSchema(db);
  migratePersonalMaintenance(db);
  migratePersonalFollowups(db);
    migratePersonalAuthMaintenance(db);
    migrateNativeStatus(db);

  }).immediate();
}

/** Both clocks are durable evidence; neither reader may forget the other service's observation. */
export function personalClockFloor(db: Database.Database): number {
  const rows = db.prepare("SELECT high_water FROM personal_vault_clock WHERE singleton=1 UNION ALL SELECT high_water FROM personal_dispatch_clock WHERE singleton=1").all() as Array<{ high_water: number }>;
  if (rows.length !== 2 || rows.some(row => !Number.isSafeInteger(row.high_water) || row.high_water < 0)) throw new Error("资料时钟损坏");
  return Math.max(...rows.map(row => row.high_water));

}

/** Restore never grants old action authority; unknown is not retryable. Called by the existing restore path. */
export function quarantinePersonalWork(db: Database.Database): Record<string, number> {
  const changes: Record<string, number> = {};
  changes.anyvia_upgrade_write_watermark=detachRestoredUpgradeWatermark(db);
  const exists = (table: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if(exists("personal_vault"))migrateRecoveryMetadata(db);
  // Encrypted grants predate authority epochs. A new intent must never give an
  // old grant the target's current epoch. Keep this denylist across restorations.
  if (exists("personal_objects")) {
    db.exec("CREATE TABLE IF NOT EXISTS personal_restored_grants(grant_id TEXT PRIMARY KEY)");
    changes.personal_restored_grants = db.prepare("INSERT OR IGNORE INTO personal_restored_grants SELECT id FROM personal_objects WHERE kind='dispatch_grant'").run().changes;
  }
  if (exists("personal_recovery_runtimes")) {
    db.exec("UPDATE personal_recovery_runtimes SET current=0; INSERT INTO personal_recovery_runtimes VALUES(lower(hex(randomblob(16))),1,'staged',CAST(strftime('%s','now') AS INTEGER)*1000,NULL)");
  }
  if(exists("personal_openclaw_invocations"))changes.personal_openclaw_invocations=db.prepare("UPDATE personal_openclaw_invocations SET quarantined=1").run().changes;
  for(const table of ["personal_saydo_event_mappings","personal_saydo_event_receipts","personal_saydo_business_jobs"])if(exists(table))changes[table]=db.prepare(`UPDATE ${table} SET quarantined=1`).run().changes;
  if(exists("personal_opencode_invocations"))changes.personal_opencode_invocations=db.prepare("UPDATE personal_opencode_invocations SET quarantined=1").run().changes;
  if(exists("personal_claude_invocations"))changes.personal_claude_invocations=db.prepare("UPDATE personal_claude_invocations SET quarantined=1").run().changes;
  if(exists("personal_acp_invocations"))changes.personal_acp_invocations=db.prepare("UPDATE personal_acp_invocations SET quarantined=1").run().changes;
  if(exists("personal_mandate_challenges"))changes.personal_mandate_challenges=db.prepare("UPDATE personal_mandate_challenges SET quarantined=1").run().changes;
  if (exists("personal_vault")) changes.personal_vault = db.prepare(`UPDATE personal_vault SET
    authority_epoch=authority_epoch+1, vault_generation=vault_generation+1, restore_quarantined=1`).run().changes;
  if (exists("personal_dispatches")) changes.personal_dispatches = db.prepare(`UPDATE personal_dispatches SET
    state='unknown', revision=revision+1 WHERE state IN ('pending','admitted')`).run().changes;
  if (exists("personal_local_unlock")) changes.personal_local_unlock = db.prepare("UPDATE personal_local_unlock SET enabled=0,revision=revision+1").run().changes;
  if (exists("personal_closure_witnesses")) changes.personal_closure_witnesses=db.prepare("UPDATE personal_closure_witnesses SET consumed=1 WHERE consumed=0").run().changes;
  if (exists("personal_local_os_registration")) changes.personal_local_os_registration = db.prepare("UPDATE personal_local_os_registration SET enabled=0,revision=revision+1,envelope=NULL").run().changes;
  if (exists("personal_local_os_materials")) changes.personal_local_os_materials = db.prepare("UPDATE personal_local_os_materials SET state='revoked' WHERE state!='removed'").run().changes;
  if(exists("personal_human_challenges"))changes.personal_human_challenges=db.prepare("UPDATE personal_human_challenges SET quarantined=1").run().changes;
  if(exists("personal_human_sources"))changes.personal_human_sources=db.prepare("UPDATE personal_human_sources SET quarantined=1").run().changes;
  if(exists("personal_decision_sessions"))changes.personal_decision_sessions=db.prepare("DELETE FROM personal_decision_sessions").run().changes;
  for(const table of ["personal_candidate_permissions","personal_candidate_events","personal_data_recipient_reports","personal_mcp_installations","personal_mcp_authorizations","personal_mcp_families","personal_mcp_tokens","personal_data_grants","personal_data_contexts"])if(exists(table))changes[table]=db.prepare(`UPDATE ${table} SET quarantined=1`).run().changes;
  if(exists("personal_auth_credentials"))changes.personal_auth_credentials=db.prepare("UPDATE personal_auth_credentials SET active=0,revision=revision+1 WHERE active=1").run().changes;
  if(exists("personal_auth_ceremonies"))changes.personal_auth_ceremonies=db.prepare("UPDATE personal_auth_ceremonies SET state='quarantined'").run().changes;
  if(exists("personal_auth_gc_state"))changes.personal_auth_gc_state=db.prepare("UPDATE personal_auth_gc_state SET phase='reset',boundary='',error=NULL WHERE singleton=1").run().changes;
  for(const table of ["personal_followup_compilers","personal_maintenance_jobs","personal_device_artifact_grants","personal_mandate_responses","personal_native_status_compilers","personal_native_status_attempts"])if(exists(table))changes[table]=db.prepare(`UPDATE ${table} SET quarantined=1`).run().changes;
  if(exists("personal_connection_trials"))changes.personal_connection_trials=db.prepare("UPDATE personal_connection_trials SET quarantined=1 WHERE quarantined=0").run().changes;
  for(const table of ["personal_device_input_permissions","personal_device_input_submissions","personal_device_media_policies","personal_device_media_sessions"])if(exists(table))changes[table]=db.prepare(`UPDATE ${table} SET quarantined=1 WHERE quarantined=0`).run().changes;
  if(exists("personal_device_grants"))changes.personal_device_grants=db.prepare("UPDATE personal_device_grants SET quarantined=1 WHERE quarantined=0").run().changes;
  if(exists("personal_product_connections"))changes.personal_product_connections=db.prepare("UPDATE personal_product_connections SET quarantined=1 WHERE quarantined=0").run().changes;
  if(exists("personal_connections"))changes.personal_connections=db.prepare("UPDATE personal_connections SET quarantined=1 WHERE quarantined=0").run().changes;
  if(exists("personal_connection_attempts"))changes.personal_connection_attempts=db.prepare("UPDATE personal_connection_attempts SET quarantined=1,state=CASE WHEN state='pending' THEN 'cancelled' ELSE state END WHERE quarantined=0").run().changes;
  for(const table of ["personal_attention_policies","personal_attention_queue"])if(exists(table))changes[table]=db.prepare(`UPDATE ${table} SET quarantined=1`).run().changes;
  for(const entry of personalObjects){if(entry.restore!=="retain"&&exists(entry.table)&&!Object.hasOwn(changes,entry.table))throw new Error(`Missing explicit restore handler: ${entry.table}`);}
  return changes;
}
