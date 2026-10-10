import type Database from "better-sqlite3";
export function migratePersonalDeviceInput(db:Database.Database):void {
 if(!db.inTransaction)throw Error("Device input migration must share the authoritative transaction");
 db.exec(`
 CREATE TABLE IF NOT EXISTS personal_device_input_permissions(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,device_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN('active','revoked')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
 CREATE INDEX IF NOT EXISTS personal_device_input_permissions_device ON personal_device_input_permissions(device_id,id);
 CREATE TABLE IF NOT EXISTS personal_device_input_permission_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(id,revision));
 CREATE TABLE IF NOT EXISTS personal_device_input_submissions(id TEXT PRIMARY KEY,permission_id TEXT NOT NULL,device_id TEXT NOT NULL,request_id TEXT NOT NULL,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,state TEXT NOT NULL CHECK(state IN('prepared','queued')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)),UNIQUE(device_id,request_id));
 CREATE INDEX IF NOT EXISTS personal_device_input_submissions_permission ON personal_device_input_submissions(permission_id,state,id);
 CREATE INDEX IF NOT EXISTS personal_device_input_submissions_case ON personal_device_input_submissions(space_id,case_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_device_input_permission_identity BEFORE UPDATE ON personal_device_input_permissions
 WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.device_id!=OLD.device_id OR NEW.object_id!=OLD.object_id OR NEW.revision<OLD.revision OR NEW.quarantined<OLD.quarantined OR (OLD.state='revoked' AND NEW.state!='revoked')
 BEGIN SELECT RAISE(ABORT,'Device input permission identity immutable');END;
 CREATE TRIGGER IF NOT EXISTS personal_device_input_permission_history BEFORE UPDATE ON personal_device_input_permission_versions BEGIN SELECT RAISE(ABORT,'Device input permission history immutable');END;
 CREATE TRIGGER IF NOT EXISTS personal_device_input_submission_identity BEFORE UPDATE ON personal_device_input_submissions
 WHEN NEW.id!=OLD.id OR NEW.permission_id!=OLD.permission_id OR NEW.device_id!=OLD.device_id OR NEW.request_id!=OLD.request_id OR NEW.space_id!=OLD.space_id OR NEW.case_id!=OLD.case_id OR NEW.object_id!=OLD.object_id OR NEW.quarantined<OLD.quarantined OR (OLD.state='queued' AND NEW.state!='queued')
 BEGIN SELECT RAISE(ABORT,'Device input submission identity immutable');END;
 `);
}
