import {controlledSessionProfile,controlledHostCwd} from "./controlled-session-registry.js";
import {CodexLogin} from "./codex-login.js";
import { validateCodexLifecycleResponse } from "./codex-lifecycle-validation.js";
import { CodexHumanRequests } from "./codex-human-requests.js";
import {assertCodexStableHumanHandshake,validateCodexStableHumanResponse} from "./codex-human-stable-validation.js";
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
  private readonly stableHuman: boolean;
  private stableHandshake=false;
  readonly humanRequests: CodexHumanRequests | undefined;
  private readonly socket: WebSocket | CodexStdio;
  get stopped(): Promise<void> { return this.socket instanceof CodexStdio ? this.socket.stopped : Promise.resolve(); }
  private readonly ready: Promise<void>;
  private invalidated: ((threadId: string) => void) | undefined;
  onInvalidated(listener: (threadId: string) => void): void { this.invalidated = listener; }
  private serverIdentity:unknown;
  private readonly login=new CodexLogin();
  private accountEpoch=0;
  private sequence = 0;
  private closed = false;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  constructor(private readonly endpoint: string, private readonly options: { humanRequests?: boolean; lifecycleSchemas?: boolean } = {}) {
    const url = new URL(endpoint);
    if(options.humanRequests===true&&url.protocol!=="stdio:")throw new ClientError("原生回应只允许独占受管stdio实例，loopback不是来源身份",409);
    if (url.protocol !== "stdio:" && (url.protocol !== "ws:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== "/")) {
      throw new ClientError("控制实例必须使用显式配置的本机 WebSocket 根地址");
    }
    const nativeProfile=url.protocol==="stdio:"?stdioProfile(endpoint).profile:null;
    const configuredNative=nativeProfile?.nativeHumanRequests===true;
    this.stableHuman=nativeProfile?.nativeHumanSchemaProfile==="codex-0.162.1-user-input";
    if(options.humanRequests===true&&!configuredNative)throw new ClientError("私有stdio profile尚未显式启用原生回应",409);
    this.nativeInteraction=configuredNative&&options.humanRequests!==false;
    this.socket = url.protocol === "stdio:" ? new CodexStdio(endpoint) : new WebSocket(url, { maxPayload: 4 * 1024 * 1024, handshakeTimeout: 5000 });
    this.humanRequests = this.nativeInteraction ? new CodexHumanRequests((wire,callback)=>this.socket.send(wire,callback),Date.now,this.stableHuman) : undefined;
    this.socket.on("message", (wire: RawData) => {
      try {
        if (this.closed) return;
        const value = JSON.parse(wire.toString()) as { id?: number | string; method?: string; params?: {threadId?:unknown}; result?: unknown; error?: unknown };
        if(this.stableHuman&&value.method&&!this.stableHandshake)throw new ClientError("稳定原生来源尚未完成实际版本握手",409);
        if(value.id===undefined&&value.method==='account/updated'&&this.options.lifecycleSchemas){validateCodexLifecycleResponse(value.method,value.params);this.accountEpoch++;return;}
        if(value.id===undefined&&value.method==='account/login/completed'&&this.options.lifecycleSchemas){this.login.receive(value.params);return;}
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
      this.serverIdentity=await this.rpc("initialize", { clientInfo: { name: "anyvia_control", version: "1.0.0" },...(this.stableHuman?{capabilities:{experimentalApi:true}}:{}) });
      if(this.stableHuman){assertCodexStableHumanHandshake(this.serverIdentity);this.stableHandshake=true;}
      this.socket.send(JSON.stringify({ method: "initialized", params: {} }));
    });
    void this.ready.catch(() => this.close());
  }
  private rpc(method: string, params: unknown): Promise<unknown> {
    if(this.stableHuman&&["turn/start","turn/steer"].includes(method))return Promise.reject(new ClientError("稳定本人输入 profile 的完整本地读取工具隔离尚未验证，拒绝模型执行",422));
    if (this.closed) return Promise.reject(new ClientError("控制连接已关闭", 503));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ClientError("原生响应超时，送达结果需要核对", 503));
      }, 10000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); try { if(this.stableHuman&&method==="initialize"){assertCodexStableHumanHandshake(value);this.stableHandshake=true;}if(this.options.lifecycleSchemas)validateCodexLifecycleResponse(method,value);if(this.stableHuman)validateCodexStableHumanResponse(method,value);resolve(value); } catch(error) { reject(error); } },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.socket.send(JSON.stringify({ id, method, params }), (error) => {
        if (error) this.close();
      });
    });
  }
  private parseTurn(value: unknown): NativeTurn | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const turn = value as { id?: unknown; status?: unknown; items?: unknown; itemsView?: unknown;rootTurnId?:unknown };
    if (typeof turn.id !== "string" || typeof turn.status !== "string" || !Array.isArray(turn.items)) return null;
    return {
      id: turn.id,
      status: turn.status,
      ...(this.stableHuman&&(turn.rootTurnId===null||typeof turn.rootTurnId==="string")?{rootTurnId:turn.rootTurnId}:{}),
      items: turn.items.filter((item): item is NativeTurn["items"][number] => !!item && typeof item === "object" && typeof (item as { type?: unknown }).type === "string")
        .map((item) => ({ type: item.type, ...(typeof item.text === "string" ? { text: item.text } : {}),...(this.stableHuman&&typeof item.id==="string"?{id:item.id}:{}),...(this.stableHuman&&(item.phase===null||["commentary","partial_answer","final_answer"].includes(String(item.phase)))?{phase:item.phase!}:{}) })),
      ...(typeof turn.itemsView === "string" ? { itemsView: turn.itemsView } : {}),
    };
  }
  private async thread(method: string, params: unknown,guard?:()=>void,verify?:(result:unknown)=>void): Promise<NativeThread> {
    await this.ready;guard?.();
    const result = await this.rpc(method, params) as { thread?: NativeThread };
    verify?.(result);const thread = result?.thread;
    if (!thread || typeof thread.id !== "string" || typeof thread.cwd !== "string" || typeof thread.status?.type !== "string" || (thread.turns !== undefined && !Array.isArray(thread.turns))) {
      throw new ClientError("原生会话响应无效，需要核对", 503);
    }
    return { id: thread.id, cwd: controlledSessionProfile(this.endpoint)?controlledHostCwd(this.endpoint,thread.cwd):thread.cwd, status: thread.status, ...(method === "thread/start" || method === "thread/resume" ? { policy: codexPolicy(result, method === "thread/start" ? "create-receipt" : "resume-receipt") } : {}), turns: (thread.turns ?? []).map((turn) => this.parseTurn(turn)).filter((turn): turn is NativeTurn => turn !== null) };
  }
  async prepare(): Promise<unknown> {
    await this.ready;
    const runtime = ownedRuntime(this.endpoint);
    if (!runtime) throw new ClientError("仅私有 stdio 实例支持原生准备检查",409);
    const response = await this.rpc("config/read", {cwd:runtime.cwd,includeLayers:false}) as {config?: Record<string, unknown>};
    const c=response.config ?? {};
    const config=Object.fromEntries(["model","model_reasoning_effort","sandbox_mode","approval_policy","web_search","features"].map(key=>[key,c[key]]));
    const responseMcp = await this.rpc("mcpServerStatus/list", {}) as {data?: unknown[];nextCursor?:unknown};
    const scoped=controlledSessionProfile(this.endpoint),providers=c.model_providers as Record<string,Record<string,unknown>>|undefined,provider=providers?.anyvia_scoped_codex;
    const transport=scoped?{modelProvider:c.model_provider,baseUrl:provider?.base_url,wireApi:provider?.wire_api,requiresOpenaiAuth:provider?.requires_openai_auth,supportsWebsockets:provider?.supports_websockets,requestMaxRetries:provider?.request_max_retries,streamMaxRetries:provider?.stream_max_retries}:undefined;
    return {runtime,config,...(transport?{transport}:{}),mcp:{count:Array.isArray(responseMcp.data)?responseMcp.data.length:null,complete:responseMcp.nextCursor===null}};
  }
  /** Read-only probe of this exclusively owned child, not a model-access or task-success assertion. */
  /** Call only after the Owner lifecycle ticket has been persisted. Never called by diagnostics. */
  connectionAccountEpoch(){if(!this.connectionRuntimeAlive()||!this.login.authenticated())throw new ClientError("没有本实例已完成的官方配对",409);return this.accountEpoch;}
  async connectionModels(guard:()=>void){await this.ready;guard();const result=await this.rpc('model/list',{limit:50,includeHidden:false}) as {data:Array<{id:string;model:string;displayName:string}>};guard();if(result.data.length>50)throw new ClientError("官方模型目录超出请求上限",422);return result.data.map(m=>({id:m.model,label:m.displayName}));}
  createHumanInputThread(cwd:string,model:string,guard:()=>void){if(!this.stableHuman)throw new ClientError("本人输入首轮需要独立稳定profile",409);return this.thread('thread/start',{cwd,model,sandbox:'read-only',approvalPolicy:'never',ephemeral:true},guard,value=>{const result=value as {model?:unknown;sandbox?:{type?:unknown;networkAccess?:unknown};approvalPolicy?:unknown};if(result.model!==model||result.sandbox?.type!=='readOnly'||result.sandbox.networkAccess!==false||result.approvalPolicy!=='never')throw new ClientError("本人输入首轮实际隔离或模型不符",409);});}
  async appendHumanInputStart(id:string,text:string,model:string,guard:()=>void){if(!this.stableHuman)throw new ClientError("本人输入首轮需要独立稳定profile",409);await this.ready;guard();const result=await this.rpc('turn/start',{threadId:id,approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},collaborationMode:{mode:'plan',settings:{model,reasoning_effort:null,developer_instructions:null}},input:[{type:'text',text,text_elements:[]}]}) as {turn:{id:string}};guard();if(typeof result.turn?.id!=='string')throw new ClientError("本人输入首轮接受回执无效",409);return result.turn.id;}
  createConnectionTrial(cwd:string,model:string,guard:()=>void){return this.thread('thread/start',{cwd,model,sandbox:'read-only',approvalPolicy:'never',ephemeral:true},guard,value=>{const result=value as {model?:unknown;sandbox?:{type?:unknown;networkAccess?:unknown};approvalPolicy?:unknown};if(result.model!==model||result.sandbox?.type!=='readOnly'||result.sandbox.networkAccess!==false||result.approvalPolicy!=='never')throw new ClientError("试运行实际模型或隔离策略不符",409);});}
  async appendConnectionTrial(id:string,text:string,guard:()=>void){await this.ready;guard();const result=await this.rpc('turn/start',{threadId:id,approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text,text_elements:[]}]}) as {turn:{id:string}};if(typeof result.turn?.id!=='string')throw new ClientError("试运行接受回执无效",409);return result.turn.id;}
  connectionRuntimeAlive():boolean{return !this.closed&&this.socket instanceof CodexStdio&&!!ownedRuntime(this.endpoint);}
  async beginConnectionLogin(){
    await this.ready;if(!this.options.lifecycleSchemas||!(this.socket instanceof CodexStdio)||!ownedRuntime(this.endpoint))throw new ClientError("Official pairing requires the pinned owned instance",409);
    await this.prepare();this.login.start();
    try{return this.login.accept(await this.rpc('account/login/start',{type:'chatgptDeviceCode'}));}catch(error){this.login.cancel();this.close();throw error;}
  }
  connectionLoginStatus(id:string){if(this.closed)throw new ClientError("Official pairing instance has exited",409);return this.login.inspect(id);}
  async cancelConnectionLogin(id:string){this.login.inspect(id);this.login.cancel();try{await this.rpc('account/login/cancel',{loginId:id});}finally{this.close();await this.stopped;}}
  async connectionDiagnostic():Promise<unknown>{
    await this.ready;
    if(!(this.socket instanceof CodexStdio)||!ownedRuntime(this.endpoint))throw new ClientError("Only the owned stdio instance may be diagnosed",409);
    const preparation=await this.prepare();
    const account=await this.rpc("account/read",{refreshToken:false});
    if(!ownedRuntime(this.endpoint))throw new ClientError("Owned instance changed during diagnostic",409);
    return {initialize:this.serverIdentity,preparation,account,taskRoundTrip:"not_run"};
  }
  create(cwd: string): Promise<NativeThread> {
    if(this.stableHuman)throw new ClientError("本人输入 profile 只能由明确的预览和唯一派发接线准备线程",409);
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
    if(this.stableHuman)throw new ClientError("本人输入 profile 不接受通用 append，必须由唯一派发消费原预览",409);
    await this.ready;
    const result = await this.rpc("turn/start", { threadId: id, ...(this.socket instanceof CodexStdio ? {approvalPolicy:this.nativeInteraction?"on-request":"never",sandboxPolicy:{type:"readOnly",networkAccess:false}} : {}), input: [{ type: "text", text, text_elements: [] }] }) as { turn?: { id?: string } };
    if (typeof result?.turn?.id !== "string") throw new ClientError("原生接受回执无效", 503);
    return result.turn.id;
  }
  async steer(id: string, turn: string, text: string): Promise<string> {
    if(this.stableHuman)throw new ClientError("本人输入 profile 不接受绕过原生回应授权的通用补充",409);
    await this.ready;
    const result = await this.rpc("turn/steer", { threadId: id, expectedTurnId: turn, input: [{ type: "text", text, text_elements: [] }] }) as { turnId?: string };
    if (result?.turnId !== turn) throw new ClientError("原生补充回执与预期轮次不匹配", 503);
    return turn;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true; this.login.cancel(); this.humanRequests?.close();
    for (const waiter of this.pending.values()) waiter.reject(new ClientError("控制连接中断，送达结果需要核对", 503));
    this.pending.clear(); this.socket.terminate();
  }
}
