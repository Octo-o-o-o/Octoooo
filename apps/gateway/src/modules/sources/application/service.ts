import { createHash } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { SourceStatus, SourceHealth, SourceObservation, ObservationInput } from "@anyvia/contracts/resources";
import { sourceIdentityKey, attentionTransitionKey, sourceInstanceKey, type SourceIdentity } from "../domain/identity.js";
import { identityText, observationInput, genericObservationTitle, sourceFreshMs, sourceTaskRank, SOURCE_HISTORY_MS, rollupParentObservedAt } from "../domain/observation.js";
import type { SourceRepository, SourceAuthorization } from "../ports/repository.js";
export type ObservationTitleResolver = (pending: SourceObservation[]) => Map<string, string>;
export type ObservationSessionIndex = () => Set<string>;
const CLAUDE_LIKE_SOURCES = new Set(["antigravity", "claude-code", "kimi", "glm", "dsh", "codebuddy", "workbuddy", "opencode", "qwen", "qoder", "devin"]);

export class SourceObservations {
  constructor(
    private readonly repository: SourceRepository,
    private readonly authorization: SourceAuthorization,
    private readonly titleResolver?: ObservationTitleResolver,
    private readonly sessionIndex?: ObservationSessionIndex,
    private acceptHook: ((event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }) => void) | null = null,
  ) {
  }
  setAcceptHook(hook: (event: { changed: boolean; observation: SourceObservation; previous: SourceStatus | null }) => void): void {
    this.acceptHook = hook;
  }
  setHealth(identity: SourceIdentity, status: SourceHealth, observedAt = new Date().toISOString()): void {
    for (const value of Object.values(identity)) identityText(value);
    if (!["healthy", "unconfigured", "authentication_failed", "partial_failure", "unreachable", "stale"].includes(status)) throw new ApplicationError("来源健康状态无效");
    if (!Number.isFinite(Date.parse(observedAt))) throw new ApplicationError("来源健康观测时间无效");
    const observed = new Date(observedAt).toISOString();
    const key = sourceIdentityKey(identity, "");
    this.repository.transaction(() => {
      const prior = this.repository.healthStatus(key);
      const updated = this.repository.setHealth(key, identity, status, observed);
      // 只推进水位（状态不变）时投影不变，不写同步变更；否则每次 hook 都会为该来源全部任务追加增量。
      if (!updated || (prior ?? "healthy") === status) return;
      if (this.repository.syncAvailable()) {
        for (const row of this.repository.healthRows()) {
          if (sourceIdentityKey(row.observation, "") === key) this.repository.changed(row.key);
        }
      }
    });
  }
  health(): Array<{ identity: SourceIdentity; status: SourceHealth; updated_at: string }> {
    return this.repository.health();
  }
  ingestHook(input: ObservationInput): ReturnType<SourceObservations["ingest"]> {
    return this.acceptLive(input, true);
  }
  ingestLive(input: ObservationInput): ReturnType<SourceObservations["ingest"]> {
    return this.acceptLive(input, false);
  }
  private acceptLive(input: ObservationInput, hook: boolean): ReturnType<SourceObservations["ingest"]> {
    return this.repository.transaction(() => {
      const result = this.ingest(input);
      if (result.changed) {
        if (hook) this.repository.setHook(sourceIdentityKey(result.observation, result.observation.native_id), Date.parse(result.observation.source_observed_at), result.observation.status);
        const { source_id, instance_id, host_id } = result.observation;
        this.setHealth({ source_id, instance_id, host_id }, "healthy", result.observation.source_observed_at);
      }
      return result;
    });
  }
  scanSuperseded(input: ObservationInput, activityAt: number | undefined, historyMs: number): boolean {
    this.repository.pruneHooks(Date.now() - historyMs);
    const hook = this.repository.hook(sourceIdentityKey(input, input.native_id));
    // Dated Claude/Codex activity distinguishes actual input from transcript bookkeeping.
    const graceMs = ["antigravity", "claude-code", "codex", "kimi", "glm"].includes(input.source_id) ? 0 : 30_000;
    return hook !== undefined && hook.status !== input.status && (activityAt === undefined || activityAt <= hook.observed_at + graceMs);
  }
  /** `previous` is the status of the observation that was current for this task before this call (null when first seen). */
  ingest(input: ObservationInput, now = new Date().toISOString(), attention = false): { changed: boolean; observation: SourceObservation; previous: SourceStatus | null } {
    const value = observationInput(input);
    if (!this.authorization.enabled("source", value.source_id)) throw new ApplicationError("来源接入已暂停", "forbidden");
    if (Date.parse(value.source_observed_at) > Date.parse(now) + 300000) throw new ApplicationError("来源观测时间超前");
    return this.repository.transaction(() => {
      const key = sourceIdentityKey(value, value.native_id);
      const existing = this.repository.observation(value.observation_id);
      if (existing) {
        const prior = existing;
        const drop = (row: object) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "received_at" && key !== "title"));
        if (JSON.stringify(drop(prior)) !== JSON.stringify(drop(value))) throw new ApplicationError("观测标识内容冲突", "conflict");
        const previous = this.currentStatus(key);
        this.acceptHook?.({ changed: false, observation: prior, previous });
        return { changed: false, observation: prior, previous };
      }
      const previous = this.currentStatus(key);
      const current = this.repository.current(key);
      const changed = !current || value.source_observed_at >= current.source_observed_at;
      let observation = { ...value, received_at: now };
      if (changed && current) {
        const prior = current;
        if (genericObservationTitle(observation.title) && !genericObservationTitle(prior.title)) {
          observation = { ...observation, title: prior.title };
        }
      }
      this.repository.insert(key, observation);
      if (changed) this.repository.setCurrent(key, value.observation_id);
      this.acceptHook?.({ changed, observation, previous });
      if (attention && changed && observation.status === "needs_attention" && previous !== "needs_attention") {
        const transition = attentionTransitionKey(observation);
        this.repository.legacyAttention(transition, observation);
      }
      return { changed, observation, previous };
    });
  }
  private namedTitle(sourceKey: string): string | null {
    const rows = this.repository.history(sourceKey);
    for (const row of rows) {
      const title = row.title;
      if (!genericObservationTitle(title)) return title;
    }
    return null;
  }
  private currentStatus(key: string): SourceStatus | null {
    return this.repository.current(key)?.status ?? null;
  }
  observedStatus(device: string, sourceKey: string, version: string): SourceStatus | null {
    if (!this.list(device).some(row => sourceIdentityKey(row, row.native_id) === sourceKey)) return null;
    return this.repository.observedStatus(version, sourceKey);
  }
  list(deviceId?: string, now = Date.now()): SourceObservation[] {
    const rows = this.repository.currentRows();
    const projected: SourceObservation[] = [];
    const generics: SourceObservation[] = [];
    const knownSessions = this.sessionIndex?.();
    const hasAttention = this.repository.attentionAvailable();
    for (const row of rows) {
      const value = row.observation;
      if (deviceId !== undefined && !this.authorization.sourceObservationAllowed(deviceId, [row.key, sourceInstanceKey(value)])) continue;
      if (knownSessions && CLAUDE_LIKE_SOURCES.has(value.source_id) && !knownSessions.has(`${value.source_id}:${value.native_id}`)) continue;
      const health = this.repository.healthStatus(sourceIdentityKey(value, ""));
      if (health && health !== "healthy") {
        value.availability = health;
        value.reason = ({ unconfigured: "not_configured", authentication_failed: "auth_failed", partial_failure: "partial", unreachable: "unreachable", stale: "expired", healthy: null })[health];
      }
      if (hasAttention) {
        const pending = this.repository.pendingAttention(row.key, new Date(now - 30 * 60_000).toISOString());
        if (!pending && value.status === "needs_attention" && value.attention) {
          const request = value.attention.request_id ? `${value.attention.kind}:${value.attention.request_id}` : value.attention.tool_use_id;
          const id = request === undefined ? value.observation_id : createHash("sha256").update(JSON.stringify([row.key, request])).digest("hex");
          const terminal = this.repository.attentionState(id);
          if (terminal && terminal !== "observed") value.status = "unknown";
        }
        if (pending) { value.status = "needs_attention"; value.source_observed_at = pending; }
      }
      const observedAt = Date.parse(value.source_observed_at);
      const ageMs = now - observedAt;
      if (Number.isFinite(observedAt) && ageMs > SOURCE_HISTORY_MS) continue;
      const freshMs = sourceFreshMs(value.status);
      if (freshMs !== null && (now < observedAt || ageMs > freshMs) && value.availability === "healthy") {
        value.availability = "stale"; value.reason = "expired";
      }
      if (genericObservationTitle(value.title)) {
        const named = this.namedTitle(row.key);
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
