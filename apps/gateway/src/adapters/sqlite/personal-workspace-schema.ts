import type Database from "better-sqlite3";

/** Cache invalidation only: no event copies, decrypted content or action authority. */
export const personalWorkspaceObjects = [
  {table: "personal_workspace_state", content: "metadata_only", restore: "retain"},
] as const;

export const workspaceInputs = [
  "personal_saydo_event_mappings", "personal_saydo_event_receipts",
  "personal_objects", "personal_audit", "personal_record_versions", "personal_cases",
  "personal_case_revisions", "personal_obligations", "personal_obligation_versions",
  "personal_mandates", "personal_mandate_versions", "personal_human_requests",
  "personal_human_versions", "personal_human_attempts", "personal_dispatches",
  "personal_data_grants", "personal_data_grant_versions", "personal_data_history_heads",
  "personal_data_contexts", "personal_data_context_dispatches",
] as const;

/** Run after every domain migration. Missing inputs are a composition error. */
export function migratePersonalWorkspace(db: Database.Database): void {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS personal_workspace_state (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      sequence INTEGER NOT NULL CHECK(sequence>=0 AND sequence<=9007199254740991)
    ); INSERT INTO personal_workspace_state VALUES(1,0) ON CONFLICT DO NOTHING;`);
    for (const table of workspaceInputs) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))
        throw new Error(`Workspace input migration missing: ${table}`);
      for (const operation of ["INSERT", "UPDATE", "DELETE"] as const) {
        db.exec(`CREATE TRIGGER IF NOT EXISTS workspace_${table}_${operation.toLowerCase()}
          AFTER ${operation} ON ${table} BEGIN
          UPDATE personal_workspace_state SET sequence=sequence+1 WHERE singleton=1;
          END;`);
      }
    }
    db.exec("CREATE INDEX IF NOT EXISTS personal_workspace_human_scope ON personal_human_requests(space_id,id) WHERE erased=0");
  })();
}
