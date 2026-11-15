import type { ActivityCreatedResult, ActivityService } from "./activity-service.js";
import type { EventJournal } from "./events.js";
import { attentionTransitionKey, type SourceObservation } from "./source-observations.js";
import type { Store } from "./store.js";

interface Intent {
  transition_key: string;
  observation_json: string;
  activity_id: string | null;
  event_id: string | null;
}

const labels: Record<string, string> = {
  antigravity: "Antigravity", codex: "Codex", "claude-code": "Claude Code", cursor: "Cursor", grok: "Grok Build",
  kimi: "Kimi", glm: "GLM", devin: "Devin", dsh: "DeepSeek Harness", codebuddy: "CodeBuddy",
  workbuddy: "WorkBuddy", opencode: "OpenCode", qwen: "Qwen", qoder: "Qoder",
};

/** Local exactly-once creation; external delivery is deliberately not replayed after an uncertain attempt. */
export class AttentionIntents {
  private running: Promise<void> | null = null;
  constructor(
    private readonly store: Store,
    private readonly activities: ActivityService,
    private readonly journal: EventJournal,
    private readonly deliver: (result: ActivityCreatedResult) => Promise<void>,
  ) {
    store.database.prepare("UPDATE attention_intents SET delivery_state='uncertain' WHERE delivery_state='sending'").run();
  }

  receipt(observation: SourceObservation): { activity_id: string } | null {
    const key = attentionTransitionKey(observation);
    const row = this.store.database.prepare("SELECT activity_id FROM attention_intents WHERE transition_key=?").get(key) as { activity_id: string | null } | undefined;
    return row?.activity_id ? { activity_id: row.activity_id } : null;
  }

  drain(): Promise<void> {
    if (this.running) return this.running;
    const run = this.process();
    this.running = run;
    void run.finally(() => { this.running = null; }).catch(() => {});
    return run;
  }

  async settle(): Promise<void> { await this.running?.catch(() => {}); }

  private async process(): Promise<void> {
    if (this.store.database.inTransaction) throw new Error("Attention drain requires the outer commit");
    // Requery after each await so ingress arriving during a delivery is not lost.
    for (;;) {
      const intent = this.store.database.prepare("SELECT * FROM attention_intents WHERE delivery_state='pending' ORDER BY rowid LIMIT 1").get() as Intent | undefined;
      if (!intent) return;
      const result = this.store.runInTransaction((): ActivityCreatedResult => {
        if (intent.activity_id && intent.event_id) {
          const activity = this.activities.get(intent.activity_id);
          const event = this.store.getEvent(intent.event_id);
          if (!activity || !event) throw new Error("Attention intent references missing durable records");
          return { changed: true, activity, event };
        }
        const observation = JSON.parse(intent.observation_json) as SourceObservation;
        const created = this.activities.createInTransaction({
          title: `${labels[observation.source_id] ?? observation.source_id} 任务等待你处理`,
          body: [observation.title, `来源 ${observation.source_id} · 主机 ${observation.host_id} · 会话 ${observation.native_id}`,
            `请回到原工具处理；来源观测时间 ${observation.source_observed_at}。标记已读或关闭只改变这条事项，不影响原任务。`].join("\n"),
          sourceId: "webhook", urgency: "high", sensitivity: "low",
        });
        this.store.database.prepare("UPDATE attention_intents SET activity_id=?,event_id=? WHERE transition_key=?")
          .run(created.activity.id, created.event.event_id, intent.transition_key);
        return created;
      });
      // A failed JSONL write leaves a durable pending intent and is safe to retry.
      this.activities.publishCreated(result);
      this.journal.reconcileJsonl();
      this.store.database.prepare("UPDATE attention_intents SET delivery_state='sending' WHERE transition_key=?").run(intent.transition_key);
      try {
        await this.deliver(result);
        this.store.database.prepare("UPDATE attention_intents SET delivery_state='completed' WHERE transition_key=?").run(intent.transition_key);
      } catch (error) {
        this.store.database.prepare("UPDATE attention_intents SET delivery_state='uncertain' WHERE transition_key=?").run(intent.transition_key);
        throw error;
      }
    }
  }
}
