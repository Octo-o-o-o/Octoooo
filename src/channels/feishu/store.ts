import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { ClientError } from "../../client-error.js";
import { digest, type PrivateMessage } from "./protocol.js";

export interface Binding { id: string; installation: string; actor: string; chat: string; device: string; generation: number; state: string; subscribed: number; route: string | null; route_revision: number; fingerprint: string }
export interface Incoming { id: string; event: string; message: string; binding: string; generation: number; fingerprint: string; payload: string; hash: string; state: string; business: string; created: number; route: string | null; route_revision: number }
export interface Outgoing { id: string; binding: string; generation: number; fingerprint: string; anchor: string | null; content: string; state: string; remote: string | null; reason: string; created: number }

export class ChannelStore {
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
