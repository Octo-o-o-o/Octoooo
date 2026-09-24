import { createHash, randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type Database from "better-sqlite3";
import { ClientError } from "./client-error.js";
import { stdioProfile } from "./adapters/codex-stdio.js";
import { CodexControl, NativeRejected } from "./adapters/codex-control.js";
import { restrictedPolicy, type AgentControl, type NativeThread, type NativeTurn } from "./agent-control/contract.js";

export interface ControlProject { id: string; name: string; cwd: string; endpoint: string; workspace: string }
interface Session { id: string; project_id: string; native_id: string | null; source_key: string | null; title: string; paused: number }
export interface ControlMessage {
  id: string; device_id: string; identity: string; session_id: string; request_hash: string; text: string;
  state: string; position: number; revision: number; native_turn: string | null; result: string; reason: string;
  expires_at: number;
}
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function controlMessageView(row: ControlMessage): Omit<ControlMessage, "identity" | "request_hash" | "device_id"> {
  const { identity: _identity, request_hash: _hash, device_id: _device, ...view } = row;
  void _identity; void _hash; void _device;
  return view;
}
export function controlObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new ClientError("控制请求字段无效");
  return value as Record<string, unknown>;
}
export function controlText(value: unknown, limit = 256): string {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > limit || value.includes("\0")) throw new ClientError("文本为空或超过长度限制");
  return value;
}
function workspace(cwd: string): string {
  const path = realpathSync(cwd);
  const info = statSync(path);
  if (!info.isDirectory()) throw new ClientError("工作区不是目录");
  let branch = "non-git";
  try { branch = execFileSync("git", ["-C", path, "symbolic-ref", "--quiet", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim(); }
  catch {
    try { branch = execFileSync("git", ["-C", path, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim(); } catch { /* A folder is a valid workspace. */ }
  }
  return hash([path, info.dev, info.ino, branch]);
}

/** Single gateway worker. Persist before crossing the native side-effect boundary. */
export class AgentInput {
  private timer: NodeJS.Timeout | undefined;
  private wake: NodeJS.Timeout | undefined;
  private stopped = false;
  private readonly busy = new Map<string, Promise<void>>();
  private readonly adapters = new Map<string, AgentControl>();
  private readonly closingAdapters = new Set<Promise<void>>();
  constructor(private readonly db: Database.Database, private readonly identity: (deviceId: string) => string | null,
    private readonly factory: (endpoint: string) => AgentControl = (endpoint) => new CodexControl(endpoint),
    private readonly restrictedDispatch: (device: string, project: ControlProject, request: string) => boolean = () => false) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_projects (id TEXT PRIMARY KEY,name TEXT NOT NULL,cwd TEXT NOT NULL,endpoint TEXT NOT NULL,workspace TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_grants (device_id TEXT NOT NULL,project_id TEXT NOT NULL,identity TEXT NOT NULL,steer INTEGER NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(device_id,project_id));
      CREATE TABLE IF NOT EXISTS agent_sessions (id TEXT PRIMARY KEY,project_id TEXT NOT NULL,native_id TEXT,source_key TEXT UNIQUE,title TEXT NOT NULL,paused INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS agent_messages (id TEXT PRIMARY KEY,device_id TEXT NOT NULL,identity TEXT NOT NULL,session_id TEXT NOT NULL,request_hash TEXT NOT NULL,text TEXT NOT NULL,state TEXT NOT NULL,position INTEGER NOT NULL,revision INTEGER NOT NULL,native_turn TEXT,result TEXT NOT NULL,reason TEXT NOT NULL,expires_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS agent_pending ON agent_messages(session_id,state,position);
      CREATE TABLE IF NOT EXISTS agent_restricted_devices (device_id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS agent_actions (id TEXT PRIMARY KEY,device_id TEXT NOT NULL,request_hash TEXT NOT NULL,message_id TEXT NOT NULL);
    `);
    db.prepare("UPDATE agent_messages SET state='delivery_unknown',reason='restart_during_dispatch' WHERE state='dispatching'").run();
  }
  restrictDevice(device: string): void {
    this.db.prepare("INSERT OR IGNORE INTO agent_restricted_devices VALUES (?)").run(device);
  }
  private restricted(device: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM agent_restricted_devices WHERE device_id=?").get(device);
  }
  start(): void {
    if (this.stopped) throw new Error("AgentInput 已停止，请创建新实例");
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 2000); this.timer.unref();
  }
  async stop(): Promise<void> {
    this.stopped = true; clearInterval(this.timer); this.timer = undefined; clearTimeout(this.wake); this.wake = undefined;
    for (const adapter of this.adapters.values()) adapter.close();
    await Promise.allSettled(this.busy.values());
    await Promise.allSettled([...this.closingAdapters, ...[...this.adapters.values()].map(adapter => adapter.stopped ?? Promise.resolve())]);
  }
  private project(id: string): ControlProject {
    const row = this.db.prepare("SELECT * FROM agent_projects WHERE id=?").get(id) as ControlProject | undefined;
    if (!row) throw new ClientError("项目不存在或不可见", 404);
    return row;
  }
  private session(id: string): Session {
    const row = this.db.prepare("SELECT * FROM agent_sessions WHERE id=?").get(id) as Session | undefined;
    if (!row) throw new ClientError("会话不存在或不可见", 404);
    return row;
  }
  async prepare(value: unknown): Promise<unknown> {
    const r=controlObject(value,["project_id"]), project=this.project(controlText(r.project_id));
    this.checkWorkspace(project);
    const adapter=this.adapter(project);
    if (!adapter.prepare) throw new ClientError("控制实例不支持准备检查",409);
    return adapter.prepare();
  }
  ownerProjects(): ControlProject[] {
    return this.db.prepare("SELECT * FROM agent_projects ORDER BY name").all() as ControlProject[];
  }
  private row(id: string): ControlMessage {
    const row = this.db.prepare("SELECT * FROM agent_messages WHERE id=?").get(id) as ControlMessage | undefined;
    if (!row) throw new ClientError("请求不存在或不可见", 404);
    return row;
  }
  private creationLocked(sessionId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND (state='delivery_unknown' OR (state='failed' AND reason='owner_abandoned_unknown'))").get(sessionId);
  }
  unknowns(): unknown[] {
    const rows = this.db.prepare(`SELECT m.id,m.device_id,m.session_id,m.text,m.state,m.reason,m.result,m.revision,m.native_turn,m.expires_at,
      s.native_id,s.project_id,s.title,s.paused,p.name AS project_name FROM agent_messages m
      JOIN agent_sessions s ON s.id=m.session_id JOIN agent_projects p ON p.id=s.project_id
      WHERE m.state='delivery_unknown' ORDER BY m.expires_at`).all() as Array<Record<string, unknown>>;
    return rows.map(({ text, ...rest }) => ({ ...rest, text, evidence: "frozen_until_native_proof" }));
  }
  private allowed(device: string, project: string, steer = false): boolean {
    const row = this.db.prepare("SELECT * FROM agent_grants WHERE device_id=? AND project_id=?").get(device, project) as { identity: string; expires_at: number; steer: number } | undefined;
    return !!row && this.identity(device) === row.identity && row.expires_at > Date.now() && (!steer || row.steer === 1);
  }
  private authorize(device: string, project: string, steer = false): void {
    if (!this.allowed(device, project, steer)) throw new ClientError("缺少当前项目的控制授权", 403);
  }
  grantFingerprint(device: string): string {
    return hash(this.db.prepare("SELECT project_id,identity,steer,expires_at FROM agent_grants WHERE device_id=? AND identity=? AND expires_at>? ORDER BY project_id")
      .all(device, this.identity(device), Date.now()));
  }
  register(value: unknown): ControlProject {
    const r = controlObject(value, ["name", "cwd", "endpoint", "exclusive_runtime"]);
    if (r.exclusive_runtime !== true) throw new ClientError("必须确认这是专用于 Anyvia 的控制实例，不能使用正在工作的外部实例");
    const cwd = realpathSync(controlText(r.cwd, 4096));
    const endpoint = new URL(controlText(r.endpoint));
    if (endpoint.protocol !== "stdio:" && (endpoint.protocol !== "ws:" || !["127.0.0.1", "[::1]"].includes(endpoint.hostname) || endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password)) throw new ClientError("只允许本机控制实例根地址");
    if (endpoint.protocol === "stdio:" && stdioProfile(endpoint.href).profile.cwd !== cwd) throw new ClientError("私有实例工作区不匹配");
    const project = { id: randomUUID(), name: controlText(r.name), cwd, endpoint: endpoint.href, workspace: workspace(cwd) };
    const existing = this.db.prepare("SELECT * FROM agent_projects WHERE cwd=? AND endpoint=?").get(cwd, project.endpoint) as ControlProject | undefined;
    if (existing) {
      if (existing.workspace !== project.workspace) {
        if (this.db.prepare("SELECT 1 FROM agent_messages m JOIN agent_sessions s ON s.id=m.session_id WHERE s.project_id=? AND m.state NOT IN ('completed','failed','cancelled','expired')").get(existing.id)) throw new ClientError("工作区已变化，须先核对并清空未结束队列", 409);
        this.db.prepare("UPDATE agent_projects SET workspace=?,name=? WHERE id=?").run(project.workspace, project.name, existing.id);
      }
      return this.project(existing.id);
    }
    this.db.prepare("INSERT INTO agent_projects VALUES (@id,@name,@cwd,@endpoint,@workspace)").run(project);
    return project;
  }
  grant(value: unknown): void {
    const r = controlObject(value, ["device_id", "project_id", "steer", "expires_at", "revoke"]);
    const device = controlText(r.device_id), project = controlText(r.project_id);
    this.project(project);
    if (r.revoke === true) { this.db.prepare("DELETE FROM agent_grants WHERE device_id=? AND project_id=?").run(device, project); return; }
    const identity = this.identity(device);
    if (!identity || typeof r.steer !== "boolean" || typeof r.expires_at !== "number" || !Number.isFinite(r.expires_at) || r.expires_at <= Date.now() || r.expires_at > Date.now() + 30 * 86400000) throw new ClientError("授权身份或有效期无效，最长30天");
    this.db.prepare("INSERT INTO agent_grants VALUES (?,?,?,?,?) ON CONFLICT(device_id,project_id) DO UPDATE SET identity=excluded.identity,steer=excluded.steer,expires_at=excluded.expires_at").run(device, project, identity, Number(r.steer), r.expires_at);
  }
  projects(device: string): unknown[] {
    return (this.db.prepare("SELECT * FROM agent_projects ORDER BY name").all() as ControlProject[])
      .filter((p) => this.allowed(device, p.id)).map((p) => ({ id: p.id, name: p.name, provider: "Codex", host: "网关主机", workspace_revision: p.workspace }));
  }
  sessions(device: string): unknown[] {
    return (this.db.prepare("SELECT * FROM agent_sessions ORDER BY rowid DESC LIMIT 200").all() as Session[])
      .filter((s) => this.allowed(device, s.project_id)).map((s) => ({ ...s, steer: this.allowed(device, s.project_id, true) }));
  }
  private adapter(project: ControlProject): AgentControl {
    let adapter = this.adapters.get(project.endpoint);
    if (!adapter) {
      adapter = this.factory(project.endpoint); this.adapters.set(project.endpoint, adapter);
      const current = adapter;
      adapter.onInvalidated?.((threadId) => {
        if (this.stopped || this.adapters.get(project.endpoint) !== current || this.wake || !this.db.prepare("SELECT 1 FROM agent_sessions WHERE project_id=? AND native_id=?").get(project.id,threadId)) return;
        // Events only invalidate; the same exact thread/turn query reducer owns state.
        this.wake = setTimeout(() => { this.wake = undefined; this.tick(); },100); this.wake.unref();
      });
    }
    return adapter;
  }
  private dropAdapter(project: ControlProject): void {
    const adapter=this.adapters.get(project.endpoint);
    adapter?.close();
    if (adapter?.stopped) {
      const stopped=adapter.stopped;
      this.closingAdapters.add(stopped);
      void stopped.then(()=>this.closingAdapters.delete(stopped),()=>this.closingAdapters.delete(stopped));
    }
    this.adapters.delete(project.endpoint);
  }
  private checkWorkspace(project: ControlProject): void {
    if (workspace(project.cwd) !== project.workspace) throw new ClientError("工作区路径或分支已变化，需要重新登记", 409);
  }
  async adopt(value: unknown): Promise<Session> {
    const r = controlObject(value, ["project_id", "native_id", "source_key", "title"]);
    const project = this.project(controlText(r.project_id)); this.checkWorkspace(project);
    const native = await this.adapter(project).inspect(controlText(r.native_id));
    if (native.id !== r.native_id || realpathSync(native.cwd) !== project.cwd || native.status.type !== "idle") throw new ClientError("只能显式绑定此独占实例中已加载且空闲的同工作区会话", 409);
    const existing = this.db.prepare("SELECT s.* FROM agent_sessions s JOIN agent_projects p ON p.id=s.project_id WHERE p.endpoint=? AND s.native_id=?").get(project.endpoint, native.id) as Session | undefined;
    if (existing) {
      const source = controlText(r.source_key);
      if (existing.source_key && existing.source_key !== source) throw new ClientError("此原生会话已绑定其他来源身份", 409);
      if (!existing.source_key) this.db.prepare("UPDATE agent_sessions SET source_key=? WHERE id=?").run(source, existing.id);
      return this.session(existing.id);
    }
    const row: Session = { id: randomUUID(), project_id: project.id, native_id: native.id, source_key: controlText(r.source_key), title: controlText(r.title), paused: 0 };
    this.db.prepare("INSERT INTO agent_sessions VALUES (@id,@project_id,@native_id,@source_key,@title,@paused)").run(row);
    return row;
  }
  submit(device: string, value: unknown): ControlMessage {
    const r = controlObject(value, ["request_id", "project_id", "session_id", "workspace_revision", "text"]);
    const id = controlText(r.request_id), text = controlText(r.text, 16384);
    if (!/^[0-9a-f-]{36}$/i.test(id) || (!!r.project_id === !!r.session_id)) throw new ClientError("请求ID或提问目标无效");
    const prior = this.db.prepare("SELECT * FROM agent_messages WHERE id=?").get(id) as ControlMessage | undefined;
    const fingerprint = hash([r.project_id ?? null, r.session_id ?? null, r.workspace_revision ?? null, text]);
    if (prior) {
      const session = this.session(prior.session_id); this.authorize(device, session.project_id);
      if (prior.device_id !== device || prior.identity !== this.identity(device)) throw new ClientError("请求不可见", 403);
      if (prior.request_hash !== fingerprint) throw new ClientError("同一请求ID绑定不同内容", 409);
      return prior;
    }
    const session = r.session_id ? this.session(controlText(r.session_id)) : null;
    const project = this.project(session?.project_id ?? controlText(r.project_id));
    this.authorize(device, project.id); this.checkWorkspace(project);
    if (!session && r.workspace_revision !== project.workspace) throw new ClientError("项目版本已变化，请重新选择", 409);
    const message = this.db.transaction(() => {
      const count = this.db.prepare("SELECT count(*) AS n FROM agent_messages WHERE device_id=? AND state NOT IN ('completed','failed','cancelled','expired')").get(device) as { n: number };
      if (count.n >= 64) throw new ClientError("待处理提问过多，请先处理已有队列", 429);
      const target = session ?? { id: randomUUID(), project_id: project.id, native_id: null, source_key: null, title: [...text].slice(0, 40).join(""), paused: 0 };
      if (!session) this.db.prepare("INSERT INTO agent_sessions VALUES (@id,@project_id,@native_id,@source_key,@title,@paused)").run(target);
      const pending = this.db.prepare("SELECT count(*) AS n,coalesce(max(position),0) AS last FROM agent_messages WHERE session_id=?").get(target.id) as { n: number; last: number };
      const active = this.db.prepare("SELECT count(*) AS n FROM agent_messages WHERE session_id=? AND state='queued'").get(target.id) as { n: number };
      if (active.n >= 32) throw new ClientError("会话队列已满", 429);
      const row: ControlMessage = { id, device_id: device, identity: this.identity(device)!, session_id: target.id, request_hash: fingerprint, text, state: "queued", position: pending.last + 1, revision: 1, native_turn: null, result: "", reason: "", expires_at: Date.now() + 86400000 };
      this.db.prepare("INSERT INTO agent_messages VALUES (@id,@device_id,@identity,@session_id,@request_hash,@text,@state,@position,@revision,@native_turn,@result,@reason,@expires_at)").run(row);
      return row;
    })();
    if (this.db.inTransaction) queueMicrotask(() => this.tick()); else this.tick();
    return message;
  }
  messages(device: string, sessionId: string): { session: Session; messages: ReturnType<typeof controlMessageView>[]; steer: boolean } {
    const session = this.session(sessionId); this.authorize(device, session.project_id);
    return { session, messages: (this.db.prepare("SELECT * FROM (SELECT * FROM agent_messages WHERE session_id=? AND device_id=? AND identity=? ORDER BY rowid DESC LIMIT 100) ORDER BY position").all(sessionId, device, this.identity(device)) as ControlMessage[]).map(controlMessageView), steer: this.allowed(device, session.project_id, true) };
  }
  get(device: string, id: string): ControlMessage {
    const row = this.db.prepare("SELECT * FROM agent_messages WHERE id=? AND device_id=?").get(id, device) as ControlMessage | undefined;
    if (!row) throw new ClientError("请求不存在或不可见", 404);
    this.authorize(device, this.session(row.session_id).project_id);
    if (row.identity !== this.identity(device)) throw new ClientError("原设备绑定已失效", 403);
    return row;
  }
  async action(device: string, value: unknown): Promise<ControlMessage> {
    const r = controlObject(value, ["action_id", "request_id", "revision", "action", "expected_turn_id"]);
    const id = controlText(r.action_id), request = controlText(r.request_id);
    const message = this.get(device, request), session = this.session(message.session_id);
    const digest = hash(r);
    const previous = this.db.prepare("SELECT * FROM agent_actions WHERE id=?").get(id) as { request_hash: string; device_id: string } | undefined;
    if (previous) {
      if (previous.device_id !== device || previous.request_hash !== digest) throw new ClientError("操作ID冲突", 409);
      return message;
    }
    if (!["promote", "cancel", "steer", "resume"].includes(String(r.action)) || message.state !== "queued" || message.revision !== r.revision || this.busy.has(session.id)) throw new ClientError("队列已变化或正在派发，请刷新", 409);
    if (r.action !== "cancel" && message.expires_at <= Date.now()) throw new ClientError("问题已过期，不能派发或调整", 409);
    if (r.action === "resume" && !session.native_id && this.creationLocked(session.id)) throw new ClientError("原生创建结果仍未核对，不能恢复创建", 409);
    if (r.action === "steer" && this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND state IN ('delivery_unknown','dispatching')").get(session.id)) throw new ClientError("会话存在未核对派发，不能补充", 409);
    if (r.action === "steer") {
      if (this.restricted(device)) throw new ClientError("此入口尚无原生当前轮策略证据，steer 关闭", 403);
      this.authorize(device, session.project_id, true);
      controlText(r.expected_turn_id);
    }
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO agent_actions VALUES (?,?,?,?)").run(id, device, digest, message.id);
      if (r.action === "promote") {
        const first = this.db.prepare("SELECT min(position) AS n FROM agent_messages WHERE session_id=? AND state='queued'").get(session.id) as { n: number };
        this.db.prepare("UPDATE agent_messages SET position=?,revision=revision+1 WHERE id=?").run(first.n - 1, message.id);
      } else if (r.action === "cancel") this.update(message.id, "cancelled", "cancelled_before_dispatch");
      else if (r.action === "resume") {
        this.db.prepare("UPDATE agent_sessions SET paused=0 WHERE id=?").run(session.id);
        this.update(message.id, "queued");
      }
    })();
    if (r.action === "steer") {
      const work = this.steer(message, controlText(r.expected_turn_id));
      this.busy.set(session.id, work);
      try { await work; } finally { this.busy.delete(session.id); }
    }
    return this.get(device, message.id);
  }
  async reconcile(value: unknown): Promise<unknown> {
    const r = controlObject(value, ["message_id", "action", "native_id"]);
    const message = this.row(controlText(r.message_id));
    if (message.state !== "delivery_unknown") throw new ClientError("只核对仍冻结的未知派发", 409);
    const action = controlText(r.action, 32);
    if (this.busy.has(message.session_id)) throw new ClientError("此会话正在核对或派发，请稍后重试", 409);
    const work = Promise.resolve().then(() => this.reconcileMessage(message, action, r.native_id));
    this.busy.set(message.session_id, work.then(() => undefined, () => undefined));
    try { return await work; }
    catch (error) {
      if (!(error instanceof ClientError) || error.status >= 500) this.dropAdapter(this.project(this.session(message.session_id).project_id));
      throw error;
    } finally { this.busy.delete(message.session_id); }
  }
  private async reconcileMessage(message: ControlMessage, action: string, nativeId: unknown): Promise<unknown> {
    if (action === "inspect") return this.inspectUnknown(message);
    if (action === "apply") return this.applyUnknown(message);
    if (action === "bind") return this.bindUnknown(message, controlText(nativeId));
    if (action === "abandon") {
      const session = this.session(message.session_id);
      this.db.transaction(() => {
        this.update(message.id, "failed", "owner_abandoned_unknown");
        this.db.prepare("UPDATE agent_sessions SET paused=1 WHERE id=?").run(session.id);
      })();
      return { message: controlMessageView(this.row(message.id)), native: { status: "abandoned_without_replay" } };
    }
    throw new ClientError("未知核对动作无效");
  }
  private async inspectUnknown(message: ControlMessage): Promise<unknown> {
    const session = this.session(message.session_id), project = this.project(session.project_id);
    const view = { ...controlMessageView(message), device_id: message.device_id, project_id: project.id, project_name: project.name, native_id: session.native_id };
    if (!session.native_id) return { message: view, native: { status: "unbound", hint: "创建回执不明时不能另建替代会话；在独占实例中找到线程后再 bind" } };
    try {
      const thread = await this.adapter(project).inspect(session.native_id);
      const turn = message.native_turn
        ? thread.turns.find((item) => item.id === message.native_turn) ?? await this.adapter(project).lookupTurn(session.native_id, message.native_turn)
        : null;
      return { message: view, native: { id: thread.id, cwd: thread.cwd, status: thread.status, turn: turn ? { id: turn.id, status: turn.status, itemsView: turn.itemsView ?? null } : null } };
    } catch (error) {
      this.dropAdapter(project);
      return { message: view, native: { status: "unavailable", error: error instanceof Error ? error.message : "核对失败" } };
    }
  }
  private async applyUnknown(message: ControlMessage): Promise<unknown> {
    const session = this.session(message.session_id), project = this.project(session.project_id);
    if (!session.native_id || !message.native_turn) throw new ClientError("没有可证明的原生轮次，不能把未知当作已执行或未执行", 409);
    this.checkWorkspace(project);
    const adapter = this.adapter(project);
    const thread = await adapter.inspect(session.native_id);
    if (thread.id !== session.native_id || realpathSync(thread.cwd) !== project.cwd) throw new ClientError("原生绑定变化，保持冻结", 409);
    const turn = await adapter.lookupTurn(session.native_id, message.native_turn)
      ?? thread.turns.find((item) => item.id === message.native_turn);
    if (!turn) throw new ClientError("原生仍无法证明该轮次，保持冻结", 409);
    const result = this.turnResult(turn);
    if (turn.status === "inProgress") this.update(message.id, "delivered", "reconciled_in_progress", turn.id, result);
    else if (["completed", "failed", "interrupted"].includes(turn.status)) {
      this.update(message.id, turn.status === "completed" ? "completed" : "failed", `reconciled_${turn.status}`, turn.id, result);
      if (turn.status !== "completed") this.db.prepare("UPDATE agent_sessions SET paused=1 WHERE id=?").run(session.id);
    } else throw new ClientError("原生轮次状态无法归入已完成或失败，保持冻结", 409);
    return this.inspectUnknown(this.row(message.id));
  }
  private async bindUnknown(message: ControlMessage, nativeId: string): Promise<unknown> {
    const session = this.session(message.session_id), project = this.project(session.project_id);
    if (session.native_id) throw new ClientError("会话已绑定原生线程，不能改绑", 409);
    this.checkWorkspace(project);
    const native = await this.adapter(project).inspect(nativeId);
    if (native.id !== nativeId || realpathSync(native.cwd) !== project.cwd) throw new ClientError("只能绑定此独占实例中同工作区的线程", 409);
    const existing = this.db.prepare("SELECT s.id FROM agent_sessions s JOIN agent_projects p ON p.id=s.project_id WHERE p.endpoint=? AND s.native_id=? AND s.id<>?").get(project.endpoint, native.id, session.id);
    if (existing) throw new ClientError("此原生线程已绑定另一会话队列", 409);
    this.db.prepare("UPDATE agent_sessions SET native_id=? WHERE id=?").run(native.id, session.id);
    return this.inspectUnknown(this.row(message.id));
  }
  private turnResult(turn: NativeTurn): string | undefined {
    const texts = turn.items.filter((item) => item.type === "agentMessage").map((item) => item.text ?? "");
    if ((turn.itemsView === "notLoaded" || turn.itemsView === "summary") && texts.join("").length === 0) return undefined;
    return texts.join("\n").slice(0, 64000);
  }
  private update(id: string, state: string, reason = "", nativeTurn?: string, result?: string): void {
    this.db.prepare("UPDATE agent_messages SET state=?,reason=?,revision=revision+1,native_turn=coalesce(?,native_turn),result=coalesce(?,result) WHERE id=?")
      .run(state, reason, nativeTurn ?? null, result ?? null, id);
  }
  private valid(message: ControlMessage, project: ControlProject, steer = false): boolean {
    return !this.stopped && message.identity === this.identity(message.device_id) && this.allowed(message.device_id, project.id, steer);
  }
  private readyToSend(message: ControlMessage, project: ControlProject): boolean {
    if (!this.valid(message, project)) return false;
    if (this.restricted(message.device_id) && !this.restrictedDispatch(message.device_id, project, message.id)) {
      this.update(message.id, "failed", "restricted_release_gate_closed"); return false;
    }
    if (message.expires_at <= Date.now()) {
      this.update(message.id, "expired", "queue_expired");
      return false;
    }
    return true;
  }
  private async steer(message: ControlMessage, expected: string): Promise<void> {
    const session = this.session(message.session_id), project = this.project(session.project_id);
    if (!session.native_id) throw new ClientError("原生会话尚未创建", 409);
    this.checkWorkspace(project);
    const adapter = this.adapter(project), current = await adapter.inspect(session.native_id);
    if (!this.valid(message, project, true)) throw new ClientError("控制授权已变化", 403);
    const active = current.turns.find((turn) => turn.id === expected) ?? await adapter.lookupTurn(session.native_id, expected);
    if (!active || active.status !== "inProgress" || current.id !== session.native_id || realpathSync(current.cwd) !== project.cwd || current.status.type !== "active" || current.status.activeFlags?.length) throw new ClientError("当前轮已变化或等待批准，仍保留队列", 409);
    if (!this.valid(message, project, true)) throw new ClientError("控制授权已变化", 403);
    this.checkWorkspace(project);
    if (message.expires_at <= Date.now()) throw new ClientError("问题已过期，仍未发送", 409);
    this.update(message.id, "dispatching", "steer");
    try { const turn = await adapter.steer(session.native_id, expected, message.text); this.update(message.id, "delivered", "steered", turn); }
    catch (error) { this.update(message.id, error instanceof NativeRejected ? "queued" : "delivery_unknown", "steer_not_confirmed"); }
  }
  tick(): void {
    if (this.stopped) return;
    const sessions = this.db.prepare("SELECT * FROM agent_sessions WHERE id IN (SELECT session_id FROM agent_messages WHERE state IN ('queued','delivered'))").all() as Session[];
    for (const session of sessions) {
      if (this.busy.has(session.id)) continue;
      const work = this.dispatch(session).catch(() => undefined).finally(() => this.busy.delete(session.id));
      this.busy.set(session.id, work);
    }
  }
  async settled(): Promise<void> { await Promise.allSettled(this.busy.values()); }
  private async dispatch(session: Session): Promise<void> {
    const project = this.project(session.project_id);
    if (this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND state IN ('delivery_unknown','dispatching')").get(session.id)) return;
    const messages = this.db.prepare("SELECT * FROM agent_messages WHERE session_id=? ORDER BY position").all(session.id) as ControlMessage[];
    for (const message of messages.filter((m) => m.state === "queued")) {
      if (!this.valid(message, project)) this.update(message.id, "failed", "authorization_changed");
      else if (message.expires_at <= Date.now()) this.update(message.id, "expired", "queue_expired");
    }
    const next = messages.find((m) => m.state === "queued" && this.valid(m, project) && m.expires_at > Date.now());
    const delivered = messages.filter((m) => m.state === "delivered");
    if (!next && !delivered.length) return;
    const adapter = this.adapter(project);
    let current: NativeThread;
    try {
      this.checkWorkspace(project);
      if (!session.native_id) {
        if (!next || session.paused || this.creationLocked(session.id) || !this.readyToSend(next, project)) return;
        this.update(next.id, "dispatching", "creating_session");
        try {
          current = await adapter.create(project.cwd);
          if (realpathSync(current.cwd) !== project.cwd) throw new ClientError("原生会话工作区不匹配");
          session.native_id = current.id;
          this.db.prepare("UPDATE agent_sessions SET native_id=? WHERE id=?").run(current.id, session.id);
          this.update(next.id, "queued");
          if (!this.readyToSend(next, project)) return;
          if (this.restricted(next.device_id) && !restrictedPolicy(current.policy)) {
            this.update(next.id, "failed", "effective_native_policy_unverified"); return;
          }
        } catch (error) {
          this.update(next.id, error instanceof NativeRejected ? "failed" : "delivery_unknown", "creation_not_confirmed"); return;
        }
      } else {
        current = await adapter.inspect(session.native_id);
        if (current.id !== session.native_id || realpathSync(current.cwd) !== project.cwd) throw new ClientError("原生绑定变化");
      }
      for (const message of delivered) {
        if (!message.native_turn) continue;
        const turn = current.turns.find((item) => item.id === message.native_turn) ?? await adapter.lookupTurn(current.id, message.native_turn);
        if (!turn) continue;
        const result = this.turnResult(turn);
        if (["completed", "failed", "interrupted"].includes(turn.status)) {
          this.update(message.id, turn.status === "completed" ? "completed" : "failed", turn.status, turn.id, result);
          if (turn.status !== "completed") { session.paused = 1; this.db.prepare("UPDATE agent_sessions SET paused=1 WHERE id=?").run(session.id); }
        } else if (result !== undefined) this.db.prepare("UPDATE agent_messages SET result=? WHERE id=?").run(result, message.id);
      }
      if (!next || session.paused || !this.readyToSend(next, project)) return;
      if (this.restricted(next.device_id) && current.policy?.source !== "create-receipt") {
        this.update(next.id, "failed", "existing_session_policy_unverified"); return;
      }
      if (current.status.type === "notLoaded") {
        if (this.restricted(next.device_id)) { this.update(next.id, "failed", "existing_session_policy_unverified"); return; }
        // Only sessions already owned by this configured runtime may be resumed.
        current = await adapter.resume(session.native_id);
        if (current.id !== session.native_id || realpathSync(current.cwd) !== project.cwd) throw new ClientError("恢复返回不同绑定");
      }
      if (current.status.type !== "idle" || this.db.prepare("SELECT 1 FROM agent_messages WHERE session_id=? AND state='delivered'").get(session.id)) {
        this.db.prepare("UPDATE agent_messages SET reason=? WHERE id=?").run(current.status.type === "active" ? "waiting_current_turn" : "runtime_state_unknown", next.id);
        return;
      }
      this.checkWorkspace(project);
      if (!this.readyToSend(next, project)) return;
      this.update(next.id, "dispatching", "starting_turn");
      try { const turn = await adapter.append(session.native_id, next.text); this.update(next.id, "delivered", "native_accepted", turn); }
      catch (error) { this.update(next.id, error instanceof NativeRejected ? "failed" : "delivery_unknown", "append_not_confirmed"); }
    } catch {
      if (next) this.db.prepare("UPDATE agent_messages SET reason='runtime_or_workspace_unavailable' WHERE id=? AND state='queued'").run(next.id);
      this.dropAdapter(project);
    }
  }
}
