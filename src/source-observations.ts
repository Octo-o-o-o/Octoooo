import { validR6Contract } from "./contracts-r6.js";
import { createHash } from "node:crypto";
import { ClientError } from "./client-error.js";
import type { QueryAuthorization } from "./authorization.js";
import type { Store } from "./store.js";

export type SourceStatus = "running" | "needs_attention" | "idle" | "completed" | "failed" | "unknown";
export type SourceHealth = "healthy" | "unconfigured" | "authentication_failed" | "partial_failure" | "unreachable" | "stale";
export interface SourceObservation {
  schema_version: "1.2.0";
  source_id: string;
  instance_id: string;
  host_id: string;
  native_id: string;
  source_observed_at: string;
  received_at: string;
  observation_id: string;
  status: SourceStatus;
  capability: "observe";
  availability: SourceHealth;
  reason: string | null;
  title: string;
}
export type ObservationInput = Omit<SourceObservation, "received_at">;
export interface SourceIdentity { source_id: string; instance_id: string; host_id: string }
export function sourceIdentityKey(value: SourceIdentity, nativeId: string): string {
  return createHash("sha256").update(JSON.stringify([value.source_id, value.instance_id, value.host_id, nativeId])).digest("hex");
}
/** 归一化来源身份 key：授权它即授权该 source/instance/host 下的全部任务，包括之后新出现的任务。 */
export function sourceInstanceKey(value: SourceIdentity): string {
  return sourceIdentityKey(value, "");
}
/** 观测新鲜期：等待处理通常持续较久且 hook 没有心跳，放宽到 30 分钟；其余状态 5 分钟。 */
export function sourceFreshMs(status: SourceStatus): number {
  return status === "needs_attention" ? 30 * 60_000 : 5 * 60_000;
}
export function identityText(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.:-]{1,256}$/.test(value)) throw new ClientError("来源身份无效");
  return value;
}
export function observationInput(value: unknown): ObservationInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ClientError("来源观测无效");
  if (!validR6Contract("source-observation-input", value)) throw new ClientError("来源观测字段无效");
  const r = value as Record<string, unknown>;
  const keys = ["schema_version", "source_id", "instance_id", "host_id", "native_id", "source_observed_at", "observation_id", "status", "capability", "availability", "reason", "title"];
  if (Object.keys(r).some((key) => !keys.includes(key)) || r.schema_version !== "1.2.0" || r.capability !== "observe" ||
      !["running", "needs_attention", "idle", "completed", "failed", "unknown"].includes(String(r.status)) ||
      !["healthy", "unconfigured", "authentication_failed", "partial_failure", "unreachable", "stale"].includes(String(r.availability)) ||
      typeof r.title !== "string" || r.title.length > 256 ||
      !(r.reason === null || ["not_loaded", "not_configured", "auth_failed", "partial", "unreachable", "unsupported_event", "expired", "source_failure"].includes(String(r.reason))) ||
      typeof r.source_observed_at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(r.source_observed_at) || !Number.isFinite(Date.parse(r.source_observed_at))) {
    throw new ClientError("来源观测字段无效");
  }
  for (const key of ["source_id", "instance_id", "host_id", "native_id", "observation_id"]) identityText(r[key]);
  return { ...Object.fromEntries(keys.map((key) => [key, r[key]])), source_observed_at: new Date(r.source_observed_at).toISOString() } as unknown as ObservationInput;
}

export class SourceObservations {
  constructor(private readonly store: Store, private readonly authorization: QueryAuthorization) {
    store.database.exec(`
      CREATE TABLE IF NOT EXISTS source_health (
        identity_key TEXT PRIMARY KEY, identity_json TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS source_observations (
        observation_id TEXT PRIMARY KEY, source_key TEXT NOT NULL,
        observed_at TEXT NOT NULL, received_at TEXT NOT NULL, data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS source_observation_order ON source_observations(source_key,observed_at);
      CREATE TABLE IF NOT EXISTS source_current (source_key TEXT PRIMARY KEY, observation_id TEXT NOT NULL);
    `);
  }
  setHealth(identity: SourceIdentity, status: SourceHealth, observedAt = new Date().toISOString()): void {
    for (const value of Object.values(identity)) identityText(value);
    if (!["healthy", "unconfigured", "authentication_failed", "partial_failure", "unreachable", "stale"].includes(status)) throw new ClientError("来源健康状态无效");
    if (!Number.isFinite(Date.parse(observedAt))) throw new ClientError("来源健康观测时间无效");
    const observed = new Date(observedAt).toISOString();
    const key = sourceIdentityKey(identity, "");
    this.store.runInTransaction(() => {
      const prior = this.store.database.prepare("SELECT status FROM source_health WHERE identity_key=?").get(key) as { status: SourceHealth } | undefined;
      const updated = this.store.database.prepare("INSERT INTO source_health VALUES (?,?,?,?) ON CONFLICT(identity_key) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at WHERE excluded.updated_at > source_health.updated_at")
        .run(key, JSON.stringify(identity), status, observed);
      // 只推进水位（状态不变）时投影不变，不写同步变更；否则每次 hook 都会为该来源全部任务追加增量。
      if (updated.changes === 0 || (prior?.status ?? "healthy") === status) return;
      const syncExists = this.store.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_changes'").get();
      if (syncExists) {
        const rows = this.store.database.prepare("SELECT source_key,data_json FROM source_observations WHERE observation_id IN (SELECT observation_id FROM source_current)").all() as Array<{ source_key: string; data_json: string }>;
        for (const row of rows) {
          const value = JSON.parse(row.data_json) as SourceObservation;
          if (sourceIdentityKey(value, "") === key) this.store.database.prepare("INSERT INTO sync_changes(kind,id,operation) VALUES ('source',?,'upsert')").run(row.source_key);
        }
      }
    });
  }
  health(): Array<{ identity: SourceIdentity; status: SourceHealth; updated_at: string }> {
    const rows = this.store.database.prepare("SELECT * FROM source_health ORDER BY identity_key").all() as Array<{ identity_json: string; status: SourceHealth; updated_at: string }>;
    return rows.map((row) => ({ identity: JSON.parse(row.identity_json) as SourceIdentity, status: row.status, updated_at: row.updated_at }));
  }
  /** `previous` is the status of the observation that was current for this task before this call (null when first seen). */
  ingest(input: ObservationInput, now = new Date().toISOString()): { changed: boolean; observation: SourceObservation; previous: SourceStatus | null } {
    const value = observationInput(input);
    if (!this.authorization.enabled("source", value.source_id)) throw new ClientError("来源接入已暂停", 403);
    if (Date.parse(value.source_observed_at) > Date.parse(now) + 300000) throw new ClientError("来源观测时间超前");
    return this.store.runInTransaction(() => {
      const key = sourceIdentityKey(value, value.native_id);
      const existing = this.store.database.prepare("SELECT data_json FROM source_observations WHERE observation_id=?").get(value.observation_id) as { data_json: string } | undefined;
      if (existing) {
        const prior = JSON.parse(existing.data_json) as SourceObservation;
        const priorInput = Object.fromEntries(Object.entries(prior).filter(([key]) => key !== "received_at"));
        if (JSON.stringify(priorInput) !== JSON.stringify(value)) throw new ClientError("观测标识内容冲突", 409);
        return { changed: false, observation: prior, previous: this.currentStatus(key) };
      }
      const observation = { ...value, received_at: now };
      const previous = this.currentStatus(key);
      this.store.database.prepare("INSERT INTO source_observations VALUES (?,?,?,?,?)")
        .run(value.observation_id, key, value.source_observed_at, now, JSON.stringify(observation));
      const current = this.store.database.prepare(`SELECT o.observed_at,o.observation_id FROM source_current c
        JOIN source_observations o ON c.observation_id=o.observation_id WHERE c.source_key=?`).get(key) as { observed_at: string; observation_id: string } | undefined;
      const changed = !current || value.source_observed_at > current.observed_at;
      if (changed) this.store.database.prepare("INSERT INTO source_current VALUES (?,?) ON CONFLICT(source_key) DO UPDATE SET observation_id=excluded.observation_id").run(key, value.observation_id);
      return { changed, observation, previous };
    });
  }
  private currentStatus(key: string): SourceStatus | null {
    const row = this.store.database.prepare(`SELECT o.data_json FROM source_current c
      JOIN source_observations o ON c.observation_id=o.observation_id WHERE c.source_key=?`).get(key) as { data_json: string } | undefined;
    return row === undefined ? null : (JSON.parse(row.data_json) as SourceObservation).status;
  }
  list(deviceId?: string, now = Date.now()): SourceObservation[] {
    const rows = this.store.database.prepare(`SELECT c.source_key,o.data_json FROM source_current c
      JOIN source_observations o ON o.observation_id=c.observation_id ORDER BY c.source_key`).all() as Array<{ source_key: string; data_json: string }>;
    return rows.flatMap((row) => {
      const value = JSON.parse(row.data_json) as SourceObservation;
      if (deviceId !== undefined && !this.authorization.sourceObservationAllowed(deviceId, [row.source_key, sourceInstanceKey(value)])) return [];
      const health = this.store.database.prepare("SELECT status FROM source_health WHERE identity_key=?").get(sourceIdentityKey(value, "")) as { status: SourceHealth } | undefined;
      if (health && health.status !== "healthy") {
        value.availability = health.status;
        value.reason = ({ unconfigured: "not_configured", authentication_failed: "auth_failed", partial_failure: "partial", unreachable: "unreachable", stale: "expired", healthy: null })[health.status];
      }
      if ((now < Date.parse(value.source_observed_at) || now - Date.parse(value.source_observed_at) > sourceFreshMs(value.status)) && value.availability === "healthy") {
        value.availability = "stale"; value.reason = "expired";
      }
      if (deviceId !== undefined) {
        const device = this.store.getDevice(deviceId)!;
        if (device.presentation_cap !== "full" || device.auth_class !== "strong" || device.occasion !== "work" ||
            device.form_factor === "wearable" || this.authorization.description(deviceId).parent_id !== null) value.title = "来源任务";
      }
      return [value];
    });
  }
}
