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
  parent_native_id?: string;
  /** Hook evidence only; never a native response handle. */
  attention?: { kind: "question" | "unclassified" | "permission" | "plan" | "elicitation"; phase: "observed" | "ended" | "unknown" | "session_ended"; tool_use_id?: string; request_id?: string };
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
export type ObservationTitleResolver = (pending: SourceObservation[]) => Map<string, string>;
export type ObservationSessionIndex = () => Set<string>;
const CLAUDE_LIKE_SOURCES = new Set(["claude-code", "kimi", "glm", "dsh", "codebuddy", "workbuddy", "opencode", "qwen", "qoder", "devin"]);
export interface SourceIdentity { source_id: string; instance_id: string; host_id: string }
export function sourceIdentityKey(value: SourceIdentity, nativeId: string): string {
  return createHash("sha256").update(JSON.stringify([value.source_id, value.instance_id, value.host_id, nativeId])).digest("hex");
}
/** 归一化来源身份 key：授权它即授权该 source/instance/host 下的全部任务，包括之后新出现的任务。 */
export function attentionTransitionKey(value: SourceObservation): string {
  return createHash("sha256").update(JSON.stringify([value.source_id, value.instance_id, value.host_id, value.native_id, value.observation_id])).digest("hex");
}
export function sourceInstanceKey(value: SourceIdentity): string {
  return sourceIdentityKey(value, "");
}
/** 来源任务保留近 3 天；超过窗口后任何状态都不再列出。 */
export const SOURCE_HISTORY_MS = 3 * 24 * 60 * 60_000;
/** 任务列表统一排序：待处理 > 进行中 > 已完成 > 其他状态，同级再按观测时间降序。 */
export function sourceTaskRank(status: SourceStatus): number {
  if (status === "needs_attention") return 0;
  if (status === "running") return 1;
  if (status === "completed") return 2;
  return 3;
}
/** 观测新鲜期：等待处理 30 分钟；进行中 5 分钟；其余不因年龄标 stale。 */
export function sourceFreshMs(status: SourceStatus): number | null {
  if (status === "needs_attention") return 30 * 60_000;
  if (status === "running") return 5 * 60_000;
  return null;
}
export function genericObservationTitle(title: string): boolean {
  return /^(来源任务|(Claude Code|Codex|Cursor|Grok|Kimi|GLM|Devin|DeepSeek Harness|CodeBuddy|WorkBuddy|OpenCode|Qwen|Qoder)( 任务| 导出观测)?)$/u.test(title.trim());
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
  if (Object.keys(r).some((key) => !keys.includes(key) && key !== "parent_native_id" && key !== "attention") || r.schema_version !== "1.2.0" || r.capability !== "observe" ||
      !["running", "needs_attention", "idle", "completed", "failed", "unknown"].includes(String(r.status)) ||
      !["healthy", "unconfigured", "authentication_failed", "partial_failure", "unreachable", "stale"].includes(String(r.availability)) ||
      typeof r.title !== "string" || r.title.length > 256 ||
      !(r.reason === null || ["not_loaded", "not_configured", "auth_failed", "partial", "unreachable", "unsupported_event", "expired", "source_failure"].includes(String(r.reason))) ||
      typeof r.source_observed_at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(r.source_observed_at) || !Number.isFinite(Date.parse(r.source_observed_at))) {
    throw new ClientError("来源观测字段无效");
  }
  for (const key of ["source_id", "instance_id", "host_id", "native_id", "observation_id"]) identityText(r[key]);
  const parent = r.parent_native_id === undefined ? undefined : identityText(r.parent_native_id);
  if (parent !== undefined && parent === r.native_id) throw new ClientError("来源观测字段无效");
  return {
    ...Object.fromEntries(keys.map((key) => [key, r[key]])),
    source_observed_at: new Date(r.source_observed_at).toISOString(),
    ...(parent ? { parent_native_id: parent } : {}),
    ...(r.attention === undefined ? {} : { attention: r.attention }),
  } as unknown as ObservationInput;
}

export class SourceObservations {
  constructor(
    private readonly store: Store,
    private readonly authorization: QueryAuthorization,
    private readonly titleResolver?: ObservationTitleResolver,
    private readonly sessionIndex?: ObservationSessionIndex,
    private acceptHook: ((event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }) => void) | null = null,
  ) {
    store.database.exec(`
      CREATE TABLE IF NOT EXISTS source_hook_status (source_key TEXT PRIMARY KEY, observed_at INTEGER NOT NULL, status TEXT NOT NULL);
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
  setAcceptHook(hook: (event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }) => void): void {
    this.acceptHook = hook;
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
  ingestHook(input: ObservationInput): ReturnType<SourceObservations["ingest"]> {
    return this.store.runInTransaction(() => {
      const result = this.ingest(input);
      if (result.changed) {
        this.store.database.prepare("INSERT INTO source_hook_status VALUES (?,?,?) ON CONFLICT(source_key) DO UPDATE SET observed_at=excluded.observed_at,status=excluded.status")
          .run(sourceIdentityKey(result.observation, result.observation.native_id), Date.parse(result.observation.source_observed_at), result.observation.status);
      }
      return result;
    });
  }
  scanSuperseded(input: ObservationInput, activityAt: number | undefined, historyMs: number): boolean {
    this.store.database.prepare("DELETE FROM source_hook_status WHERE observed_at<?").run(Date.now() - historyMs);
    const hook = this.store.database.prepare("SELECT observed_at,status FROM source_hook_status WHERE source_key=?")
      .get(sourceIdentityKey(input, input.native_id)) as { observed_at: number; status: SourceStatus } | undefined;
    // Stop can be followed by transcript bookkeeping; only later activity overrides its fact.
    return hook !== undefined && hook.status !== input.status && activityAt !== undefined && activityAt <= hook.observed_at + 30_000;
  }
  /** `previous` is the status of the observation that was current for this task before this call (null when first seen). */
  ingest(input: ObservationInput, now = new Date().toISOString(), attention = false): { changed: boolean; observation: SourceObservation; previous: SourceStatus | null } {
    const value = observationInput(input);
    if (!this.authorization.enabled("source", value.source_id)) throw new ClientError("来源接入已暂停", 403);
    if (Date.parse(value.source_observed_at) > Date.parse(now) + 300000) throw new ClientError("来源观测时间超前");
    return this.store.runInTransaction(() => {
      const key = sourceIdentityKey(value, value.native_id);
      const existing = this.store.database.prepare("SELECT data_json FROM source_observations WHERE observation_id=?").get(value.observation_id) as { data_json: string } | undefined;
      if (existing) {
        const prior = JSON.parse(existing.data_json) as SourceObservation;
        const drop = (row: object) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "received_at" && key !== "title"));
        if (JSON.stringify(drop(prior)) !== JSON.stringify(drop(value))) throw new ClientError("观测标识内容冲突", 409);
        const previous = this.currentStatus(key);
        this.acceptHook?.({ changed: false, observation: prior, previous });
        return { changed: false, observation: prior, previous };
      }
      const previous = this.currentStatus(key);
      const current = this.store.database.prepare(`SELECT o.observed_at,o.data_json FROM source_current c
        JOIN source_observations o ON c.observation_id=o.observation_id WHERE c.source_key=?`).get(key) as { observed_at: string; data_json: string } | undefined;
      const changed = !current || value.source_observed_at >= current.observed_at;
      let observation = { ...value, received_at: now };
      if (changed && current) {
        const prior = JSON.parse(current.data_json) as SourceObservation;
        if (genericObservationTitle(observation.title) && !genericObservationTitle(prior.title)) {
          observation = { ...observation, title: prior.title };
        }
      }
      this.store.database.prepare("INSERT INTO source_observations VALUES (?,?,?,?,?)")
        .run(value.observation_id, key, value.source_observed_at, now, JSON.stringify(observation));
      if (changed) this.store.database.prepare("INSERT INTO source_current VALUES (?,?) ON CONFLICT(source_key) DO UPDATE SET observation_id=excluded.observation_id").run(key, value.observation_id);
      this.acceptHook?.({ changed, observation, previous });
      if (attention && changed && observation.status === "needs_attention" && previous !== "needs_attention") {
        const transition = attentionTransitionKey(observation);
        this.store.database.prepare("INSERT OR IGNORE INTO attention_intents(transition_key,observation_json) VALUES (?,?)")
          .run(transition, JSON.stringify(observation));
      }
      return { changed, observation, previous };
    });
  }
  private namedTitle(sourceKey: string): string | null {
    const rows = this.store.database.prepare("SELECT data_json FROM source_observations WHERE source_key=? ORDER BY observed_at DESC").all(sourceKey) as Array<{ data_json: string }>;
    for (const row of rows) {
      const title = (JSON.parse(row.data_json) as SourceObservation).title;
      if (!genericObservationTitle(title)) return title;
    }
    return null;
  }
  private currentStatus(key: string): SourceStatus | null {
    const row = this.store.database.prepare(`SELECT o.data_json FROM source_current c
      JOIN source_observations o ON c.observation_id=o.observation_id WHERE c.source_key=?`).get(key) as { data_json: string } | undefined;
    return row === undefined ? null : (JSON.parse(row.data_json) as SourceObservation).status;
  }
  list(deviceId?: string, now = Date.now()): SourceObservation[] {
    const rows = this.store.database.prepare(`SELECT c.source_key,o.data_json FROM source_current c
      JOIN source_observations o ON o.observation_id=c.observation_id ORDER BY c.source_key`).all() as Array<{ source_key: string; data_json: string }>;
    const projected: SourceObservation[] = [];
    const generics: SourceObservation[] = [];
    const knownSessions = this.sessionIndex?.();
    const hasAttention = Boolean(this.store.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_attention_requests'").get());
    for (const row of rows) {
      const value = JSON.parse(row.data_json) as SourceObservation;
      if (deviceId !== undefined && !this.authorization.sourceObservationAllowed(deviceId, [row.source_key, sourceInstanceKey(value)])) continue;
      if (knownSessions && CLAUDE_LIKE_SOURCES.has(value.source_id) && !knownSessions.has(`${value.source_id}:${value.native_id}`)) continue;
      const health = this.store.database.prepare("SELECT status FROM source_health WHERE identity_key=?").get(sourceIdentityKey(value, "")) as { status: SourceHealth } | undefined;
      if (health && health.status !== "healthy") {
        value.availability = health.status;
        value.reason = ({ unconfigured: "not_configured", authentication_failed: "auth_failed", partial_failure: "partial", unreachable: "unreachable", stale: "expired", healthy: null })[health.status];
      }
      if (hasAttention) {
        const pending = this.store.database.prepare("SELECT observed_at FROM agent_attention_requests WHERE source_key=? AND state='observed' AND observed_at>? ORDER BY observed_at DESC LIMIT 1")
          .get(row.source_key, new Date(now - 30 * 60_000).toISOString()) as { observed_at: string } | undefined;
        if (!pending && value.status === "needs_attention" && value.attention) {
          const request = value.attention.request_id ? `${value.attention.kind}:${value.attention.request_id}` : value.attention.tool_use_id;
          const id = request === undefined ? value.observation_id : createHash("sha256").update(JSON.stringify([row.source_key, request])).digest("hex");
          const terminal = this.store.database.prepare("SELECT state FROM agent_attention_requests WHERE id=?").get(id) as { state: string } | undefined;
          if (terminal && terminal.state !== "observed") value.status = "unknown";
        }
        if (pending) { value.status = "needs_attention"; value.source_observed_at = pending.observed_at; }
      }
      const observedAt = Date.parse(value.source_observed_at);
      const ageMs = now - observedAt;
      if (Number.isFinite(observedAt) && ageMs > SOURCE_HISTORY_MS) continue;
      const freshMs = sourceFreshMs(value.status);
      if (freshMs !== null && (now < observedAt || ageMs > freshMs) && value.availability === "healthy") {
        value.availability = "stale"; value.reason = "expired";
      }
      if (genericObservationTitle(value.title)) {
        const named = this.namedTitle(row.source_key);
        if (named) value.title = named;
        else generics.push(value);
      }
      projected.push(value);
    }
    if (generics.length > 0 && this.titleResolver) {
      const resolved = this.titleResolver(generics);
      for (const value of projected) {
        if (!genericObservationTitle(value.title)) continue;
        const title = resolved.get(`${value.source_id}:${value.native_id}`);
        if (title) value.title = title;
      }
    }
    rollupParentObservedAt(projected);
    projected.sort((a, b) => sourceTaskRank(a.status) - sourceTaskRank(b.status)
      || b.source_observed_at.localeCompare(a.source_observed_at));
    return projected;
  }
}

function laterIso(left: string, right: string): string {
  return left > right ? left : right;
}

function rollupParentObservedAt(items: SourceObservation[]): void {
  const latest = new Map<string, string>();
  for (const item of items) {
    const selfKey = `${item.source_id}:${item.native_id}`;
    latest.set(selfKey, laterIso(latest.get(selfKey) ?? "", item.source_observed_at));
    if (!item.parent_native_id) continue;
    const parentKey = `${item.source_id}:${item.parent_native_id}`;
    latest.set(parentKey, laterIso(latest.get(parentKey) ?? "", item.source_observed_at));
  }
  for (const item of items) {
    const next = latest.get(`${item.source_id}:${item.native_id}`);
    if (next && next > item.source_observed_at) item.source_observed_at = next;
  }
}
