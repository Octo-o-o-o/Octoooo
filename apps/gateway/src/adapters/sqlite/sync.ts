import type { Store } from "../../store.js";
import type { SyncKind, SyncChange } from "@anyvia/contracts/sync-types";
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
      CREATE INDEX IF NOT EXISTS sync_snapshots_expiry ON sync_snapshots(expires_at);
      CREATE INDEX IF NOT EXISTS sync_cursors_expiry ON sync_cursors(expires_at);
      CREATE INDEX IF NOT EXISTS sync_cursors_delta_position ON sync_cursors(position) WHERE kind='delta';
    `);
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
  insertCursor(row: CursorRow): void { this.store.prepareStatement("INSERT INTO sync_cursors VALUES (?,?,?,?,?,?,?,?)").run(row.token,row.device_id,row.fingerprint,row.kind,row.snapshot_id,row.position,row.expires_at,row.visible_json); }
  cursor(token: string) { return this.store.prepareStatement("SELECT * FROM sync_cursors WHERE token=?").get(token) as CursorRow | undefined; }
  snapshot(id: string | null) { return this.store.prepareStatement("SELECT * FROM sync_snapshots WHERE id=?").get(id) as SnapshotRow | undefined; }
  insertSnapshot(row: SnapshotRow): void { this.store.prepareStatement("INSERT INTO sync_snapshots VALUES (?,?,?,?,?,?)").run(row.id,row.device_id,row.fingerprint,row.watermark,row.items_json,row.expires_at); }
  changes(position: number, limit: number) { return this.store.prepareStatement("SELECT sequence,kind,id,operation FROM sync_changes WHERE sequence>? ORDER BY sequence LIMIT ?").all(position,limit) as SyncChange[]; }
}
