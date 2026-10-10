import type Database from "better-sqlite3";
export const personalAttentionObjects=[
 {table:"personal_attention_push_attempts",content:"metadata_only",restore:"retain"},
 {table:"personal_attention_policies",content:"encrypted_reference",restore:"quarantine"},
 {table:"personal_attention_queue",content:"metadata_only",restore:"quarantine"},
 {table:"personal_attention_decisions",content:"metadata_only",restore:"retain"},
 {table:"personal_attention_state",content:"metadata_only",restore:"retain"},
 {table:"personal_attention_seed",content:"metadata_only",restore:"retain"},
 {table:"personal_attention_admissions",content:"metadata_only",restore:"retain"},
] as const;
/** Metadata references only; never copy native questions or private statements. */
export function migratePersonalAttention(db:Database.Database):void {
 db.transaction(()=>{
  db.exec(`CREATE TABLE IF NOT EXISTS personal_attention_push_attempts(id TEXT PRIMARY KEY,state TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS personal_attention_policies(space_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,object_id TEXT NOT NULL UNIQUE,quarantined INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS personal_attention_queue(kind TEXT NOT NULL,source_id TEXT NOT NULL,space_id TEXT NOT NULL,case_id TEXT NOT NULL,next_at INTEGER NOT NULL DEFAULT 0,current_decision_id TEXT,failure INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(kind,source_id));
   CREATE INDEX IF NOT EXISTS personal_attention_due ON personal_attention_queue(quarantined,next_at,kind,source_id);
   CREATE INDEX IF NOT EXISTS personal_attention_failed ON personal_attention_queue(space_id) WHERE failure=1;
   CREATE INDEX IF NOT EXISTS personal_attention_current ON personal_attention_queue(space_id,current_decision_id);
   CREATE TABLE IF NOT EXISTS personal_attention_decisions(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,kind TEXT NOT NULL,source_id TEXT NOT NULL,source_revision INTEGER NOT NULL,source_digest TEXT NOT NULL,policy_revision INTEGER NOT NULL,reason TEXT NOT NULL,urgent INTEGER NOT NULL,deadline INTEGER,observed_at INTEGER NOT NULL,admitted_at INTEGER);
   CREATE INDEX IF NOT EXISTS personal_attention_budget ON personal_attention_decisions(space_id,admitted_at) WHERE admitted_at IS NOT NULL;
   CREATE INDEX IF NOT EXISTS personal_attention_page ON personal_attention_decisions(space_id,id);
   CREATE TABLE IF NOT EXISTS personal_attention_admissions(id TEXT PRIMARY KEY,space_id TEXT NOT NULL,admitted_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS personal_attention_admission_budget ON personal_attention_admissions(space_id,admitted_at);
   CREATE TABLE IF NOT EXISTS personal_attention_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL CHECK(sequence>=0 AND sequence<=9007199254740991));
   INSERT INTO personal_attention_state VALUES(1,0) ON CONFLICT DO NOTHING;`);
  for(const [table,kind] of [["personal_human_requests","human"],["personal_obligations","obligation"]] as const){
   for(const op of ["INSERT","UPDATE"]){db.exec(`CREATE TRIGGER IF NOT EXISTS attention_${kind}_${op.toLowerCase()} AFTER ${op} ON ${table} BEGIN
    INSERT INTO personal_attention_queue(kind,source_id,space_id,case_id,next_at) VALUES('${kind}',NEW.id,NEW.space_id,NEW.case_id,0)
    ON CONFLICT(kind,source_id) DO UPDATE SET next_at=0,failure=0; END;`);}
   db.exec(`CREATE TRIGGER IF NOT EXISTS attention_${kind}_delete AFTER DELETE ON ${table} BEGIN
    DELETE FROM personal_attention_queue WHERE kind='${kind}' AND source_id=OLD.id;
    DELETE FROM personal_attention_decisions WHERE kind='${kind}' AND source_id=OLD.id; END;`);
  }
  // One-time migration backfill, not a synchronous plaintext scan on each start.
  db.exec(`CREATE TABLE IF NOT EXISTS personal_attention_seed(singleton INTEGER PRIMARY KEY CHECK(singleton=1));`);
  if(!db.prepare('SELECT 1 FROM personal_attention_seed').get()){
   for(const [table,kind] of [["personal_human_requests","human"],["personal_obligations","obligation"]] as const)
    db.exec(`INSERT OR IGNORE INTO personal_attention_queue(kind,source_id,space_id,case_id) SELECT '${kind}',id,space_id,case_id FROM ${table} WHERE erased=0;`);
   db.prepare('INSERT INTO personal_attention_seed VALUES(1)').run();
  }
  for(const table of ['personal_attention_policies','personal_attention_decisions','personal_attention_queue'])for(const operation of ['INSERT','UPDATE','DELETE'])db.exec(`CREATE TRIGGER IF NOT EXISTS attention_watermark_${table}_${operation.toLowerCase()} AFTER ${operation} ON ${table} BEGIN UPDATE personal_attention_state SET sequence=sequence+1 WHERE singleton=1; END;`);
 })();
}
