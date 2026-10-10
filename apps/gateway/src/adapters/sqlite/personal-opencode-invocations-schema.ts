import type Database from "better-sqlite3";
/** Called only from the existing vault schema transaction. Text remains in encrypted Case objects. */
export function migrateOpenCodeInvocations(db:Database.Database){db.exec(`
 CREATE TABLE IF NOT EXISTS personal_opencode_invocations (
 id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,
 connection_id TEXT NOT NULL,session_key TEXT NOT NULL,queued INTEGER NOT NULL DEFAULT 0 CHECK(queued IN(0,1)),
 quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)),erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)));
 CREATE INDEX IF NOT EXISTS personal_opencode_invocation_connection ON personal_opencode_invocations(space_id,connection_id,id);
 CREATE INDEX IF NOT EXISTS personal_opencode_invocation_case ON personal_opencode_invocations(case_id,id);
 CREATE INDEX IF NOT EXISTS personal_opencode_invocation_session ON personal_opencode_invocations(session_key,queued,erased);
 CREATE TABLE IF NOT EXISTS personal_opencode_history (
 invocation_id TEXT NOT NULL,seq INTEGER NOT NULL CHECK(seq>0),event_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(invocation_id,seq),UNIQUE(invocation_id,event_id));
 CREATE TABLE IF NOT EXISTS personal_opencode_history_cursors(invocation_id TEXT PRIMARY KEY,seq INTEGER NOT NULL DEFAULT 0 CHECK(seq>=0));
`);}
