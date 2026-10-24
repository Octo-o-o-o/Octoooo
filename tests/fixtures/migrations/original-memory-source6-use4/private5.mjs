import { HostError } from "@anyvia/contracts/host";
import { assertPersonalIntegrationMemoryUseSchema } from "./schema.mjs";
function migratePersonalPrivateMemoryUses(db) {
  db.transaction(() => {
    const versions = db.prepare("SELECT version FROM personal_recovery_source_versions ORDER BY version").all();
    if (![4, 5].includes(versions.length) || versions.some((row, index) => row.version !== index + 1)) throw new HostError("RESTORE_QUARANTINED");
    if (versions.length === 5) {
      assertPersonalIntegrationMemoryUseSchema(db, 3);
      return;
    }
    assertPersonalIntegrationMemoryUseSchema(db, 2);
    db.exec("DROP TABLE personal_integration_memory_use_version;CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=3));INSERT INTO personal_integration_memory_use_version VALUES(3)");
    db.exec("INSERT INTO personal_recovery_source_versions VALUES(5,CAST(strftime('%s','now') AS INTEGER)*1000)");
  }).immediate();
}
export {
  migratePersonalPrivateMemoryUses
};
