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
        // Pre-upgrade snapshots lack frozen authorization evidence: obtain a fresh baseline.
        if (saved.item_count == null || saved.authorization_revision == null || saved.policy_revision !== this.store.policyRevision()) throw new SyncReset("authorization_changed");
        snapshot = saved; offset = cursor.position;
      } else {
        this.prune(now);
        this.refreshTimedProjections(Date.parse(now));
        const fingerprint = this.authorization.fingerprint(deviceId);
        const items = this.items(deviceId, Date.parse(now));
        snapshot = { id: randomUUID(), device_id: deviceId, fingerprint, watermark: this.watermark(),
          items_json: JSON.stringify(items), expires_at: new Date(Date.parse(now) + TTL_MS).toISOString() };
        const entries = items.map(item => ({ item, cap: item.kind === "activity" ? this.authorization.cap(deviceId, item.value as Activity) : null }));
        this.store.insertSnapshot(snapshot, entries);
        snapshot.item_count = items.length; snapshot.authorization_revision = this.store.authorizationRevision(); snapshot.policy_revision = this.store.policyRevision();
      }
      const revision = this.store.authorizationRevision();
      if (snapshot.authorization_revision !== revision) {
        for (const { item, cap } of this.store.snapshotItems(snapshot.id)) {
          if (item.kind !== "activity") continue;
          const stored = item.value as Activity, current = this.store.getActivity(item.id);
          // Compare with creation-time authority, not two values under today's grant.
          // Deletion preserves the frozen snapshot; its subsequent delta removes it.
          if (current !== null && (this.authorization.cap(deviceId, current) !== cap ||
              current.sensitivity !== stored.sensitivity || current.source.id !== stored.source.id)) throw new SyncReset("object_authorization_changed");
        }
        this.store.verifySnapshot(snapshot.id, revision);
      }
      const page = this.store.snapshotItems(snapshot.id, offset, limit).map(row => row.item);
      const position = offset + page.length; const complete = position === snapshot.item_count;
      return { schema_version: "1.2.0", snapshot_id: snapshot.id, authorization: snapshot.fingerprint,
        watermark: snapshot.watermark, offset, total: snapshot.item_count!, items: page, complete,
        next_page: complete ? null : this.token(deviceId, snapshot.fingerprint, "snapshot", position, snapshot.expires_at, snapshot.id),
        cursor: complete ? this.token(deviceId, snapshot.fingerprint, "delta", snapshot.watermark, new Date(Date.parse(now) + CURSOR_TTL_MS).toISOString(), null, this.store.snapshotKeys(snapshot.id)) : null,
        expires_at: snapshot.expires_at };
    });
  }
  delta(deviceId: string, token: string, limit = 50, now = new Date().toISOString()): DeltaPage {
    this.validateLimit(limit);
    return this.store.runInTransaction(() => {
      const cursor = this.cursor(deviceId, token, "delta", now);
      if (this.store.cursorPolicy(token) !== this.store.policyRevision()) throw new SyncReset("authorization_changed");
      this.prune(now);
      this.refreshTimedProjections(Date.parse(now));
      const high = this.watermark();
      const rows = this.store.changes(cursor.position, MAX_DELTA + 1);
      if (high < cursor.position || high - cursor.position > MAX_DELTA || rows.length > MAX_DELTA ||
          rows.some((row, index) => row.sequence !== cursor.position + index + 1) || (rows.length === 0 && high !== cursor.position)) throw new SyncReset("cursor_gap");
      const revision = this.store.authorizationRevision(), proof = this.store.cursorProof(token);
      if (high === cursor.position && proof?.watermark === high && proof.revision === revision && Date.parse(cursor.expires_at) - Date.parse(now) > TTL_MS) {
        return { schema_version: "1.2.0", authorization: cursor.fingerprint, from: cursor.position, through: cursor.position,
          changes: [], has_more: false, cursor: token };
      }
      const changes = rows.slice(0, limit);
      const visible = new Map(this.items(deviceId, Date.parse(now)).map((item) => [`${item.kind}:${item.id}`, item.value]));
      const known = new Set<string>(JSON.parse(this.store.cursorVisible(token)) as string[]);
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
      // Only a complete immutable membership can establish the no-projection proof.
      const completeMembership = visible.size === known.size && [...known].every(key => visible.has(key));
      if (through === high && !completeMembership) throw new SyncReset("object_authorization_changed");
      if (through === high) this.store.proveCursor(next, this.store.authorizationRevision(), high);
      return { schema_version: "1.2.0", authorization: cursor.fingerprint, from: cursor.position, through,
        changes: projected, has_more: through < high,
        cursor: next };
    });
  }
  /** Called only after the transport has verified a signed, connection-bound page receipt. */
  receivedSnapshotPage(deviceId: string, id: string, offset: number, count: number, fingerprint: string): SyncItem[] {
    return this.store.runInTransaction(() => {
      const snapshot = this.store.snapshot(id);
      if (!snapshot || snapshot.device_id !== deviceId || snapshot.expires_at <= new Date().toISOString() ||
          snapshot.fingerprint !== fingerprint || snapshot.policy_revision !== this.store.policyRevision() || this.authorization.fingerprint(deviceId) !== fingerprint ||
          !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(count) || count < 0 || count > 200 ||
          snapshot.item_count == null || offset + count > snapshot.item_count) throw new SyncReset("authorization_changed");
      return this.store.snapshotItems(id, offset, count).map(row => row.item);
    });
  }
  private validateLimit(limit: number): void {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new ApplicationError("分页大小必须为 1–200");
  }
}
