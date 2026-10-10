import {migratePersonalMandateResponses} from "./personal-mandate-response-schema.js";
import type Database from "better-sqlite3";

/** Invoke at the end of migratePersonalSchema, after original Mandate tables.
 * Add personal_mandate_activations encrypted_reference/retain to the registry.
 * No missing legacy descriptor is fabricated or made executable. */
export function migrateMandateReviewSchema(db: Database.Database): void {
  db.transaction(() => {
    migratePersonalMandateResponses(db);
    const installed = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='personal_mandate_content_update'").get();
    db.exec(`
      CREATE TABLE IF NOT EXISTS personal_mandate_activations (
        id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=1),
        object_id TEXT NOT NULL UNIQUE, PRIMARY KEY(id,revision)
      );
      CREATE INDEX IF NOT EXISTS personal_mandate_case_visibility ON personal_mandates(space_id,case_id,erased,id);
      CREATE TRIGGER IF NOT EXISTS personal_mandate_sequence_bounds BEFORE UPDATE ON personal_mandate_state
      WHEN NEW.sequence<OLD.sequence OR NEW.sequence>9007199254740991 OR typeof(NEW.sequence)!='integer'
      BEGIN SELECT RAISE(ABORT,'mandate sequence invalid'); END;
    `);
    for (const table of ["personal_mandate_versions", "personal_mandate_activations"]) {
      for (const operation of ["INSERT", "UPDATE", "DELETE"])
        db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_${operation.toLowerCase()} AFTER ${operation} ON ${table}
          BEGIN UPDATE personal_mandate_state SET sequence=sequence+1 WHERE singleton=1; END;`);
    }
    const prefix = (side: string) => `(${side}.id GLOB 'mandate:*' OR ${side}.id GLOB 'case-revision:mandate:*' OR ${side}.id GLOB 'case-revision:mandate-activation:*')`;
    for (const operation of ["INSERT", "UPDATE", "DELETE"]) {
      const predicate = operation === "INSERT" ? prefix("NEW") : operation === "DELETE" ? prefix("OLD") : `${prefix("OLD")} OR ${prefix("NEW")}`;
      db.exec(`CREATE TRIGGER IF NOT EXISTS personal_mandate_content_${operation.toLowerCase()} AFTER ${operation} ON personal_objects WHEN ${predicate}
        BEGIN UPDATE personal_mandate_state SET sequence=sequence+1 WHERE singleton=1; END;`);
    }
    // Strict suffix prevents id=a from matching id=a:b; no LIKE wildcard expansion.
    const history = (prefix: string) => `(substr(o.id,1,length('${prefix}'||m.id||':'))='${prefix}'||m.id||':'
      AND substr(o.id,length('${prefix}'||m.id||':')+1)!=''
      AND substr(o.id,length('${prefix}'||m.id||':')+1) NOT GLOB '*[^0-9]*'
      AND substr(o.id,length('${prefix}'||m.id||':')+1,1) BETWEEN '1' AND '9')`;
    db.exec(`DROP TRIGGER IF EXISTS personal_case_mandates_erased;
      CREATE TRIGGER personal_case_mandates_erased BEFORE UPDATE OF state ON personal_cases
      WHEN NEW.state='deleted' AND (
        EXISTS(SELECT 1 FROM personal_mandates WHERE case_id=OLD.id AND erased=0)
        OR EXISTS(SELECT 1 FROM personal_mandates m JOIN personal_objects o
          ON o.id=m.object_id OR o.id='mandate:'||m.id OR ${history("case-revision:mandate:")} OR ${history("case-revision:mandate-activation:")}
          WHERE m.case_id=OLD.id AND o.envelope!='')
        OR EXISTS(SELECT 1 FROM personal_mandate_versions v JOIN personal_mandates m ON m.id=v.id JOIN personal_objects o ON o.id=v.object_id WHERE m.case_id=OLD.id AND o.envelope!='')
        OR EXISTS(SELECT 1 FROM personal_mandate_activations v JOIN personal_mandates m ON m.id=v.id JOIN personal_objects o ON o.id=v.object_id WHERE m.case_id=OLD.id AND o.envelope!='')
      ) BEGIN SELECT RAISE(ABORT,'mandate current/history/activation erasure required'); END;
    `);
    if (!installed) db.prepare("UPDATE personal_mandate_state SET sequence=sequence+1 WHERE singleton=1").run();
  }).immediate();
}
