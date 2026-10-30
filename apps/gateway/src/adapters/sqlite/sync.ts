import type { PresentationCap } from "@anyvia/contracts/types";
import type { Store } from "../../store.js";
import type { SyncKind, SyncChange, SyncItem } from "@anyvia/contracts/sync-types";
import type { SyncRepository } from "../../modules/sync/ports/repository.js";
import type { CursorRow, SnapshotRow } from "../../modules/sync/domain/records.js";
export class SqliteSyncRepository implements SyncRepository {
  constructor(private readonly store: Store) {
    store.database.exec(`
      CREATE TABLE IF NOT EXISTS sync_changes (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, operation TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_timed_projections (
        kind TEXT NOT NULL, id TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(kind,id)
      );
      CREATE TABLE IF NOT EXISTS sync_snapshots (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
        watermark INTEGER NOT NULL, items_json TEXT NOT NULL, expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_cursors (
        token TEXT PRIMARY KEY, device_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
        kind TEXT NOT NULL, snapshot_id TEXT, position INTEGER NOT NULL, expires_at TEXT NOT NULL, visible_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_authorization_revision (singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL);
      INSERT OR IGNORE INTO sync_authorization_revision VALUES (1,0);
      CREATE TABLE IF NOT EXISTS sync_snapshot_proofs (id TEXT PRIMARY KEY, item_count INTEGER NOT NULL, authorization_revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sync_snapshot_authorities (id TEXT PRIMARY KEY, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sync_snapshot_items (snapshot_id TEXT NOT NULL, ordinal INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, item_json TEXT NOT NULL, cap TEXT, PRIMARY KEY(snapshot_id,ordinal));
      CREATE TABLE IF NOT EXISTS sync_policy_revision (singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL);
      INSERT OR IGNORE INTO sync_policy_revision VALUES (1,0);
      CREATE TABLE IF NOT EXISTS sync_cursor_authorities (token TEXT PRIMARY KEY, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sync_cursor_proofs (token TEXT PRIMARY KEY, revision INTEGER NOT NULL, watermark INTEGER NOT NULL);
      DROP TRIGGER IF EXISTS sync_snapshot_cleanup;
      CREATE TRIGGER sync_snapshot_cleanup AFTER DELETE ON sync_snapshots BEGIN
        DELETE FROM sync_snapshot_items WHERE snapshot_id=OLD.id;
        DELETE FROM sync_snapshot_proofs WHERE id=OLD.id;
        DELETE FROM sync_snapshot_authorities WHERE id=OLD.id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_cursor_cleanup AFTER DELETE ON sync_cursors BEGIN DELETE FROM sync_cursor_proofs WHERE token=OLD.token; DELETE FROM sync_cursor_authorities WHERE token=OLD.token; END;
      CREATE INDEX IF NOT EXISTS sync_snapshots_expiry ON sync_snapshots(expires_at);
      CREATE INDEX IF NOT EXISTS sync_cursors_expiry ON sync_cursors(expires_at);
      CREATE INDEX IF NOT EXISTS sync_cursors_delta_position ON sync_cursors(position) WHERE kind='delta';
    `);
    // Every mutable dependency of cap/project, including raw SQL and migration writes.
    // Missing tables must fail startup instead of installing an incomplete proof.
    for (const table of ["activities", "devices", "query_authorizations", "legacy_object_grants", "activity_creation_order", "management_switches"]) {
      for (const operation of ["INSERT", "UPDATE", "DELETE"]) store.database.exec(`
        CREATE TRIGGER IF NOT EXISTS sync_proof_${table}_${operation} AFTER ${operation} ON ${table}
        BEGIN UPDATE sync_authorization_revision SET revision=revision+1 WHERE singleton=1; END;`);
    }
    for (const table of ["devices", "query_authorizations", "legacy_object_grants", "management_switches", "activity_creation_order"]) {
      for (const operation of ["INSERT", "UPDATE", "DELETE"]) {
        if (table === "activity_creation_order" && operation === "INSERT") continue;
        const ref = operation === "DELETE" ? "OLD" : "NEW";
        if (table === "legacy_object_grants" || table === "activity_creation_order") {
          // Object-specific authority changes belong to the delta log. This also
          // covers captureLegacy on new activity without resetting every snapshot.
          store.database.exec(`DROP TRIGGER IF EXISTS sync_policy_${table}_${operation};
            CREATE TRIGGER sync_policy_${table}_${operation} AFTER ${operation} ON ${table}
            WHEN EXISTS(SELECT 1 FROM activities WHERE id=${ref}.activity_id)
            BEGIN INSERT INTO sync_changes(kind,id,operation) VALUES ('activity',${ref}.activity_id,'upsert');
            ${operation === "UPDATE" ? "INSERT INTO sync_changes(kind,id,operation) SELECT 'activity',OLD.activity_id,'upsert' WHERE OLD.activity_id IS NOT NEW.activity_id AND EXISTS(SELECT 1 FROM activities WHERE id=OLD.activity_id);" : ""} END;`);
          continue;
        }
        // A deleted activity is removed by its change-log entry, not a policy reset.
        const when = table === "devices" && operation === "UPDATE"
          ? "WHEN " + ["token_hash", "scopes", "revoked_at", "presentation_cap", "auth_class", "occasion", "target", "form_factor", "protocol_version", "capabilities"].map(column => `OLD.${column} IS NOT NEW.${column}`).join(" OR ")
          : (table === "legacy_object_grants" || table === "activity_creation_order") && operation === "DELETE"
            ? `WHEN EXISTS(SELECT 1 FROM activities WHERE id=${ref}.activity_id)` : "";
        store.database.exec(`CREATE TRIGGER IF NOT EXISTS sync_policy_${table}_${operation} AFTER ${operation} ON ${table} ${when}
          BEGIN UPDATE sync_policy_revision SET revision=revision+1 WHERE singleton=1; END;`);
      }
    }
    for (const [table, kind, key] of [["activities", "activity", "id"], ["deliveries", "activity", "activity_id"],
      ["source_current", "source", "source_key"], ["usage_observations", "usage", "key"]] as const) {
      for (const operation of ["INSERT", "UPDATE", "DELETE"] as const) {
        const ref = operation === "DELETE" ? "OLD" : "NEW";
        const action = operation === "DELETE" && table !== "deliveries" ? "remove" : "upsert";
        store.database.exec(`CREATE TRIGGER IF NOT EXISTS sync_${table}_${operation} AFTER ${operation} ON ${table}
          BEGIN INSERT INTO sync_changes(kind,id,operation) VALUES ('${kind}',${ref}.${key},'${action}'); END;`);
      }
    }

  }
  listActivities(includeTerminal: boolean) { return this.store.listActivities(includeTerminal); }
  getDevice(id: string) { return this.store.getDevice(id); }
  getActivity(id: string) { return this.store.getActivity(id); }
  runInTransaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  timedProjections() { return this.store.prepareStatement("SELECT kind,id,digest FROM sync_timed_projections").all() as Array<{ kind: SyncKind; id: string; digest: string }>; }
  upsertTimedProjection(kind: SyncKind, id: string, digest: string): void {
    this.store.prepareStatement("INSERT INTO sync_changes(kind,id,operation) VALUES (?,?,'upsert')").run(kind,id);
    this.store.prepareStatement("INSERT INTO sync_timed_projections VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET digest=excluded.digest").run(kind,id,digest);
  }
  removeTimedProjection(kind: SyncKind, id: string): void {
    this.store.prepareStatement("INSERT INTO sync_changes(kind,id,operation) VALUES (?,?,'remove')").run(kind,id);
    this.store.prepareStatement("DELETE FROM sync_timed_projections WHERE kind=? AND id=?").run(kind,id);
  }
  watermark(): number { return (this.store.prepareStatement("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='sync_changes'),0) AS n").get() as { n: number }).n; }
  prune(now: string): void {
    this.store.prepareStatement("DELETE FROM sync_snapshots WHERE expires_at<=?").run(now);
    this.store.prepareStatement("DELETE FROM sync_cursors WHERE expires_at<=?").run(now);
    // Live cursors/snapshots retain their remaining log; sqlite_sequence stays monotonic after pruning.
    const floor = this.store.prepareStatement(`SELECT min(n) AS n FROM (
      SELECT min(position) AS n FROM sync_cursors WHERE kind='delta'
      UNION ALL SELECT min(watermark) AS n FROM sync_snapshots)`).get() as { n: number | null };
    this.store.prepareStatement("DELETE FROM sync_changes WHERE sequence<=?").run(floor.n ?? this.watermark());
  }
  insertCursor(row: CursorRow): void { this.store.prepareStatement("INSERT INTO sync_cursors VALUES (?,?,?,?,?,?,?,?)").run(row.token,row.device_id,row.fingerprint,row.kind,row.snapshot_id,row.position,row.expires_at,row.visible_json); this.store.prepareStatement("INSERT INTO sync_cursor_authorities VALUES (?,?)").run(row.token,this.policyRevision()); }
  cursor(token: string) { return this.store.prepareStatement("SELECT token,device_id,fingerprint,kind,snapshot_id,position,expires_at,'[]' AS visible_json FROM sync_cursors WHERE token=?").get(token) as CursorRow | undefined; }
  policyRevision(): number { return (this.store.prepareStatement("SELECT revision FROM sync_policy_revision WHERE singleton=1").get() as { revision: number }).revision; }
  cursorPolicy(token: string): number | undefined { return (this.store.prepareStatement("SELECT revision FROM sync_cursor_authorities WHERE token=?").get(token) as { revision: number } | undefined)?.revision; }
  cursorVisible(token: string): string { return (this.store.prepareStatement("SELECT visible_json FROM sync_cursors WHERE token=?").get(token) as { visible_json: string }).visible_json; }
  authorizationRevision(): number { return (this.store.prepareStatement("SELECT revision FROM sync_authorization_revision WHERE singleton=1").get() as { revision: number }).revision; }
  cursorProof(token: string) { return this.store.prepareStatement("SELECT revision,watermark FROM sync_cursor_proofs WHERE token=?").get(token) as { revision: number; watermark: number } | undefined; }
  proveCursor(token: string, revision: number, watermark: number): void {
    this.store.prepareStatement("INSERT INTO sync_cursor_proofs VALUES (?,?,?) ON CONFLICT(token) DO UPDATE SET revision=excluded.revision,watermark=excluded.watermark").run(token,revision,watermark);
  }
  snapshot(id: string | null) { return this.store.prepareStatement(`SELECT s.id,s.device_id,s.fingerprint,s.watermark,s.expires_at,
    '[]' AS items_json,p.item_count,p.authorization_revision,a.revision AS policy_revision FROM sync_snapshots s LEFT JOIN sync_snapshot_proofs p ON p.id=s.id LEFT JOIN sync_snapshot_authorities a ON a.id=s.id WHERE s.id=?`).get(id) as SnapshotRow | undefined; }
  insertSnapshot(row: SnapshotRow, items: Array<{ item: SyncItem; cap: PresentationCap | null }>): void {
    this.store.prepareStatement("INSERT INTO sync_snapshots VALUES (?,?,?,?,?,?)").run(row.id,row.device_id,row.fingerprint,row.watermark,row.items_json,row.expires_at);
    const insert = this.store.prepareStatement("INSERT INTO sync_snapshot_items VALUES (?,?,?,?,?,?)");
    items.forEach(({ item, cap }, ordinal) => insert.run(row.id,ordinal,item.kind,item.id,JSON.stringify(item),cap));
    this.store.prepareStatement("INSERT INTO sync_snapshot_proofs VALUES (?,?,?)").run(row.id,items.length,this.authorizationRevision());
    this.store.prepareStatement("INSERT INTO sync_snapshot_authorities VALUES (?,?)").run(row.id,this.policyRevision());
  }
  snapshotItems(id: string, offset = 0, limit = -1): Array<{ item: SyncItem; cap: PresentationCap | null }> {
    const rows = this.store.prepareStatement("SELECT item_json,cap FROM sync_snapshot_items WHERE snapshot_id=? AND ordinal>=? ORDER BY ordinal LIMIT ?").all(id,offset,limit) as Array<{ item_json: string; cap: PresentationCap | null }>;
    return rows.map(row => ({ item: JSON.parse(row.item_json) as SyncItem, cap: row.cap }));
  }
  snapshotKeys(id: string): string[] { return (this.store.prepareStatement("SELECT kind,id FROM sync_snapshot_items WHERE snapshot_id=? ORDER BY ordinal").all(id) as Array<{ kind: string; id: string }>).map(row => `${row.kind}:${row.id}`); }
  verifySnapshot(id: string, revision: number): void { this.store.prepareStatement("UPDATE sync_snapshot_proofs SET authorization_revision=? WHERE id=?").run(revision,id); }
  changes(position: number, limit: number) { return this.store.prepareStatement("SELECT sequence,kind,id,operation FROM sync_changes WHERE sequence>? ORDER BY sequence LIMIT ?").all(position,limit) as SyncChange[]; }
}
