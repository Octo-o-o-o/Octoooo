import { createHash } from "node:crypto";
import type { ActivityService } from "./activity-service.js";
import { sourceIdentityKey, type SourceObservation, type SourceStatus } from "./source-observations.js";
import type { Store } from "./store.js";
import type { Activity, EventEnvelope } from "./types.js";

const FRESH_MS = 30 * 60_000;
type Accepted = { changed: boolean; observation: SourceObservation; previous: SourceStatus | null };
type Intent = { id: string; observation_json: string; activity_id: string | null; event_id: string | null };

function requestIdentity(o: SourceObservation): string {
  const toolId = o.attention?.request_id ? `${o.attention.kind}:${o.attention.request_id}` : o.attention?.tool_use_id;
  return toolId === undefined ? o.observation_id : createHash("sha256").update(JSON.stringify([sourceIdentityKey(o, o.native_id), toolId])).digest("hex");
}

/** Observation-only requests and durable notification intents. No native answer path. */
export class AgentAttention {
  private pumping: Promise<void> | null = null;
  constructor(private readonly store: Store, private readonly activities: ActivityService,
    private readonly deliver: (activity: Activity, event: EventEnvelope) => Promise<void>,
    private readonly onFailure: () => void = () => {}) {
    store.database.exec(`
      CREATE TABLE IF NOT EXISTS agent_attention_requests (
        id TEXT PRIMARY KEY, source_key TEXT NOT NULL, state TEXT NOT NULL, observed_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_attention_outbox (
        id TEXT PRIMARY KEY, observation_id TEXT NOT NULL UNIQUE, observation_json TEXT NOT NULL,
        activity_id TEXT, event_id TEXT, state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE TABLE IF NOT EXISTS agent_attention_session_ends (source_key TEXT PRIMARY KEY, ended_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS agent_attention_source ON agent_attention_requests(source_key,state,observed_at);
    `);
  }
  /** Adopt the earlier architecture outbox without replaying uncertain external delivery. */
  recoverLegacy(): void {
    const db = this.store.database;
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='attention_intents'").get()) return;
    this.store.runInTransaction(() => {
      const rows = db.prepare("SELECT * FROM attention_intents").all() as Array<{
        observation_json: string; activity_id: string | null; event_id: string | null; delivery_state: string;
      }>;
      for (const row of rows) {
        const o = JSON.parse(row.observation_json) as SourceObservation;
        const id = requestIdentity(o);
        const sourceKey = sourceIdentityKey(o, o.native_id);
        const ended = db.prepare("SELECT ended_at FROM agent_attention_session_ends WHERE source_key=?").get(sourceKey) as { ended_at: string } | undefined;
        const prior = db.prepare("SELECT state FROM agent_attention_requests WHERE id=?").get(id) as { state: string } | undefined;
        const superseded = (ended !== undefined && ended.ended_at >= o.source_observed_at) || (prior !== undefined && prior.state !== "observed");
        const state = superseded ? "superseded" : row.delivery_state === "pending" ? "pending" : row.delivery_state === "completed" ? "published" : "uncertain";
        db.prepare("INSERT OR IGNORE INTO agent_attention_requests VALUES (?,?,?,?)")
          .run(id, sourceKey, state === "pending" ? "observed" : "outcome_unknown", o.source_observed_at);
        db.prepare("INSERT OR IGNORE INTO agent_attention_outbox(id,observation_id,observation_json,activity_id,event_id,state) VALUES (?,?,?,?,?,?)")
          .run(id, o.observation_id, row.observation_json, row.activity_id, row.event_id, state);
      }
    });
  }
  /** Called inside the observation transaction; no network or JSONL writes here. */
  accept({ changed, observation: o, previous }: Accepted): void {
    const db = this.store.database;
    const sourceKey = sourceIdentityKey(o, o.native_id);
    if (o.attention?.phase === "session_ended") {
      db.prepare("INSERT INTO agent_attention_session_ends VALUES (?,?) ON CONFLICT(source_key) DO UPDATE SET ended_at=MAX(ended_at,excluded.ended_at)").run(sourceKey, o.source_observed_at);
      db.prepare("UPDATE agent_attention_requests SET state='outcome_unknown' WHERE source_key=? AND observed_at<=? AND state='observed'").run(sourceKey, o.source_observed_at);
      db.prepare("UPDATE agent_attention_outbox SET state='superseded' WHERE state='pending' AND id IN (SELECT id FROM agent_attention_requests WHERE source_key=? AND state='outcome_unknown')").run(sourceKey);
      return;
    }
    const toolId = o.attention?.request_id ? `${o.attention.kind}:${o.attention.request_id}` : o.attention?.tool_use_id;
    const id = requestIdentity(o);
    if (o.attention?.phase === "ended" || o.attention?.phase === "unknown") {
      if (toolId === undefined) return;
      // A terminal tombstone is retained even if PostToolUse arrives before PreToolUse.
      db.prepare(`INSERT INTO agent_attention_requests VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state`)
        .run(id, sourceKey, o.attention.phase === 'unknown' ? 'outcome_unknown' : 'ended', o.source_observed_at);
      db.prepare("UPDATE agent_attention_outbox SET state='superseded' WHERE id=? AND state='pending'").run(id);
      return;
    }
    if (o.status !== "needs_attention" || o.availability !== "healthy") return;
    if (Date.now() - Date.parse(o.source_observed_at) > FRESH_MS) return;
    const ended = db.prepare("SELECT ended_at FROM agent_attention_session_ends WHERE source_key=?").get(sourceKey) as { ended_at: string } | undefined;
    if (ended && ended.ended_at >= o.source_observed_at) return;
    if (toolId === undefined) {
      if (!changed || (!o.attention && previous === "needs_attention")) return;
      // Anonymous notifications coalesce briefly; unrelated activity is not proof of resolution.
      if (o.attention && db.prepare("SELECT 1 FROM agent_attention_requests WHERE source_key=? AND state='observed' AND observed_at>? LIMIT 1")
        .get(sourceKey, new Date(Date.now() - 30_000).toISOString())) return;
    }
    const added = db.prepare("INSERT OR IGNORE INTO agent_attention_requests VALUES (?,?,'observed',?)").run(id, sourceKey, o.source_observed_at);
    if (!added.changes) return;
    db.prepare("INSERT INTO agent_attention_outbox(id,observation_id,observation_json) VALUES (?,?,?)").run(id, o.observation_id, JSON.stringify(o));
  }
  activityFor(observationId: string): { activity_id: string } | null {
    const row = this.store.database.prepare("SELECT activity_id FROM agent_attention_outbox WHERE observation_id=? AND activity_id IS NOT NULL").get(observationId) as { activity_id: string } | undefined;
    return row ?? null;
  }
  pump(): Promise<void> {
    if (this.pumping) return this.pumping;
    this.pumping = this.drain().catch(() => this.onFailure()).finally(() => { this.pumping = null; });
    return this.pumping;
  }
  private async drain(): Promise<void> {
    const db = this.store.database;
    const cutoff = new Date(Date.now() - FRESH_MS).toISOString();
    db.prepare("UPDATE agent_attention_requests SET state='outcome_unknown' WHERE state='observed' AND observed_at<?").run(cutoff);
    const rows = db.prepare("SELECT * FROM agent_attention_outbox WHERE state='pending' ORDER BY rowid LIMIT 64").all() as Intent[];
    for (const row of rows) {
      try {
        // Another request can end while an earlier delivery is awaiting the network.
        const live = db.prepare("SELECT state FROM agent_attention_outbox WHERE id=?").get(row.id) as { state: string } | undefined;
        if (live?.state !== "pending") continue;
        const o = JSON.parse(row.observation_json) as SourceObservation;
        if (o.source_observed_at < cutoff) {
          db.prepare("UPDATE agent_attention_outbox SET state='expired' WHERE id=?").run(row.id);
          continue;
        }
        const result = this.store.runInTransaction(() => {
          // Materialization and its durable reference commit together. A crash cannot duplicate the Activity.
          if (row.activity_id && row.event_id) return { activity: this.activities.get(row.activity_id)!, event: this.store.getEvent(row.event_id)! };
          const labels: Record<string, string> = { codex: "Codex", "claude-code": "Claude Code", cursor: "Cursor",
            grok: "Grok Build", kimi: "Kimi", glm: "GLM", devin: "Devin", dsh: "DeepSeek Harness",
            codebuddy: "CodeBuddy", workbuddy: "WorkBuddy", opencode: "OpenCode", qwen: "Qwen", qoder: "Qoder" };
          const created = this.activities.createInTransaction({
            title: `${labels[o.source_id] ?? o.source_id} 任务等待你处理`,
            body: [o.title, `来源 ${o.source_id} · 主机 ${o.host_id} · 会话 ${o.native_id}`,
              `请回到原工具处理；来源观测时间 ${o.source_observed_at}。这是观察提醒，当前状态可能已变化。标记已读或关闭只改变这条事项，不影响原任务。`].join("\n"),
            sourceId: "webhook", urgency: "high", sensitivity: "low", actions: [],
          });
          db.prepare("UPDATE agent_attention_outbox SET activity_id=?,event_id=? WHERE id=?").run(created.activity.id, created.event.event_id, row.id);
          return created;
        });
        if (!result.activity || !result.event) throw new Error("attention materialization missing");
        await this.deliver(result.activity, result.event);
        db.prepare("UPDATE agent_attention_outbox SET state='published' WHERE id=? AND state='pending'").run(row.id);
      } catch {
        this.onFailure();
        // Keep the same Activity/event for retry. Publication is at-least-once, not proof of device presentation.
      }
    }
  }
}
