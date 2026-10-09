import type Database from "better-sqlite3";
export function migrateNativeStatus(db:Database.Database){
 db.exec(`CREATE TABLE IF NOT EXISTS personal_native_status_compilers(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT UNIQUE NOT NULL,input_digest TEXT NOT NULL,source_registration_id TEXT NOT NULL,erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS personal_native_status_compilers_source ON personal_native_status_compilers(source_registration_id,id);
 CREATE TABLE IF NOT EXISTS personal_native_status_attempts(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT UNIQUE NOT NULL,erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS personal_native_status_compilers_case ON personal_native_status_compilers(space_id,case_id,id);
 CREATE INDEX IF NOT EXISTS personal_native_status_attempts_case ON personal_native_status_attempts(space_id,case_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_native_status_compiler_identity BEFORE UPDATE OF id,space_id,case_id,object_id,input_digest,source_registration_id ON personal_native_status_compilers BEGIN SELECT RAISE(ABORT,'native status identity immutable'); END;
 CREATE TRIGGER IF NOT EXISTS personal_native_status_attempt_identity BEFORE UPDATE OF id,space_id,case_id,object_id ON personal_native_status_attempts BEGIN SELECT RAISE(ABORT,'native status attempt identity immutable'); END;`);
}
