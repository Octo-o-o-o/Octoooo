import type Database from "better-sqlite3";
import { quarantinePersonalWork } from "./personal-schema.js";

/** A backup cannot prove what happened after its snapshot. Keep receipts, never replay them. */
export function quarantineRestoredWork(database: Database.Database): Record<string, number> {
  const changed: Record<string, number> = quarantinePersonalWork(database);
  const apply = (table: string, sql: string): void => {
    if (database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
      changed[table] = database.prepare(sql).run().changes;
    }
  };
  apply("source_delivery_receiver", "UPDATE source_delivery_receiver SET available=0, epoch=lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-8' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))");
  apply("source_deliveries", "UPDATE source_deliveries SET state='unknown' WHERE state IN ('pending','sending')");
  apply("agent_messages", `UPDATE agent_messages SET state='delivery_unknown', reason='backup_restore_requires_reconciliation', revision=revision+1
    WHERE state IN ('queued','dispatching','delivered')`);
  apply("agent_sessions", "UPDATE agent_sessions SET paused=1");
  apply("attention_intents", "UPDATE attention_intents SET delivery_state='uncertain' WHERE delivery_state IN ('pending','sending')");
  apply("agent_attention_requests", "UPDATE agent_attention_requests SET state='outcome_unknown' WHERE state='observed'");
  apply("agent_attention_outbox", "UPDATE agent_attention_outbox SET state='uncertain' WHERE state='pending'");
  apply("deliveries", "UPDATE deliveries SET status='unknown' WHERE status='pending'");
  apply("presentation_jobs", `UPDATE presentation_jobs SET state='upstream_unknown', error_code='backup_restore_requires_reconciliation',
    cost_amount='unknown', playback=CASE WHEN playback IN ('start_committed','playing') THEN 'playback_unknown' ELSE playback END, start_consumed=1, may_play_issued=0, fence_id=NULL, fence_expires_at=NULL
    WHERE state IN ('queued','submitting','ready')`);
  apply("presentation_prefs", "UPDATE presentation_prefs SET desired_tts=0, desired_avatar=0, hitl=0, revision=revision+1");
  apply("presentation_settings", "UPDATE presentation_settings SET hitl_enabled=0, hitl_device_id=NULL");
  apply("feishu_settings", "UPDATE feishu_settings SET enabled=0");
  apply("feishu_bindings", "UPDATE feishu_bindings SET state='revoked', generation=generation+1, subscribed=0, route=NULL, route_revision=route_revision+1");
  apply("feishu_inbox", "UPDATE feishu_inbox SET state='restore_quarantined' WHERE state='pending'");
  apply("feishu_outbox", "UPDATE feishu_outbox SET state='unknown', reason='backup_restore_requires_reconciliation' WHERE state IN ('pending','sending')");
  for (const table of ["agent_grants", "presentation_grants", "presentation_avatar_grants", "presentation_refs", "feishu_pairings", "feishu_actions"]) {
    apply(table, `DELETE FROM ${table}`);
  }
  return changed;
}
