import type Database from "better-sqlite3";
/** Invoked only by the canonical personal schema migration, within its transaction. */
export function migratePersonalAuthMaintenance(db:Database.Database):void {
 db.exec(`CREATE TABLE IF NOT EXISTS personal_auth_gc_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL,graph_sequence INTEGER NOT NULL);
 INSERT OR IGNORE INTO personal_auth_gc_sequence VALUES(1,0,0);
 CREATE TABLE IF NOT EXISTS personal_auth_gc_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),phase TEXT NOT NULL,sequence INTEGER NOT NULL,boundary TEXT NOT NULL,cutoff INTEGER NOT NULL,cursor TEXT NOT NULL,erased INTEGER NOT NULL,error TEXT,seal TEXT NOT NULL);
 INSERT OR IGNORE INTO personal_auth_gc_state VALUES(1,'reset',-1,'',0,'',0,NULL,'');
 CREATE TABLE IF NOT EXISTS personal_auth_gc_nodes(id TEXT PRIMARY KEY,space_id TEXT NOT NULL DEFAULT '',kind TEXT,revision INTEGER,expires_at INTEGER,marked INTEGER NOT NULL DEFAULT 0,processed INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS personal_auth_gc_pending ON personal_auth_gc_nodes(marked,processed,id);
 CREATE TABLE IF NOT EXISTS personal_auth_gc_edges(source TEXT NOT NULL,target TEXT NOT NULL,PRIMARY KEY(source,target));
 CREATE TRIGGER IF NOT EXISTS personal_auth_gc_object_insert AFTER INSERT ON personal_objects BEGIN UPDATE personal_auth_gc_sequence SET sequence=sequence+1 WHERE singleton=1; END;
 CREATE TRIGGER IF NOT EXISTS personal_auth_gc_object_update AFTER UPDATE ON personal_objects BEGIN UPDATE personal_auth_gc_sequence SET sequence=sequence+1 WHERE singleton=1; END;
 CREATE TRIGGER IF NOT EXISTS personal_auth_gc_object_delete AFTER DELETE ON personal_objects BEGIN UPDATE personal_auth_gc_sequence SET sequence=sequence+1 WHERE singleton=1; END;`);
 // Metadata-only changes also invalidate an in-flight graph; no ref is erasure authority.
 for(const table of ['personal_human_challenges','personal_auth_ceremonies','personal_decision_sessions','personal_mandate_challenges']) {
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
  for(const event of ['INSERT','UPDATE','DELETE'])db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_auth_gc_${event.toLowerCase()} AFTER ${event} ON ${table} BEGIN UPDATE personal_auth_gc_sequence SET sequence=sequence+1 WHERE singleton=1; END;`);
 }
 for(const table of ['personal_auth_gc_nodes','personal_auth_gc_edges'])for(const event of ['INSERT','UPDATE','DELETE'])db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_${event.toLowerCase()} AFTER ${event} ON ${table} BEGIN UPDATE personal_auth_gc_sequence SET graph_sequence=graph_sequence+1 WHERE singleton=1; END;`);
}
