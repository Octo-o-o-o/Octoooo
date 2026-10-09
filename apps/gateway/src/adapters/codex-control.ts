import { CodexHumanRequests } from "./codex-human-requests.js";
import { WebSocket, type RawData } from "ws";
import { CodexStdio, ownedRuntime, stdioProfile } from "./codex-stdio.js";
import { NativeRejected as PortNativeRejected } from "@anyvia/connector-api";
import { ClientError } from "../client-error.js";

import type { AgentControl, NativeThread, NativeTurn, ControlPolicy } from "../agent-control/contract.js";
export type { AgentControl, NativeThread, NativeTurn } from "../agent-control/contract.js";

export function codexPolicy(value: unknown, source: ControlPolicy["source"]): ControlPolicy {
  const response = value as { sandbox?: { type?: unknown; networkAccess?: unknown }; approvalPolicy?: unknown } | null;
  const sandbox = response?.sandbox;
  return {
    filesystem: sandbox?.type === "readOnly" ? "read-only" : sandbox?.type === "workspaceWrite" ? "workspace-write" : sandbox?.type === "dangerFullAccess" ? "unrestricted" : "unknown",
    approval: response?.approvalPolicy === "never" ? "never" : ["untrusted", "on-request"].includes(String(response?.approvalPolicy)) ? "interactive" : "unknown",
    network: sandbox?.type === "readOnly" || sandbox?.type === "workspaceWrite" ? sandbox.networkAccess === true ? "enabled" : sandbox.networkAccess === undefined || sandbox.networkAccess === false ? "disabled" : "unknown" : "unknown",
    externalTools: "unverified", source,
  };
}

export class NativeRejected extends PortNativeRejected {
  readonly historyPending: boolean;
  constructor(error?: unknown) {
    super();
    const value = error as {code?:unknown;message?:unknown} | undefined;
    this.historyPending = value?.code === -32600 && typeof value.message === "string" &&
      /^thread [a-z0-9-]+ is not materialized yet; thread\/turns\/list is unavailable before first user message$/i.test(value.message);
  }
}

/** A separately configured, exclusively managed runtime; never the read observer. */
export class CodexControl implements AgentControl {
  private readonly nativeInteraction: boolean;
  readonly humanRequests: CodexHumanRequests | undefined;
  private readonly socket: WebSocket | CodexStdio;
  get stopped(): Promise<void> { return this.socket instanceof CodexStdio ? this.socket.stopped : Promise.resolve(); }
  private readonly ready: Promise<void>;
  private invalidated: ((threadId: string) => void) | undefined;
  onInvalidated(listener: (threadId: string) => void): void { this.invalidated = listener; }
  private sequence = 0;
  private closed = false;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  constructor(private readonly endpoint: string, options: { humanRequests?: boolean } = {}) {
    const url = new URL(endpoint);
    if(options.humanRequests===true&&url.protocol!=="stdio:")throw new ClientError("原生回应只允许独占受管stdio实例，loopback不是来源身份",409);
    if (url.protocol !== "stdio:" && (url.protocol !== "ws:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== "/")) {
      throw new ClientError("控制实例必须使用显式配置的本机 WebSocket 根地址");
    }
    const configuredNative=url.protocol==="stdio:"&&stdioProfile(endpoint).profile.nativeHumanRequests===true;
    if(options.humanRequests===true&&!configuredNative)throw new ClientError("私有stdio profile尚未显式启用原生回应",409);
    this.nativeInteraction=configuredNative&&options.humanRequests!==false;
    this.socket = url.protocol === "stdio:" ? new CodexStdio(endpoint) : new WebSocket(url, { maxPayload: 4 * 1024 * 1024, handshakeTimeout: 5000 });
    this.humanRequests = this.nativeInteraction ? new CodexHumanRequests((wire,callback)=>this.socket.send(wire,callback)) : undefined;
    this.socket.on("message", (wire: RawData) => {
      try {
        if (this.closed) return;
        const value = JSON.parse(wire.toString()) as { id?: number | string; method?: string; params?: {threadId?:unknown}; result?: unknown; error?: unknown };
        // Explicitly enabled channel stores the full pending request. It never auto-approves.
        if (this.humanRequests?.receive(value)) return;
        // Unsupported native request kinds still fail closed.
        if (value.method && value.id !== undefined) {
          this.socket.send(JSON.stringify({ id: value.id, error: { code: -32601, message: "Use the native approval interface" } }));
          return;
        }
        if (value.id === undefined && value.method && ["thread/status/changed","turn/started","turn/completed"].includes(value.method) && typeof value.params?.threadId === "string") this.invalidated?.(value.params.threadId);
        if (typeof value.id !== "number") return;
        const waiter = this.pending.get(value.id);
        if (!waiter) return;
        this.pending.delete(value.id);
        if (value.error !== undefined) waiter.reject(new NativeRejected(value.error));
        else waiter.resolve(value.result);
      } catch { this.close(); }
    });
    this.socket.on("error", () => this.close());
    this.socket.on("close", () => this.close());
    this.ready = new Promise<void>((resolve, reject) => {
      this.socket.once("open", resolve);
      this.socket.once("close", () => reject(new ClientError("控制实例离线", 503)));
      this.socket.once("error", () => reject(new ClientError("控制实例离线", 503)));
    }).then(async () => {
      await this.rpc("initialize", { clientInfo: { name: "anyvia_control", version: "1.0.0" } });
      this.socket.send(JSON.stringify({ method: "initialized", params: {} }));
    });
    void this.ready.catch(() => this.close());
  }
  private rpc(method: string, params: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new ClientError("控制连接已关闭", 503));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ClientError("原生响应超时，送达结果需要核对", 503));
      }, 10000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.socket.send(JSON.stringify({ id, method, params }), (error) => {
        if (error) this.close();
      });
    });
  }
  private parseTurn(value: unknown): NativeTurn | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const turn = value as { id?: unknown; status?: unknown; items?: unknown; itemsView?: unknown };
    if (typeof turn.id !== "string" || typeof turn.status !== "string" || !Array.isArray(turn.items)) return null;
    return {
      id: turn.id,
      status: turn.status,
      items: turn.items.filter((item): item is NativeTurn["items"][number] => !!item && typeof item === "object" && typeof (item as { type?: unknown }).type === "string")
        .map((item) => ({ type: item.type, ...(typeof item.text === "string" ? { text: item.text } : {}) })),
      ...(typeof turn.itemsView === "string" ? { itemsView: turn.itemsView } : {}),
    };
  }
  private async thread(method: string, params: unknown): Promise<NativeThread> {
    await this.ready;
    const result = await this.rpc(method, params) as { thread?: NativeThread };
    const thread = result?.thread;
    if (!thread || typeof thread.id !== "string" || typeof thread.cwd !== "string" || typeof thread.status?.type !== "string" || (thread.turns !== undefined && !Array.isArray(thread.turns))) {
      throw new ClientError("原生会话响应无效，需要核对", 503);
    }
    return { id: thread.id, cwd: thread.cwd, status: thread.status, ...(method === "thread/start" || method === "thread/resume" ? { policy: codexPolicy(result, method === "thread/start" ? "create-receipt" : "resume-receipt") } : {}), turns: (thread.turns ?? []).map((turn) => this.parseTurn(turn)).filter((turn): turn is NativeTurn => turn !== null) };
  }
  async prepare(): Promise<unknown> {
    await this.ready;
    const runtime = ownedRuntime(this.endpoint);
    if (!runtime) throw new ClientError("仅私有 stdio 实例支持原生准备检查",409);
    const response = await this.rpc("config/read", {cwd:runtime.cwd,includeLayers:false}) as {config?: Record<string, unknown>};
    const c=response.config ?? {};
    const config=Object.fromEntries(["model","model_reasoning_effort","sandbox_mode","approval_policy","web_search","features"].map(key=>[key,c[key]]));
    const responseMcp = await this.rpc("mcpServerStatus/list", {}) as {data?: unknown[];nextCursor?:unknown};
    return {runtime,config,mcp:{count:Array.isArray(responseMcp.data)?responseMcp.data.length:null,complete:responseMcp.nextCursor===null}};
  }
  create(cwd: string): Promise<NativeThread> {
    if (this.socket instanceof CodexStdio && stdioProfile(this.endpoint).profile.cwd !== cwd) throw new ClientError("私有实例工作区不匹配");
    return this.thread("thread/start", { cwd, sandbox: "read-only", approvalPolicy: this.nativeInteraction?"on-request":"never" });
  }
  inspect(id: string): Promise<NativeThread> { return this.thread("thread/read", { threadId: id, includeTurns: false }); }
  resume(id: string): Promise<NativeThread> { return this.thread("thread/resume", { threadId: id }); }
  async lookupTurn(id: string, turn: string): Promise<NativeTurn | null> {
    await this.ready;
    let cursor: string | undefined;
    const seen = new Set<string>();
    const deadline = Date.now() + 30000;
    for (;;) {
      let result: { data?: unknown; nextCursor?: unknown };
      try {
        result = await this.rpc("thread/turns/list", { threadId: id, limit: 32, itemsView: "full", sortDirection: "desc", ...(cursor ? { cursor } : {}) }) as typeof result;
      } catch (error) {
        // Native persistence can lag the accepted turn; absence is not completion or a resend.
        if (error instanceof NativeRejected && error.historyPending) return null;
        throw error;
      }
      if (!Array.isArray(result?.data)) throw new ClientError("原生轮次列表无效，需要核对", 503);
      const found = result.data.map((item) => this.parseTurn(item)).find((item) => item?.id === turn);
      if (found) {
        if (found.itemsView && found.itemsView !== "full") throw new ClientError("原生轮次正文尚未加载，稍后核对", 503);
        return found;
      }
      if (result.nextCursor === null || result.nextCursor === undefined) return null;
      if (typeof result.nextCursor !== "string" || !result.nextCursor || seen.has(result.nextCursor) || seen.size >= 100 || Date.now() >= deadline) throw new ClientError("原生轮次分页未完成，保持待核对", 503);
      cursor = result.nextCursor; seen.add(cursor);
    }
  }

  async append(id: string, text: string): Promise<string> {
    await this.ready;
    const result = await this.rpc("turn/start", { threadId: id, ...(this.socket instanceof CodexStdio ? {approvalPolicy:this.nativeInteraction?"on-request":"never",sandboxPolicy:{type:"readOnly",networkAccess:false}} : {}), input: [{ type: "text", text, text_elements: [] }] }) as { turn?: { id?: string } };
    if (typeof result?.turn?.id !== "string") throw new ClientError("原生接受回执无效", 503);
    return result.turn.id;
  }
  async steer(id: string, turn: string, text: string): Promise<string> {
    await this.ready;
    const result = await this.rpc("turn/steer", { threadId: id, expectedTurnId: turn, input: [{ type: "text", text, text_elements: [] }] }) as { turnId?: string };
    if (result?.turnId !== turn) throw new ClientError("原生补充回执与预期轮次不匹配", 503);
    return turn;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true; this.humanRequests?.close();
    for (const waiter of this.pending.values()) waiter.reject(new ClientError("控制连接中断，送达结果需要核对", 503));
    this.pending.clear(); this.socket.terminate();
  }
}
