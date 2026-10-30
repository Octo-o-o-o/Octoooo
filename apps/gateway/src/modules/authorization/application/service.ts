import { createHash, randomUUID } from "node:crypto";
import type { QuotaProjection } from "@anyvia/contracts/resources";
import { usageKey } from "../../usage/domain/facts.js";
import { ApplicationError } from "../../shared/error.js";
import { activityForPresentation } from "../domain/presentation.js";
import { presentationCapForDeviceActivity } from "../domain/visibility.js";
import { emptyGrant, minimum, type QueryGrant, type AuthorizationRow } from "../domain/grant.js";
import type { Activity, DeviceScope, PresentationCap } from "@anyvia/contracts/types";
import type { Device } from "../../identity/domain/device.js";
import type { AuthorizationRepository, AuthorizationRouting } from "../ports/repository.js";
/** Query grants are independent of notification plans. Legacy routes only seed grants. */
export class QueryAuthorization {
  constructor(private readonly store: AuthorizationRepository, private readonly routing: AuthorizationRouting) {
    for (const device of store.listDevices()) this.ensure(device.id);
  }

  private maximumSequence(): number {
    return this.store.maximumSequence();
  }

  private sequence(id: string): number {
    return this.store.sequence(id);
  }

  private row(id: string): AuthorizationRow | null {
    return this.store.row(id);
  }

  private audit(row: AuthorizationRow, operation: string): void {
    this.store.audit(row, operation, new Date().toISOString());
  }

  ensure(id: string): AuthorizationRow {
    const device = this.store.getDevice(id);
    if (device === null) throw new ApplicationError("设备不存在", "not_found");
    let row = this.row(id);
    if (row !== null) return row;
    const started = this.store.authorizationStartedAt(id) ?? device.approved_at;
    this.store.insertLegacy(id, randomUUID(), started, 1, JSON.stringify(emptyGrant), 0);
    row = this.row(id)!;
    this.audit(row, "legacy-migration");
    this.captureLegacy(id);
    return row;
  }

  /** Called in the owner's pairing transaction, including re-pairing the same identifier. */
  rebind(id: string): void {
    const device = this.store.getDevice(id);
    if (device === null) throw new ApplicationError("设备不存在", "not_found");
    const old = this.row(id);
    if (old !== null) {
      this.store.clearLegacy(old.binding_id);
      this.store.deleteBinding(id);
    }
    this.store.insertLegacy(id, randomUUID(), device.approved_at, (old?.generation ?? 0) + 1, JSON.stringify(emptyGrant), this.maximumSequence());
    this.audit(this.row(id)!, "pairing-binding");
    this.store.clearDeviceSwitch(id);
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
        this.store.captureLegacy(row.binding_id, activity.id, cap);
      }
    }
  }

  replace(id: string, grant: QueryGrant): void {
    this.store.runInTransaction(() => {
      const row = this.ensure(id);

      this.store.replaceGrant(id, JSON.stringify(grant), this.maximumSequence());
      this.store.clearLegacy(row.binding_id);
      this.audit(this.row(id)!, "owner-replace");
    });
  }

  bindChild(childId: string, parentId: string): void {
    this.store.runInTransaction(() => {
      const child = this.store.getDevice(childId);
      const parent = this.store.getDevice(parentId);
      if (child === null || parent === null || childId === parentId || !this.active(parentId) || !this.active(childId)) {
        throw new ApplicationError("桥接绑定无效");
      }
      if (child.scopes.some((scope) => !["activity:view", "quota:view"].includes(scope)) ||
          child.scopes.some((scope) => !parent.scopes.includes(scope))) {
        throw new ApplicationError("子表仅可持有父端允许的只读权限");
      }
      let ancestor: string | null = parentId;
      const visited = new Set<string>([childId]);
      while (ancestor !== null) {
        if (visited.has(ancestor)) throw new ApplicationError("桥接绑定不能循环");
        visited.add(ancestor);
        ancestor = this.ensure(ancestor).parent_id;
      }
      const parentRow = this.ensure(parentId);
      this.store.bindParent(childId, parentId, parentRow.binding_id);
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
    return this.store.enabled(kind, id);
  }
  sourceRevision(id: string): number { return this.store.managementRevision("source", id); }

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
        if (device === null) throw new ApplicationError("设备不存在", "not_found");
        if (device.revoked_at !== null) throw new ApplicationError("已撤销设备须重新配对", "conflict");
        this.ensure(id);
        this.store.bumpGeneration(id);
      }
      this.store.setEnabled(kind, id, enabled);
      this.recordManagement(kind, id, { enabled });
    });
  }

  replaceScopes(id: string, scopes: DeviceScope[]): void {
    this.store.runInTransaction(() => {
      this.store.setDeviceScopes(id, scopes);
      this.store.bumpGeneration(id);
      this.recordManagement("device", id, { scopes });
    });
  }
  recordManagement(kind: "device" | "source", id: string, change: unknown): void {
    this.store.recordManagement(kind, id, JSON.stringify(change), new Date().toISOString());
  }

  fingerprint(id: string): string {
    if (!this.active(id)) throw new ApplicationError("设备绑定已失效", "unauthorized");
    const device = this.store.getDevice(id)!;
    const row = this.ensure(id);
    return createHash("sha256").update(JSON.stringify([
      row.binding_id, row.generation, device.token_hash, device.scopes,
      device.presentation_cap, device.auth_class, device.occasion, device.target, device.form_factor,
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

  projectQuota(id: string, projection: QuotaProjection): QuotaProjection {
    const device = this.store.getDevice(id);
    if (device === null) throw new ApplicationError("设备不存在", "not_found");
    const restricted = device.presentation_cap !== "full" || device.auth_class !== "strong" ||
      device.occasion !== "work" || device.form_factor === "wearable" || this.description(id).parent_id !== null;
    return { ...projection, accounts: projection.accounts.flatMap((account) => {
      const windows = account.windows.filter((window) => this.quotaAllowed(id,
        usageKey({ provider: account.provider, account: account.account, window: window.key, metric: "used_percent" })));
      if (windows.length === 0) return [];
      if (!restricted) return [{ ...account, windows }];
      return [{ provider: account.provider, account: createHash("sha256").update(`${account.provider}:${account.account}`).digest("hex"), label: "用量账号",
        windows: windows.map((window) => ({ ...window, title: null, reset_description: null, confidence: null })) }];
    }) };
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
      const saved = this.store.legacyPresentation(row.binding_id, activity.id);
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
