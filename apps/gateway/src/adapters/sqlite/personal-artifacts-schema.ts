import type Database from "better-sqlite3";

export const personalArtifactObjects = [
  { table: "personal_artifacts", content: "encrypted_reference", restore: "retain" },
  { table: "personal_artifact_versions", content: "encrypted_reference", restore: "retain" },
  { table: "personal_artifact_state", content: "metadata_only", restore: "retain" },
] as const;

export function migratePersonalArtifacts(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_artifacts (
      id TEXT PRIMARY KEY, space_id TEXT NOT NULL, revision INTEGER NOT NULL,
      object_id TEXT NOT NULL UNIQUE, erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1))
    );
    CREATE INDEX IF NOT EXISTS personal_artifact_scope ON personal_artifacts(space_id,id) WHERE erased=0;
    CREATE TABLE IF NOT EXISTS personal_artifact_versions (
      id TEXT PRIMARY KEY, artifact_id TEXT NOT NULL, space_id TEXT NOT NULL,
      number INTEGER NOT NULL, object_id TEXT NOT NULL UNIQUE,
      attachment_id TEXT NOT NULL, case_id TEXT,
      erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)),
      UNIQUE(artifact_id,number)
    );
    CREATE INDEX IF NOT EXISTS personal_artifact_attachment ON personal_artifact_versions(attachment_id);
    CREATE INDEX IF NOT EXISTS personal_artifact_case ON personal_artifact_versions(case_id);
    CREATE TABLE IF NOT EXISTS personal_artifact_state (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), sequence INTEGER NOT NULL CHECK(sequence>=0 AND sequence<=9007199254740991)
    );
    INSERT INTO personal_artifact_state VALUES(1,0) ON CONFLICT DO NOTHING;
  `);
  for (const table of ["personal_artifacts", "personal_artifact_versions"] as const) {
    for (const operation of ["INSERT", "UPDATE", "DELETE"] as const) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS artifact_${table}_${operation.toLowerCase()}
        AFTER ${operation} ON ${table} BEGIN
        UPDATE personal_artifact_state SET sequence=sequence+1 WHERE singleton=1;
        END;`);
    }
  }
}
