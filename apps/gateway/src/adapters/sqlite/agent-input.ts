import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { ApplicationError } from "../../modules/shared/error.js";
import type { ControlProject, ControlMessage, Session } from "../../modules/agent-input/domain/records.js";

/** The existing tables and transition writes remain the rollback boundary. */
export class InputRepository {
  private readonly ownerId = randomUUID();
  constructor(private readonly db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_projects (id TEXT PRIMARY KEY,name TEXT NOT NULL,cwd TEXT NOT NULL,endpoint TEXT NOT NULL,workspace TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_grants (device_id TEXT NOT NULL,project_id TEXT NOT NULL,identity TEXT NOT NULL,steer INTEGER NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(device_id,project_id));
      CREATE TABLE IF NOT EXISTS agent_sessions (id TEXT PRIMARY KEY,project_id TEXT NOT NULL,native_id TEXT,source_key TEXT UNIQUE,title TEXT NOT NULL,paused INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS agent_messages (id TEXT PRIMARY KEY,device_id TEXT NOT NULL,identity TEXT NOT NULL,session_id TEXT NOT NULL,request_hash TEXT NOT NULL,text TEXT NOT NULL,state TEXT NOT NULL,position INTEGER NOT NULL,revision INTEGER NOT NULL,native_turn TEXT,result TEXT NOT NULL,reason TEXT NOT NULL,expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_restricted_devices (device_id TEXT PRIMARY KEY);
      CREATE INDEX IF NOT EXISTS agent_pending ON agent_messages(session_id,state,position);
      CREATE TABLE IF NOT EXISTS agent_actions (id TEXT PRIMARY KEY,device_id TEXT NOT NULL,request_hash TEXT NOT NULL,message_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_dispatch_claims(message_id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,claim_until INTEGER NOT NULL,pid INTEGER);
      CREATE TABLE IF NOT EXISTS agent_session_positions(session_id TEXT PRIMARY KEY,next_position INTEGER NOT NULL);
    `);
    if (!(db.prepare("PRAGMA table_info(agent_dispatch_claims)").all() as Array<{ name: string }>).some(row => row.name === "pid")) db.exec("ALTER TABLE agent_dispatch_claims ADD COLUMN pid INTEGER");
    // One-time initialization; allocation subsequently uses this row, never MAX()+1.
    db.prepare("INSERT OR IGNORE INTO agent_session_positions SELECT s.id,coalesce(max(m.position),0)+1 FROM agent_sessions s LEFT JOIN agent_messages m ON m.session_id=s.id GROUP BY s.id").run();
  }
  /** Explicit recovery, separate from repository construction; another live claimant is untouched. */
  recoverOrphanedDispatches(now = Date.now()): void {
    this.db.transaction(() => {
      const rows = this.db.prepare("SELECT m.id,c.claim_until,c.pid FROM agent_messages m LEFT JOIN agent_dispatch_claims c ON c.message_id=m.id WHERE m.state='dispatching'").all() as Array<{ id: string; claim_until: number | null; pid: number | null }>;
      for (const row of rows) { let alive = false; if (row.pid) { try { process.kill(row.pid, 0); alive = true; } catch { /* absence is only a reason to freeze, never a nonexecution proof */ } } if (!alive && (row.claim_until === null || row.claim_until <= now)) this.db.prepare("UPDATE agent_messages SET state='delivery_unknown',reason='restart_during_dispatch' WHERE id=? AND state='dispatching'").run(row.id); }
    }).immediate();
  }
  completedMessageIds(device: string): string[] {
    return (this.db.prepare("SELECT id FROM agent_messages WHERE device_id=? AND state='completed' ORDER BY rowid DESC LIMIT 20").all(device) as Array<{ id: string }>).map(row => row.id);
  }
  inTransaction(): boolean { return this.db.inTransaction; }
  restrictDevice(device: string): void { this.db.prepare("INSERT OR IGNORE INTO agent_restricted_devices VALUES (?)").run(device); }
  restricted(device: string): boolean { return !!this.db.prepare("SELECT 1 FROM agent_restricted_devices WHERE device_id=?").get(device); }
  grantRows(device: string, identity: string | null): unknown[] {
    return this.db.prepare("SELECT project_id,identity,steer,expires_at FROM agent_grants WHERE device_id=? AND identity=? AND expires_at>? ORDER BY project_id").all(device, identity, Date.now());
  }
  ownsNative(project: string, native: string): boolean { return !!this.db.prepare("SELECT 1 FROM agent_sessions WHERE project_id=? AND native_id=?").get(project, native); }
  project(id: string): ControlProject {
    const row = this.db.prepare("SELECT * FROM agent_projects WHERE id=?").get(id) as ControlProject | undefined;
    if (!row) throw new ApplicationError("项目不存在或不可见", "not_found");
    return row;
  }
  session(id: string): Session {
    const row = this.db.prepare("SELECT * FROM agent_sessions WHERE id=?").get(id) as Session | undefined;
    if (!row) throw new ApplicationError("会话不存在或不可见", "not_found");
    return row;
  }
  row(id: string): ControlMessage {
    const row = this.db.prepare("SELECT * FROM agent_messages WHERE id=?").get(id) as ControlMessage | undefined;
    if (!row) throw new ApplicationError("请求不存在或不可见", "not_found");
    return row;
  }
  creationLocked(sessionId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND (state='delivery_unknown' OR (state='failed' AND reason='owner_abandoned_unknown'))").get(sessionId);
  }
  update(id: string, state: string, reason = "", nativeTurn?: string, result?: string): void {
    this.db.transaction(() => {
      if (state === "dispatching") this.db.prepare("INSERT INTO agent_dispatch_claims(message_id,owner_id,claim_until,pid) VALUES(?,?,?,?) ON CONFLICT(message_id) DO UPDATE SET owner_id=excluded.owner_id,claim_until=excluded.claim_until,pid=excluded.pid").run(id, this.ownerId, Date.now() + 15000, process.pid);
      else this.db.prepare("DELETE FROM agent_dispatch_claims WHERE message_id=? AND owner_id=?").run(id, this.ownerId);
      this.db.prepare("UPDATE agent_messages SET state=?,reason=?,revision=revision+1,native_turn=coalesce(?,native_turn),result=coalesce(?,result) WHERE id=?")
        .run(state, reason, nativeTurn ?? null, result ?? null, id);
    }).immediate();
  }
  queue(sessionId: string): ControlMessage[] {
    return this.db.prepare("SELECT * FROM agent_messages WHERE session_id=? ORDER BY position").all(sessionId) as ControlMessage[];
  }
  blocked(sessionId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND state IN ('delivery_unknown','dispatching')").get(sessionId);
  }
  hasDelivered(sessionId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND state='delivered'").get(sessionId);
  }
  pendingSessions(): Session[] {
    return this.db.prepare("SELECT * FROM agent_sessions WHERE id IN (SELECT session_id FROM agent_messages WHERE state IN ('queued','delivered'))").all() as Session[];
  }
  bind(sessionId: string, nativeId: string): void {
    const session = this.session(sessionId), project = this.project(session.project_id);
    const existing = this.nativeSession(project.endpoint, nativeId);
    if (existing && existing.id !== sessionId) throw new ApplicationError("原生线程已绑定另一会话队列，保持冻结", "conflict");
    this.db.prepare("UPDATE agent_sessions SET native_id=? WHERE id=?").run(nativeId, sessionId);
  }
  commitCreatedSession(messageId: string, sessionId: string, nativeId: string): void {
    this.db.transaction(() => { this.bind(sessionId, nativeId); this.update(messageId, "queued"); }).immediate();
  }
  pause(sessionId: string): void { this.db.prepare("UPDATE agent_sessions SET paused=1 WHERE id=?").run(sessionId); }
  result(id: string, result: string): void { this.db.prepare("UPDATE agent_messages SET result=? WHERE id=?").run(result, id); }
  reason(id: string, reason: string): void { this.db.prepare("UPDATE agent_messages SET reason=? WHERE id=? AND state='queued'").run(reason, id); }
  projects(): ControlProject[] { return this.db.prepare("SELECT * FROM agent_projects ORDER BY name").all() as ControlProject[]; }
  nativeHumanTargets(after:string,limit:number):Array<{projectId:string;threadId:string;sessionId:string;projectName:string;title:string}>{return this.db.prepare("SELECT s.project_id AS projectId,s.native_id AS threadId,s.id AS sessionId,p.name AS projectName,s.title FROM agent_sessions s JOIN agent_projects p ON p.id=s.project_id WHERE s.native_id IS NOT NULL AND s.id>? ORDER BY s.id LIMIT ?").all(after,limit) as Array<{projectId:string;threadId:string;sessionId:string;projectName:string;title:string}>;}
  sessions(): Session[] { return this.db.prepare("SELECT * FROM agent_sessions ORDER BY rowid DESC LIMIT 200").all() as Session[]; }
  grant(device: string, project: string): { identity: string; expires_at: number; steer: number } | undefined { return this.db.prepare("SELECT * FROM agent_grants WHERE device_id=? AND project_id=?").get(device, project) as { identity: string; expires_at: number; steer: number } | undefined; }
  existingProject(project: ControlProject): ControlProject | undefined { return this.db.prepare("SELECT * FROM agent_projects WHERE cwd=? AND endpoint=?").get(project.cwd, project.endpoint) as ControlProject | undefined; }
  projectPending(id: string): boolean { return !!this.db.prepare("SELECT 1 FROM agent_messages m JOIN agent_sessions s ON s.id=m.session_id WHERE s.project_id=? AND m.state NOT IN ('completed','failed','cancelled','expired')").get(id); }
  reviseProject(id: string, project: ControlProject): void { this.db.prepare("UPDATE agent_projects SET workspace=?,name=? WHERE id=?").run(project.workspace, project.name, id); }
  insertProject(project: ControlProject): void { this.db.prepare("INSERT INTO agent_projects VALUES (@id,@name,@cwd,@endpoint,@workspace)").run(project); }
  revoke(device: string, project: string): void { this.db.prepare("DELETE FROM agent_grants WHERE device_id=? AND project_id=?").run(device, project); }
  saveGrant(device: string, project: string, identity: string, steer: boolean, expires: number): void { this.db.prepare("INSERT INTO agent_grants VALUES (?,?,?,?,?) ON CONFLICT(device_id,project_id) DO UPDATE SET identity=excluded.identity,steer=excluded.steer,expires_at=excluded.expires_at").run(device, project, identity, Number(steer), expires); }
  nativeSession(endpoint: string, nativeId: string): Session | undefined { return this.db.prepare("SELECT s.* FROM agent_sessions s JOIN agent_projects p ON p.id=s.project_id WHERE p.endpoint=? AND s.native_id=?").get(endpoint, nativeId) as Session | undefined; }
  source(id: string, source: string): void { this.db.prepare("UPDATE agent_sessions SET source_key=? WHERE id=?").run(source, id); }
  insertSession(row: Session): void { this.db.prepare("INSERT INTO agent_sessions VALUES (@id,@project_id,@native_id,@source_key,@title,@paused)").run(row); }
  findMessage(id: string): ControlMessage | undefined { return this.db.prepare("SELECT * FROM agent_messages WHERE id=?").get(id) as ControlMessage | undefined; }
  deviceMessages(sessionId: string, device: string, identity: string | null): ControlMessage[] { return this.db.prepare("SELECT * FROM (SELECT * FROM agent_messages WHERE session_id=? AND device_id=? AND identity=? ORDER BY rowid DESC LIMIT 100) ORDER BY position").all(sessionId, device, identity) as ControlMessage[]; }
  deviceMessage(id: string, device: string): ControlMessage | undefined { return this.db.prepare("SELECT * FROM agent_messages WHERE id=? AND device_id=?").get(id, device) as ControlMessage | undefined; }
  action(id: string): { request_hash: string; device_id: string } | undefined { return this.db.prepare("SELECT * FROM agent_actions WHERE id=?").get(id) as { request_hash: string; device_id: string } | undefined; }
  enqueue(device: string, identity: string, id: string, text: string, fingerprint: string, project: ControlProject, session: Session | null): ControlMessage {
    return this.db.transaction(() => {
      const count = this.db.prepare("SELECT count(*) AS n FROM agent_messages WHERE device_id=? AND state NOT IN ('completed','failed','cancelled','expired')").get(device) as { n: number };
      if (count.n >= 64) throw new ApplicationError("待处理提问过多，请先处理已有队列", "exhausted");
      const target = session ?? { id: randomUUID(), project_id: project.id, native_id: null, source_key: null, title: [...text].slice(0, 40).join(""), paused: 0 };
      if (!session) this.insertSession(target);
      this.db.prepare("INSERT OR IGNORE INTO agent_session_positions VALUES(?,1)").run(target.id);
      const position = (this.db.prepare("SELECT next_position FROM agent_session_positions WHERE session_id=?").get(target.id) as { next_position: number }).next_position;
      if (!Number.isSafeInteger(position) || position >= Number.MAX_SAFE_INTEGER) throw new ApplicationError("会话位置计数器已耗尽", "exhausted");
      const active = this.db.prepare("SELECT count(*) AS n FROM agent_messages WHERE session_id=? AND state='queued'").get(target.id) as { n: number };
      if (active.n >= 32) throw new ApplicationError("会话队列已满", "exhausted");
      const row: ControlMessage = { id, device_id: device, identity, session_id: target.id, request_hash: fingerprint, text, state: "queued", position, revision: 1, native_turn: null, result: "", reason: "", expires_at: Date.now() + 86400000 };
      this.db.prepare("INSERT INTO agent_messages VALUES (@id,@device_id,@identity,@session_id,@request_hash,@text,@state,@position,@revision,@native_turn,@result,@reason,@expires_at)").run(row);
      this.db.prepare("UPDATE agent_session_positions SET next_position=next_position+1 WHERE session_id=?").run(target.id);
      return row;
    }).immediate();
  }
  queueAction(id: string, device: string, digest: string, message: ControlMessage, session: Session, action: unknown): void {
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO agent_actions VALUES (?,?,?,?)").run(id, device, digest, message.id);
      if (action === "promote") {
        const first = this.db.prepare("SELECT min(position) AS n FROM agent_messages WHERE session_id=? AND state='queued'").get(session.id) as { n: number };
        this.db.prepare("UPDATE agent_messages SET position=?,revision=revision+1 WHERE id=?").run(first.n - 1, message.id);
      } else if (action === "cancel") this.update(message.id, "cancelled", "cancelled_before_dispatch");
      else if (action === "resume") {
        this.db.prepare("UPDATE agent_sessions SET paused=0 WHERE id=?").run(session.id);
        this.update(message.id, "queued");
      }
    })();
  }
  abandon(message: ControlMessage, session: Session): void {
    this.db.transaction(() => {
      this.update(message.id, "failed", "owner_abandoned_unknown");
      this.pause(session.id);
    })();
  }
  unknowns(): Array<Record<string, unknown>> {
    const rows = this.db.prepare(`SELECT m.id,m.device_id,m.session_id,m.text,m.state,m.reason,m.result,m.revision,m.native_turn,m.expires_at,
      s.native_id,s.project_id,s.title,s.paused,p.name AS project_name FROM agent_messages m
      JOIN agent_sessions s ON s.id=m.session_id JOIN agent_projects p ON p.id=s.project_id
      WHERE m.state='delivery_unknown' ORDER BY m.expires_at`).all() as Array<Record<string, unknown>>;
    return rows;
  }
}
