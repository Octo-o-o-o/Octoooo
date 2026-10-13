import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentInput } from "../src/agent-input.js";
import { type AgentControl, type NativeThread } from "../src/adapters/codex-control.js";

class Runtime implements AgentControl {
  threads = new Map<string, NativeThread>();
  sent: string[] = [];
  fail = false;
  creates = 0;
  async create(cwd: string): Promise<NativeThread> { this.creates++; const t = { id: randomUUID(), cwd, status: { type: "idle" }, turns: [] }; this.threads.set(t.id, t); return t; }
  async inspect(id: string) { return this.threads.get(id)!; }
  async resume(id: string) { return this.inspect(id); }
  async append(id: string, text: string) {
    this.sent.push(text); if (this.fail) throw new Error("ack lost");
    const t = this.threads.get(id)!; const turn = randomUUID();
    t.status = { type: "active" }; t.turns.push({ id: turn, status: "inProgress", items: [] }); return turn;
  }
  async lookupTurn(id: string, turn: string) { return this.threads.get(id)?.turns.find((item) => item.id === turn) ?? null; }
  async steer(id: string, turn: string, text: string) { this.sent.push(text); if (this.fail) throw new Error("ack lost"); return turn; }
  close() {}
  complete() { for (const t of this.threads.values()) { t.status = { type: "idle" }; for (const turn of t.turns) { turn.status = "completed"; turn.items = [{ type: "agentMessage", text: "真实来源替身结果" }]; } } }
}
const cleanups: Array<() => void> = [];
afterEach(() => { vi.restoreAllMocks(); for (const cleanup of cleanups.splice(0)) cleanup(); });
function setup(restrictedDispatch: () => boolean = () => true) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-input-")); const db = new Database(join(directory, "db"));
  const runtime = new Runtime(); let identity: string | null = "binding-1";
  const service = new AgentInput(db, () => identity, () => runtime, restrictedDispatch);
  const project = service.register({ name: "test", cwd: directory, endpoint: "ws://127.0.0.1:19999", exclusive_runtime: true });
  service.grant({ device_id: "phone", project_id: project.id, steer: true, expires_at: Date.now() + 100000 });
  cleanups.push(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const create = (text = "第一步不要修改文件") => service.submit("phone", { request_id: randomUUID(), project_id: project.id, workspace_revision: project.workspace, text });
  const append = (session: string, text: string) => service.submit("phone", { request_id: randomUUID(), session_id: session, text });
  const tick = async () => { service.tick(); await service.settled(); };
  return { directory, db, service, runtime, project, create, append, tick, revoke: () => { identity = null; } };
}

describe("project native input", () => {
  it("starts one timer; stop is terminal and repeated stop is harmless", async () => {
    const f = setup(); vi.useFakeTimers();
    try {
      f.service.start(); f.service.start(); expect(vi.getTimerCount()).toBe(1);
      await f.service.stop(); await f.service.stop(); expect(vi.getTimerCount()).toBe(0);
      expect(() => f.service.start()).toThrow("已停止");
    } finally { await f.service.stop(); vi.clearAllTimers(); vi.useRealTimers(); }
  });
  it("device and identity filters survive regrant; steer needs its own grant and current revision", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    f.service.grant({ device_id: "other", project_id: f.project.id, steer: true, expires_at: Date.now() + 60000 });
    expect(f.service.messages("other", first.session_id).messages).toEqual([]);
    expect(() => f.service.get("other", first.id)).toThrow("不可见");
    const next = f.append(first.session_id, "queued"); await f.service.settled();
    const action = { action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "steer", expected_turn_id: f.service.get("phone", first.id).native_turn };
    f.service.grant({ device_id: "phone", project_id: f.project.id, steer: false, expires_at: Date.now() + 60000 });
    await expect(f.service.action("phone", action)).rejects.toThrow("授权");
    f.service.grant({ device_id: "phone", project_id: f.project.id, steer: true, expires_at: Date.now() + 60000 });
    await expect(f.service.action("phone", { ...action, revision: next.revision + 1 })).rejects.toThrow("队列已变化");
    const rebound = new AgentInput(f.db, () => "binding-2", () => f.runtime);
    rebound.grant({ device_id: "phone", project_id: f.project.id, steer: true, expires_at: Date.now() + 60000 });
    expect(rebound.messages("phone", first.session_id).messages).toEqual([]);
    expect(() => rebound.get("phone", first.id)).toThrow("失效");
    expect(f.runtime.sent).toHaveLength(1);
  });
  it("coalesces known native invalidations and still reconciles through exact queries", async () => {
    const f=setup();let invalidated:((id:string)=>void)|undefined;
    Object.assign(f.runtime,{onInvalidated:(listener:(id:string)=>void)=>{invalidated=listener;}});
    const request=f.create();await f.service.settled();f.runtime.complete();
    const native=f.service.messages("phone",request.session_id).session.native_id!;
    const inspected=vi.spyOn(f.runtime,"inspect");vi.useFakeTimers();
    try {
      invalidated!("foreign");for(let i=0;i<20;i++)invalidated!(native);
      expect(f.service.get("phone",request.id).state).toBe("delivered");
      await vi.advanceTimersByTimeAsync(100);await f.service.settled();
      expect(f.service.get("phone",request.id).state).toBe("completed");expect(inspected).toHaveBeenCalledTimes(1);
      await f.service.stop();invalidated!(native);expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
  it("a restricted create receipt cannot authorize an implicit resume when the new thread is not loaded",async()=>{
    const f=setup();f.service.restrictDevice("phone");const create=f.runtime.create.bind(f.runtime);
    f.runtime.create=async(cwd)=>({...await create(cwd),status:{type:"notLoaded"},policy:{filesystem:"read-only",approval:"never",network:"disabled",externalTools:"unverified",source:"create-receipt"}});
    const resume=vi.spyOn(f.runtime,"resume");const request=f.create();await f.service.settled();
    expect(f.service.get("phone",request.id)).toMatchObject({state:"failed",reason:"existing_session_policy_unverified"});
    expect(resume).not.toHaveBeenCalled();expect(f.runtime.sent).toEqual([]);
  });
  it("restricted release gate is checked again after create awaits, and is closed by default", async () => {
    let allowed = true; const f = setup(() => allowed); f.service.restrictDevice("phone");
    const create = f.runtime.create.bind(f.runtime);
    f.runtime.create = async (cwd) => { const thread = await create(cwd); allowed = false; return thread; };
    const message = f.create(); await f.service.settled();
    expect(f.service.get("phone",message.id)).toMatchObject({state:"failed",reason:"restricted_release_gate_closed"});
    expect(f.runtime.sent).toEqual([]);
    const recovered = new AgentInput(f.db,()=>"binding-1",()=>f.runtime);
    const other = recovered.submit("phone",{request_id:randomUUID(),project_id:f.project.id,workspace_revision:f.project.workspace,text:"blocked default"});
    await recovered.settled(); expect(recovered.get("phone",other.id).reason).toBe("restricted_release_gate_closed");
    expect(f.runtime.creates).toBe(1);
  });
  it("restricted IM devices cannot send with unknown effective policy or adopt/resume metadata", async () => {
    const f = setup(); f.service.restrictDevice("phone");
    const first = f.create(); await f.service.settled();
    expect(f.service.get("phone", first.id)).toMatchObject({state:"failed",reason:"effective_native_policy_unverified"});
    expect(f.runtime.sent).toEqual([]);
    const next = f.append(first.session_id,"old thread"); await f.service.settled();
    expect(f.service.get("phone",next.id)).toMatchObject({state:"failed",reason:"existing_session_policy_unverified"});
    expect(f.runtime.sent).toEqual([]);
  });
  it("restricted new session requires an effective create receipt, separate from the channel acceptance gate", async () => {
    const f = setup(); f.service.restrictDevice("phone"); const create=f.runtime.create.bind(f.runtime);
    f.runtime.create=async(cwd)=>({...await create(cwd),policy:{filesystem:"read-only",approval:"never",network:"disabled",externalTools:"unverified",source:"create-receipt"}});
    const first=f.create();await f.service.settled();expect(f.service.get("phone",first.id).state).toBe("delivered");
    const next=f.append(first.session_id,"steer");await f.service.settled();
    await expect(f.service.action("phone",{action_id:randomUUID(),request_id:next.id,revision:next.revision,action:"steer",expected_turn_id:f.service.get("phone",first.id).native_turn})).rejects.toThrow();
    expect(f.runtime.sent).toHaveLength(1);
  });
  it("creates once, preserves full input and follows up in exact thread; busy defaults to FIFO", async () => {
    const f = setup(); const first = f.create("a".repeat(350) + "不要提交"); await f.service.settled();
    const a = f.service.get("phone", first.id); expect(a.state).toBe("delivered"); expect(f.runtime.creates).toBe(1);
    const second = f.append(first.session_id, "第二步不要删除"); await f.service.settled();
    expect(f.service.get("phone", second.id).state).toBe("queued"); expect(f.runtime.sent).toHaveLength(1);
    f.runtime.complete(); await f.tick();
    expect(f.service.get("phone", first.id)).toMatchObject({ state: "completed", result: "真实来源替身结果" });
    expect(f.runtime.sent).toEqual(["a".repeat(350) + "不要提交", "第二步不要删除"]); expect(f.runtime.creates).toBe(1);
  });
  it("idempotent retry cannot create twice or overwrite a different payload", async () => {
    const f = setup(); const body = { request_id: randomUUID(), project_id: f.project.id, workspace_revision: f.project.workspace, text: "检查" };
    const a = f.service.submit("phone", body); expect(f.service.submit("phone", body).id).toBe(a.id);
    expect(() => f.service.submit("phone", { ...body, text: "修改" })).toThrow("不同内容");
    await f.service.settled(); expect(f.runtime.creates).toBe(1);
  });
  it("unknown delivery freezes the lane across restart without blind replay", async () => {
    const f = setup(); f.runtime.fail = true; const a = f.create(); await f.service.settled();
    expect(f.service.get("phone", a.id).state).toBe("delivery_unknown");
    f.append(a.session_id, "后续"); await f.service.settled();
    const recovered = new AgentInput(f.db, () => "binding-1", () => f.runtime); recovered.tick(); await recovered.settled();
    expect(f.runtime.sent).toHaveLength(1);
  });
  it("promote reorders queued input without interrupt; exact steer consumes one queued message", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const second = f.append(first.session_id, "普通后续"); await f.service.settled();
    const third = f.append(first.session_id, "优先后续"); await f.service.settled();
    await f.service.action("phone", { action_id: randomUUID(), request_id: third.id, revision: third.revision, action: "promote" });
    expect(f.runtime.sent).toHaveLength(1);
    const current = f.service.get("phone", first.id).native_turn;
    await f.service.action("phone", { action_id: randomUUID(), request_id: second.id, revision: second.revision, action: "steer", expected_turn_id: current });
    expect(f.runtime.sent).toEqual(["第一步不要修改文件", "普通后续"]);
    f.runtime.complete(); await f.tick(); expect(f.runtime.sent.at(-1)).toBe("优先后续");
    expect(f.runtime.sent.filter((t) => t === "普通后续")).toHaveLength(1);
  });
  it("turn mismatch preserves queue; expired identities cannot read or dispatch", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const next = f.append(first.session_id, "后续"); await f.service.settled();
    await expect(f.service.action("phone", { action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "steer", expected_turn_id: "wrong" })).rejects.toThrow("当前轮");
    f.revoke(); f.runtime.complete(); await f.tick(); expect(f.runtime.sent).toHaveLength(1);
    expect(() => f.service.get("phone", next.id)).toThrow("授权");
  });
  it("grant is separate from visibility; unknown project and arbitrary fields rejected", async () => {
    const f = setup(); expect(f.service.projects("other")).toEqual([]);
    expect(() => f.service.submit("other", { request_id: randomUUID(), project_id: f.project.id, workspace_revision: f.project.workspace, text: "hello" })).toThrow("授权");
    expect(() => f.service.submit("phone", { request_id: randomUUID(), project_id: f.project.id, text: "hello", cwd: "/" })).toThrow("字段");
    expect(() => f.create("a".repeat(16385))).toThrow("长度");
  });
  it("failed native turn pauses queued input until explicit resume", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const next = f.append(first.session_id, "继续"); await f.service.settled();
    for (const t of f.runtime.threads.values()) { t.status = { type: "idle" }; t.turns[0]!.status = "failed"; }
    await f.tick(); expect(f.runtime.sent).toHaveLength(1);
    expect(f.service.messages("phone", first.session_id).session.paused).toBe(1);
    const row = f.service.get("phone", next.id);
    await f.service.action("phone", {action_id: randomUUID(), request_id: row.id, revision: row.revision, action: "resume"});
    await f.tick(); expect(f.runtime.sent).toHaveLength(2);
  });
  it("cancelled and expired queued messages never reach native runtime", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const cancel = f.append(first.session_id, "撤回"); await f.service.settled();
    await f.service.action("phone", {action_id: randomUUID(), request_id: cancel.id, revision: cancel.revision, action: "cancel"});
    const expired = f.append(first.session_id, "过期"); await f.service.settled();
    f.db.prepare("UPDATE agent_messages SET expires_at=0 WHERE id=?").run(expired.id);
    f.runtime.complete(); await f.tick(); expect(f.runtime.sent).toHaveLength(1);
    expect(f.service.get("phone", expired.id).state).toBe("expired");
    const response = f.service.messages("phone", first.session_id).messages[0]!;
    expect(response).not.toHaveProperty("identity"); expect(response).not.toHaveProperty("request_hash");
  });
  it("binding revoked during native creation cannot dispatch the prompt", async () => {
    const f = setup(); const create = f.runtime.create.bind(f.runtime);
    f.runtime.create = async (cwd: string) => { const native = await create(cwd); f.revoke(); return native; };
    f.create(); await f.service.settled(); expect(f.runtime.creates).toBe(1); expect(f.runtime.sent).toEqual([]);
  });
  it.each(["create", "inspect", "resume"] as const)("input expiring during native %s is not dispatched", async (phase) => {
    const f = setup();
    f.service.grant({ device_id: "phone", project_id: f.project.id, steer: true, expires_at: Date.now() + 7 * 86400000 });
    let sessionId: string | undefined;
    if (phase !== "create") {
      const first = f.create(); await f.service.settled();
      f.runtime.complete(); await f.tick(); sessionId = first.session_id;
      if (phase === "resume") for (const thread of f.runtime.threads.values()) thread.status = { type: "notLoaded" };
    }
    const sentBefore = [...f.runtime.sent];
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const original = f.runtime[phase].bind(f.runtime);
    f.runtime[phase] = async (argument: string) => {
      const thread = await original(argument);
      entered(); await waiting;
      if (phase === "resume") thread.status = { type: "idle" };
      return thread;
    };
    const message = sessionId ? f.append(sessionId, "等待期间到期的输入") : f.create("等待期间到期的输入");
    try {
      await started;
      vi.spyOn(Date, "now").mockReturnValue(message.expires_at);
    } finally { release(); await f.service.settled(); }
    expect(f.service.get("phone", message.id)).toMatchObject({ state: "expired", reason: "queue_expired" });
    expect(f.runtime.sent).toEqual(sentBefore);
    expect(f.runtime.creates).toBe(1);
  });
  it("input expiring while previous turn history loads does not resume or append", async () => {
    const f = setup();
    f.service.grant({ device_id: "phone", project_id: f.project.id, steer: true, expires_at: Date.now() + 7 * 86400000 });
    const first = f.create(); await f.service.settled(); f.runtime.complete();
    const inspect = f.runtime.inspect.bind(f.runtime), lookup = f.runtime.lookupTurn.bind(f.runtime);
    f.runtime.inspect = async (id) => ({ ...await inspect(id), status: { type: "notLoaded" }, turns: [] });
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    f.runtime.lookupTurn = async (id, turn) => { entered(); await waiting; return lookup(id, turn); };
    const resume = vi.spyOn(f.runtime, "resume");
    const next = f.append(first.session_id, "历史读取期间到期的输入");
    try { await started; vi.spyOn(Date, "now").mockReturnValue(next.expires_at); }
    finally { release(); await f.service.settled(); }
    expect(f.service.get("phone", first.id).state).toBe("completed");
    expect(f.service.get("phone", next.id)).toMatchObject({ state: "expired", reason: "queue_expired" });
    expect(resume).not.toHaveBeenCalled();
    expect(f.runtime.sent).toEqual(["第一步不要修改文件"]);
  });
  it("dispatching at restart becomes unknown and prevents steer or automatic replay", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    f.db.prepare("UPDATE agent_messages SET state='dispatching' WHERE id=?").run(first.id);
    const recovered = new AgentInput(f.db, () => "binding-1", () => f.runtime);
    expect(recovered.get("phone", first.id).state).toBe("delivery_unknown");
    const next = recovered.submit("phone", {request_id: randomUUID(), session_id: first.session_id, text: "不能插队"});
    await recovered.settled();
    await expect(recovered.action("phone", {action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "steer", expected_turn_id: first.native_turn})).rejects.toThrow("未核对");
    expect(f.runtime.sent).toHaveLength(1);
  });
  it("missing thread/read turns still complete via lookup and do not invent completion", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const inspect = f.runtime.inspect.bind(f.runtime);
    f.runtime.inspect = async (id: string) => { const thread = await inspect(id); return { ...thread, turns: [] }; };
    f.runtime.complete(); await f.tick();
    expect(f.service.get("phone", first.id).state).toBe("completed");
    const lost = f.append(first.session_id, "找不到轮次"); await f.service.settled();
    f.runtime.lookupTurn = async () => null;
    f.db.prepare("UPDATE agent_messages SET native_turn=? WHERE id=?").run("missing-turn", lost.id);
    await f.tick();
    expect(f.service.get("phone", lost.id).state).toBe("delivered");
    expect(f.runtime.sent).toEqual(["第一步不要修改文件", "找不到轮次"]);
  });
  it("unknown inspect/apply need native proof; abandon never creates a replacement thread", async () => {
    const f = setup();
    const create = f.runtime.create.bind(f.runtime);
    f.runtime.create = async () => { f.runtime.creates++; throw new Error("ack lost"); };
    const first = f.create(); await f.service.settled();
    expect(f.service.get("phone", first.id).state).toBe("delivery_unknown");
    const listed = f.service.unknowns() as Array<{ id: string; text: string }>;
    expect(listed).toHaveLength(1); expect(listed[0]!.text).toContain("不要修改");
    const inspected = await f.service.reconcile({ message_id: first.id, action: "inspect" }) as { native: { status: string } };
    expect(inspected.native.status).toBe("unbound");
    await expect(f.service.reconcile({ message_id: first.id, action: "apply" })).rejects.toThrow("原生轮次");
    f.append(first.session_id, "不能另建"); await f.service.settled();
    await f.service.reconcile({ message_id: first.id, action: "abandon" });
    f.runtime.create = create; await f.tick();
    expect(f.runtime.creates).toBe(1); expect(f.runtime.sent).toEqual([]);
    expect(f.service.get("phone", first.id).state).toBe("failed");
  });
  it("apply only accepts a proven native turn and never replays the prompt", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    f.db.prepare("UPDATE agent_messages SET state='delivery_unknown',reason='append_not_confirmed' WHERE id=?").run(first.id);
    f.runtime.threads.forEach((thread) => { thread.turns[0]!.status = "completed"; thread.turns[0]!.items = [{ type: "agentMessage", text: "已证明完成" }]; thread.status = { type: "idle" }; });
    await f.service.reconcile({ message_id: first.id, action: "apply" });
    expect(f.service.get("phone", first.id)).toMatchObject({ state: "completed", result: "已证明完成" });
    expect(f.runtime.sent).toEqual(["第一步不要修改文件"]);
  });
  it("abandoned unbound creation cannot be resumed into a replacement thread", async () => {
    const f = setup(); const create = f.runtime.create.bind(f.runtime);
    f.runtime.create = async () => { f.runtime.creates++; throw new Error("creation ack lost"); };
    const first = f.create(); await f.service.settled();
    const next = f.append(first.session_id, "不得创建替代线程"); await f.service.settled();
    await f.service.reconcile({ message_id: first.id, action: "abandon" });
    f.runtime.create = create;
    await expect(f.service.action("phone", { action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "resume" })).rejects.toThrow("创建");
    await f.tick(); expect(f.runtime.creates).toBe(1);
  });
  it("unknown bind cannot give two logical queues the same native thread", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const nativeId = f.service.messages("phone", first.session_id).session.native_id!;
    f.runtime.create = async () => { throw new Error("creation ack lost"); };
    const second = f.create("第二个逻辑会话"); await f.service.settled();
    await expect(f.service.reconcile({ message_id: second.id, action: "bind", native_id: nativeId })).rejects.toThrow("绑定");
    expect(f.service.messages("phone", second.session_id).session.native_id).toBeNull();
  });
  it("reconciliation serializes async proof against abandonment", async () => {
    const f = setup(); const first = f.create(); await f.service.settled(); f.runtime.complete();
    f.db.prepare("UPDATE agent_messages SET state='delivery_unknown' WHERE id=?").run(first.id);
    const lookup = f.runtime.lookupTurn.bind(f.runtime);
    let release!: () => void; const wait = new Promise<void>((resolve) => { release = resolve; });
    f.runtime.lookupTurn = async (id, turn) => { await wait; return lookup(id, turn); };
    const applying = f.service.reconcile({ message_id: first.id, action: "apply" });
    try { await expect(f.service.reconcile({ message_id: first.id, action: "abandon" })).rejects.toThrow("核对"); }
    finally { release(); await applying; }
    expect(f.service.get("phone", first.id).state).toBe("completed");
  });

  it("expired queued input cannot be steered before the next sweep", async () => {
    const f = setup(); const first = f.create(); await f.service.settled();
    const next = f.append(first.session_id, "过期补充"); await f.service.settled();
    f.db.prepare("UPDATE agent_messages SET expires_at=0 WHERE id=?").run(next.id);
    await expect(f.service.action("phone", { action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "steer", expected_turn_id: f.service.get("phone", first.id).native_turn })).rejects.toThrow("过期");
    expect(f.runtime.sent).toHaveLength(1);
  });
  it("unknown inspection retries with a fresh adapter after disconnection", async () => {
    const f = setup(); const first = f.create(); await f.service.settled(); f.runtime.complete();
    f.db.prepare("UPDATE agent_messages SET state='delivery_unknown' WHERE id=?").run(first.id);
    const offline = Object.create(f.runtime) as Runtime;
    offline.inspect = async () => { throw new Error("socket closed"); };
    let connections = 0;
    const recovered = new AgentInput(f.db, () => "binding-1", () => ++connections === 1 ? offline : f.runtime);
    expect(await recovered.reconcile({ message_id: first.id, action: "inspect" })).toMatchObject({ native: { status: "unavailable" } });
    expect(await recovered.reconcile({ message_id: first.id, action: "inspect" })).toMatchObject({ native: { status: { type: "idle" } } });
    expect(connections).toBe(2); expect(f.runtime.sent).toHaveLength(1);
  });

});

it.each(["summary", "notLoaded"])("hydrates a terminal %s before completing a message", async (itemsView) => {
  const f = setup(); const first = f.create(); await f.service.settled();
  f.runtime.complete();
  const inspect = f.runtime.inspect.bind(f.runtime);
  f.runtime.inspect = async (id) => {
    const thread = await inspect(id);
    return { ...thread, turns: thread.turns.map((turn) => ({ ...turn, itemsView, items: [{ type: "agentMessage", text: "partial summary" }] })) };
  };
  const lookup = vi.spyOn(f.runtime, "lookupTurn");
  await f.tick();
  expect(lookup).toHaveBeenCalled();
  expect(f.service.get("phone", first.id)).toMatchObject({ state: "completed", result: "真实来源替身结果" });
});

it("failed summary hydration remains pending and recovers without replay", async () => {
  const f = setup(); const first = f.create(); await f.service.settled(); f.runtime.complete();
  const inspect = f.runtime.inspect.bind(f.runtime), lookup = f.runtime.lookupTurn.bind(f.runtime);
  f.runtime.inspect = async (id) => {
    const thread = await inspect(id);
    return { ...thread, turns: thread.turns.map((turn) => ({ ...turn, itemsView: "summary", items: [] })) };
  };
  f.runtime.lookupTurn = async () => { throw new Error("history temporarily unavailable"); };
  await f.tick(); expect(f.service.get("phone", first.id).state).toBe("delivered");
  f.runtime.lookupTurn = lookup;
  await f.tick(); expect(f.service.get("phone", first.id)).toMatchObject({ state: "completed", result: "真实来源替身结果" });
  expect(f.runtime.sent).toEqual(["第一步不要修改文件"]);
});
