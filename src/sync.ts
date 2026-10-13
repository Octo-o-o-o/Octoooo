import { createHash, randomUUID } from "node:crypto";
import { ClientError } from "./client-error.js";
import type { QueryAuthorization } from "./authorization.js";
import type { SourceObservations } from "./source-observations.js";
import { sourceIdentityKey } from "./source-observations.js";
import { usageKey, type UsageFacts } from "./usage-facts.js";
import type { Store } from "./store.js";
import type { Activity } from "./types.js";

export type SyncKind = "activity" | "source" | "usage";
export interface SyncItem { kind: SyncKind; id: string; value: unknown }
export interface SyncChange { sequence: number; kind: SyncKind; id: string; operation: "upsert" | "remove"; value?: unknown }
export interface SnapshotPage {
  schema_version: "1.2.0"; snapshot_id: string; authorization: string; watermark: number;
  offset: number; total: number; items: SyncItem[]; complete: boolean;
  next_page: string | null; cursor: string | null; expires_at: string;
}
export interface DeltaPage {
  schema_version: "1.2.0"; authorization: string; from: number; through: number;
  changes: SyncChange[]; cursor: string; has_more: boolean;
}
interface CursorRow {
  token: string; device_id: string; fingerprint: string; kind: "snapshot" | "delta";
  snapshot_id: string | null; position: number; expires_at: string; visible_json: string;
}
interface SnapshotRow { id: string; device_id: string; fingerprint: string; watermark: number; items_json: string; expires_at: string }
export class SyncReset extends ClientError {
  constructor(readonly reason: "cursor_invalid" | "expired" | "authorization_changed" | "cursor_gap" | "object_authorization_changed") {
    super("需要重新同步", 409);
  }
}
const TTL_MS = 15 * 60 * 1000;
const CURSOR_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DELTA = 10000;
export class ConsistentSync {
  constructor(private readonly store: Store, private readonly authorization: QueryAuthorization,
    private readonly sources: SourceObservations, private readonly usage: UsageFacts) {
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
  private refreshTimedProjections(now: number): void {
    const items: SyncItem[] = [
      ...this.sources.list(undefined, now).map((value) => ({ kind: "source" as const, id: sourceIdentityKey(value, value.native_id), value })),
      ...this.usage.list(now).map((value) => ({ kind: "usage" as const, id: usageKey(value), value })),
    ];
    const previous = new Map((this.store.database.prepare("SELECT kind,id,digest FROM sync_timed_projections").all() as Array<{ kind: SyncKind; id: string; digest: string }>)
      .map((row) => [`${row.kind}:${row.id}`, row]));
    for (const item of items) {
      const key = `${item.kind}:${item.id}`;
      const digest = createHash("sha256").update(JSON.stringify(item.value)).digest("hex");
      if (previous.get(key)?.digest !== digest) {
        this.store.database.prepare("INSERT INTO sync_changes(kind,id,operation) VALUES (?,?,'upsert')").run(item.kind, item.id);
        this.store.database.prepare("INSERT INTO sync_timed_projections VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET digest=excluded.digest")
          .run(item.kind, item.id, digest);
      }
      previous.delete(key);
    }
    for (const row of previous.values()) {
      this.store.database.prepare("INSERT INTO sync_changes(kind,id,operation) VALUES (?,?,'remove')").run(row.kind, row.id);
      this.store.database.prepare("DELETE FROM sync_timed_projections WHERE kind=? AND id=?").run(row.kind, row.id);
    }
  }
  private watermark(): number {
    return (this.store.database.prepare("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='sync_changes'),0) AS n").get() as { n: number }).n;
  }
  private prune(now: string): void {
    this.store.database.prepare("DELETE FROM sync_snapshots WHERE expires_at<=?").run(now);
    this.store.database.prepare("DELETE FROM sync_cursors WHERE expires_at<=?").run(now);
    // Retention: a change is only needed by live delta cursors (sequence > position) and by live snapshots
    // (their delta cursor starts at the watermark). Everything at or below the lowest such point can go.
    // sqlite_sequence keeps the watermark monotonic, so a pruned log never turns into a silent gap:
    // a cursor that outlived its rows is already expired and is rejected above as "expired".
    const floor = this.store.database.prepare(`SELECT min(n) AS n FROM (
      SELECT min(position) AS n FROM sync_cursors WHERE kind='delta'
      UNION ALL SELECT min(watermark) AS n FROM sync_snapshots)`).get() as { n: number | null };
    this.store.database.prepare("DELETE FROM sync_changes WHERE sequence<=?").run(floor.n ?? this.watermark());
  }
  private token(deviceId: string, fingerprint: string, kind: "snapshot" | "delta", position: number, expires: string, snapshot: string | null = null, visible: string[] = []): string {
    const token = randomUUID();
    this.store.database.prepare("INSERT INTO sync_cursors VALUES (?,?,?,?,?,?,?,?)").run(token, deviceId, fingerprint, kind, snapshot, position, expires, JSON.stringify(visible));
    return token;
  }
  private cursor(deviceId: string, token: string, kind: "snapshot" | "delta", now: string): CursorRow {
    if (!/^[0-9a-f-]{36}$/.test(token)) throw new SyncReset("cursor_invalid");
    const row = this.store.database.prepare("SELECT * FROM sync_cursors WHERE token=?").get(token) as CursorRow | undefined;
    if (!row || row.device_id !== deviceId || row.kind !== kind) throw new SyncReset("cursor_invalid");
    if (row.expires_at <= now) throw new SyncReset("expired");
    if (!this.authorization.active(deviceId) || row.fingerprint !== this.authorization.fingerprint(deviceId)) throw new SyncReset("authorization_changed");
    return row;
  }
  private items(deviceId: string, now: number): SyncItem[] {
    const items: SyncItem[] = this.store.listActivities(true).flatMap((activity) => {
      const value = this.authorization.project(deviceId, activity);
      return value === null ? [] : [{ kind: "activity" as const, id: activity.id, value }];
    });
    for (const value of this.sources.list(deviceId, now)) items.push({ kind: "source", id: sourceIdentityKey(value, value.native_id), value });
    if (this.store.getDevice(deviceId)?.scopes.includes("quota:view")) {
      for (const { id, value } of this.usage.forDevice(deviceId, this.authorization, now)) {
        items.push({ kind: "usage", id, value });
      }
    }
    return items.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
  }
  snapshot(deviceId: string, limit = 50, pageToken?: string, now = new Date().toISOString()): SnapshotPage {
    this.validateLimit(limit);
    return this.store.runInTransaction(() => {
      let snapshot: SnapshotRow; let offset = 0;
      if (pageToken !== undefined) {
        const cursor = this.cursor(deviceId, pageToken, "snapshot", now);
        const saved = this.store.database.prepare("SELECT * FROM sync_snapshots WHERE id=?").get(cursor.snapshot_id) as SnapshotRow | undefined;
        if (!saved || saved.expires_at <= now) throw new SyncReset("expired");
        snapshot = saved; offset = cursor.position;
      } else {
        this.prune(now);
        this.refreshTimedProjections(Date.parse(now));
        const fingerprint = this.authorization.fingerprint(deviceId);
        const items = this.items(deviceId, Date.parse(now));
        snapshot = { id: randomUUID(), device_id: deviceId, fingerprint, watermark: this.watermark(),
          items_json: JSON.stringify(items), expires_at: new Date(Date.parse(now) + TTL_MS).toISOString() };
        this.store.database.prepare("INSERT INTO sync_snapshots VALUES (?,?,?,?,?,?)").run(snapshot.id, deviceId, fingerprint, snapshot.watermark, snapshot.items_json, snapshot.expires_at);
      }
      const items = JSON.parse(snapshot.items_json) as SyncItem[];
      const page = items.slice(offset, offset + limit);
      for (const item of items) {
        if (item.kind !== "activity") continue;
        const stored = item.value as Activity;
        const current = this.store.getActivity(item.id);
        // A policy change on an object is a reset, never a reason to send a stale full projection.
        if (current !== null && (this.authorization.cap(deviceId, current) !== this.authorization.cap(deviceId, stored) ||
            current.sensitivity !== stored.sensitivity || current.source.id !== stored.source.id)) throw new SyncReset("object_authorization_changed");
      }
      const position = offset + page.length; const complete = position === items.length;
      return { schema_version: "1.2.0", snapshot_id: snapshot.id, authorization: snapshot.fingerprint,
        watermark: snapshot.watermark, offset, total: items.length, items: page, complete,
        next_page: complete ? null : this.token(deviceId, snapshot.fingerprint, "snapshot", position, snapshot.expires_at, snapshot.id),
        cursor: complete ? this.token(deviceId, snapshot.fingerprint, "delta", snapshot.watermark, new Date(Date.parse(now) + CURSOR_TTL_MS).toISOString(), null, items.map((item) => `${item.kind}:${item.id}`)) : null,
        expires_at: snapshot.expires_at };
    });
  }
  delta(deviceId: string, token: string, limit = 50, now = new Date().toISOString()): DeltaPage {
    this.validateLimit(limit);
    return this.store.runInTransaction(() => {
      const cursor = this.cursor(deviceId, token, "delta", now);
      this.prune(now);
      this.refreshTimedProjections(Date.parse(now));
      const high = this.watermark();
      const rows = this.store.database.prepare("SELECT sequence,kind,id,operation FROM sync_changes WHERE sequence>? ORDER BY sequence LIMIT ?")
        .all(cursor.position, MAX_DELTA + 1) as SyncChange[];
      if (high < cursor.position || high - cursor.position > MAX_DELTA || rows.length > MAX_DELTA ||
          rows.some((row, index) => row.sequence !== cursor.position + index + 1) || (rows.length === 0 && high !== cursor.position)) throw new SyncReset("cursor_gap");
      const changes = rows.slice(0, limit);
      const visible = new Map(this.items(deviceId, Date.parse(now)).map((item) => [`${item.kind}:${item.id}`, item.value]));
      const known = new Set<string>(JSON.parse(cursor.visible_json) as string[]);
      const projected = changes.flatMap((change): SyncChange[] => {
        const key = `${change.kind}:${change.id}`;
        const value = visible.get(`${change.kind}:${change.id}`);
        if (value === undefined) {
          if (!known.delete(key)) return [];
          return [{ ...change, operation: "remove" }];
        }
        known.add(key);
        return [{ ...change, operation: "upsert", value }];
      });
      const through = changes.at(-1)?.sequence ?? cursor.position;
      return { schema_version: "1.2.0", authorization: cursor.fingerprint, from: cursor.position, through,
        changes: projected, has_more: through < high,
        cursor: this.token(deviceId, cursor.fingerprint, "delta", through, new Date(Date.parse(now) + CURSOR_TTL_MS).toISOString(), null, [...known]) };
    });
  }
  private validateLimit(limit: number): void {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new ClientError("分页大小必须为 1–200");
  }
}
