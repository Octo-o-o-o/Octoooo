import { createHash, randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import { sourceIdentityKey } from "../../sources/domain/identity.js";
import { usageKey } from "../../usage/domain/facts.js";
import type { Activity } from "@anyvia/contracts/types";
import type { SyncItem, SyncChange, SnapshotPage, DeltaPage } from "@anyvia/contracts/sync-types";
import type { CursorRow, SnapshotRow } from "../domain/records.js";
import type { SyncRepository, SyncAuthorization, SyncSources, SyncUsage } from "../ports/repository.js";
export class SyncReset extends ApplicationError {
  constructor(readonly reason: "cursor_invalid" | "expired" | "authorization_changed" | "cursor_gap" | "object_authorization_changed") {
    super("需要重新同步", "conflict");
  }
}
const TTL_MS = 15 * 60 * 1000;
const CURSOR_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DELTA = 10000;
export class ConsistentSync {
  constructor(private readonly store: SyncRepository, private readonly authorization: SyncAuthorization,
    private readonly sources: SyncSources, private readonly usage: SyncUsage) {
  }
  private refreshTimedProjections(now: number): void {
    const items: SyncItem[] = [
      ...this.sources.list(undefined, now).map((value) => ({ kind: "source" as const, id: sourceIdentityKey(value, value.native_id), value })),
      ...this.usage.list(now).map((value) => ({ kind: "usage" as const, id: usageKey(value), value })),
    ];
    const previous = new Map(this.store.timedProjections().map(row => [`${row.kind}:${row.id}`, row]));
    for (const item of items) {
      const key = `${item.kind}:${item.id}`;
      const digest = createHash("sha256").update(JSON.stringify(item.value)).digest("hex");
      if (previous.get(key)?.digest !== digest) {
        this.store.upsertTimedProjection(item.kind, item.id, digest);
      }
      previous.delete(key);
    }
    for (const row of previous.values()) {
      this.store.removeTimedProjection(row.kind, row.id);
    }
  }
  private watermark(): number { return this.store.watermark(); }
  private prune(now: string): void { this.store.prune(now); }
  private token(deviceId: string, fingerprint: string, kind: "snapshot" | "delta", position: number, expires: string, snapshot: string | null = null, visible: string[] = []): string {
    const token = randomUUID();
    this.store.insertCursor({ token, device_id: deviceId, fingerprint, kind, snapshot_id: snapshot, position, expires_at: expires, visible_json: JSON.stringify(visible) });
    return token;
  }
  private cursor(deviceId: string, token: string, kind: "snapshot" | "delta", now: string): CursorRow {
    if (!/^[0-9a-f-]{36}$/.test(token)) throw new SyncReset("cursor_invalid");
    const row = this.store.cursor(token);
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
        const saved = this.store.snapshot(cursor.snapshot_id);
        if (!saved || saved.expires_at <= now) throw new SyncReset("expired");
        snapshot = saved; offset = cursor.position;
      } else {
        this.prune(now);
        this.refreshTimedProjections(Date.parse(now));
        const fingerprint = this.authorization.fingerprint(deviceId);
        const items = this.items(deviceId, Date.parse(now));
        snapshot = { id: randomUUID(), device_id: deviceId, fingerprint, watermark: this.watermark(),
          items_json: JSON.stringify(items), expires_at: new Date(Date.parse(now) + TTL_MS).toISOString() };
        this.store.insertSnapshot(snapshot);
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
      const rows = this.store.changes(cursor.position, MAX_DELTA + 1);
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
      // Keep the same immutable replay point for an empty observation. Do not
      // extend the old token's seven-day lifetime or bypass policy projection.
      const unchanged = changes.length === 0 && visible.size === known.size && [...known].every(key => visible.has(key));
      const next = unchanged && Date.parse(cursor.expires_at) - Date.parse(now) > TTL_MS ? token
        : this.token(deviceId, cursor.fingerprint, "delta", through, new Date(Date.parse(now) + CURSOR_TTL_MS).toISOString(), null, [...known]);
      return { schema_version: "1.2.0", authorization: cursor.fingerprint, from: cursor.position, through,
        changes: projected, has_more: through < high,
        cursor: next };
    });
  }
  private validateLimit(limit: number): void {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new ApplicationError("分页大小必须为 1–200");
  }
}
