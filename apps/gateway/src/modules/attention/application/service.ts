import { createHash } from "node:crypto";
import type { ActivityService } from "../../activity/application/service.js";
import { sourceIdentityKey } from "../../sources/domain/identity.js";
import type { SourceObservation, SourceStatus } from "@anyvia/contracts/resources";
import type { AttentionRepository } from "../ports/repository.js";
import type { Activity, EventEnvelope } from "@anyvia/contracts/types";

const FRESH_MS = 30 * 60_000;
type Accepted = { changed: boolean; observation: SourceObservation; previous: SourceStatus | null };

function requestIdentity(o: SourceObservation): string {
  const toolId = o.attention?.request_id ? `${o.attention.kind}:${o.attention.request_id}` : o.attention?.tool_use_id;
  return toolId === undefined ? o.observation_id : createHash("sha256").update(JSON.stringify([sourceIdentityKey(o, o.native_id), toolId])).digest("hex");
}

/** Observation-only requests and durable notification intents. No native answer path. */
export class AgentAttention {
  private pumping: Promise<void> | null = null;
  constructor(private readonly repository: AttentionRepository, private readonly activities: ActivityService,
    private readonly deliver: (activity: Activity, event: EventEnvelope) => Promise<void>,
    private readonly onFailure: () => void = () => {}) {
  }
  /** Adopt the earlier architecture outbox without replaying uncertain external delivery. */
  recoverLegacy(): void {
    this.repository.transaction(() => {
      const rows = this.repository.legacy();
      for (const row of rows) {
        const o = JSON.parse(row.observation_json) as SourceObservation;
        const id = requestIdentity(o);
        const sourceKey = sourceIdentityKey(o, o.native_id);
        const ended = this.repository.endedAt(sourceKey);
        const prior = this.repository.requestState(id);
        const superseded = (ended !== undefined && ended >= o.source_observed_at) || (prior !== undefined && prior !== "observed");
        const state = superseded ? "superseded" : row.delivery_state === "pending" ? "pending" : row.delivery_state === "completed" ? "published" : "uncertain";
        this.repository.insertRequest(id, sourceKey, state === "pending" ? "observed" : "outcome_unknown", o.source_observed_at);
        this.repository.insertIntent(id, o.observation_id, row.observation_json, row.activity_id, row.event_id, state, true);
      }
    });
  }
  /** Called inside the observation transaction; no network or JSONL writes here. */
  accept({ changed, observation: o, previous }: Accepted): void {
    const sourceKey = sourceIdentityKey(o, o.native_id);
    if (o.attention?.phase === "session_ended") {
      this.repository.endSession(sourceKey, o.source_observed_at);
      return;
    }
    const toolId = o.attention?.request_id ? `${o.attention.kind}:${o.attention.request_id}` : o.attention?.tool_use_id;
    const id = requestIdentity(o);
    if (o.attention?.phase === "ended" || o.attention?.phase === "unknown") {
      if (toolId === undefined) return;
      // A terminal tombstone is retained even if PostToolUse arrives before PreToolUse.
      this.repository.endRequest(id, sourceKey, o.attention.phase === 'unknown' ? 'outcome_unknown' : 'ended', o.source_observed_at);
      return;
    }
    if (o.status !== "needs_attention" || o.availability !== "healthy") return;
    if (Date.now() - Date.parse(o.source_observed_at) > FRESH_MS) return;
    const ended = this.repository.endedAt(sourceKey);
    if (ended && ended >= o.source_observed_at) return;
    if (toolId === undefined) {
      if (!changed || (!o.attention && previous === "needs_attention")) return;
      // Anonymous notifications coalesce briefly; unrelated activity is not proof of resolution.
      if (o.attention && this.repository.hasRecentRequest(sourceKey, new Date(Date.now() - 30_000).toISOString())) return;
    }
    const added = this.repository.insertRequest(id, sourceKey, "observed", o.source_observed_at);
    if (!added) return;
    this.repository.insertIntent(id, o.observation_id, JSON.stringify(o), null, null, "pending");
  }
  activityFor(observationId: string): { activity_id: string } | null { return this.repository.activityFor(observationId); }

  pump(): Promise<void> {
    if (this.pumping) return this.pumping;
    this.pumping = this.drain().catch(() => this.onFailure()).finally(() => { this.pumping = null; });
    return this.pumping;
  }
  private async drain(): Promise<void> {
    const cutoff = new Date(Date.now() - FRESH_MS).toISOString();
    this.repository.expireRequests(cutoff);
    const rows = this.repository.pending();
    for (const row of rows) {
      try {
        // Another request can end while an earlier delivery is awaiting the network.
        const live = this.repository.intentState(row.id);
        if (live !== "pending") continue;
        const o = JSON.parse(row.observation_json) as SourceObservation;
        if (o.source_observed_at < cutoff) {
          this.repository.setIntentState(row.id, "expired");
          continue;
        }
        const result = this.repository.transaction(() => {
          // Materialization and its durable reference commit together. A crash cannot duplicate the Activity.
          if (row.activity_id && row.event_id) return { activity: this.activities.get(row.activity_id)!, event: this.repository.event(row.event_id)! };
          const labels: Record<string, string> = { antigravity: "Antigravity", codex: "Codex", "claude-code": "Claude Code", cursor: "Cursor",
            grok: "Grok Build", kimi: "Kimi", glm: "GLM", devin: "Devin", dsh: "DeepSeek Harness",
            codebuddy: "CodeBuddy", workbuddy: "WorkBuddy", opencode: "OpenCode", qwen: "Qwen", qoder: "Qoder" };
          const created = this.activities.createInTransaction({
            title: `${labels[o.source_id] ?? o.source_id} 任务等待你处理`,
            body: [o.title, `来源 ${o.source_id} · 主机 ${o.host_id} · 会话 ${o.native_id}`,
              `请回到原工具处理；来源观测时间 ${o.source_observed_at}。这是观察提醒，当前状态可能已变化。标记已读或关闭只改变这条事项，不影响原任务。`].join("\n"),
            sourceId: "webhook", urgency: "high", sensitivity: "low", actions: [],
          });
          this.repository.materialize(row.id, created.activity.id, created.event.event_id);
          return created;
        });
        if (!result.activity || !result.event) throw new Error("attention materialization missing");
        await this.deliver(result.activity, result.event);
        this.repository.publish(row.id);
      } catch {
        this.onFailure();
        // Keep the same Activity/event for retry. Publication is at-least-once, not proof of device presentation.
      }
    }
  }
}
