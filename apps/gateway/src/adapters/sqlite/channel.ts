import type { Binding, Incoming, Outgoing } from "../../modules/channel/domain/records.js";
import type { ChannelRepository } from "../../modules/channel/ports/repository.js";
import { sqliteUnitOfWork } from "./unit-of-work.js";
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { ClientError } from "../../client-error.js";
import { digest, type PrivateMessage } from "../../modules/channel/domain/protocol.js";

export class ChannelStore implements ChannelRepository {
  transaction<T>(operation: () => T): T { return sqliteUnitOfWork(this.db).run(operation); }
  hasFault(): unknown { return this.db.prepare("SELECT 1 FROM feishu_faults").get() as unknown; }
  markInterruptedSends(installation: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='unknown',reason='disable_during_send' WHERE state='sending' AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(installation) as { changes: number }; }
  hasBacklogOverflow(): unknown { return this.db.prepare("SELECT 1 FROM feishu_faults WHERE kind='backlog_overflow'").get() as unknown; }
  deleteCompletedInbox(cutoff: number, installation: string): { changes: number } { return this.db.prepare("DELETE FROM feishu_inbox WHERE state='done' AND created<? AND installation=?").run(cutoff, installation) as { changes: number }; }
  deleteTerminalOutbox(cutoff: number, installation: string): { changes: number } { return this.db.prepare("DELETE FROM feishu_outbox WHERE state IN ('confirmed','suppressed','rejected') AND created<? AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(cutoff, installation) as { changes: number }; }
  deleteExpiredActions(cutoff: number): { changes: number } { return this.db.prepare("DELETE FROM feishu_actions WHERE expires<?").run(cutoff) as { changes: number }; }
  deleteExpiredPairings(cutoff: number): { changes: number } { return this.db.prepare("DELETE FROM feishu_pairings WHERE expires<?").run(cutoff) as { changes: number }; }
  completeInbox(id: string): { changes: number } { return this.db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=?").run(id) as { changes: number }; }
  pendingPairing(binding: string, now: number): { code: string } | undefined { return this.db.prepare("SELECT code FROM feishu_pairings WHERE binding=? AND used=0 AND expires>?").get(binding, now) as { code: string } | undefined; }
  insertPairing(id: string, binding: string, code: string, expires: number): { changes: number } { return this.db.prepare("INSERT INTO feishu_pairings VALUES (?,?,?,?,0)").run(id, binding, code, expires) as { changes: number }; }
  setSubscribed(subscribed: number, binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_bindings SET subscribed=? WHERE id=?").run(subscribed, binding) as { changes: number }; }
  startSubscription(binding: string): { changes: number } { return this.db.prepare("INSERT INTO feishu_subscriptions VALUES (?,(SELECT coalesce(max(sequence),0) FROM feishu_changes)) ON CONFLICT(binding) DO NOTHING").run(binding) as { changes: number }; }
  deleteSubscription(binding: string): { changes: number } { return this.db.prepare("DELETE FROM feishu_subscriptions WHERE binding=?").run(binding) as { changes: number }; }
  suppressUnsubscribed(binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='unsubscribed' WHERE binding=? AND anchor IS NULL AND state='pending'").run(binding) as { changes: number }; }
  selectRoute(route: string, binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_bindings SET route=?,route_revision=route_revision+1 WHERE id=?").run(route, binding) as { changes: number }; }
  insertAction(token: string, binding: string, generation: number, fingerprint: string, action: string, target: string, revision: number, turn: string | null, expires: number, business: string): { changes: number } { return this.db.prepare("INSERT INTO feishu_actions VALUES (?,?,?,?,?,?,?,?,?,?,NULL)").run(token, binding, generation, fingerprint, action, target, revision, turn, expires, business) as { changes: number }; }
  reserveAction(token: string, binding: string, generation: number, fingerprint: string, action: string, target: string, revision: number, turn: string | null, expires: number, business: string): { changes: number } { return this.db.prepare("INSERT OR IGNORE INTO feishu_actions VALUES (?,?,?,?,?,?,?,?,?,?,NULL)").run(token, binding, generation, fingerprint, action, target, revision, turn, expires, business) as { changes: number }; }
  actionReceipt(token: string): { revision: number; consumed: string | null } { return this.db.prepare("SELECT revision,consumed FROM feishu_actions WHERE token=?").get(token) as { revision: number; consumed: string | null }; }
  consumeAction(consumed: string, token: string): { changes: number } { return this.db.prepare("UPDATE feishu_actions SET consumed=? WHERE token=?").run(consumed, token) as { changes: number }; }
  action(token: string): { binding: string; generation: number; fingerprint: string; action: string; target: string; revision: number; turn: string; expires: number; business: string; consumed: string | null } | undefined { return this.db.prepare("SELECT * FROM feishu_actions WHERE token=?").get(token) as { binding: string; generation: number; fingerprint: string; action: string; target: string; revision: number; turn: string; expires: number; business: string; consumed: string | null } | undefined; }
  anchoredRequest(remote: string | null, binding: string, generation: number): {request:string} | undefined { return this.db.prepare("SELECT c.request FROM feishu_commands c JOIN feishu_outbox o ON o.anchor=c.anchor AND o.binding=c.binding WHERE o.remote=? AND c.binding=? AND c.generation=? LIMIT 1").get(remote, binding, generation) as {request:string} | undefined; }
  insertCommand(request: string, binding: string, generation: number, fingerprint: string, anchor: string): { changes: number } { return this.db.prepare("INSERT OR IGNORE INTO feishu_commands VALUES (?,?,?,?,?,'queued')").run(request, binding, generation, fingerprint, anchor) as { changes: number }; }
  matchingPairing(binding: string, code: string, now: number): unknown { return this.db.prepare("SELECT * FROM feishu_pairings WHERE binding=? AND code=? AND used=0 AND expires>?").get(binding, code, now) as unknown; }
  activateBinding(fingerprint: string, binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_bindings SET state='active',generation=generation+1,route=NULL,route_revision=route_revision+1,fingerprint=? WHERE id=?").run(fingerprint, binding) as { changes: number }; }
  consumePairings(binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_pairings SET used=1 WHERE binding=?").run(binding) as { changes: number }; }
  revokeBinding(binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_bindings SET state='revoked',generation=generation+1,subscribed=0,route=NULL,route_revision=route_revision+1 WHERE id=?").run(binding) as { changes: number }; }
  suppressRevoked(binding: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='binding_revoked' WHERE binding=? AND state='pending'").run(binding) as { changes: number }; }
  changes(): Array<{ sequence: number; kind: string; target: string; state: string }> { return this.db.prepare("SELECT * FROM feishu_changes ORDER BY sequence LIMIT 50").all() as Array<{ sequence: number; kind: string; target: string; state: string }>; }
  command(request: string, binding: string): { generation: number; fingerprint: string; anchor: string } | undefined { return this.db.prepare("SELECT * FROM feishu_commands WHERE request=? AND binding=?").get(request, binding) as { generation: number; fingerprint: string; anchor: string } | undefined; }
  subscribedBefore(binding: string, sequence: number): unknown { return this.db.prepare("SELECT 1 FROM feishu_subscriptions WHERE binding=? AND after_sequence<?").get(binding, sequence) as unknown; }
  lastNotified(binding: string, target: string): {state:string} | undefined { return this.db.prepare("SELECT state FROM feishu_notified WHERE binding=? AND target=?").get(binding, target) as {state:string} | undefined; }
  recordNotified(binding: string, target: string, state: string): { changes: number } { return this.db.prepare("INSERT INTO feishu_notified VALUES (?,?,?) ON CONFLICT(binding,target) DO UPDATE SET state=excluded.state").run(binding, target, state) as { changes: number }; }
  deleteChange(sequence: number): { changes: number } { return this.db.prepare("DELETE FROM feishu_changes WHERE sequence=?").run(sequence) as { changes: number }; }
  pendingDelivery(installation: string): Outgoing | undefined { return this.db.prepare("SELECT o.* FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? AND o.state='pending' ORDER BY o.rowid LIMIT 1").get(installation) as Outgoing | undefined; }
  suppressUnauthorized(id: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='authorization_changed' WHERE id=?").run(id) as { changes: number }; }
  markSending(id: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='sending' WHERE id=?").run(id) as { changes: number }; }
  deliveryResult(state: string, remote: string | null, reason: string, confirmedState: string, id: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state=?,remote=?,reason=?,content=CASE WHEN ?='confirmed' THEN '' ELSE content END WHERE id=?").run(state, remote, reason, confirmedState, id) as { changes: number }; }
  deliveryUnknown(id: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='unknown',reason='send_exception' WHERE id=?").run(id) as { changes: number }; }
  controlTrial(receipt: string | null, request: string, binding: string, generation: number, fingerprint: string): unknown { return this.db.prepare("SELECT 1 FROM feishu_control_trials t JOIN feishu_commands c ON c.request=t.request WHERE t.receipt=? AND t.request=? AND c.binding=? AND c.generation=? AND c.fingerprint=?").get(receipt, request, binding, generation, fingerprint) as unknown; }
  abandonDelivery(id: string, installation: string): { changes: number } { return this.db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='owner_abandoned_no_replay' WHERE id=? AND state IN ('unknown','rejected') AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(id, installation) as { changes: number }; }
  discardIncoming(id: string, installation: string): { changes: number } { return this.db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=? AND state='pending' AND installation=?").run(id, installation) as { changes: number }; }
  clearChanges(): { changes: number } { return this.db.prepare("DELETE FROM feishu_changes").run() as { changes: number }; }
  clearFaults(): { changes: number } { return this.db.prepare("DELETE FROM feishu_faults").run() as { changes: number }; }
  clearSubscriptions(): { changes: number } { return this.db.prepare("DELETE FROM feishu_subscriptions").run() as { changes: number }; }
  clearSubscribed(installation: string): { changes: number } { return this.db.prepare("UPDATE feishu_bindings SET subscribed=0 WHERE installation=?").run(installation) as { changes: number }; }
  faults(): unknown[] { return this.db.prepare("SELECT * FROM feishu_faults").all() as unknown[]; }
  pendingPairings(installation: string, now: number): unknown[] { return this.db.prepare("SELECT p.* FROM feishu_pairings p JOIN feishu_bindings b ON b.id=p.binding WHERE b.installation=? AND p.used=0 AND p.expires>?").all(installation, now) as unknown[]; }
  recoveryOutbox(installation: string): unknown[] { return this.db.prepare("SELECT o.id,o.state,o.reason,o.remote,o.anchor FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? AND o.state IN ('unknown','rejected') ORDER BY o.created LIMIT 100").all(installation) as unknown[]; }
  recoveryInbox(installation: string): unknown[] { return this.db.prepare("SELECT id,message,created FROM feishu_inbox WHERE installation=? AND state='pending' ORDER BY created LIMIT 100").all(installation) as unknown[]; }
  outboxCounts(installation: string): unknown[] { return this.db.prepare("SELECT o.state,count(*) count FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? GROUP BY o.state").all(installation) as unknown[]; }
  inboxCounts(installation: string): unknown[] { return this.db.prepare("SELECT state,count(*) count FROM feishu_inbox WHERE installation=? GROUP BY state").all(installation) as unknown[]; }
  static disablePersisted(db: Database.Database): void {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='feishu_settings'").get()) db.prepare("UPDATE feishu_settings SET enabled=0").run();
  }
  static ownsPairing(db: Database.Database, code: string): boolean {
    return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='feishu_pairings'").get() && !!db.prepare("SELECT 1 FROM feishu_pairings WHERE code=?").get(code);
  }
  constructor(readonly db: Database.Database, readonly installation: string) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS feishu_control_trials (receipt TEXT PRIMARY KEY, request TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS feishu_settings (installation TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS feishu_bindings (id TEXT PRIMARY KEY, installation TEXT NOT NULL, actor TEXT NOT NULL, chat TEXT NOT NULL, device TEXT NOT NULL UNIQUE,
        generation INTEGER NOT NULL, state TEXT NOT NULL, subscribed INTEGER NOT NULL DEFAULT 0, route TEXT, route_revision INTEGER NOT NULL DEFAULT 0, fingerprint TEXT NOT NULL DEFAULT '', UNIQUE(installation,actor,chat));
      CREATE TABLE IF NOT EXISTS feishu_pairings (id TEXT PRIMARY KEY, binding TEXT NOT NULL, code TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS feishu_inbox (id TEXT PRIMARY KEY, installation TEXT NOT NULL, event TEXT NOT NULL, message TEXT NOT NULL, binding TEXT NOT NULL, generation INTEGER NOT NULL,
        fingerprint TEXT NOT NULL, payload TEXT NOT NULL, hash TEXT NOT NULL, state TEXT NOT NULL, business TEXT NOT NULL, created INTEGER NOT NULL, route TEXT, route_revision INTEGER NOT NULL, UNIQUE(installation,event), UNIQUE(installation,message));
      CREATE TABLE IF NOT EXISTS feishu_outbox (id TEXT PRIMARY KEY, binding TEXT NOT NULL, generation INTEGER NOT NULL, fingerprint TEXT NOT NULL, anchor TEXT,
        content TEXT NOT NULL, state TEXT NOT NULL, remote TEXT, reason TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feishu_actions (token TEXT PRIMARY KEY, binding TEXT NOT NULL, generation INTEGER NOT NULL, fingerprint TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
        revision INTEGER NOT NULL, turn TEXT, expires INTEGER NOT NULL, business TEXT NOT NULL, consumed TEXT);
      CREATE TABLE IF NOT EXISTS feishu_subscriptions (binding TEXT PRIMARY KEY, after_sequence INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feishu_commands (request TEXT PRIMARY KEY, binding TEXT NOT NULL, generation INTEGER NOT NULL, fingerprint TEXT NOT NULL, anchor TEXT NOT NULL, last_state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feishu_faults (kind TEXT PRIMARY KEY, occurred INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feishu_changes (sequence INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, target TEXT NOT NULL, state TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS feishu_agent_change AFTER UPDATE OF state ON agent_messages WHEN NEW.state != OLD.state AND EXISTS (SELECT 1 FROM feishu_commands WHERE request=NEW.id) BEGIN
        INSERT INTO feishu_changes(kind,target,state) SELECT 'command',NEW.id,NEW.state WHERE (SELECT count(*) FROM feishu_changes)<10000;
        INSERT OR REPLACE INTO feishu_faults SELECT 'backlog_overflow',unixepoch() WHERE (SELECT count(*) FROM feishu_changes)>=10000;
      END;
      CREATE TRIGGER IF NOT EXISTS feishu_activity_new AFTER INSERT ON activities WHEN EXISTS (SELECT 1 FROM feishu_bindings b JOIN feishu_settings s ON s.installation=b.installation WHERE s.enabled=1 AND b.subscribed=1 AND b.state='active') BEGIN
        INSERT INTO feishu_changes(kind,target,state) SELECT 'activity',NEW.id,NEW.status WHERE (SELECT count(*) FROM feishu_changes)<10000;
        INSERT OR REPLACE INTO feishu_faults SELECT 'backlog_overflow',unixepoch() WHERE (SELECT count(*) FROM feishu_changes)>=10000;
      END;
      CREATE TRIGGER IF NOT EXISTS feishu_source_new AFTER INSERT ON source_current WHEN EXISTS (SELECT 1 FROM feishu_bindings b JOIN feishu_settings s ON s.installation=b.installation WHERE s.enabled=1 AND b.subscribed=1 AND b.state='active') BEGIN
        INSERT INTO feishu_changes(kind,target,state) SELECT 'source',NEW.source_key,NEW.observation_id WHERE (SELECT count(*) FROM feishu_changes)<10000;
        INSERT OR REPLACE INTO feishu_faults SELECT 'backlog_overflow',unixepoch() WHERE (SELECT count(*) FROM feishu_changes)>=10000;
      END;
      CREATE TRIGGER IF NOT EXISTS feishu_source_update AFTER UPDATE OF observation_id ON source_current WHEN NEW.observation_id != OLD.observation_id AND EXISTS (SELECT 1 FROM feishu_bindings b JOIN feishu_settings s ON s.installation=b.installation WHERE s.enabled=1 AND b.subscribed=1 AND b.state='active') BEGIN
        INSERT INTO feishu_changes(kind,target,state) SELECT 'source',NEW.source_key,NEW.observation_id WHERE (SELECT count(*) FROM feishu_changes)<10000;
        INSERT OR REPLACE INTO feishu_faults SELECT 'backlog_overflow',unixepoch() WHERE (SELECT count(*) FROM feishu_changes)>=10000;
      END;
      CREATE INDEX IF NOT EXISTS feishu_inbox_binding_time ON feishu_inbox(binding,created);
      CREATE INDEX IF NOT EXISTS feishu_outbox_pending ON feishu_outbox(state,created);
      CREATE TABLE IF NOT EXISTS feishu_notified (binding TEXT NOT NULL, target TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY(binding,target));
    `);
    db.prepare("INSERT OR IGNORE INTO feishu_settings(installation) VALUES (?)").run(installation);
    db.prepare("UPDATE feishu_settings SET enabled=0 WHERE installation!=?").run(installation);
    db.prepare("UPDATE feishu_outbox SET state='unknown',reason='restart_during_send' WHERE state='sending' AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(installation);
  }
  binding(id: string): Binding {
    const row = this.db.prepare("SELECT * FROM feishu_bindings WHERE id=? AND installation=?").get(id, this.installation) as Binding | undefined;
    if (!row) throw new ClientError("飞书绑定不存在", 404); return row;
  }
  receive(message: PrivateMessage, fingerprint: (id: string) => string): void {
    this.db.transaction(() => {
      const hash = digest(message);
      const prior = this.db.prepare("SELECT hash FROM feishu_inbox WHERE installation=? AND (event=? OR message=?)").get(this.installation, message.event, message.message) as { hash: string } | undefined;
      if (prior) { if (prior.hash !== hash) throw new ClientError("飞书事件ID内容冲突", 409); return; }
      const retained = this.db.prepare("SELECT count(*) n FROM feishu_inbox WHERE installation=?").get(this.installation) as {n:number};
      if (retained.n >= 20000) throw new ClientError("飞书事件保留容量已满；待24小时去重窗口结束后回收",429);
      const count = this.db.prepare("SELECT count(*) n FROM feishu_inbox WHERE installation=? AND state='pending'").get(this.installation) as { n: number };
      if (count.n >= 1000) throw new ClientError("飞书收件箱积压，请稍后重试", 429);
      let binding = this.db.prepare("SELECT * FROM feishu_bindings WHERE installation=? AND actor=? AND chat=?").get(this.installation, message.actor, message.chat) as Binding | undefined;
      if (!binding) {
        const id = randomUUID();
        this.db.prepare("INSERT INTO feishu_bindings(id,installation,actor,chat,device,generation,state) VALUES (?,?,?,?,?,1,'unpaired')")
          .run(id, this.installation, message.actor, message.chat, `im-${randomUUID()}`); binding = this.binding(id);
      }
      const recent = this.db.prepare("SELECT count(*) n FROM feishu_inbox WHERE binding=? AND created>?").get(binding.id, Date.now()-60000) as {n:number};
      if (recent.n >= 30) throw new ClientError("私聊每分钟最多受理30条，请稍后重试", 429);
      const identity = binding.state === "active" ? fingerprint(binding.device) : "";
      this.db.prepare("INSERT INTO feishu_inbox VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?,?,?)")
        .run(randomUUID(), this.installation, message.event, message.message, binding.id, binding.generation, identity, JSON.stringify(message), hash, randomUUID(), Date.now(), binding.route, binding.route_revision);
    })();
  }
  reply(id: string, binding: Binding, fingerprint: string, anchor: string | null, content: string): void {
    if (Buffer.byteLength(content) > 12000) throw new ClientError("回复超过上限，请缩小查询范围");
    const count = this.db.prepare("SELECT count(*) n FROM feishu_outbox WHERE state IN ('pending','sending','unknown')").get() as { n: number };
    if (count.n >= 2000) throw new ClientError("飞书回复积压", 429);
    this.db.prepare("INSERT OR IGNORE INTO feishu_outbox(id,binding,generation,fingerprint,anchor,content,state,created) VALUES (?,?,?,?,?,?,'pending',?)")
      .run(id, binding.id, binding.generation, fingerprint, anchor, content, Date.now());
  }
  reserveTrial(receipt: string | null, request: string): void {
    if (!receipt) throw new ClientError("真实验收凭据已失效", 403);
    if (this.db.prepare("SELECT 1 FROM feishu_control_trials WHERE request=?").get(request)) return;
    const prior = this.db.prepare("SELECT request FROM feishu_control_trials WHERE receipt=?").get(receipt) as {request:string} | undefined;
    if (prior && prior.request !== request) throw new ClientError("此验收凭据的新会话额度已使用，请由 owner 核对原请求", 403);
    if (!prior) this.db.prepare("INSERT INTO feishu_control_trials VALUES (?,?)").run(receipt, request);
  }
  pending(): Incoming | undefined {
    return this.db.prepare("SELECT * FROM feishu_inbox WHERE installation=? AND state='pending' ORDER BY rowid LIMIT 1").get(this.installation) as Incoming | undefined;
  }
  enabled(): boolean { return (this.db.prepare("SELECT enabled FROM feishu_settings WHERE installation=?").get(this.installation) as { enabled: number }).enabled === 1; }
  setEnabled(enabled: boolean): void { this.db.prepare("UPDATE feishu_settings SET enabled=? WHERE installation=?").run(Number(enabled), this.installation); }
  bindings(): Binding[] { return this.db.prepare("SELECT * FROM feishu_bindings WHERE installation=? ORDER BY rowid DESC").all(this.installation) as Binding[]; }
}
