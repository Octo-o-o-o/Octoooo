import type Database from 'better-sqlite3';
export const personalMandateResponseObjects=[{table:'personal_mandate_responses',content:'encrypted_reference',restore:'quarantine'}] as const;
export function migratePersonalMandateResponses(db:Database.Database){
 db.exec(`CREATE TABLE IF NOT EXISTS personal_mandate_responses(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,request_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,input_digest TEXT NOT NULL,erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS personal_mandate_responses_case ON personal_mandate_responses(space_id,case_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_mandate_response_identity BEFORE UPDATE ON personal_mandate_responses WHEN NEW.id!=OLD.id OR NEW.space_id!=OLD.space_id OR NEW.case_id!=OLD.case_id OR NEW.request_id!=OLD.request_id OR NEW.object_id!=OLD.object_id OR NEW.input_digest!=OLD.input_digest OR NEW.erased<OLD.erased OR NEW.quarantined<OLD.quarantined BEGIN SELECT RAISE(ABORT,'mandate response identity immutable');END;`);
}
