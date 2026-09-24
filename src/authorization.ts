import { createHash, randomUUID } from "node:crypto";
import { ClientError } from "./client-error.js";
import { activityForPresentation } from "./presentation.js";
import type { RoutingService } from "./routing.js";
import type { Store } from "./store.js";
import type { Activity, Device, PresentationCap } from "./types.js";
import { presentationCapForDeviceActivity } from "./visibility.js";

export interface QueryGrant {
  source_ids: string[];
  activity_ids: string[];
  source_keys: string[];
  include_history: boolean;
  /** 一次授权覆盖当前与之后出现的来源、用量、消耗和事项，不再按条登记。 */
  all_capabilities?: boolean;
}

interface AuthorizationRow {
  device_id: string;
  binding_id: string;
  authorization_started_at: string;
  generation: number;
  mode: "legacy" | "explicit";
  grant_json: string;
  since_activity_sequence: number;
  parent_id: string | null;
  parent_binding_id: string | null;
}

const emptyGrant: QueryGrant = {
  source_ids: [], activity_ids: [], source_keys: [], include_history: false,
};
const ranks: Record<PresentationCap, number> = { silent: 0, summary: 1, full: 2 };
function minimum(a: PresentationCap, b: PresentationCap): PresentationCap {
  return ranks[a] < ranks[b] ? a : b;
}

export function parseQueryGrant(value: unknown): QueryGrant {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ClientError("查询授权格式无效");
  }
  const record = value as Record<string, unknown>;
  const allowed = [...Object.keys(emptyGrant), "all_capabilities"];
  if (Object.keys(record).some((key) => !allowed.includes(key)) || typeof record.include_history !== "boolean" ||
      (record.all_capabilities !== undefined && typeof record.all_capabilities !== "boolean")) {
    throw new ClientError("查询授权字段无效");
  }
  const lists = ["source_ids", "activity_ids", "source_keys"] as const;
  const result: QueryGrant = { ...emptyGrant, include_history: record.include_history, all_capabilities: record.all_capabilities === true };
  for (const key of lists) {
    const list = record[key];
    if (!Array.isArray(list) || list.length > 128 || list.some((id) =>
      typeof id !== "string" || id.length < 1 || id.length > 256 || /[\s*]/.test(id) || [...id].some((char) => char.charCodeAt(0) < 32))) {
      throw new ClientError("查询授权身份列表无效");
    }
    result[key] = [...new Set(list as string[])].sort();
  }
  return result;
}

/** Query grants are independent of notification plans. Legacy routes only seed grants. */
export class QueryAuthorization {
  constructor(private readonly store: Store, private readonly routing: RoutingService) {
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
    `);
    for (const device of store.listDevices()) this.ensure(device.id);
  }

  private maximumSequence(): number {
    return (this.store.database.prepare("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='activity_creation_order'),0) AS n").get() as { n: number }).n;
  }

  private sequence(id: string): number {
    return (this.store.database.prepare("SELECT sequence AS n FROM activity_creation_order WHERE activity_id=?").get(id) as { n: number } | undefined)?.n ?? 0;
  }

  private row(id: string): AuthorizationRow | null {
    return this.store.database.prepare("SELECT * FROM query_authorizations WHERE device_id = ?")
      .get(id) as AuthorizationRow | undefined ?? null;
  }

  private audit(row: AuthorizationRow, operation: string): void {
    this.store.database.prepare(`INSERT INTO authorization_audit
      (device_id,binding_id,generation,operation,grant_json,occurred_at) VALUES (?,?,?,?,?,?)`)
      .run(row.device_id, row.binding_id, row.generation, operation, row.grant_json, new Date().toISOString());
  }

  ensure(id: string): AuthorizationRow {
    const device = this.store.getDevice(id);
    if (device === null) throw new ClientError("设备不存在", 404);
    let row = this.row(id);
    if (row !== null) return row;
    const started = this.store.authorizationStartedAt(id) ?? device.approved_at;
    this.store.database.prepare(`INSERT INTO query_authorizations VALUES (?,?,?,1,'legacy',?,0,NULL,NULL)`)
      .run(id, randomUUID(), started, JSON.stringify(emptyGrant));
    row = this.row(id)!;
    this.audit(row, "legacy-migration");
    this.captureLegacy(id);
    return row;
  }

  /** Called in the owner's pairing transaction, including re-pairing the same identifier. */
  rebind(id: string): void {
    const device = this.store.getDevice(id);
    if (device === null) throw new ClientError("设备不存在", 404);
    const old = this.row(id);
    if (old !== null) {
      this.store.database.prepare("DELETE FROM legacy_object_grants WHERE binding_id = ?").run(old.binding_id);
      this.store.database.prepare("DELETE FROM query_authorizations WHERE device_id = ?").run(id);
    }
    this.store.database.prepare(`INSERT INTO query_authorizations VALUES (?,?,?,?,'legacy',?,?,NULL,NULL)`)
      .run(id, randomUUID(), device.approved_at, (old?.generation ?? 0) + 1, JSON.stringify(emptyGrant), this.maximumSequence());
    this.audit(this.row(id)!, "pairing-binding");
    this.store.database.prepare("DELETE FROM management_switches WHERE kind='device' AND id=?").run(id);
  }

  captureLegacy(id?: string): void {
    const ids = id === undefined ? this.store.listDevices().map((device) => device.id) : [id];
    for (const deviceId of ids) {
      const device = this.store.getDevice(deviceId);
      const row = this.row(deviceId);
      if (device === null || row === null || row.mode !== "legacy" || device.revoked_at !== null) continue;
      for (const activity of this.store.listActivities(true)) {
        if (activity.created_at < row.authorization_started_at || this.sequence(activity.id) <= row.since_activity_sequence) continue;
        const cap = presentationCapForDeviceActivity(activity, device, this.routing.why(activity), row.authorization_started_at);
        if (cap === null) continue;
        this.store.database.prepare("INSERT OR IGNORE INTO legacy_object_grants VALUES (?,?,?)")
          .run(row.binding_id, activity.id, cap);
      }
    }
  }

  replace(id: string, grant: QueryGrant): void {
    this.store.runInTransaction(() => {
      const row = this.ensure(id);

      this.store.database.prepare(`UPDATE query_authorizations SET mode='explicit',grant_json=?,
        since_activity_sequence=?,generation=generation+1 WHERE device_id=?`)
        .run(JSON.stringify(grant), this.maximumSequence(), id);
      this.store.database.prepare("DELETE FROM legacy_object_grants WHERE binding_id=?").run(row.binding_id);
      this.audit(this.row(id)!, "owner-replace");
    });
  }

  bindChild(childId: string, parentId: string): void {
    this.store.runInTransaction(() => {
      const child = this.store.getDevice(childId);
      const parent = this.store.getDevice(parentId);
      if (child === null || parent === null || childId === parentId || !this.active(parentId) || !this.active(childId)) {
        throw new ClientError("桥接绑定无效");
      }
      if (child.scopes.some((scope) => !["activity:view", "quota:view"].includes(scope)) ||
          child.scopes.some((scope) => !parent.scopes.includes(scope))) {
        throw new ClientError("子表仅可持有父端允许的只读权限");
      }
      let ancestor: string | null = parentId;
      const visited = new Set<string>([childId]);
      while (ancestor !== null) {
        if (visited.has(ancestor)) throw new ClientError("桥接绑定不能循环");
        visited.add(ancestor);
        ancestor = this.ensure(ancestor).parent_id;
      }
      const parentRow = this.ensure(parentId);
      this.store.database.prepare(`UPDATE query_authorizations SET parent_id=?,parent_binding_id=?,
        generation=generation+1 WHERE device_id=?`).run(parentId, parentRow.binding_id, childId);
      this.audit(this.ensure(childId), "owner-bind-child");
    });
  }

  active(id: string, visited = new Set<string>()): boolean {
    if (visited.has(id)) return false;
    visited.add(id);
    const device = this.store.getDevice(id);
    if (device === null || device.revoked_at !== null || !this.enabled("device", id)) return false;
    const row = this.ensure(id);
    if (row.parent_id === null) return true;
    const parent = this.row(row.parent_id);
    return parent !== null && parent.binding_id === row.parent_binding_id &&
      device.scopes.every((scope) => ["activity:view", "quota:view"].includes(scope) &&
        this.store.getDevice(row.parent_id!)?.scopes.includes(scope)) && this.active(row.parent_id, visited);
  }

  enabled(kind: "device" | "source", id: string): boolean {
    const row = this.store.database.prepare("SELECT enabled FROM management_switches WHERE kind=? AND id=?")
      .get(kind, id) as { enabled: number } | undefined;
    return row?.enabled !== 0;
  }

  suspended(id: string, visited = new Set<string>()): boolean {
    if (visited.has(id)) return false;
    visited.add(id);
    if (!this.enabled("device", id)) return true;
    const parent = this.row(id)?.parent_id;
    return parent != null && this.suspended(parent, visited);
  }

  setEnabled(kind: "device" | "source", id: string, enabled: boolean): void {
    this.store.runInTransaction(() => {
      if (kind === "device") {
        const device = this.store.getDevice(id);
        if (device === null) throw new ClientError("设备不存在", 404);
        if (device.revoked_at !== null) throw new ClientError("已撤销设备须重新配对", 409);
        this.ensure(id);
        this.store.database.prepare("UPDATE query_authorizations SET generation=generation+1 WHERE device_id=?").run(id);
      }
      this.store.database.prepare("INSERT INTO management_switches VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET enabled=excluded.enabled")
        .run(kind, id, enabled ? 1 : 0);
      this.recordManagement(kind, id, { enabled });
    });
  }

  recordManagement(kind: "device" | "source", id: string, change: unknown): void {
    this.store.database.prepare("INSERT INTO management_audit(kind,id,change_json,occurred_at) VALUES (?,?,?,?)")
      .run(kind, id, JSON.stringify(change), new Date().toISOString());
  }

  fingerprint(id: string): string {
    if (!this.active(id)) throw new ClientError("设备绑定已失效", 401);
    const device = this.store.getDevice(id)!;
    const row = this.ensure(id);
    return createHash("sha256").update(JSON.stringify([
      row.binding_id, row.generation, device.token_hash, device.scopes,
      device.presentation_cap, device.auth_class, device.occasion, device.target,
      device.scopes.includes("consumption:view") ? [device.protocol_version, device.capabilities.includes("consumption_v1")] : null,
      row.parent_id === null ? null : this.fingerprint(row.parent_id),
    ])).digest("hex");
  }

  description(id: string): { binding_id: string; generation: number; mode: string; grant: QueryGrant; parent_id: string | null } {
    const row = this.ensure(id);
    return { binding_id: row.binding_id, generation: row.generation, mode: row.mode,
      grant: JSON.parse(row.grant_json) as QueryGrant, parent_id: row.parent_id };
  }

  quotaAllowed(id: string, sourceKey: string): boolean {
    if (!this.active(id) || !this.store.getDevice(id)?.scopes.includes("quota:view")) return false;
    const row = this.ensure(id);
    if (row.mode === "legacy" && row.parent_id === null) return true;
    return this.sourceAllowed(id, sourceKey);
  }

  sourceAllowed(id: string, sourceKey: string): boolean {
    return this.sourceObservationAllowed(id, [sourceKey]);
  }

  /** 来源任务可由单个任务 key，或归一化来源身份 key（同一 source/instance/host 下全部任务）授权；父设备同样须允许。 */
  sourceObservationAllowed(id: string, keys: string[]): boolean {
    if (!this.active(id)) return false;
    const row = this.ensure(id);
    const grant = JSON.parse(row.grant_json) as QueryGrant;
    const listed = row.mode === "explicit" && keys.some((key) => grant.source_keys.includes(key));
    if (grant.all_capabilities !== true && !listed) return false;
    return row.parent_id === null || this.sourceObservationAllowed(row.parent_id, keys);
  }

  cap(id: string, activity: Activity): PresentationCap | null {
    if (!this.active(id)) return null;
    const device = this.store.getDevice(id)!;
    if (!device.scopes.includes("activity:view")) return null;
    const row = this.ensure(id);
    let cap: PresentationCap = device.presentation_cap;
    if (row.mode === "legacy") {
      const saved = this.store.database.prepare(`SELECT presentation FROM legacy_object_grants
        WHERE binding_id=? AND activity_id=?`).get(row.binding_id, activity.id) as { presentation: PresentationCap } | undefined;
      if (saved === undefined) return null;
      cap = minimum(cap, saved.presentation);
    } else {
      const grant = JSON.parse(row.grant_json) as QueryGrant;
      const coversFuture = grant.all_capabilities === true;
      if (!coversFuture && !grant.activity_ids.includes(activity.id) && !(grant.source_ids.includes(activity.source.id) &&
          (grant.include_history || this.sequence(activity.id) > row.since_activity_sequence))) return null;
    }
    if (device.target === "mac-notification" ||
        (activity.sensitivity === "high" && (device.auth_class === "weak" || device.occasion === "life"))) {
      cap = minimum(cap, "summary");
    }
    if (row.parent_id !== null) {
      const parentCap = this.cap(row.parent_id, activity);
      if (parentCap === null) return null;
      cap = minimum(minimum(cap, parentCap), "summary");
    }
    return cap;
  }

  project(id: string, activity: Activity): Activity | null {
    const cap = this.cap(id, activity);
    if (cap === null) return null;
    const projected = activityForPresentation(activity, cap);
    const device: Device = this.store.getDevice(id)!;
    if (device.form_factor === "wearable" || this.ensure(id).parent_id !== null) {
      return { ...projected, title: "有一项需要查看", body: "有更新", actions: [] };
    }
    return projected;
  }
}
