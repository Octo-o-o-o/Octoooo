import type { Store } from "../../store.js";
import type { AuthorizationRepository } from "../../modules/authorization/ports/repository.js";
import type { AuthorizationRow } from "../../modules/authorization/domain/grant.js";
import type { DeviceScope, PresentationCap } from "@anyvia/contracts/types";
export class SqliteAuthorizationRepository implements AuthorizationRepository {
  constructor(private readonly store: Store) {
    store.database.exec(`
      CREATE TABLE IF NOT EXISTS activity_creation_order (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, activity_id TEXT NOT NULL UNIQUE
      );
      INSERT OR IGNORE INTO activity_creation_order(activity_id) SELECT id FROM activities ORDER BY rowid;
      CREATE TRIGGER IF NOT EXISTS authorization_activity_created AFTER INSERT ON activities
      BEGIN
        INSERT INTO activity_creation_order(activity_id) VALUES (NEW.id);
      END;
      CREATE TRIGGER IF NOT EXISTS authorization_activity_deleted AFTER DELETE ON activities
      BEGIN
        DELETE FROM activity_creation_order WHERE activity_id=OLD.id;
        DELETE FROM legacy_object_grants WHERE activity_id=OLD.id;
      END;
      CREATE TABLE IF NOT EXISTS query_authorizations (
        device_id TEXT PRIMARY KEY REFERENCES devices(id),
        binding_id TEXT NOT NULL,
        authorization_started_at TEXT NOT NULL,
        generation INTEGER NOT NULL,
        mode TEXT NOT NULL,
        grant_json TEXT NOT NULL,
        since_activity_sequence INTEGER NOT NULL,
        parent_id TEXT,
        parent_binding_id TEXT
      );
      CREATE TABLE IF NOT EXISTS legacy_object_grants (
        binding_id TEXT NOT NULL, activity_id TEXT NOT NULL,
        presentation TEXT NOT NULL, PRIMARY KEY(binding_id, activity_id)
      );
      CREATE TABLE IF NOT EXISTS authorization_audit (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL,
        binding_id TEXT NOT NULL, generation INTEGER NOT NULL,
        operation TEXT NOT NULL, grant_json TEXT NOT NULL, occurred_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS management_switches (
        kind TEXT NOT NULL, id TEXT NOT NULL, enabled INTEGER NOT NULL,
        PRIMARY KEY(kind,id)
      );
      CREATE TABLE IF NOT EXISTS management_audit (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL,
        change_json TEXT NOT NULL, occurred_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS management_audit_entity ON management_audit(kind,id,sequence);
    `);
  }
  listDevices() { return this.store.listDevices(); }
  getDevice(id: string) { return this.store.getDevice(id); }
  listActivities(includeTerminal: boolean) { return this.store.listActivities(includeTerminal); }
  authorizationStartedAt(id: string) { return this.store.authorizationStartedAt(id); }
  setDeviceScopes(id: string, scopes: DeviceScope[]) { return this.store.setDeviceScopes(id, scopes); }
  runInTransaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  maximumSequence(): number { return (this.store.prepareStatement("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='activity_creation_order'),0) AS n").get() as { n: number }).n; }
  sequence(id: string): number { return (this.store.prepareStatement("SELECT sequence AS n FROM activity_creation_order WHERE activity_id=?").get(id) as { n: number } | undefined)?.n ?? 0; }
  row(id: string): AuthorizationRow | null { return this.store.prepareStatement("SELECT * FROM query_authorizations WHERE device_id = ?").get(id) as AuthorizationRow | undefined ?? null; }
  audit(row: AuthorizationRow, operation: string, at: string): void {
    this.store.prepareStatement("INSERT INTO authorization_audit (device_id,binding_id,generation,operation,grant_json,occurred_at) VALUES (?,?,?,?,?,?)").run(row.device_id,row.binding_id,row.generation,operation,row.grant_json,at);
  }
  insertLegacy(id: string, binding: string, started: string, generation: number, grant: string, sequence: number): void {
    this.store.prepareStatement("INSERT INTO query_authorizations VALUES (?,?,?,?,'legacy',?,?,NULL,NULL)").run(id,binding,started,generation,grant,sequence);
  }
  clearLegacy(binding: string): void { this.store.prepareStatement("DELETE FROM legacy_object_grants WHERE binding_id=?").run(binding); }
  deleteBinding(id: string): void { this.store.prepareStatement("DELETE FROM query_authorizations WHERE device_id=?").run(id); }
  clearDeviceSwitch(id: string): void { this.store.prepareStatement("DELETE FROM management_switches WHERE kind='device' AND id=?").run(id); }
  captureLegacy(binding: string, activity: string, cap: PresentationCap): void { this.store.prepareStatement("INSERT OR IGNORE INTO legacy_object_grants VALUES (?,?,?)").run(binding,activity,cap); }
  replaceGrant(id: string, grant: string, sequence: number): void { this.store.prepareStatement("UPDATE query_authorizations SET mode='explicit',grant_json=?,since_activity_sequence=?,generation=generation+1 WHERE device_id=?").run(grant,sequence,id); }
  bindParent(child: string, parent: string, binding: string): void { this.store.prepareStatement("UPDATE query_authorizations SET parent_id=?,parent_binding_id=?,generation=generation+1 WHERE device_id=?").run(parent,binding,child); }
  enabled(kind: "device" | "source", id: string): boolean { return (this.store.prepareStatement("SELECT enabled FROM management_switches WHERE kind=? AND id=?").get(kind,id) as { enabled: number } | undefined)?.enabled !== 0; }
  managementRevision(kind: "device" | "source", id: string): number { return (this.store.prepareStatement("SELECT COALESCE(MAX(sequence),0) AS revision FROM management_audit WHERE kind=? AND id=?").get(kind,id) as { revision: number }).revision; }
  bumpGeneration(id: string): void { this.store.prepareStatement("UPDATE query_authorizations SET generation=generation+1 WHERE device_id=?").run(id); }
  setEnabled(kind: "device" | "source", id: string, enabled: boolean): void { this.store.prepareStatement("INSERT INTO management_switches VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET enabled=excluded.enabled").run(kind,id,enabled?1:0); }
  recordManagement(kind: "device" | "source", id: string, change: string, at: string): void { this.store.prepareStatement("INSERT INTO management_audit(kind,id,change_json,occurred_at) VALUES (?,?,?,?)").run(kind,id,change,at); }
  legacyPresentation(binding: string, activity: string) { return this.store.prepareStatement("SELECT presentation FROM legacy_object_grants WHERE binding_id=? AND activity_id=?").get(binding,activity) as { presentation: PresentationCap } | undefined; }
}
