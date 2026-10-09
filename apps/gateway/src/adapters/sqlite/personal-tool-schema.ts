import type Database from "better-sqlite3";
export function migratePersonalToolSchema(db:Database.Database):void {
 db.exec(`CREATE TABLE IF NOT EXISTS personal_candidate_permissions(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT,object_id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('active','revoked')),erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS personal_candidate_events(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,grant_id TEXT NOT NULL,record_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS personal_candidate_permissions_page ON personal_candidate_permissions(space_id,id);
 CREATE INDEX IF NOT EXISTS personal_candidate_events_record ON personal_candidate_events(record_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_candidate_permission_identity BEFORE UPDATE ON personal_candidate_permissions WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.case_id IS NOT OLD.case_id OR NEW.object_id!=OLD.object_id OR NEW.revision<OLD.revision OR NEW.erased<OLD.erased OR NEW.quarantined<OLD.quarantined OR OLD.state='revoked' AND NEW.state!='revoked' BEGIN SELECT RAISE(ABORT,'candidate permission cannot revive'); END;
 CREATE TRIGGER IF NOT EXISTS personal_candidate_event_identity BEFORE UPDATE ON personal_candidate_events WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.grant_id!=OLD.grant_id OR NEW.record_id!=OLD.record_id OR NEW.object_id!=OLD.object_id OR NEW.erased<OLD.erased OR NEW.quarantined<OLD.quarantined BEGIN SELECT RAISE(ABORT,'candidate event identity immutable'); END;`);
 db.exec(`CREATE TABLE IF NOT EXISTS personal_data_recipient_reports(
 id TEXT PRIMARY KEY,space_id TEXT NOT NULL,context_id TEXT NOT NULL,dispatch_id TEXT NOT NULL,
 principal_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,report_kind TEXT NOT NULL CHECK(report_kind IN('received','used')),
 erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)),quarantined INTEGER NOT NULL DEFAULT 0 CHECK(quarantined IN(0,1)));
 CREATE INDEX IF NOT EXISTS personal_data_reports_context ON personal_data_recipient_reports(context_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_data_report_identity BEFORE UPDATE ON personal_data_recipient_reports
 WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.context_id!=OLD.context_id OR NEW.dispatch_id!=OLD.dispatch_id OR NEW.principal_id!=OLD.principal_id OR NEW.object_id!=OLD.object_id OR NEW.report_kind!=OLD.report_kind OR NEW.erased<OLD.erased OR NEW.quarantined<OLD.quarantined
 BEGIN SELECT RAISE(ABORT,'Recipient report identity is immutable'); END;`);
 for(const action of ["INSERT","UPDATE","DELETE"])db.exec(`CREATE TRIGGER IF NOT EXISTS personal_data_reports_${action.toLowerCase()}_watermark AFTER ${action} ON personal_data_recipient_reports BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END;`);
 for(const table of ["personal_candidate_permissions","personal_candidate_events"])for(const action of ["INSERT","UPDATE","DELETE"])db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_${action.toLowerCase()}_watermark AFTER ${action} ON ${table} BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END;`);
 for(const action of ["INSERT","UPDATE","DELETE"]){const condition=(name:string)=>`${name}.id GLOB 'candidate-*'`;db.exec(`CREATE TRIGGER IF NOT EXISTS personal_candidate_object_${action.toLowerCase()}_watermark AFTER ${action} ON personal_objects WHEN ${action==='UPDATE'?condition('OLD')+' OR '+condition('NEW'):condition(action==='DELETE'?'OLD':'NEW')} BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END;`);}
}
