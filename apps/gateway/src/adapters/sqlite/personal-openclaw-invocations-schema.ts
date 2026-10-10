import type Database from "better-sqlite3";
export function migrateOpenClawInvocations(db:Database.Database):void {
 if(!db.inTransaction)throw Error("OpenClaw migration requires schema transaction");
 db.exec(`CREATE TABLE IF NOT EXISTS personal_openclaw_invocations (
 id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,
 connection_id TEXT NOT NULL,session_key TEXT NOT NULL,queued INTEGER NOT NULL DEFAULT 0 CHECK(queued IN(0,1)),
 quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)),erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)));
 CREATE INDEX IF NOT EXISTS personal_openclaw_invocation_connection ON personal_openclaw_invocations(space_id,connection_id,id);
 CREATE INDEX IF NOT EXISTS personal_openclaw_invocation_case ON personal_openclaw_invocations(case_id,id);
 CREATE INDEX IF NOT EXISTS personal_openclaw_invocation_session ON personal_openclaw_invocations(session_key,queued,erased);
 CREATE TABLE IF NOT EXISTS personal_openclaw_history(invocation_id TEXT NOT NULL,seq INTEGER NOT NULL CHECK(seq>0),object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(invocation_id,seq));`);
}
