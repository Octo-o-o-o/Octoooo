import { randomInt, randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import { parseQueryGrant } from "../../authorization/domain/grant.js";
import type { QueryAuthorization } from "../../authorization/application/service.js";
import type { AgentInputService } from "../../agent-input/application/service.js";
import { digest, record, text, type PrivateMessage, type ChannelIdentity } from "../domain/protocol.js";
import type { Binding, Incoming, Outgoing } from "../domain/records.js";
import type { ChannelRepository, ChannelIdentityPort } from "../ports/repository.js";
import type { FeishuTransport } from "../ports/transport.js";

export interface ChannelPorts {
  store: ChannelIdentityPort;
  authorization: Pick<QueryAuthorization, "active" | "fingerprint" | "rebind" | "replace">;
  input: Pick<AgentInputService, "action" | "get" | "grantFingerprint" | "messages" | "projects" | "restrictDevice" | "sessions" | "submit">;
  decode(value: unknown): PrivateMessage;
  credentialHash(): string;
  query(device: string, command: string, page: number): string;
  activity(device: string, action: "activity.read" | "activity.dismiss", id: string): void;
  notification(device: string, kind: string, target: string, version: string): { state: string; text: string; deliver?: boolean } | null;
  controlReceipt(project: string): string | null;
  controlAllowed(project: string, operation: "new" | "append" | "steer" | "promote"): boolean;
}
const help = "/pair 申请绑定；/tasks、/attention、/usage、/unread [页码] 查询；/subscribe on|off 提醒；/projects 项目；/sessions 会话；/use 会话ID（当前关闭）；/new 项目ID 正文；普通文字续问（当前关闭）；/queue；/result 请求ID [页码]；/promote 请求ID；/cancel 请求ID；/steer 请求ID 申请确认（当前关闭）；/confirm 确认码；/read 事项ID；/dismiss 事项ID；/unbind 解绑。文件、群聊、reaction、/stop 不支持。";

export class FeishuChannel {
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
  constructor(readonly config: ChannelIdentity, private readonly ports: ChannelPorts,
    readonly storage: ChannelRepository, private readonly factory: () => Promise<FeishuTransport>) {}
  private fingerprint(device: string): string {
    const d = this.ports.store.getDevice(device);
    if (!d || !this.ports.authorization.active(device)) throw new ApplicationError("授权已失效", "forbidden");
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
      this.transport = await this.factory();
      if (this.disposed || this.stopped) { this.transport.close(); return; }
      this.accepting = true;
      const epoch = ++this.connectionEpoch;
      await this.transport.start((value) => {
        if (epoch !== this.connectionEpoch) throw new ApplicationError("旧渠道连接已失效", "unavailable");
        this.receive(value);
      });
      if (this.stopped || !this.accepting) { this.transport.close(); return; }
      this.timer = setInterval(() => this.tick(), 500); this.timer.unref(); this.tick();
    } catch { this.failure = "connection_failed"; this.accepting = false; this.transport?.close(); }
  }
  receive(value: unknown): void {
    if (!this.accepting || this.stopped || !this.storage.enabled()) throw new ApplicationError("渠道已停用", "unavailable");
    // Return to the SDK only after the SQLite transaction commits. No await/network before ACK.
    this.storage.receive(this.ports.decode(value), (id) => this.fingerprint(id));
  }
  async enable(value: boolean): Promise<void> {
    const next = this.transition.then(async () => {
      if (this.disposed) throw new ApplicationError("渠道已停止", "unavailable");
      if (value && this.storage.hasFault()) throw new ApplicationError("请先停用并核对提醒历史缺口", "conflict");
      this.storage.setEnabled(value);
      if (value) { this.stopped = false; this.failure = null; this.retryAfter = 0; await this.start(); } else await this.deactivate();
    });
    this.transition = next.catch(() => undefined); return next;
  }
  private async deactivate(): Promise<void> {
    this.accepting = false; this.connectionEpoch++; this.stopped = true; clearInterval(this.timer); this.timer = undefined;
    this.transport?.close(); await this.starting; this.transport?.close(); await this.work; this.transport = null;
    this.storage.markInterruptedSends(this.storage.installation);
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
    if (this.storage.hasBacklogOverflow()) {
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
    const cutoff = Date.now() - 7 * 86400000;
    this.storage.deleteCompletedInbox(Date.now() - 2 * 86400000, this.storage.installation);
    this.storage.deleteTerminalOutbox(cutoff, this.storage.installation);
    this.storage.deleteExpiredActions(cutoff);
    this.storage.deleteExpiredPairings(cutoff);
  }
  private async consume(row: Incoming): Promise<void> {
    const binding = this.storage.binding(row.binding), message = JSON.parse(row.payload) as PrivateMessage;
    if (binding.generation !== row.generation || (binding.state === "active" && !this.current(binding, row.generation, row.fingerprint))) {
      this.storage.completeInbox(row.id); return;
    }
    try {
      if (message.created < Date.now() - 86400000) throw new ApplicationError("消息已过期，未执行");
      const response = await this.command(binding, row, message);
      this.storage.transaction(() => {
        this.storage.reply(row.id, this.storage.binding(binding.id), message.text.trim() === "/unbind" ? "" : row.fingerprint, row.message, response);
        this.storage.completeInbox(row.id);
      });
    } catch (error) {
      if (!(error instanceof ApplicationError)) throw error;
      this.storage.transaction(() => {
        this.storage.reply(row.id, binding, row.fingerprint, row.message, error.code === "unavailable" ? "服务暂不可用，请通过 owner 核对。" : error.message);
        this.storage.completeInbox(row.id);
      });
    }
  }
  private async command(binding: Binding, row: Incoming, message: PrivateMessage): Promise<string> {
    const [command = "", ...args] = message.text.trim().split(/\s+/u);
    if (command === "/help") return help;
    if (command === "/pair") {
      if (binding.state === "active") return "已绑定；授权由 owner 管理。";
      return this.storage.transaction(() => {
        const old = this.storage.pendingPairing(binding.id, Date.now()) as { code: string } | undefined;
        if (old) return `请 owner 核对操作者与私聊后批准配对码：${old.code}。不要发送任何 token。`;
        const code = String(randomInt(100000, 1000000)), now = Date.now();
        this.ports.store.createPairing({ code, device_id: binding.device, label: "飞书私聊入口", requested_at: new Date(now).toISOString(), expires_at: new Date(now + 600000).toISOString(), approved_at: null,
          requested_protocol_version: "1.1.0", requested_capabilities: JSON.stringify(["device_profile", "presentation_tiers"]), requested_profile: JSON.stringify({ presentation_cap: "summary" }) });
        this.storage.insertPairing(randomUUID(), binding.id, code, now + 600000);
        return `请 owner 核对操作者与私聊后批准配对码：${code}（10分钟有效）。不要发送任何 token。`;
      });
    }
    if (!this.current(binding, row.generation, row.fingerprint)) return "尚未绑定或授权已失效，请发送 /pair。";
    if (command === "/unbind") { this.revoke(binding.id); return "绑定已撤销，旧操作与待发内容已失效。"; }
    if (command === "/subscribe") {
      if (!['on','off'].includes(args[0] ?? '')) throw new ApplicationError("使用 /subscribe on 或 /subscribe off");
      this.storage.transaction(() => {
        this.storage.setSubscribed(Number(args[0] === "on"), binding.id);
        if (args[0] === "on") this.storage.startSubscription(binding.id);
        else {
          this.storage.deleteSubscription(binding.id);
          this.storage.suppressUnsubscribed(binding.id);
        }
      });
      return args[0] === "on" ? "已订阅今后的必要状态提醒。" : "已取消订阅。";
    }
    if (["/tasks", "/attention", "/usage", "/unread"].includes(command)) {
      const page = args.length ? Number(args[0]) : 1;
      if (!Number.isSafeInteger(page) || page < 1 || page > 100) throw new ApplicationError("页码无效");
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
      if (!this.ports.controlAllowed(queue.session.project_id, "append")) throw new ApplicationError("原生策略或真实控制验收未通过，此会话写入关闭", "forbidden");
      this.storage.selectRoute(id, binding.id);
      return "已选择精确会话；只显示本入口提交的正文，不共享其他设备历史。";
    }
    if (command === "/result") {
      const request = this.ports.input.get(binding.device, text(args[0]));
      const page = args[1] ? Number(args[1]) : 1;
      if (!Number.isSafeInteger(page) || page < 1) throw new ApplicationError("页码无效");
      const characters = [...request.result];
      return `请求 ${request.id}：${request.state}，第 ${page}/${Math.max(1,Math.ceil(characters.length/2000))} 页\n${characters.slice((page-1)*2000,page*2000).join("") || request.reason}`;
    }
    if (command === "/queue") {
      if (!binding.route) throw new ApplicationError("请先 /use 选择会话");
      return JSON.stringify(this.ports.input.messages(binding.device, binding.route).messages.map(({ id,state,revision,reason }) => ({ id,state,revision,reason })));
    }
    if (["/promote", "/cancel", "/steer"].includes(command)) {
      const request = this.ports.input.get(binding.device, text(args[0]));
      const queue = this.ports.input.messages(binding.device, request.session_id);
      if (command !== "/cancel" && !this.ports.controlAllowed(queue.session.project_id, command === "/steer" ? "steer" : "promote")) throw new ApplicationError("控制验收未通过", "forbidden");
      if (command === "/steer") {
        const active = queue.messages.find((item) => item.state === "delivered" && item.native_turn);
        if (!queue.steer || !active?.native_turn) throw new ApplicationError("没有 steer 授权或可确认的当前轮次", "forbidden");
        const token = randomUUID();
        this.storage.insertAction(token, binding.id, binding.generation, row.fingerprint, "steer", request.id, request.revision, active.native_turn, Date.now()+120000, row.business);
        return `补充当前轮将发送以下原文：\n${request.text}\n确认请发送 /confirm ${token}（2分钟内）。`;
      }
      // Freeze the revision before the core action: its commit may precede the inbox receipt.
      this.storage.reserveAction(row.business, binding.id, binding.generation, row.fingerprint, command.slice(1), request.id, request.revision, null, Date.now()+86400000, row.business);
      const saved = this.storage.actionReceipt(row.business) as {revision:number;consumed:string|null};
      if (saved.consumed) return saved.consumed;
      const result = await this.ports.input.action(binding.device, { action_id: row.business, request_id: request.id, revision: saved.revision, action: command.slice(1) });
      const response = `请求 ${result.id}：${result.state}。promote 只调整队列，不打断当前轮。`;
      this.storage.consumeAction(response, row.business); return response;
    }
    if (command === "/confirm") {
      const token = text(args[0]);
      const action = this.storage.action(token) as { binding: string; generation: number; fingerprint: string; action: string; target: string; revision: number; turn: string; expires: number; business: string; consumed: string | null } | undefined;
      if (!action || action.binding !== binding.id || action.generation !== binding.generation || action.fingerprint !== row.fingerprint || action.expires <= Date.now()) throw new ApplicationError("确认已失效", "conflict");
      if (action.consumed) return action.consumed;
      const request = this.ports.input.get(binding.device, action.target);
      if (!this.ports.controlAllowed(this.ports.input.messages(binding.device, request.session_id).session.project_id, "steer")) throw new ApplicationError("控制验收未通过", "forbidden");
      const result = await this.ports.input.action(binding.device, { action_id: action.business, request_id: action.target, revision: action.revision, action: action.action, expected_turn_id: action.turn });
      const reply = `补充请求 ${result.id}：${result.state}。`;
      this.storage.consumeAction(reply, token); return reply;
    }
    if (command.startsWith("/") && command !== "/new") return help;
    let project: string, input: Record<string, unknown>;
    if (command === "/new") {
      if (args.length < 2) throw new ApplicationError("使用 /new 项目ID 正文");
      project = text(args[0]); const catalog = this.ports.input.projects(binding.device) as Array<{id:string;workspace_revision:string}>;
      const selected = catalog.find((p) => p.id === project); if (!selected) throw new ApplicationError("项目不可见", "forbidden");
      input = { project_id: project, workspace_revision: selected.workspace_revision, text: text(message.text.trimStart().replace(/^\/new\s+\S+\s/u, ""), 12000) };
    } else {
      let session = row.route;
      if (message.parent) {
        const anchor = this.storage.anchoredRequest(message.parent, binding.id, binding.generation) as {request:string} | undefined;
        if (!anchor) throw new ApplicationError("引用来源不能定位已授权请求，未发送", "conflict");
        session = this.ports.input.get(binding.device, anchor.request).session_id;
      }
      if (!session) throw new ApplicationError("请先 /use 会话ID，或 /new 项目ID 正文");
      project = this.ports.input.messages(binding.device, session).session.project_id;
      input = { session_id: session, text: message.text };
    }
    if (!this.ports.controlAllowed(project, command === "/new" ? "new" : "append")) throw new ApplicationError("原生策略或真实写入验收不足，控制能力关闭", "forbidden");
    // A durable business UUID predates submit; recovery retries the same immutable payload.
    const result = this.storage.transaction(() => {
      if (command === "/new") this.storage.reserveTrial(this.ports.controlReceipt(project), row.business);
      const result = this.ports.input.submit(binding.device, { request_id: row.business, ...input });
      this.storage.insertCommand(result.id, binding.id, binding.generation, row.fingerprint, row.message);
      if (command === "/new") this.storage.selectRoute(result.session_id, binding.id);
      return result;
    });
    return `已持久受理 ${result.id}，当前 ${result.state}；原生执行与飞书送达分别核对。`;
  }
  approve(value: unknown): void {
    const r = record(value), id = text(r.binding), code = text(r.code), grant = parseQueryGrant(r.grant);
    this.storage.transaction(() => {
      const binding = this.storage.binding(id);
      const pairing = this.storage.matchingPairing(id, code, Date.now());
      if (!pairing || binding.state === "active") throw new ApplicationError("配对失效", "conflict");
      const device = this.ports.store.approvePairing(code,"surface","web-surface",["activity:view","activity:read","quota:view"],this.ports.credentialHash(),new Date().toISOString());
      this.ports.input.restrictDevice(device.id);
      this.ports.authorization.rebind(device.id);
      this.ports.authorization.replace(device.id,grant);
      this.ports.store.setSummaryIdentity(device.id);
      this.storage.activateBinding(this.fingerprint(device.id), id);
      this.storage.consumePairings(id);
    });
  }
  revoke(id: string): void {
    this.storage.transaction(() => {
      const binding = this.storage.binding(id);
      if (this.ports.store.getDevice(binding.device)) this.ports.store.revokeDevice(binding.device,new Date().toISOString());
      this.storage.deleteSubscription(id);
      this.storage.revokeBinding(id);
      this.storage.suppressRevoked(id);
    });
  }
  private notifications(): void {
    const changes = this.storage.changes() as Array<{sequence:number;kind:string;target:string;state:string}>;
    for (const change of changes) this.storage.transaction(() => {
      for (const binding of this.storage.bindings()) {
        if (binding.state !== "active") continue;
        let identity: string; try { identity = this.fingerprint(binding.device); } catch { continue; }
        let notice: {state:string;text:string;deliver?:boolean} | null = null, anchor: string | null = null;
        if (change.kind === "command") {
          const command = this.storage.command(change.target, binding.id) as {generation:number;fingerprint:string;anchor:string} | undefined;
          if (!command || !this.current(binding,command.generation,command.fingerprint)) continue;
          let request;
          try { request = this.ports.input.get(binding.device,change.target); } catch (error) { if ((error instanceof ApplicationError && ["forbidden","not_found"].includes(error.code))) continue; throw error; }
          if (!["completed","failed","delivery_unknown","expired","cancelled"].includes(request.state)) continue;
          notice = {state:request.state,text:`请求 ${request.id}：${request.state}\n${Buffer.byteLength(request.result) > 8000 ? `结果较长，请 /result ${request.id} 1 分页查看。` : request.result || request.reason}`}; anchor = command.anchor;
        } else if (binding.subscribed && this.storage.subscribedBefore(binding.id, change.sequence)) notice = this.ports.notification(binding.device,change.kind,change.target,change.state);
        if (!notice) continue;
        const key = `${change.kind}:${change.target}`;
        const prior = this.storage.lastNotified(binding.id, key) as {state:string} | undefined;
        if (prior?.state === notice.state) continue;
        if (notice.deliver !== false) this.storage.reply(digest([binding.id,binding.generation,change.sequence]),binding,identity,anchor,notice.text);
        this.storage.recordNotified(binding.id, key, notice.state);
      }
      this.storage.deleteChange(change.sequence);
    });
  }
  private async deliver(): Promise<void> {
    const row = this.storage.pendingDelivery(this.storage.installation) as Outgoing | undefined;
    if (!row || !this.transport || !this.accepting) return;
    const binding = this.storage.binding(row.binding);
    const audienceAllowed = this.config.audiences.some((audience) => audience.actor === binding.actor && audience.chat === binding.chat);
    const allowed = audienceAllowed && (row.fingerprint ? this.current(binding,row.generation,row.fingerprint) : binding.generation === row.generation && binding.state !== "active");
    if (!allowed) { this.storage.suppressUnauthorized(row.id); return; }
    this.storage.markSending(row.id);
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([this.transport.send(binding.chat,row.anchor,row.content,row.id),new Promise<{state:'unknown';reason:string}>((resolve) => {timeout=setTimeout(()=>resolve({state:'unknown',reason:'send_timeout'}),15000);})]);
      this.storage.deliveryResult(result.state, result.state==='confirmed'?result.messageId:null, result.state==='confirmed'?'':result.reason, result.state, row.id);
    } catch { this.storage.deliveryUnknown(row.id); } finally { clearTimeout(timeout); }
  }
  canDispatch(device: string, project: string, request: string): boolean {
    if (!this.accepting || this.stopped || !this.storage.enabled()) return false;
    const binding = this.storage.bindings().find((item) => item.device === device);
    return !!binding && this.config.audiences.some((item) => item.actor === binding.actor && item.chat === binding.chat)
      && binding.state === "active" && this.ports.authorization.active(device) && this.ports.controlAllowed(project, "new")
      && !!this.storage.controlTrial(this.ports.controlReceipt(project), request, binding.id, binding.generation, this.fingerprint(device));
  }
  recover(action: string, id: unknown): void {
    if (this.storage.enabled() || this.work) throw new ApplicationError("请先停用渠道，再核对与恢复", "conflict");
    if (action === "abandon_outbox") {
      const changed = this.storage.abandonDelivery(text(id), this.storage.installation);
      if (!changed.changes) throw new ApplicationError("待核对投递不存在", "not_found");
    } else if (action === "discard_inbox") {
      const changed = this.storage.discardIncoming(text(id), this.storage.installation);
      if (!changed.changes) throw new ApplicationError("待核对入站不存在", "not_found");
    } else if (action === "acknowledge_gap") {
      this.storage.transaction(() => {
        this.storage.clearChanges();
        this.storage.clearFaults();
        this.storage.clearSubscriptions();
        this.storage.clearSubscribed(this.storage.installation);
      });
    } else throw new ApplicationError("恢复动作无效");
    this.failure = null; this.retryAfter = 0;
  }
  health(): unknown {
    return { schema_version:1,configured:true,app_id:this.config.appId,tenant:this.config.tenant,region:'feishu',enabled:this.storage.enabled(),connection:this.transport?.status()??'disabled',failure:this.failure,
      faults:this.storage.faults(),
      control:'new_session_requires_current_real_receipt;append_and_steer_closed',bindings:this.storage.bindings().map(({fingerprint: _fingerprint, ...binding}) => { void _fingerprint; return binding; }),
      pending_pairings:this.storage.pendingPairings(this.storage.installation, Date.now()),
      recovery: {
        outbox:this.storage.recoveryOutbox(this.storage.installation),
        inbox:this.storage.recoveryInbox(this.storage.installation)
      },
      outbox:this.storage.outboxCounts(this.storage.installation),
      inbox:this.storage.inboxCounts(this.storage.installation) };
  }
}
