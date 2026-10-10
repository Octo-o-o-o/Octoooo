import type Database from "better-sqlite3";
export function migratePersonalDeviceMedia(db:Database.Database):void {
 if(!db.inTransaction)throw Error("Device media migration requires authoritative transaction");
 db.exec(`
 CREATE TABLE IF NOT EXISTS personal_device_media_policies(id TEXT PRIMARY KEY,permission_id TEXT NOT NULL,space_id TEXT NOT NULL,device_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN('active','revoked')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
 CREATE TABLE IF NOT EXISTS personal_device_media_policy_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(id,revision));
 CREATE TABLE IF NOT EXISTS personal_device_media_sessions(id TEXT PRIMARY KEY,policy_id TEXT NOT NULL,space_id TEXT NOT NULL,device_id TEXT NOT NULL,request_id TEXT NOT NULL,attachment_id TEXT NOT NULL UNIQUE,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN('pending','ready','unknown','deleted')),reserved_bytes INTEGER NOT NULL CHECK(reserved_bytes>0),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)),UNIQUE(device_id,request_id));
 CREATE INDEX IF NOT EXISTS personal_device_media_sessions_policy ON personal_device_media_sessions(policy_id,id);
 CREATE INDEX IF NOT EXISTS personal_device_media_policies_device ON personal_device_media_policies(device_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_device_media_policy_guard BEFORE UPDATE ON personal_device_media_policies
 WHEN NEW.id!=OLD.id OR NEW.permission_id!=OLD.permission_id OR NEW.space_id!=OLD.space_id OR NEW.device_id!=OLD.device_id OR NEW.object_id!=OLD.object_id OR NEW.revision<OLD.revision OR NEW.quarantined<OLD.quarantined OR (OLD.state='revoked' AND NEW.state!='revoked')
 BEGIN SELECT RAISE(ABORT,'Device media policy identity immutable');END;
 CREATE TRIGGER IF NOT EXISTS personal_device_media_session_guard BEFORE UPDATE ON personal_device_media_sessions
 WHEN NEW.id!=OLD.id OR NEW.policy_id!=OLD.policy_id OR NEW.space_id!=OLD.space_id OR NEW.device_id!=OLD.device_id OR NEW.request_id!=OLD.request_id OR NEW.attachment_id!=OLD.attachment_id OR NEW.object_id!=OLD.object_id OR NEW.reserved_bytes!=OLD.reserved_bytes OR NEW.revision<OLD.revision OR NEW.quarantined<OLD.quarantined OR (OLD.state!='pending' AND NEW.state NOT IN(OLD.state,'deleted'))
 BEGIN SELECT RAISE(ABORT,'Device media session identity immutable');END;
 CREATE TRIGGER IF NOT EXISTS personal_device_media_history_guard BEFORE UPDATE ON personal_device_media_policy_versions BEGIN SELECT RAISE(ABORT,'Device media history immutable');END;
 `);
}
