import type { SourceObservation } from "@anyvia/contracts/resources";
import { sourceIdentityKey } from "../../sources/domain/identity.js";
import { InputDispatcher } from "./dispatcher.js";
import type { InputRepositoryPort } from "../ports/repository.js";
import { randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import { ConnectorError, NativeRejected, acceptedTurn, matchesTurn, matchesSession, handler, type ControlConnector, type ControlCapability } from "@anyvia/connector-api";
import { hash, controlMessageView, controlObject, controlText } from "../domain/commands.js";
import type { ControlProject, ControlMessage, Session } from "../domain/records.js";

export interface ControlComposition {
  register(value: unknown): ControlProject;
  acceptsObservation?(project: ControlProject, observation: SourceObservation): boolean;
  connect(project: ControlProject): ControlConnector;
  label(project: ControlProject): { provider: string; host: string };
}

/** Single gateway worker. Persist before crossing the native side-effect boundary. */
export class AgentInputService {
  private readonly dispatcher: InputDispatcher;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private wake: NodeJS.Timeout | undefined;
  private readonly closingAdapters = new Set<Promise<void>>();
  private readonly busy = new Map<string, Promise<void>>();
  private readonly adapters = new Map<string, ControlConnector>();
  constructor(private readonly repository: InputRepositoryPort, private readonly identity: (deviceId: string) => string | null,
    private readonly composition: ControlComposition,
    private readonly restrictedDispatch: (device: string, project: ControlProject, request: string) => boolean = () => false) {
    this.dispatcher = new InputDispatcher({
      repository: this.repository,
      valid: (message, project) => this.valid(message, project),
      readyToSend: (message, project) => this.readyToSend(message, project),
      adapter: (project) => this.adapter(project),
      checkTarget: (project) => this.checkTarget(project),
      dropAdapter: (project) => this.dropAdapter(project),
    });
  }
  restrictDevice(device: string): void { this.repository.restrictDevice(device); }
  grantFingerprint(device: string): string { return hash(this.repository.grantRows(device, this.identity(device))); }
  async prepare(value: unknown): Promise<unknown> {
    const r = controlObject(value, ["project_id"]), project = this.repository.project(controlText(r.project_id));
    this.checkTarget(project);
    const adapter = this.adapter(project);
    if (!adapter.prepare) throw new ApplicationError("控制实例不支持准备检查", "conflict");
    return adapter.prepare();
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

  ownerProjects(): ControlProject[] {
    return this.repository.projects();
  }

  unknowns(): unknown[] {
    const rows = this.repository.unknowns();
    return rows.map(({ text, ...rest }) => ({ ...rest, text, evidence: "frozen_until_native_proof" }));
  }
  private allowed(device: string, project: string, steer = false): boolean {
    const row = this.repository.grant(device, project);
    return !!row && this.identity(device) === row.identity && row.expires_at > Date.now() && (!steer || row.steer === 1);
  }
  private authorize(device: string, project: string, steer = false): void {
    if (!this.allowed(device, project, steer)) throw new ApplicationError("缺少当前项目的控制授权", "forbidden");
  }
  register(value: unknown): ControlProject {
    const project = this.composition.register(value);
    const existing = this.repository.existingProject(project);
    if (existing) {
      if (existing.workspace !== project.workspace) {
        if (this.repository.projectPending(existing.id)) throw new ApplicationError("工作区已变化，须先核对并清空未结束队列", "conflict");
        this.repository.reviseProject(existing.id, project);
        this.dropAdapter(existing);
      }
      return this.repository.project(existing.id);
    }
    this.repository.insertProject(project);
    return project;
  }
  grant(value: unknown): void {
    const r = controlObject(value, ["device_id", "project_id", "steer", "expires_at", "revoke"]);
    const device = controlText(r.device_id), project = controlText(r.project_id);
    this.repository.project(project);
    if (r.revoke === true) { this.repository.revoke(device, project); return; }
    const identity = this.identity(device);
    if (!identity || typeof r.steer !== "boolean" || typeof r.expires_at !== "number" || !Number.isFinite(r.expires_at) || r.expires_at <= Date.now() || r.expires_at > Date.now() + 30 * 86400000) throw new ApplicationError("授权身份或有效期无效，最长30天");
    this.repository.saveGrant(device, project, identity, r.steer, r.expires_at);
  }
  projects(device: string): unknown[] {
    return (this.repository.projects())
      .filter((p) => this.allowed(device, p.id)).map((p) => ({ id: p.id, name: p.name, provider: this.composition.label(p).provider, host: this.composition.label(p).host, workspace_revision: p.workspace }));
  }
  private canSteer(device: string, projectId: string): boolean {
    return !this.repository.restricted(device) && this.allowed(device, projectId, true) && this.adapter(this.repository.project(projectId)).capabilities.includes("steer");
  }
  sessions(device: string): unknown[] {
    return (this.repository.sessions())
      .filter((s) => this.allowed(device, s.project_id)).map((s) => ({ ...s, steer: this.canSteer(device, s.project_id) }));
  }

  /** Internal Owner-scoped native bridge; membership comes from persisted managed sessions, not caller source claims. */
  nativeHumanTargets(after="",limit=20){if(typeof after!=="string"||after.length>128||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ApplicationError("来源分页无效","conflict");if(!this.repository.nativeHumanTargets)throw new ApplicationError("来源目录能力尚未接通","conflict");const rows=this.repository.nativeHumanTargets(after,limit+1);return {targets:rows.slice(0,limit),nextCursor:rows.length>limit?rows[limit-1]!.sessionId:null};}
  nativeHumanChannel(projectId:string,nativeThreadId:string){const project=this.repository.project(projectId);if(!this.repository.ownsNative(project.id,nativeThreadId))throw new ApplicationError("原生线程不属于已登记控制实例","conflict");const adapter=this.adapter(project);adapter.checkTarget();if(!adapter.humanRequests)throw new ApplicationError("此连接器未启用原生本人回应","conflict");return adapter.humanRequests;}
  /** Internal dispatch consumer only. Exact managed process epoch is checked before and after the read RPC. */
  async inspectOwnedNativeStatus(projectId:string,threadId:string,instanceEpoch:string){
    const project=this.repository.project(projectId);
    if(!this.repository.ownsNative(projectId,threadId))throw new ApplicationError("状态查询线程不属于已登记控制实例","conflict");
    const adapter=this.adapter(project);adapter.checkTarget();
    const channel=adapter.humanRequests;
    if(adapter.id!=="codex"||!channel||channel.snapshot().instanceEpoch!==instanceEpoch)throw new ApplicationError("状态查询原生实例已变化","conflict");
    const state=await handler(adapter,"inspect")(threadId);
    adapter.checkTarget();
    if(this.adapters.get(projectId)!==adapter||adapter.humanRequests!==channel||channel.snapshot().instanceEpoch!==instanceEpoch||!this.repository.ownsNative(projectId,threadId)||!matchesSession(adapter,state,threadId))throw new ApplicationError("状态查询来源在读取期间已变化","conflict");
    const diagnostic=state.diagnostic as {status?:{type?:unknown;activeFlags?:unknown}}|null;
    const status=diagnostic?.status?.type;
    if(!["notLoaded","idle","active","systemError"].includes(String(status)))throw new ApplicationError("原生状态响应无效","conflict");
    return {threadId,instanceEpoch,status:status as "notLoaded"|"idle"|"active"|"systemError",operation:"thread/read" as const,includeTurns:false as const};
  }
  closeNativeHumanRuntime(projectId:string):void{this.dropAdapter(this.repository.project(projectId));}
  private adapter(project: ControlProject): ControlConnector {
    let adapter = this.adapters.get(project.id);
    if (!adapter) {
      adapter = this.composition.connect(project); this.adapters.set(project.id, adapter);
      const current = adapter;
      adapter.onInvalidated?.((nativeId) => {
        if (this.stopped || this.adapters.get(project.id) !== current || this.wake || !this.repository.ownsNative(project.id, nativeId)) return;
        this.wake = setTimeout(() => { this.wake = undefined; this.tick(); }, 100); this.wake.unref();
      });
    }
    return adapter;
  }
  private dropAdapter(project: ControlProject): void {
    const adapter = this.adapters.get(project.id);
    adapter?.close();
    if (adapter?.stopped) {
      const stopped = adapter.stopped;
      this.closingAdapters.add(stopped);
      void stopped.then(() => this.closingAdapters.delete(stopped), () => this.closingAdapters.delete(stopped));
    }
    this.adapters.delete(project.id);
  }
  private checkTarget(project: ControlProject): void {
    this.adapter(project).checkTarget();
  }
  async adoptObserved(binding: Record<string, unknown>, observations: readonly SourceObservation[]): Promise<Session> {
    const observed = observations.find(row => sourceIdentityKey(row, row.native_id) === binding.source_key);
    if (!observed || observed.native_id !== binding.native_id) throw new ApplicationError("来源身份与原生会话不匹配", "conflict");
    const project = this.repository.project(controlText(binding.project_id));
    if (!this.composition.acceptsObservation?.(project, observed)) throw new ApplicationError("来源身份与原生会话不匹配", "conflict");
    return this.adopt(binding);
  }
  async adopt(value: unknown): Promise<Session> {
    const r = controlObject(value, ["project_id", "native_id", "source_key", "title"]);
    const project = this.repository.project(controlText(r.project_id)); this.checkTarget(project);
    const native = await handler(this.adapter(project), "inspect")(controlText(r.native_id));
    if (!matchesSession(this.adapter(project), native, String(r.native_id)) || !native.appendable) throw new ApplicationError("只能显式绑定此独占实例中已加载且空闲的同工作区会话", "conflict");
    const existing = this.repository.nativeSession(project.endpoint, native.id);
    if (existing) {
      const source = controlText(r.source_key);
      if (existing.source_key && existing.source_key !== source) throw new ApplicationError("此原生会话已绑定其他来源身份", "conflict");
      if (!existing.source_key) this.repository.source(existing.id, source);
      return this.repository.session(existing.id);
    }
    const row: Session = { id: randomUUID(), project_id: project.id, native_id: native.id, source_key: controlText(r.source_key), title: controlText(r.title), paused: 0 };
    this.repository.insertSession(row);
    return row;
  }
  submit(device: string, value: unknown): ControlMessage {
    const r = controlObject(value, ["request_id", "project_id", "session_id", "workspace_revision", "text"]);
    const id = controlText(r.request_id), text = controlText(r.text, 16384);
    if (!/^[0-9a-f-]{36}$/i.test(id) || (!!r.project_id === !!r.session_id)) throw new ApplicationError("请求ID或提问目标无效");
    const prior = this.repository.findMessage(id);
    const fingerprint = hash([r.project_id ?? null, r.session_id ?? null, r.workspace_revision ?? null, text]);
    if (prior) {
      const session = this.repository.session(prior.session_id); this.authorize(device, session.project_id);
      if (prior.device_id !== device || prior.identity !== this.identity(device)) throw new ApplicationError("请求不可见", "forbidden");
      if (prior.request_hash !== fingerprint) throw new ApplicationError("同一请求ID绑定不同内容", "conflict");
      return prior;
    }
    const session = r.session_id ? this.repository.session(controlText(r.session_id)) : null;
    const project = this.repository.project(session?.project_id ?? controlText(r.project_id));
    this.authorize(device, project.id); this.checkTarget(project);
    const connector = this.adapter(project);
    const required: ControlCapability[] = ["inspect", "lookupTurn", "append"];
    if (!session?.native_id) required.push("create");
    for (const capability of required) handler(connector, capability);
    if (!session && r.workspace_revision !== project.workspace) throw new ApplicationError("项目版本已变化，请重新选择", "conflict");
    const message = this.repository.enqueue(device, this.identity(device)!, id, text, fingerprint, project, session);
    if (this.repository.inTransaction()) queueMicrotask(() => this.tick()); else this.tick();
    return message;
  }
  messages(device: string, sessionId: string): { session: Session; messages: ReturnType<typeof controlMessageView>[]; steer: boolean } {
    const session = this.repository.session(sessionId); this.authorize(device, session.project_id);
    return { session, messages: (this.repository.deviceMessages(sessionId, device, this.identity(device))).map(controlMessageView), steer: this.canSteer(device, session.project_id) };
  }
  speakableResults(device: string): Array<{ messageId: string; state: string; result: string; revision: number }> {
    const found: Array<{ messageId: string; state: string; result: string; revision: number }> = [];
    for (const id of this.repository.completedMessageIds(device)) {
      try {
        const message = this.get(device, id);
        if (message.state === "completed" && message.result !== "") found.push({ messageId: message.id, state: message.state, result: message.result, revision: message.revision });
      } catch (error) {
        if (!(error instanceof ApplicationError) || !["forbidden", "not_found"].includes(error.code)) throw error;
      }
    }
    return found;
  }
  get(device: string, id: string): ControlMessage {
    const row = this.repository.deviceMessage(id, device);
    if (!row) throw new ApplicationError("请求不存在或不可见", "not_found");
    this.authorize(device, this.repository.session(row.session_id).project_id);
    if (row.identity !== this.identity(device)) throw new ApplicationError("原设备绑定已失效", "forbidden");
    return row;
  }
  async action(device: string, value: unknown): Promise<ControlMessage> {
    const r = controlObject(value, ["action_id", "request_id", "revision", "action", "expected_turn_id"]);
    const id = controlText(r.action_id), request = controlText(r.request_id);
    const message = this.get(device, request), session = this.repository.session(message.session_id);
    const digest = hash(r);
    const previous = this.repository.action(id);
    if (previous) {
      if (previous.device_id !== device || previous.request_hash !== digest) throw new ApplicationError("操作ID冲突", "conflict");
      return message;
    }
    if (!["promote", "cancel", "steer", "resume"].includes(String(r.action)) || message.state !== "queued" || message.revision !== r.revision || this.busy.has(session.id)) throw new ApplicationError("队列已变化或正在派发，请刷新", "conflict");
    if (r.action !== "cancel" && message.expires_at <= Date.now()) throw new ApplicationError("问题已过期，不能派发或调整", "conflict");
    if (r.action === "resume" && !session.native_id && this.repository.creationLocked(session.id)) throw new ApplicationError("原生创建结果仍未核对，不能恢复创建", "conflict");
    if (r.action === "steer" && this.repository.blocked(session.id)) throw new ApplicationError("会话存在未核对派发，不能补充", "conflict");
    if (r.action === "steer") {
      if (this.repository.restricted(device)) throw new ApplicationError("此入口尚无原生当前轮策略证据，steer 关闭", "forbidden");
      this.authorize(device, session.project_id, true);
      handler(this.adapter(this.repository.project(session.project_id)), "steer");
      controlText(r.expected_turn_id);
    }
    this.repository.queueAction(id, device, digest, message, session, r.action);
    if (r.action === "steer") {
      const work = Promise.resolve().then(() => this.steer(message, controlText(r.expected_turn_id)));
      this.busy.set(session.id, work);
      try { await work; } finally { this.busy.delete(session.id); }
    }
    return this.get(device, message.id);
  }
  async reconcile(value: unknown): Promise<unknown> {
    const r = controlObject(value, ["message_id", "action", "native_id"]);
    const message = this.repository.row(controlText(r.message_id));
    if (message.state !== "delivery_unknown") throw new ApplicationError("只核对仍冻结的未知派发", "conflict");
    const action = controlText(r.action, 32);
    if (this.busy.has(message.session_id)) throw new ApplicationError("此会话正在核对或派发，请稍后重试", "conflict");
    const work = Promise.resolve().then(() => this.reconcileMessage(message, action, r.native_id));
    this.busy.set(message.session_id, work.then(() => undefined, () => undefined));
    try { return await work; }
    catch (error) {
      if (error instanceof ConnectorError ? error.code === "target_mismatch" : !(error instanceof ApplicationError) || error.code === "unavailable") this.dropAdapter(this.repository.project(this.repository.session(message.session_id).project_id));
      throw error;
    } finally { this.busy.delete(message.session_id); }
  }
  private async reconcileMessage(message: ControlMessage, action: string, nativeId: unknown): Promise<unknown> {
    if (action === "inspect") return this.inspectUnknown(message);
    if (action === "apply") return this.applyUnknown(message);
    if (action === "bind") return this.bindUnknown(message, controlText(nativeId));
    if (action === "abandon") {
      const session = this.repository.session(message.session_id);
      this.repository.abandon(message, session);
      return { message: controlMessageView(this.repository.row(message.id)), native: { status: "abandoned_without_replay" } };
    }
    throw new ApplicationError("未知核对动作无效");
  }
  private async inspectUnknown(message: ControlMessage): Promise<unknown> {
    const session = this.repository.session(message.session_id), project = this.repository.project(session.project_id);
    const view = { ...controlMessageView(message), device_id: message.device_id, project_id: project.id, project_name: project.name, native_id: session.native_id };
    if (!session.native_id) return { message: view, native: { status: "unbound", hint: "创建回执不明时不能另建替代会话；在独占实例中找到线程后再 bind" } };
    try {
      const adapter = this.adapter(project);
      this.checkTarget(project);
      const thread = await handler(adapter, "inspect")(session.native_id);
      if (!matchesSession(adapter, thread, session.native_id)) throw new ApplicationError("原生绑定变化，保持冻结", "conflict");
      const turn = message.native_turn
        ? thread.turns.find((item) => item.id === message.native_turn) ?? await handler(this.adapter(project), "lookupTurn")(session.native_id, message.native_turn)
        : null;
      if (turn && !matchesTurn(adapter, session.native_id, turn, message.native_turn!)) throw new ApplicationError("原生轮次引用变化，保持冻结", "conflict");
      return { message: view, native: adapter.diagnostic(thread, turn) };
    } catch (error) {
      this.dropAdapter(project);
      return { message: view, native: { status: "unavailable", error: error instanceof Error ? error.message : "核对失败" } };
    }
  }
  private async applyUnknown(message: ControlMessage): Promise<unknown> {
    const session = this.repository.session(message.session_id), project = this.repository.project(session.project_id);
    if (!session.native_id || !message.native_turn) throw new ApplicationError("没有可证明的原生轮次，不能把未知当作已执行或未执行", "conflict");
    this.checkTarget(project);
    const adapter = this.adapter(project);
    const thread = await handler(adapter, "inspect")(session.native_id);
    if (!matchesSession(adapter, thread, session.native_id)) throw new ApplicationError("原生绑定变化，保持冻结", "conflict");
    const turn = await handler(adapter, "lookupTurn")(session.native_id, message.native_turn)
      ?? thread.turns.find((item) => item.id === message.native_turn);
    if (!turn || !matchesTurn(adapter, session.native_id, turn, message.native_turn)) throw new ApplicationError("原生仍无法证明该轮次，保持冻结", "conflict");
    const result = turn.result;
    if (turn.status === "running") this.repository.update(message.id, "delivered", "reconciled_in_progress", turn.id, result);
    else if (["completed", "failed", "interrupted"].includes(turn.status)) {
      this.repository.update(message.id, turn.status === "completed" ? "completed" : "failed", `reconciled_${turn.status}`, turn.id, result);
      if (turn.status !== "completed") this.repository.pause(session.id);
    } else throw new ApplicationError("原生轮次状态无法归入已完成或失败，保持冻结", "conflict");
    return this.inspectUnknown(this.repository.row(message.id));
  }
  private async bindUnknown(message: ControlMessage, nativeId: string): Promise<unknown> {
    const session = this.repository.session(message.session_id), project = this.repository.project(session.project_id);
    if (session.native_id) throw new ApplicationError("会话已绑定原生线程，不能改绑", "conflict");
    this.checkTarget(project);
    const native = await handler(this.adapter(project), "inspect")(nativeId);
    if (!matchesSession(this.adapter(project), native, nativeId)) throw new ApplicationError("只能绑定此独占实例中同工作区的线程", "conflict");
    const existing = this.repository.nativeSession(project.endpoint, native.id);
    if (existing) throw new ApplicationError("此原生线程已绑定另一会话队列", "conflict");
    this.repository.bind(session.id, native.id);
    return this.inspectUnknown(this.repository.row(message.id));
  }

  private valid(message: ControlMessage, project: ControlProject, steer = false): boolean {
    return !this.stopped && message.identity === this.identity(message.device_id) && this.allowed(message.device_id, project.id, steer);
  }
  private readyToSend(message: ControlMessage, project: ControlProject): boolean {
    if (!this.valid(message, project)) return false;
    if (this.repository.restricted(message.device_id) && !this.restrictedDispatch(message.device_id, project, message.id)) {
      this.repository.update(message.id, "failed", "restricted_release_gate_closed"); return false;
    }
    if (message.expires_at <= Date.now()) {
      this.repository.update(message.id, "expired", "queue_expired");
      return false;
    }
    return true;
  }
  private async steer(message: ControlMessage, expected: string): Promise<void> {
    const session = this.repository.session(message.session_id), project = this.repository.project(session.project_id);
    if (!session.native_id) throw new ApplicationError("原生会话尚未创建", "conflict");
    this.checkTarget(project);
    const adapter = this.adapter(project), current = await handler(adapter, "inspect")(session.native_id);
    if (!this.valid(message, project, true)) throw new ApplicationError("控制授权已变化", "forbidden");
    const active = current.turns.find((turn) => turn.id === expected) ?? await handler(adapter, "lookupTurn")(session.native_id, expected);
    if (!active || !matchesTurn(adapter, session.native_id, active, expected) || active.status !== "running" || !matchesSession(adapter, current, session.native_id) || !current.busy || current.interaction) throw new ApplicationError("当前轮已变化或等待批准，仍保留队列", "conflict");
    if (!this.valid(message, project, true)) throw new ApplicationError("控制授权已变化", "forbidden");
    this.checkTarget(project);
    if (!this.valid(message, project, true)) throw new ApplicationError("控制授权已变化", "forbidden");
    if (message.expires_at <= Date.now()) throw new ApplicationError("问题已过期，仍未发送", "conflict");
    this.repository.update(message.id, "dispatching", "steer");
    try { const turn = await handler(adapter, "steer")(session.native_id, expected, message.text); this.repository.update(message.id, "delivered", "steered", acceptedTurn(adapter, session.native_id, turn, expected)); }
    catch (error) { this.repository.update(message.id, error instanceof NativeRejected ? "queued" : "delivery_unknown", "steer_not_confirmed"); }
  }
  tick(): void {
    if (this.stopped) return;
    // Recovery freezes only an absent, expired claimant. Another live writer
    // remains untouched, including when a second service scans the same DB.
    if (!this.repository.inTransaction()) this.repository.recoverOrphanedDispatches?.();
    const sessions = this.repository.pendingSessions();
    for (const session of sessions) {
      if (this.busy.has(session.id)) continue;
      const work = Promise.resolve().then(() => this.dispatcher.dispatch(session)).catch(() => undefined).finally(() => this.busy.delete(session.id));
      this.busy.set(session.id, work);
    }
  }
  async settled(): Promise<void> { await Promise.allSettled(this.busy.values()); }
}
