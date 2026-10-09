import type Database from "better-sqlite3";
/** Runs only after the core Personal tables exist; all upgrade statements commit atomically. */
export function migratePersonalDataOwner(db:Database.Database){db.transaction(()=>{
 if(!(db.pragma("table_info(personal_data_grants)") as Array<{name:string}>).some(x=>x.name==="erased"))db.exec("ALTER TABLE personal_data_grants ADD COLUMN erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1))");
 db.exec(`CREATE TABLE IF NOT EXISTS personal_data_history_heads(grant_id TEXT PRIMARY KEY,first_revision INTEGER NOT NULL CHECK(first_revision>=1),erased INTEGER NOT NULL DEFAULT 0 CHECK(erased IN(0,1)),legacy_baseline INTEGER NOT NULL DEFAULT 0 CHECK(legacy_baseline IN(0,1)));
 CREATE TABLE IF NOT EXISTS personal_data_owner_migrations(singleton INTEGER PRIMARY KEY CHECK(singleton=1),version INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS personal_data_grant_versions(grant_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),object_id TEXT NOT NULL UNIQUE,PRIMARY KEY(grant_id,revision));
 INSERT OR IGNORE INTO personal_data_history_heads(grant_id,first_revision,erased,legacy_baseline) SELECT id,revision,erased,1 FROM personal_data_grants WHERE NOT EXISTS(SELECT 1 FROM personal_data_owner_migrations);
 INSERT OR IGNORE INTO personal_data_owner_migrations VALUES(1,1);
 CREATE INDEX IF NOT EXISTS personal_data_grant_owner_page ON personal_data_grants(space_id,kind,id);
 CREATE INDEX IF NOT EXISTS personal_data_context_owner_page ON personal_data_contexts(space_id,id);
 CREATE TRIGGER IF NOT EXISTS personal_data_history_identity BEFORE UPDATE ON personal_data_history_heads WHEN NEW.grant_id!=OLD.grant_id OR NEW.first_revision!=OLD.first_revision OR NEW.erased<OLD.erased OR NEW.legacy_baseline>OLD.legacy_baseline BEGIN SELECT RAISE(ABORT,'data history origin cannot change'); END;
 CREATE TRIGGER IF NOT EXISTS personal_data_erased_monotonic BEFORE UPDATE ON personal_data_grants WHEN NEW.erased<OLD.erased BEGIN SELECT RAISE(ABORT,'data grant cannot revive'); END;
 CREATE TRIGGER IF NOT EXISTS personal_data_version_immutable BEFORE UPDATE ON personal_data_grant_versions BEGIN SELECT RAISE(ABORT,'data version reference immutable'); END;`);
 const tables=["personal_data_grants","personal_data_history_heads","personal_data_grant_versions","personal_data_contexts","personal_data_budget","personal_data_reservations","personal_data_context_dispatches","personal_data_grant_records","personal_data_context_records"];
 for(const table of tables)for(const action of ["INSERT","UPDATE","DELETE"])db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_${action.toLowerCase()}_owner_watermark AFTER ${action} ON ${table} BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END`);
 for(const action of ["INSERT","UPDATE","DELETE"]){const prefix=(name:string)=>`(${name}.id GLOB 'data-*' OR ${name}.id GLOB 'case-revision:data-grant:*')`,condition=action==="UPDATE"?`${prefix("OLD")} OR ${prefix("NEW")}`:prefix(action==="DELETE"?"OLD":"NEW");db.exec(`CREATE TRIGGER IF NOT EXISTS personal_data_object_${action.toLowerCase()}_owner_watermark AFTER ${action} ON personal_objects WHEN ${condition} BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END`);}
 for(const action of ["UPDATE","DELETE"])db.exec(`CREATE TRIGGER IF NOT EXISTS personal_data_dispatch_${action.toLowerCase()}_owner_watermark AFTER ${action} ON personal_dispatches WHEN EXISTS(SELECT 1 FROM personal_data_context_dispatches WHERE dispatch_id=OLD.id) BEGIN UPDATE personal_data_state SET sequence=sequence+1 WHERE singleton=1; END`);
 }).immediate();}
