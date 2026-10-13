import { randomInt, randomUUID } from "node:crypto";
import type { Store } from "../../store.js";
import { parseQueryGrant, type QueryAuthorization } from "../../authorization.js";
import type { AgentInput } from "../../agent-input.js";
import { ClientError } from "../../client-error.js";
import { hashToken, issueToken } from "../../security.js";
import { ChannelStore, type Binding, type Incoming, type Outgoing } from "./store.js";
import { digest, privateMessage, record, text, type FeishuConfig, type PrivateMessage } from "./protocol.js";
import { feishuTransport, type FeishuTransport } from "./transport.js";

export interface ChannelPorts {
  store: Store; authorization: QueryAuthorization; input: AgentInput;
  query(device: string, command: string, page: number): string;
  activity(device: string, action: "activity.read" | "activity.dismiss", id: string): void;
  notification(device: string, kind: string, target: string, version: string): { state: string; text: string; deliver?: boolean } | null;
  controlReceipt(project: string): string | null;
  controlAllowed(project: string, operation: "new" | "append" | "steer" | "promote"): boolean;
}
const help = "/pair 申请绑定；/tasks、/attention、/usage、/unread [页码] 查询；/subscribe on|off 提醒；/projects 项目；/sessions 会话；/use 会话ID（当前关闭）；/new 项目ID 正文；普通文字续问（当前关闭）；/queue；/result 请求ID [页码]；/promote 请求ID；/cancel 请求ID；/steer 请求ID 申请确认（当前关闭）；/confirm 确认码；/read 事项ID；/dismiss 事项ID；/unbind 解绑。文件、群聊、reaction、/stop 不支持。";

export class FeishuChannel {
  readonly storage: ChannelStore;
  private transport: FeishuTransport | null = null;
  private timer: NodeJS.Timeout | undefined;
  private work: Promise<void> | null = null;
  private stopped = false;
  private disposed = false;
  private starting: Promise<void> | null = null;
  private transition: Promise<void> = Promise.resolve();
  private accepting = false;
  private connectionEpoch = 0;
  private failure: string | null = null;
  private retryAfter = 0;
  constructor(readonly config: FeishuConfig, private readonly ports: ChannelPorts,
    private readonly factory: (config: FeishuConfig) => Promise<FeishuTransport> = feishuTransport) {
    this.storage = new ChannelStore(ports.store.database, digest(["feishu", config.appId, config.tenant]));
  }
  private fingerprint(device: string): string {
    const d = this.ports.store.getDevice(device);
    if (!d || !this.ports.authorization.active(device)) throw new ClientError("授权已失效", 403);
    return `${d.token_hash}:${this.ports.authorization.fingerprint(device)}:${this.ports.input.grantFingerprint(device)}`;
  }
  private current(binding: Binding, generation: number, fingerprint: string): boolean {
    try { return binding.state === "active" && binding.generation === generation && this.fingerprint(binding.device) === fingerprint; } catch { return false; }
  }
  async start(): Promise<void> {
    if (this.disposed) return;
    if (this.starting) return this.starting;
    this.starting = this.startConnection();
    try { await this.starting; } finally { this.starting = null; }
  }
  private async startConnection(): Promise<void> {
    if (this.stopped || this.timer || !this.storage.enabled()) return;
    try {
      if (!this.config.audiences.length) throw new Error("missing_test_audience");
      this.transport = await this.factory(this.config);
      if (this.disposed || this.stopped) { this.transport.close(); return; }
      this.accepting = true;
      const epoch = ++this.connectionEpoch;
      await this.transport.start((value) => {
        if (epoch !== this.connectionEpoch) throw new ClientError("旧渠道连接已失效", 503);
        this.receive(value);
      });
      if (this.stopped || !this.accepting) { this.transport.close(); return; }
      this.timer = setInterval(() => this.tick(), 500); this.timer.unref(); this.tick();
    } catch { this.failure = "connection_failed"; this.accepting = false; this.transport?.close(); }
  }
  receive(value: unknown): void {
    if (!this.accepting || this.stopped || !this.storage.enabled()) throw new ClientError("渠道已停用", 503);
    // Return to the SDK only after the SQLite transaction commits. No await/network before ACK.
    this.storage.receive(privateMessage(value, this.config), (id) => this.fingerprint(id));
  }
  async enable(value: boolean): Promise<void> {
    const next = this.transition.then(async () => {
      if (this.disposed) throw new ClientError("渠道已停止", 503);
      if (value && this.storage.db.prepare("SELECT 1 FROM feishu_faults").get()) throw new ClientError("请先停用并核对提醒历史缺口",409);
      this.storage.setEnabled(value);
      if (value) { this.stopped = false; this.failure = null; this.retryAfter = 0; await this.start(); } else await this.deactivate();
    });
    this.transition = next.catch(() => undefined); return next;
  }
  private async deactivate(): Promise<void> {
    this.accepting = false; this.connectionEpoch++; this.stopped = true; clearInterval(this.timer); this.timer = undefined;
    this.transport?.close(); await this.starting; this.transport?.close(); await this.work; this.transport = null;
    this.storage.db.prepare("UPDATE feishu_outbox SET state='unknown',reason='disable_during_send' WHERE state='sending' AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(this.storage.installation);
  }
  async stop(): Promise<void> {
    this.disposed = true; this.accepting = false; this.transport?.close();
    await this.transition; await this.deactivate();
  }
  tick(): void {
    if (this.stopped || !this.accepting || this.work || Date.now() < this.retryAfter) return;
    this.work = this.process().catch(() => { this.failure = "worker_failed"; this.retryAfter = Date.now() + 10000; }).finally(() => { this.work = null; });
  }
  async settled(): Promise<void> { await this.work; }
  private async process(): Promise<void> {
    if (this.storage.db.prepare("SELECT 1 FROM feishu_faults WHERE kind='backlog_overflow'").get()) {
      this.failure = "notification_history_incomplete"; this.accepting = false; this.stopped = true; clearInterval(this.timer); this.timer = undefined; this.storage.setEnabled(false); this.transport?.close(); return;
    }
    try {
      const incoming = this.storage.pending();
      if (incoming) await this.consume(incoming);
      if (!this.accepting) return;
      this.notifications();
    } finally {
      // Backpressure on new replies must not block draining the existing outbox.
      if (this.accepting) await this.deliver();
    }
    // Terminal content is disposable; dedupe survives longer than the accepted 24-hour event window.
    const db = this.storage.db, cutoff = Date.now() - 7 * 86400000;
    db.prepare("DELETE FROM feishu_inbox WHERE state='done' AND created<? AND installation=?").run(Date.now() - 2 * 86400000, this.storage.installation);
    db.prepare("DELETE FROM feishu_outbox WHERE state IN ('confirmed','suppressed','rejected') AND created<? AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(cutoff, this.storage.installation);
    db.prepare("DELETE FROM feishu_actions WHERE expires<?").run(cutoff);
    db.prepare("DELETE FROM feishu_pairings WHERE expires<?").run(cutoff);
  }
  private async consume(row: Incoming): Promise<void> {
    const binding = this.storage.binding(row.binding), message = JSON.parse(row.payload) as PrivateMessage;
    if (binding.generation !== row.generation || (binding.state === "active" && !this.current(binding, row.generation, row.fingerprint))) {
      this.storage.db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=?").run(row.id); return;
    }
    try {
      if (message.created < Date.now() - 86400000) throw new ClientError("消息已过期，未执行");
      const response = await this.command(binding, row, message);
      this.storage.db.transaction(() => {
        this.storage.reply(row.id, this.storage.binding(binding.id), message.text.trim() === "/unbind" ? "" : row.fingerprint, row.message, response);
        this.storage.db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=?").run(row.id);
      })();
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      this.storage.db.transaction(() => {
        this.storage.reply(row.id, binding, row.fingerprint, row.message, error.status >= 500 ? "服务暂不可用，请通过 owner 核对。" : error.message);
        this.storage.db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=?").run(row.id);
      })();
    }
  }
  private async command(binding: Binding, row: Incoming, message: PrivateMessage): Promise<string> {
    const [command = "", ...args] = message.text.trim().split(/\s+/u);
    const db = this.storage.db;
    if (command === "/help") return help;
    if (command === "/pair") {
      if (binding.state === "active") return "已绑定；授权由 owner 管理。";
      return db.transaction(() => {
        const old = db.prepare("SELECT code FROM feishu_pairings WHERE binding=? AND used=0 AND expires>?").get(binding.id, Date.now()) as { code: string } | undefined;
        if (old) return `请 owner 核对操作者与私聊后批准配对码：${old.code}。不要发送任何 token。`;
        const code = String(randomInt(100000, 1000000)), now = Date.now();
        this.ports.store.createPairing({ code, device_id: binding.device, label: "飞书私聊入口", requested_at: new Date(now).toISOString(), expires_at: new Date(now + 600000).toISOString(), approved_at: null,
          requested_protocol_version: "1.1.0", requested_capabilities: JSON.stringify(["device_profile", "presentation_tiers"]), requested_profile: JSON.stringify({ presentation_cap: "summary" }) });
        db.prepare("INSERT INTO feishu_pairings VALUES (?,?,?,?,0)").run(randomUUID(), binding.id, code, now + 600000);
        return `请 owner 核对操作者与私聊后批准配对码：${code}（10分钟有效）。不要发送任何 token。`;
      })();
    }
    if (!this.current(binding, row.generation, row.fingerprint)) return "尚未绑定或授权已失效，请发送 /pair。";
    if (command === "/unbind") { this.revoke(binding.id); return "绑定已撤销，旧操作与待发内容已失效。"; }
    if (command === "/subscribe") {
      if (!['on','off'].includes(args[0] ?? '')) throw new ClientError("使用 /subscribe on 或 /subscribe off");
      db.transaction(() => {
        db.prepare("UPDATE feishu_bindings SET subscribed=? WHERE id=?").run(Number(args[0] === "on"), binding.id);
        if (args[0] === "on") db.prepare("INSERT INTO feishu_subscriptions VALUES (?,(SELECT coalesce(max(sequence),0) FROM feishu_changes)) ON CONFLICT(binding) DO NOTHING").run(binding.id);
        else {
          db.prepare("DELETE FROM feishu_subscriptions WHERE binding=?").run(binding.id);
          db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='unsubscribed' WHERE binding=? AND anchor IS NULL AND state='pending'").run(binding.id);
        }
      })();
      return args[0] === "on" ? "已订阅今后的必要状态提醒。" : "已取消订阅。";
    }
    if (["/tasks", "/attention", "/usage", "/unread"].includes(command)) {
      const page = args.length ? Number(args[0]) : 1;
      if (!Number.isSafeInteger(page) || page < 1 || page > 100) throw new ClientError("页码无效");
      return this.ports.query(binding.device, command, page);
    }
    if (command === "/read" || command === "/dismiss") {
      this.ports.activity(binding.device, command === "/read" ? "activity.read" : "activity.dismiss", text(args[0])); return "事项状态已更新；未对 Agent 执行任务。";
    }
    if (command === "/projects") return JSON.stringify(this.ports.input.projects(binding.device).map((value) => { const p = value as {id:string}; return {...p, new_session: this.ports.controlAllowed(p.id,"new"), append: false, steer: false}; }));
    if (command === "/sessions") return JSON.stringify(this.ports.input.sessions(binding.device));
    if (command === "/use") {
      const id = text(args[0]);
      const queue = this.ports.input.messages(binding.device, id);
      if (!this.ports.controlAllowed(queue.session.project_id, "append")) throw new ClientError("原生策略或真实控制验收未通过，此会话写入关闭", 403);
      db.prepare("UPDATE feishu_bindings SET route=?,route_revision=route_revision+1 WHERE id=?").run(id, binding.id);
      return "已选择精确会话；只显示本入口提交的正文，不共享其他设备历史。";
    }
    if (command === "/result") {
      const request = this.ports.input.get(binding.device, text(args[0]));
      const page = args[1] ? Number(args[1]) : 1;
      if (!Number.isSafeInteger(page) || page < 1) throw new ClientError("页码无效");
      const characters = [...request.result];
      return `请求 ${request.id}：${request.state}，第 ${page}/${Math.max(1,Math.ceil(characters.length/2000))} 页\n${characters.slice((page-1)*2000,page*2000).join("") || request.reason}`;
    }
    if (command === "/queue") {
      if (!binding.route) throw new ClientError("请先 /use 选择会话");
      return JSON.stringify(this.ports.input.messages(binding.device, binding.route).messages.map(({ id,state,revision,reason }) => ({ id,state,revision,reason })));
    }
    if (["/promote", "/cancel", "/steer"].includes(command)) {
      const request = this.ports.input.get(binding.device, text(args[0]));
      const queue = this.ports.input.messages(binding.device, request.session_id);
      if (command !== "/cancel" && !this.ports.controlAllowed(queue.session.project_id, command === "/steer" ? "steer" : "promote")) throw new ClientError("控制验收未通过", 403);
      if (command === "/steer") {
        const active = queue.messages.find((item) => item.state === "delivered" && item.native_turn);
        if (!queue.steer || !active?.native_turn) throw new ClientError("没有 steer 授权或可确认的当前轮次", 403);
        const token = randomUUID();
        db.prepare("INSERT INTO feishu_actions VALUES (?,?,?,?,?,?,?,?,?,?,NULL)").run(token, binding.id, binding.generation, row.fingerprint, "steer", request.id, request.revision, active.native_turn, Date.now()+120000, row.business);
        return `补充当前轮将发送以下原文：\n${request.text}\n确认请发送 /confirm ${token}（2分钟内）。`;
      }
      // Freeze the revision before the core action: its commit may precede the inbox receipt.
      db.prepare("INSERT OR IGNORE INTO feishu_actions VALUES (?,?,?,?,?,?,?,?,?,?,NULL)").run(row.business,binding.id,binding.generation,row.fingerprint,command.slice(1),request.id,request.revision,null,Date.now()+86400000,row.business);
      const saved = db.prepare("SELECT revision,consumed FROM feishu_actions WHERE token=?").get(row.business) as {revision:number;consumed:string|null};
      if (saved.consumed) return saved.consumed;
      const result = await this.ports.input.action(binding.device, { action_id: row.business, request_id: request.id, revision: saved.revision, action: command.slice(1) });
      const response = `请求 ${result.id}：${result.state}。promote 只调整队列，不打断当前轮。`;
      db.prepare("UPDATE feishu_actions SET consumed=? WHERE token=?").run(response,row.business); return response;
    }
    if (command === "/confirm") {
      const token = text(args[0]);
      const action = db.prepare("SELECT * FROM feishu_actions WHERE token=?").get(token) as { binding: string; generation: number; fingerprint: string; action: string; target: string; revision: number; turn: string; expires: number; business: string; consumed: string | null } | undefined;
      if (!action || action.binding !== binding.id || action.generation !== binding.generation || action.fingerprint !== row.fingerprint || action.expires <= Date.now()) throw new ClientError("确认已失效", 409);
      if (action.consumed) return action.consumed;
      const request = this.ports.input.get(binding.device, action.target);
      if (!this.ports.controlAllowed(this.ports.input.messages(binding.device, request.session_id).session.project_id, "steer")) throw new ClientError("控制验收未通过", 403);
      const result = await this.ports.input.action(binding.device, { action_id: action.business, request_id: action.target, revision: action.revision, action: action.action, expected_turn_id: action.turn });
      const reply = `补充请求 ${result.id}：${result.state}。`;
      db.prepare("UPDATE feishu_actions SET consumed=? WHERE token=?").run(reply, token); return reply;
    }
    if (command.startsWith("/") && command !== "/new") return help;
    let project: string, input: Record<string, unknown>;
    if (command === "/new") {
      if (args.length < 2) throw new ClientError("使用 /new 项目ID 正文");
      project = text(args[0]); const catalog = this.ports.input.projects(binding.device) as Array<{id:string;workspace_revision:string}>;
      const selected = catalog.find((p) => p.id === project); if (!selected) throw new ClientError("项目不可见", 403);
      input = { project_id: project, workspace_revision: selected.workspace_revision, text: text(message.text.trimStart().replace(/^\/new\s+\S+\s/u, ""), 12000) };
    } else {
      let session = row.route;
      if (message.parent) {
        const anchor = db.prepare("SELECT c.request FROM feishu_commands c JOIN feishu_outbox o ON o.anchor=c.anchor AND o.binding=c.binding WHERE o.remote=? AND c.binding=? AND c.generation=? LIMIT 1")
          .get(message.parent, binding.id, binding.generation) as {request:string} | undefined;
        if (!anchor) throw new ClientError("引用来源不能定位已授权请求，未发送", 409);
        session = this.ports.input.get(binding.device, anchor.request).session_id;
      }
      if (!session) throw new ClientError("请先 /use 会话ID，或 /new 项目ID 正文");
      project = this.ports.input.messages(binding.device, session).session.project_id;
      input = { session_id: session, text: message.text };
    }
    if (!this.ports.controlAllowed(project, command === "/new" ? "new" : "append")) throw new ClientError("原生策略或真实写入验收不足，控制能力关闭", 403);
    // A durable business UUID predates submit; recovery retries the same immutable payload.
    const result = db.transaction(() => {
      if (command === "/new") this.storage.reserveTrial(this.ports.controlReceipt(project), row.business);
      const result = this.ports.input.submit(binding.device, { request_id: row.business, ...input });
      db.prepare("INSERT OR IGNORE INTO feishu_commands VALUES (?,?,?,?,?,'queued')").run(result.id,binding.id,binding.generation,row.fingerprint,row.message);
      if (command === "/new") db.prepare("UPDATE feishu_bindings SET route=?,route_revision=route_revision+1 WHERE id=?").run(result.session_id,binding.id);
      return result;
    })();
    return `已持久受理 ${result.id}，当前 ${result.state}；原生执行与飞书送达分别核对。`;
  }
  approve(value: unknown): void {
    const r = record(value), id = text(r.binding), code = text(r.code), grant = parseQueryGrant(r.grant);
    this.storage.db.transaction(() => {
      const binding = this.storage.binding(id);
      const pairing = this.storage.db.prepare("SELECT * FROM feishu_pairings WHERE binding=? AND code=? AND used=0 AND expires>?").get(id,code,Date.now());
      if (!pairing || binding.state === "active") throw new ClientError("配对失效",409);
      const device = this.ports.store.approvePairing(code,"surface","web-surface",["activity:view","activity:read","quota:view"],hashToken(issueToken()),new Date().toISOString());
      this.ports.input.restrictDevice(device.id);
      this.ports.authorization.rebind(device.id);
      this.ports.authorization.replace(device.id,grant);
      this.storage.db.prepare("UPDATE devices SET presentation_cap='summary',auth_class='weak' WHERE id=?").run(device.id);
      this.storage.db.prepare("UPDATE feishu_bindings SET state='active',generation=generation+1,route=NULL,route_revision=route_revision+1,fingerprint=? WHERE id=?").run(this.fingerprint(device.id),id);
      this.storage.db.prepare("UPDATE feishu_pairings SET used=1 WHERE binding=?").run(id);
    })();
  }
  revoke(id: string): void {
    this.storage.db.transaction(() => {
      const binding = this.storage.binding(id);
      if (this.ports.store.getDevice(binding.device)) this.ports.store.revokeDevice(binding.device,new Date().toISOString());
      this.storage.db.prepare("DELETE FROM feishu_subscriptions WHERE binding=?").run(id);
      this.storage.db.prepare("UPDATE feishu_bindings SET state='revoked',generation=generation+1,subscribed=0,route=NULL,route_revision=route_revision+1 WHERE id=?").run(id);
      this.storage.db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='binding_revoked' WHERE binding=? AND state='pending'").run(id);
    })();
  }
  private notifications(): void {
    const db = this.storage.db;
    const changes = db.prepare("SELECT * FROM feishu_changes ORDER BY sequence LIMIT 50").all() as Array<{sequence:number;kind:string;target:string;state:string}>;
    for (const change of changes) db.transaction(() => {
      for (const binding of this.storage.bindings()) {
        if (binding.state !== "active") continue;
        let identity: string; try { identity = this.fingerprint(binding.device); } catch { continue; }
        let notice: {state:string;text:string;deliver?:boolean} | null = null, anchor: string | null = null;
        if (change.kind === "command") {
          const command = db.prepare("SELECT * FROM feishu_commands WHERE request=? AND binding=?").get(change.target,binding.id) as {generation:number;fingerprint:string;anchor:string} | undefined;
          if (!command || !this.current(binding,command.generation,command.fingerprint)) continue;
          let request;
          try { request = this.ports.input.get(binding.device,change.target); } catch (error) { if (error instanceof ClientError && [403,404].includes(error.status)) continue; throw error; }
          if (!["completed","failed","delivery_unknown","expired","cancelled"].includes(request.state)) continue;
          notice = {state:request.state,text:`请求 ${request.id}：${request.state}\n${Buffer.byteLength(request.result) > 8000 ? `结果较长，请 /result ${request.id} 1 分页查看。` : request.result || request.reason}`}; anchor = command.anchor;
        } else if (binding.subscribed && db.prepare("SELECT 1 FROM feishu_subscriptions WHERE binding=? AND after_sequence<?").get(binding.id,change.sequence)) notice = this.ports.notification(binding.device,change.kind,change.target,change.state);
        if (!notice) continue;
        const key = `${change.kind}:${change.target}`;
        const prior = db.prepare("SELECT state FROM feishu_notified WHERE binding=? AND target=?").get(binding.id,key) as {state:string} | undefined;
        if (prior?.state === notice.state) continue;
        if (notice.deliver !== false) this.storage.reply(digest([binding.id,binding.generation,change.sequence]),binding,identity,anchor,notice.text);
        db.prepare("INSERT INTO feishu_notified VALUES (?,?,?) ON CONFLICT(binding,target) DO UPDATE SET state=excluded.state").run(binding.id,key,notice.state);
      }
      db.prepare("DELETE FROM feishu_changes WHERE sequence=?").run(change.sequence);
    })();
  }
  private async deliver(): Promise<void> {
    const db = this.storage.db;
    const row = db.prepare("SELECT o.* FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? AND o.state='pending' ORDER BY o.rowid LIMIT 1").get(this.storage.installation) as Outgoing | undefined;
    if (!row || !this.transport || !this.accepting) return;
    const binding = this.storage.binding(row.binding);
    const audienceAllowed = this.config.audiences.some((audience) => audience.actor === binding.actor && audience.chat === binding.chat);
    const allowed = audienceAllowed && (row.fingerprint ? this.current(binding,row.generation,row.fingerprint) : binding.generation === row.generation && binding.state !== "active");
    if (!allowed) { db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='authorization_changed' WHERE id=?").run(row.id); return; }
    db.prepare("UPDATE feishu_outbox SET state='sending' WHERE id=?").run(row.id);
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([this.transport.send(binding.chat,row.anchor,row.content,row.id),new Promise<{state:'unknown';reason:string}>((resolve) => {timeout=setTimeout(()=>resolve({state:'unknown',reason:'send_timeout'}),15000);})]);
      db.prepare("UPDATE feishu_outbox SET state=?,remote=?,reason=?,content=CASE WHEN ?='confirmed' THEN '' ELSE content END WHERE id=?").run(result.state,result.state==='confirmed'?result.messageId:null,result.state==='confirmed'?'':result.reason,result.state,row.id);
    } catch { db.prepare("UPDATE feishu_outbox SET state='unknown',reason='send_exception' WHERE id=?").run(row.id); } finally { clearTimeout(timeout); }
  }
  canDispatch(device: string, project: string, request: string): boolean {
    if (!this.accepting || this.stopped || !this.storage.enabled()) return false;
    const binding = this.storage.bindings().find((item) => item.device === device);
    return !!binding && this.config.audiences.some((item) => item.actor === binding.actor && item.chat === binding.chat)
      && binding.state === "active" && this.ports.authorization.active(device) && this.ports.controlAllowed(project, "new")
      && !!this.storage.db.prepare("SELECT 1 FROM feishu_control_trials t JOIN feishu_commands c ON c.request=t.request WHERE t.receipt=? AND t.request=? AND c.binding=? AND c.generation=? AND c.fingerprint=?")
        .get(this.ports.controlReceipt(project), request, binding.id, binding.generation, this.fingerprint(device));
  }
  recover(action: string, id: unknown): void {
    if (this.storage.enabled() || this.work) throw new ClientError("请先停用渠道，再核对与恢复", 409);
    const db = this.storage.db;
    if (action === "abandon_outbox") {
      const changed = db.prepare("UPDATE feishu_outbox SET state='suppressed',content='',reason='owner_abandoned_no_replay' WHERE id=? AND state IN ('unknown','rejected') AND binding IN (SELECT id FROM feishu_bindings WHERE installation=?)").run(text(id),this.storage.installation);
      if (!changed.changes) throw new ClientError("待核对投递不存在",404);
    } else if (action === "discard_inbox") {
      const changed = db.prepare("UPDATE feishu_inbox SET state='done',payload='' WHERE id=? AND state='pending' AND installation=?").run(text(id),this.storage.installation);
      if (!changed.changes) throw new ClientError("待核对入站不存在",404);
    } else if (action === "acknowledge_gap") {
      db.transaction(() => {
        db.prepare("DELETE FROM feishu_changes").run();
        db.prepare("DELETE FROM feishu_faults").run();
        db.prepare("DELETE FROM feishu_subscriptions").run();
        db.prepare("UPDATE feishu_bindings SET subscribed=0 WHERE installation=?").run(this.storage.installation);
      })();
    } else throw new ClientError("恢复动作无效");
    this.failure = null; this.retryAfter = 0;
  }
  health(): unknown {
    return { schema_version:1,configured:true,app_id:this.config.appId,tenant:this.config.tenant,region:'feishu',enabled:this.storage.enabled(),connection:this.transport?.status()??'disabled',failure:this.failure,
      faults:this.storage.db.prepare("SELECT * FROM feishu_faults").all(),
      control:'new_session_requires_current_real_receipt;append_and_steer_closed',bindings:this.storage.bindings().map(({fingerprint: _fingerprint, ...binding}) => { void _fingerprint; return binding; }),
      pending_pairings:this.storage.db.prepare("SELECT p.* FROM feishu_pairings p JOIN feishu_bindings b ON b.id=p.binding WHERE b.installation=? AND p.used=0 AND p.expires>?").all(this.storage.installation,Date.now()),
      recovery: {
        outbox:this.storage.db.prepare("SELECT o.id,o.state,o.reason,o.remote,o.anchor FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? AND o.state IN ('unknown','rejected') ORDER BY o.created LIMIT 100").all(this.storage.installation),
        inbox:this.storage.db.prepare("SELECT id,message,created FROM feishu_inbox WHERE installation=? AND state='pending' ORDER BY created LIMIT 100").all(this.storage.installation)
      },
      outbox:this.storage.db.prepare("SELECT o.state,count(*) count FROM feishu_outbox o JOIN feishu_bindings b ON b.id=o.binding WHERE b.installation=? GROUP BY o.state").all(this.storage.installation),
      inbox:this.storage.db.prepare("SELECT state,count(*) count FROM feishu_inbox WHERE installation=? GROUP BY state").all(this.storage.installation) };
  }
}
