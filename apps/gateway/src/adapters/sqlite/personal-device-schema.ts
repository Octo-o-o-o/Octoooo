import type Database from 'better-sqlite3';
import {migratePersonalDeviceInput} from './personal-device-input-schema.js';
export function migratePersonalDevices(db:Database.Database){
 if(!db.inTransaction)throw Error('Personal device migration requires atomic transaction');
 migratePersonalDeviceInput(db);
 db.exec(`CREATE TABLE IF NOT EXISTS personal_device_grants(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,device_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('active','revoked')),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
 CREATE INDEX IF NOT EXISTS personal_device_grants_device ON personal_device_grants(device_id,id);
 CREATE TABLE IF NOT EXISTS personal_device_grant_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(id,revision));
 CREATE TRIGGER IF NOT EXISTS personal_device_grants_identity BEFORE UPDATE ON personal_device_grants WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.device_id!=OLD.device_id OR NEW.object_id!=OLD.object_id OR NEW.revision<OLD.revision OR NEW.quarantined<OLD.quarantined OR OLD.state='revoked' AND NEW.state!='revoked' BEGIN SELECT RAISE(ABORT,'personal device identity immutable');END;
 CREATE TRIGGER IF NOT EXISTS personal_device_grant_versions_immutable BEFORE UPDATE ON personal_device_grant_versions BEGIN SELECT RAISE(ABORT,'personal device history immutable');END;`);
}
