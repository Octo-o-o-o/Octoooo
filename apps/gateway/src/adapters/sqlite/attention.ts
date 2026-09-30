import type { Store } from "../../store.js";
import type { AttentionRepository, AttentionIntent, LegacyAttentionIntent } from "../../modules/attention/ports/repository.js";
export class SqliteAttentionRepository implements AttentionRepository {
  private readonly db;
  constructor(private readonly store: Store) {
    this.db = store.database;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_attention_requests (id TEXT PRIMARY KEY, source_key TEXT NOT NULL, state TEXT NOT NULL, observed_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_attention_outbox (id TEXT PRIMARY KEY, observation_id TEXT NOT NULL UNIQUE, observation_json TEXT NOT NULL, activity_id TEXT, event_id TEXT, state TEXT NOT NULL DEFAULT 'pending');
      CREATE TABLE IF NOT EXISTS agent_attention_session_ends (source_key TEXT PRIMARY KEY, ended_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS agent_attention_source ON agent_attention_requests(source_key,state,observed_at);
    `);
  }
  transaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  legacy(): LegacyAttentionIntent[] {
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='attention_intents'").get()) return [];
    return this.db.prepare("SELECT * FROM attention_intents").all() as LegacyAttentionIntent[];
  }
  endedAt(source: string): string | undefined { return (this.db.prepare("SELECT ended_at FROM agent_attention_session_ends WHERE source_key=?").get(source) as { ended_at: string } | undefined)?.ended_at; }
  requestState(id: string): string | undefined { return (this.db.prepare("SELECT state FROM agent_attention_requests WHERE id=?").get(id) as { state: string } | undefined)?.state; }
  insertRequest(id: string, source: string, state: string, observedAt: string): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO agent_attention_requests VALUES (?,?,?,?)").run(id, source, state, observedAt).changes > 0;
  }
  insertIntent(id: string, observationId: string, json: string, activityId: string | null, eventId: string | null, state: string, adoptLegacy = false): void {
    this.db.prepare(`INSERT ${adoptLegacy ? "OR IGNORE " : ""}INTO agent_attention_outbox(id,observation_id,observation_json,activity_id,event_id,state) VALUES (?,?,?,?,?,?)`).run(id, observationId, json, activityId, eventId, state);
  }
  endSession(source: string, observedAt: string): void {
    this.db.prepare("INSERT INTO agent_attention_session_ends VALUES (?,?) ON CONFLICT(source_key) DO UPDATE SET ended_at=MAX(ended_at,excluded.ended_at)").run(source, observedAt);
    this.db.prepare("UPDATE agent_attention_requests SET state='outcome_unknown' WHERE source_key=? AND observed_at<=? AND state='observed'").run(source, observedAt);
    this.db.prepare("UPDATE agent_attention_outbox SET state='superseded' WHERE state='pending' AND id IN (SELECT id FROM agent_attention_requests WHERE source_key=? AND state='outcome_unknown')").run(source);
  }
  endRequest(id: string, source: string, state: string, observedAt: string): void {
    this.db.prepare("INSERT INTO agent_attention_requests VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state").run(id, source, state, observedAt);
    this.db.prepare("UPDATE agent_attention_outbox SET state='superseded' WHERE id=? AND state='pending'").run(id);
  }
  hasRecentRequest(source: string, after: string): boolean { return !!this.db.prepare("SELECT 1 FROM agent_attention_requests WHERE source_key=? AND state='observed' AND observed_at>? LIMIT 1").get(source, after); }
  activityFor(observationId: string): { activity_id: string } | null { return this.db.prepare("SELECT activity_id FROM agent_attention_outbox WHERE observation_id=? AND activity_id IS NOT NULL").get(observationId) as { activity_id: string } | undefined ?? null; }
  expireRequests(before: string): void { this.db.prepare("UPDATE agent_attention_requests SET state='outcome_unknown' WHERE state='observed' AND observed_at<?").run(before); }
  pending(): AttentionIntent[] { return this.db.prepare("SELECT * FROM agent_attention_outbox WHERE state='pending' ORDER BY rowid LIMIT 64").all() as AttentionIntent[]; }
  intentState(id: string): string | undefined { return (this.db.prepare("SELECT state FROM agent_attention_outbox WHERE id=?").get(id) as { state: string } | undefined)?.state; }
  setIntentState(id: string, state: string): void { this.db.prepare("UPDATE agent_attention_outbox SET state=? WHERE id=?").run(state, id); }
  materialize(id: string, activityId: string, eventId: string): void { this.db.prepare("UPDATE agent_attention_outbox SET activity_id=?,event_id=? WHERE id=?").run(activityId, eventId, id); }
  event(id: string) { return this.store.getEvent(id); }
  publish(id: string): void { this.db.prepare("UPDATE agent_attention_outbox SET state='published' WHERE id=? AND state='pending'").run(id); }
}
