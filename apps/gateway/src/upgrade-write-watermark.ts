import {createHash} from "node:crypto";
import type Database from "better-sqlite3";

const table = "anyvia_upgrade_write_watermark";
const prefix = "anyvia_upgrade_watch_";
const quote = (value:string) => '"'+value.replaceAll('"','""')+'"';
/** Only the existing isolated backup-restore transaction calls this. A copied
 * local upgrade journal binding cannot authorize a different restored node.
 * Domain quarantine remains mandatory in that same outer transaction. */
export function detachRestoredUpgradeWatermark(db:Database.Database):number {
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table))return 0;
  if(!db.inTransaction)throw Error("Upgrade restore detachment requires quarantine transaction");
  const count=(db.prepare(`SELECT count(*) AS n FROM ${quote(table)}`).get() as {n:number}).n;
  const triggers=db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' ORDER BY name").all() as {name:string}[];
  for(const trigger of triggers)if(trigger.name.startsWith(prefix))db.exec(`DROP TRIGGER ${quote(trigger.name)}`);
  db.exec(`DROP TABLE ${quote(table)}`);return count;
}
const digest = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface UpgradeWriteCheckpoint { operationId:string; sequence:number; schemaVersion:number; schemaDigest:string; }
function schema(db:Database.Database) {
  return db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE substr(name,1,7) != 'sqlite_' ORDER BY type,name").all();
}
function version(db:Database.Database):number {
  const value=db.pragma("schema_version",{simple:true});
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0)throw Error("Upgrade schema identity unavailable");
  return value;
}
/** Conservatively records every persistent row mutation after migration.
 * Caller retains the returned checkpoint in its independent durable journal.
 * It is not an authorization, migration runner or proof of stopped writers. */
export function installUpgradeWriteWatermark(db:Database.Database,operationId:string):UpgradeWriteCheckpoint {
  if(!/^[a-f0-9-]{36}$/u.test(operationId))throw Error("Invalid upgrade operation identity");
  return db.transaction(()=>{
    const rows=db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND substr(name,1,7) != 'sqlite_' ORDER BY name").all() as Array<{name:string;sql:string}>;
    if(rows.length>2000||rows.some(row=>row.name===table||row.name.startsWith(prefix)||/^CREATE\s+VIRTUAL\s+TABLE/iu.test(row.sql)))throw Error("Unsupported or already watched upgrade schema");
    db.exec(`CREATE TABLE ${quote(table)}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),operation_id TEXT NOT NULL,sequence INTEGER NOT NULL CHECK(sequence>=0));`);
    db.prepare(`INSERT INTO ${quote(table)} VALUES(1,?,0)`).run(operationId);
    for(const row of rows)for(const action of ["INSERT","UPDATE","DELETE"] as const){
      const name=prefix+digest([row.name,action]);
      db.exec(`CREATE TRIGGER ${quote(name)} AFTER ${action} ON ${quote(row.name)} BEGIN
        SELECT CASE WHEN (SELECT count(*) FROM ${quote(table)} WHERE singleton=1 AND operation_id='${operationId}' AND sequence BETWEEN 0 AND 9007199254740990) != 1 THEN RAISE(ABORT,'Upgrade write watermark unavailable') END;
        UPDATE ${quote(table)} SET sequence=sequence+1 WHERE singleton=1;
      END;`);
    }
    return {operationId,sequence:0,schemaVersion:version(db),schemaDigest:digest(schema(db))};
  }).immediate();
}
/** Consistent-read assessment; DDL, removed guards or damaged state refuse the
 * clean branch. A changed sequence never selects an older database by itself. */
export function inspectUpgradeWrites(db:Database.Database,expected:UpgradeWriteCheckpoint):"unchanged"|"changed" {
  return db.transaction(()=>{
    if(!Number.isSafeInteger(expected.sequence)||expected.sequence<0||version(db)!==expected.schemaVersion||digest(schema(db))!==expected.schemaDigest)throw Error("Upgrade write coverage changed");
    const row=db.prepare(`SELECT operation_id,sequence FROM ${quote(table)} WHERE singleton=1`).get() as {operation_id:string;sequence:number}|undefined;
    if(!row||row.operation_id!==expected.operationId||!Number.isSafeInteger(row.sequence)||row.sequence<expected.sequence)throw Error("Upgrade write watermark damaged or stale");
    return row.sequence===expected.sequence?"unchanged":"changed";
  })();
}
