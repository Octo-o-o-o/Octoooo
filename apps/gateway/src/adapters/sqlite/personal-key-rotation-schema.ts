import type Database from "better-sqlite3";

/** Backups cannot be created during maintenance. Retained completed-job metadata grants no authority. */
export const personalKeyRotationObjects = [
 {table:"personal_key_rotation",content:"wrapped_key",restore:"retain"},
 {table:"personal_key_rotation_repairs",content:"encrypted",restore:"retain"},
 {table:"personal_key_rotation_repair_files",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_discarded",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_items",content:"encrypted",restore:"retain"},
 {table:"personal_key_rotation_files",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_blob_pins",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_outcomes",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_blob_outcomes",content:"metadata_only",restore:"retain"},
 {table:"personal_key_rotation_source_epochs",content:"wrapped_key",restore:"retain"},
 {table:"personal_source_key_epochs",content:"wrapped_key",restore:"retain"},
 {table:"personal_key_rotation_digests",content:"keyed_digest",restore:"retain"},
 {table:"personal_human_source_keys",content:"wrapped_key",restore:"retain"},
 {table:"personal_human_source_tombstones",content:"encrypted",restore:"retain"},
 {table:"personal_key_rotation_human_keys",content:"wrapped_key",restore:"retain"},
 {table:"personal_key_rotation_human_tombstones",content:"encrypted",restore:"retain"},
] as const;

/** Additive migration. Caller must register the connection-local writer-key function before guarded writes.
 * Normal activation never persists an intermediate state that admits the old writer.
 */
export function migratePersonalKeyRotation(db:Database.Database):void {
 db.exec(`
 CREATE TABLE IF NOT EXISTS personal_key_rotation_repairs(job_id TEXT PRIMARY KEY,attachment_id TEXT NOT NULL,attempt_id TEXT NOT NULL,failed_blob_id TEXT NOT NULL,new_blob_id TEXT NOT NULL,envelope TEXT NOT NULL,current_envelope TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS personal_key_rotation_repair_files(job_id TEXT NOT NULL,attachment_id TEXT NOT NULL,chunk_index INTEGER NOT NULL,old_blob_id TEXT NOT NULL,new_blob_id TEXT NOT NULL,old_byte_length INTEGER NOT NULL,new_byte_length INTEGER NOT NULL DEFAULT 0,old_sha256 TEXT NOT NULL,new_sha256 TEXT NOT NULL DEFAULT '',verified INTEGER NOT NULL DEFAULT 0,reverified INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(job_id,attachment_id,chunk_index));
 CREATE TABLE IF NOT EXISTS personal_key_rotation_discarded(job_id TEXT NOT NULL,blob_id TEXT NOT NULL,attachment_id TEXT NOT NULL,PRIMARY KEY(job_id,blob_id));
 CREATE TABLE IF NOT EXISTS personal_key_rotation(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),job_id TEXT NOT NULL UNIQUE,node_id TEXT NOT NULL,owner_id TEXT NOT NULL,
  phase TEXT NOT NULL CHECK(phase IN('prepare','rewrap','verify','activate','retire','complete','aborted')),
  old_key_id TEXT NOT NULL,new_key_id TEXT NOT NULL,recovery_salt TEXT NOT NULL,key_ring_envelope TEXT NOT NULL,new_recovery_envelope TEXT NOT NULL,
  authority_epoch INTEGER NOT NULL,vault_generation INTEGER NOT NULL,restriction_sequence INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>=1),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0,verified_count INTEGER NOT NULL DEFAULT 0,
  scan_cursor TEXT,activated_at INTEGER,error_code TEXT,
  legacy_suppression_retained INTEGER NOT NULL DEFAULT 0 CHECK(legacy_suppression_retained IN(0,1)),cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK(cancel_requested IN(0,1))
 );
 CREATE TABLE IF NOT EXISTS personal_key_rotation_items(
  job_id TEXT NOT NULL,item_type TEXT NOT NULL CHECK(item_type IN('object','history','attachment')),
  object_id TEXT NOT NULL,object_revision INTEGER NOT NULL,source_cipher_sha256 TEXT NOT NULL,
  source_envelope TEXT,shadow_envelope TEXT,new_blob_id TEXT,verification_tag TEXT,
  verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN(0,1)),compacted INTEGER NOT NULL DEFAULT 0 CHECK(compacted IN(0,1)),
  PRIMARY KEY(job_id,item_type,object_id,object_revision)
 );
 CREATE TABLE IF NOT EXISTS personal_key_rotation_files(
  job_id TEXT NOT NULL,attachment_id TEXT NOT NULL,chunk_index INTEGER NOT NULL CHECK(chunk_index>=0 AND chunk_index<1024),
  old_blob_id TEXT NOT NULL,new_blob_id TEXT NOT NULL,old_byte_length INTEGER NOT NULL,new_byte_length INTEGER NOT NULL,
  old_sha256 TEXT NOT NULL,new_sha256 TEXT NOT NULL,verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN(0,1)),reverified INTEGER NOT NULL DEFAULT 0 CHECK(reverified IN(0,1)),
  PRIMARY KEY(job_id,attachment_id,chunk_index)
 );
 CREATE TABLE IF NOT EXISTS personal_key_rotation_blob_pins(job_id TEXT NOT NULL,blob_id TEXT NOT NULL,PRIMARY KEY(job_id,blob_id));
 CREATE TABLE IF NOT EXISTS personal_key_rotation_outcomes(job_id TEXT PRIMARY KEY,phase TEXT NOT NULL,old_key_id TEXT NOT NULL,new_key_id TEXT NOT NULL,created_at INTEGER NOT NULL,finished_at INTEGER NOT NULL,legacy_suppression_retained INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS personal_key_rotation_blob_outcomes(job_id TEXT NOT NULL,blob_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN('active','removed','retained_for_safety')),PRIMARY KEY(job_id,blob_id));
 CREATE TABLE IF NOT EXISTS personal_key_rotation_source_epochs(
  job_id TEXT NOT NULL,key_id TEXT NOT NULL,envelope TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('source-mac','legacy-root-suppression')),
  generation INTEGER NOT NULL,is_current INTEGER NOT NULL CHECK(is_current IN(0,1)),PRIMARY KEY(job_id,key_id)
 );
 CREATE TABLE IF NOT EXISTS personal_source_key_epochs(
  key_id TEXT PRIMARY KEY,envelope TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('source-mac','legacy-root-suppression')),
  generation INTEGER NOT NULL,is_current INTEGER NOT NULL CHECK(is_current IN(0,1))
 );
 CREATE UNIQUE INDEX IF NOT EXISTS personal_source_key_current ON personal_source_key_epochs(is_current) WHERE is_current=1;
 `);
 db.exec(`CREATE TABLE IF NOT EXISTS personal_key_rotation_digests(job_id TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,space_id TEXT NOT NULL,source_digest TEXT NOT NULL,shadow_digest TEXT NOT NULL,verification_tag TEXT NOT NULL,compacted INTEGER NOT NULL DEFAULT 0 CHECK(compacted IN(0,1)),PRIMARY KEY(job_id,kind,id));
 CREATE INDEX IF NOT EXISTS rotation_digests_pending ON personal_key_rotation_digests(job_id,compacted,kind,id);`);
 db.exec(`CREATE TABLE IF NOT EXISTS personal_human_source_keys(key_id TEXT PRIMARY KEY,envelope TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS personal_human_source_tombstones(request_id TEXT PRIMARY KEY,registration_id TEXT NOT NULL,source_key TEXT NOT NULL,key_id TEXT NOT NULL,envelope TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS personal_key_rotation_human_keys(job_id TEXT NOT NULL,key_id TEXT NOT NULL,envelope TEXT NOT NULL,PRIMARY KEY(job_id,key_id));
 CREATE TABLE IF NOT EXISTS personal_key_rotation_human_tombstones(job_id TEXT NOT NULL,request_id TEXT NOT NULL,registration_id TEXT NOT NULL,source_key TEXT NOT NULL,key_id TEXT NOT NULL,envelope TEXT NOT NULL,compacted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(job_id,request_id));
 CREATE INDEX IF NOT EXISTS rotation_human_tombstones_pending ON personal_key_rotation_human_tombstones(job_id,compacted,request_id);`);
 for(const table of ["personal_key_rotation_digests","personal_key_rotation_human_tombstones"]){const columns=db.pragma(`table_info(${table})`) as Array<{name:string}>;if(!columns.some(c=>c.name==="verified"))db.exec(`ALTER TABLE ${table} ADD COLUMN verified INTEGER NOT NULL DEFAULT 1 CHECK(verified IN(0,1))`);}
 db.exec(`CREATE INDEX IF NOT EXISTS rotation_digests_verified ON personal_key_rotation_digests(job_id,verified);
 CREATE INDEX IF NOT EXISTS rotation_human_tombstones_verified ON personal_key_rotation_human_tombstones(job_id,verified);
 CREATE TRIGGER IF NOT EXISTS rotation_object_proof_invalidated AFTER UPDATE OF source_envelope,shadow_envelope,verification_tag ON personal_key_rotation_items
 WHEN OLD.verified=1 AND EXISTS(SELECT 1 FROM personal_key_rotation j WHERE j.job_id=NEW.job_id AND j.phase IN('rewrap','verify')) AND (NEW.source_envelope IS NOT OLD.source_envelope OR NEW.shadow_envelope IS NOT OLD.shadow_envelope OR NEW.verification_tag IS NOT OLD.verification_tag)
 BEGIN UPDATE personal_key_rotation_items SET verified=0 WHERE rowid=NEW.rowid; UPDATE personal_key_rotation SET verified_count=verified_count-1,revision=revision+1 WHERE job_id=NEW.job_id; END;
 CREATE TRIGGER IF NOT EXISTS rotation_digest_proof_invalidated AFTER UPDATE OF kind,id,space_id,source_digest,shadow_digest,verification_tag ON personal_key_rotation_digests
 WHEN EXISTS(SELECT 1 FROM personal_key_rotation j WHERE j.job_id=NEW.job_id AND j.phase='verify')
 BEGIN UPDATE personal_key_rotation_digests SET verified=0 WHERE rowid=NEW.rowid; UPDATE personal_key_rotation SET revision=revision+1 WHERE job_id=NEW.job_id; END;
 CREATE TRIGGER IF NOT EXISTS rotation_tombstone_proof_invalidated AFTER UPDATE OF request_id,registration_id,source_key,key_id,envelope ON personal_key_rotation_human_tombstones
 WHEN EXISTS(SELECT 1 FROM personal_key_rotation j WHERE j.job_id=NEW.job_id AND j.phase='verify')
 BEGIN UPDATE personal_key_rotation_human_tombstones SET verified=0 WHERE rowid=NEW.rowid; UPDATE personal_key_rotation SET revision=revision+1 WHERE job_id=NEW.job_id; END;`);
 const humanColumns=db.pragma("table_info(personal_human_requests)") as Array<{name:string}>;
 if(!humanColumns.some(c=>c.name==="source_key_id"))db.exec("ALTER TABLE personal_human_requests ADD COLUMN source_key_id TEXT NOT NULL DEFAULT 'vault-v1'");
 db.exec("CREATE INDEX IF NOT EXISTS human_erased_source_epochs ON personal_human_requests(source_registration_id,erased,source_key_id,source_key)");
 const jobColumns=db.pragma("table_info(personal_key_rotation)") as Array<{name:string}>;
 if(!jobColumns.some(column=>column.name==="cancel_requested"))db.exec("ALTER TABLE personal_key_rotation ADD COLUMN cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK(cancel_requested IN(0,1))");
 for(const [name,definition] of [["digest_cursor","TEXT"],["digest_inventory_complete","INTEGER NOT NULL DEFAULT 0 CHECK(digest_inventory_complete IN(0,1))"],["human_erased_cursor","TEXT"],["human_erased_complete","INTEGER NOT NULL DEFAULT 0 CHECK(human_erased_complete IN(0,1))"]])if(!jobColumns.some(column=>column.name===name))db.exec(`ALTER TABLE personal_key_rotation ADD COLUMN ${name} ${definition}`);
 const itemColumns=db.pragma("table_info(personal_key_rotation_items)") as Array<{name:string}>;
 if(!itemColumns.some(column=>column.name==="old_blob_id"))db.exec("ALTER TABLE personal_key_rotation_items ADD COLUMN old_blob_id TEXT");
 db.exec(`CREATE INDEX IF NOT EXISTS rotation_items_old_blob ON personal_key_rotation_items(job_id,old_blob_id) WHERE old_blob_id IS NOT NULL;
 CREATE INDEX IF NOT EXISTS rotation_items_new_blob ON personal_key_rotation_items(job_id,new_blob_id) WHERE new_blob_id IS NOT NULL;
 CREATE TRIGGER IF NOT EXISTS rotation_attachment_mapping_invalidated AFTER UPDATE OF old_blob_id,new_blob_id ON personal_key_rotation_items
 WHEN OLD.verified=1 AND EXISTS(SELECT 1 FROM personal_key_rotation j WHERE j.job_id=NEW.job_id AND j.phase IN('rewrap','verify')) AND (NEW.old_blob_id IS NOT OLD.old_blob_id OR NEW.new_blob_id IS NOT OLD.new_blob_id)
 BEGIN UPDATE personal_key_rotation_items SET verified=0 WHERE rowid=NEW.rowid; UPDATE personal_key_rotation SET verified_count=verified_count-1,revision=revision+1 WHERE job_id=NEW.job_id; END;`);
 if(!itemColumns.some(column=>column.name==="compacted"))db.exec("ALTER TABLE personal_key_rotation_items ADD COLUMN compacted INTEGER NOT NULL DEFAULT 0 CHECK(compacted IN(0,1))");
 const fileColumns=db.pragma("table_info(personal_key_rotation_files)") as Array<{name:string}>;
 if(!fileColumns.some(column=>column.name==="reverified"))db.exec("ALTER TABLE personal_key_rotation_files ADD COLUMN reverified INTEGER NOT NULL DEFAULT 0 CHECK(reverified IN(0,1))");
 const columns=db.pragma("table_info(personal_vault)") as Array<{name:string}>;
 if(!columns.some(column=>column.name==="active_key_id"))db.exec("ALTER TABLE personal_vault ADD COLUMN active_key_id TEXT NOT NULL DEFAULT 'vault-v1'");
 const sourceColumns=db.pragma("table_info(personal_sources)") as Array<{name:string}>;
 if(!sourceColumns.some(column=>column.name==="key_id"))db.exec("ALTER TABLE personal_sources ADD COLUMN key_id TEXT NOT NULL DEFAULT 'vault-v1'");
 db.exec(`
 CREATE INDEX IF NOT EXISTS rotation_items_unwrapped ON personal_key_rotation_items(job_id,item_type,object_id,object_revision) WHERE shadow_envelope IS NULL;
 CREATE INDEX IF NOT EXISTS rotation_items_unverified ON personal_key_rotation_items(job_id,item_type,object_id,object_revision) WHERE verified=0;
 CREATE INDEX IF NOT EXISTS rotation_items_uncompacted ON personal_key_rotation_items(job_id,item_type,object_id,object_revision) WHERE compacted=0;
 CREATE INDEX IF NOT EXISTS rotation_items_compacted_count ON personal_key_rotation_items(job_id,compacted);
 CREATE INDEX IF NOT EXISTS rotation_items_retained ON personal_key_rotation_items(job_id) WHERE source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL;
 CREATE INDEX IF NOT EXISTS rotation_items_unfinished ON personal_key_rotation_items(job_id) WHERE compacted=0 OR source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL;
 CREATE INDEX IF NOT EXISTS rotation_items_activation_pending ON personal_key_rotation_items(job_id) WHERE verified=0 OR shadow_envelope IS NULL;
 CREATE INDEX IF NOT EXISTS rotation_files_staged ON personal_key_rotation_files(job_id,verified,attachment_id,chunk_index);
 CREATE INDEX IF NOT EXISTS rotation_files_verified ON personal_key_rotation_files(job_id,reverified,attachment_id,chunk_index);
 CREATE INDEX IF NOT EXISTS rotation_files_activation_pending ON personal_key_rotation_files(job_id) WHERE verified=0 OR reverified=0;
 CREATE INDEX IF NOT EXISTS rotation_blob_outcome_counts ON personal_key_rotation_blob_outcomes(job_id,state);
 `);
}
/** Install only with the vault reader/writer integration. An old connection has no such function and fails closed. */
export function installPersonalRotationWriteGuards(db:Database.Database):void {
 for(const table of ["personal_objects","personal_record_versions","personal_sources"]){
  for(const operation of ["INSERT","UPDATE","DELETE"]){
   let allowed="0";
   if(operation==="UPDATE"&&table!=="personal_sources"){
    const history=table==="personal_record_versions",same=history?"NEW.record_id=OLD.record_id AND NEW.revision=OLD.revision AND NEW.space_id=OLD.space_id AND NEW.recorded_at=OLD.recorded_at AND NEW.evidence_kind=OLD.evidence_kind AND NEW.first_revision=OLD.first_revision AND NEW.erased_at IS OLD.erased_at":"NEW.id=OLD.id AND NEW.kind=OLD.kind AND NEW.space_id=OLD.space_id AND NEW.revision=OLD.revision AND NEW.state=OLD.state AND NEW.created_at=OLD.created_at AND NEW.updated_at=OLD.updated_at";
    allowed=`anyvia_personal_rotation_write_authorized()=1 AND ${same} AND (EXISTS(SELECT 1 FROM personal_key_rotation j JOIN personal_key_rotation_items i ON i.job_id=j.job_id WHERE j.phase='retire' AND i.item_type='${history?"history":"object"}' AND i.object_id=OLD.${history?"record_id":"id"} AND i.object_revision=OLD.revision AND i.source_envelope=OLD.envelope AND i.shadow_envelope=NEW.envelope AND i.verified=1 AND i.compacted=0)${history?'':" OR EXISTS(SELECT 1 FROM personal_key_rotation_repairs r JOIN personal_key_rotation j ON j.job_id=r.job_id WHERE j.phase='retire' AND r.attachment_id=OLD.id AND r.current_envelope=OLD.envelope AND r.envelope=NEW.envelope)"})`;
   }
   db.exec(`DROP TRIGGER IF EXISTS ${table}_rotation_guard_${operation.toLowerCase()}; CREATE TRIGGER ${table}_rotation_guard_${operation.toLowerCase()} BEFORE ${operation} ON ${table} BEGIN
    SELECT CASE WHEN EXISTS(SELECT 1 FROM personal_key_rotation WHERE phase IN('prepare','rewrap','verify','activate','retire')) AND NOT (${allowed}) THEN RAISE(ABORT,'personal key rotation maintenance') END;
    SELECT CASE WHEN COALESCE(anyvia_personal_writer_key_id(),'') != COALESCE((SELECT active_key_id FROM personal_vault WHERE singleton=1),'') THEN RAISE(ABORT,'personal writer key generation mismatch') END;
   END;`);
  }
 }
 // Existing no-revival identity triggers keep their full original checks, except exact verified
 // maintenance-only digest substitutions. Every other column must be bit-identical.
 for(const [table,trigger,kind,key,column] of [
  ["personal_cases","personal_cases_no_resurrection","case","id","input_digest"],
  ["personal_obligations","personal_obligation_no_revival","obligation","id","input_digest"],
  ["personal_mandates","personal_mandate_identity","mandate","id","input_digest"],
  ["personal_human_requests","personal_human_identity","human","id","source_key"]
 ] as const){
  const original=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(trigger) as {sql:string}|undefined;
  if(!original||original.sql.includes("anyvia_personal_rotation_write_authorized"))continue;
  const match=/^(.*?\bWHEN\b)(.*?)(\bBEGIN\b.*)$/s.exec(original.sql);if(!match)throw new Error("Cannot preserve immutable identity trigger");
  const columns=db.pragma(`table_info(${table})`) as Array<{name:string}>;
  const unchanged=columns.filter(c=>c.name!==column&&(kind!=="human"||c.name!=="source_key_id")).map(c=>`NEW."${c.name}" IS OLD."${c.name}"`).join(" AND ");
  const permit=`anyvia_personal_rotation_write_authorized()=1 AND ${unchanged} AND EXISTS(SELECT 1 FROM personal_key_rotation j JOIN personal_key_rotation_digests d ON d.job_id=j.job_id WHERE j.phase='retire' AND d.kind='${kind}' AND d.id=OLD.${key} AND d.source_digest=OLD.${column} AND d.shadow_digest=NEW.${column} AND d.compacted=0 AND d.verified=1${kind==="human"?" AND NEW.source_key_id=j.new_key_id":""})`;
  db.exec(`DROP TRIGGER ${trigger}; ${match[1]} (${match[2]}${kind==="human"?" OR NEW.source_key_id!=OLD.source_key_id":""}) AND NOT (${permit}) ${match[3]}`);
 }
 // Preserve exact erasure rule; add only byte-for-byte verified shadow substitution under the internal permit.
 db.exec(`DROP TRIGGER IF EXISTS personal_history_immutable; CREATE TRIGGER personal_history_immutable BEFORE UPDATE ON personal_record_versions
 WHEN NOT ((OLD.envelope!='' AND OLD.erased_at IS NULL AND NEW.envelope='' AND NEW.erased_at IS NOT NULL
  AND typeof(NEW.erased_at)='integer' AND NEW.erased_at>=0 AND NEW.record_id=OLD.record_id AND NEW.revision=OLD.revision AND NEW.space_id=OLD.space_id
  AND NEW.recorded_at=OLD.recorded_at AND NEW.evidence_kind=OLD.evidence_kind AND NEW.first_revision=OLD.first_revision)
 OR (anyvia_personal_rotation_write_authorized()=1 AND NEW.record_id=OLD.record_id AND NEW.revision=OLD.revision AND NEW.space_id=OLD.space_id
  AND NEW.recorded_at=OLD.recorded_at AND NEW.evidence_kind=OLD.evidence_kind AND NEW.first_revision=OLD.first_revision AND NEW.erased_at IS OLD.erased_at
  AND EXISTS(SELECT 1 FROM personal_key_rotation j JOIN personal_key_rotation_items i ON i.job_id=j.job_id WHERE j.phase='retire' AND i.item_type='history'
   AND i.object_id=OLD.record_id AND i.object_revision=OLD.revision AND i.source_envelope=OLD.envelope AND i.shadow_envelope=NEW.envelope AND i.verified=1 AND i.compacted=0)))
 BEGIN SELECT RAISE(ABORT,'immutable personal history'); END;`);
 db.exec(`CREATE TRIGGER IF NOT EXISTS personal_backup_rotation_guard BEFORE INSERT ON personal_attachment_pins BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM personal_key_rotation WHERE phase IN('prepare','rewrap','verify','activate','retire')) THEN RAISE(ABORT,'backup blocked by personal key rotation') END;
 END;`);
}
export function assertNoPersonalRotation(db:Database.Database):void {
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_key_rotation'").get())return;
 if(db.prepare("SELECT 1 FROM personal_key_rotation WHERE phase IN('prepare','rewrap','verify','activate','retire')").get())throw new Error("Personal key rotation maintenance: operation unavailable");
}
