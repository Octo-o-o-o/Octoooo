import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

export interface AcpPermissionRef {
  protocol: "acp-v1";
  instanceEpoch: string;
  requestId: string | number;
  sessionId: string;
  toolCallId: string;
  revision: number;
  local: { invocationId: string; requestOrdinal: number };
}
export interface AcpPermission {
  ref: AcpPermissionRef;
  params: acp.RequestPermissionRequest;
  state: "pending" | "sent" | "unknown" | "cleared";
  sequence: number;
  observedAt: number;
  contextComplete: boolean;
  outcome: "unknown" | "completed" | "failed";
}
export interface AcpInvocation {
  invocationId: string;
  sessionId: string;
  state: "local_started" | "terminal" | "unknown";
  remoteAcceptance: "unknown";
  stopReason?: acp.StopReason;
}
export type AcpWriteAuthorization=(write:()=>void)=>void;
interface Pending {
  authorizeWrite?:AcpWriteAuthorization;
  releasedRef?:AcpPermissionRef;
  value: AcpPermission;
  finish: (response: acp.RequestPermissionResponse) => void;
  written: Promise<void>;
  wrote: () => void;
  fail: (error: Error) => void;
  cleanup: () => void;
  released: boolean;
}
const validId = (id: unknown): id is string | number =>
  (typeof id === "string" && id.length > 0 && Buffer.byteLength(id) <= 256) ||
  (typeof id === "number" && Number.isSafeInteger(id));
const key = (id: string | number) => JSON.stringify([typeof id, id]);
const clone = <T>(value: T): T => structuredClone(value);

/** Transport only. Durable Dispatch authorizes invocation/response before calling this port. */
export class AcpTransport {
  readonly instanceEpoch = randomUUID();
  readonly closed: Promise<void>;
  private readonly process: ChildProcessWithoutNullStreams;
  private readonly connection: acp.ClientConnection;
  private readonly permissions = new Map<string, Pending>();
  private readonly invocations = new Map<string, AcpInvocation>();
  private readonly active = new Map<string, string>();
  private readonly sessions = new Set<string>();
  private readonly listeners = new Set<(value: AcpPermission) => void>();
  private readonly invocationListeners=new Set<(invocation:AcpInvocation)=>void>();
  private readonly updateListeners = new Set<(value: acp.SessionNotification) => void>();
  private readonly tools = new Map<string, acp.ToolCallUpdate>();
  private readonly rawPermissions = new Map<string, Record<string, unknown>>();
  private readonly invocationWrites=new Map<string,AcpWriteAuthorization>();
  private shutdownStarted=false;
  private processClosed=false;
  private shutdownBound:ReturnType<typeof setTimeout>|undefined;
  private shutdownForce:ReturnType<typeof setTimeout>|undefined;
  private rejectClosed!:(error:Error)=>void;
  private initialized = false;
  private authentication: Array<{id:string;name:string;mode:"agent"|"terminal"}> = [];
  private authenticating=false;
  private authenticated=false;
  private stopped = false;
  private sequence = 0;
  private ordinal = 0;
  private outgoing = "";
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });

  constructor(input: { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }, ownedChild?: ChildProcessWithoutNullStreams) {
    this.process = ownedChild ?? spawn(input.executable, input.args, {
      cwd: input.cwd, env: input.env, stdio: "pipe", windowsHide: true, shell: false,
    });
    // Drain but never persist provider stderr (it can contain credentials or user content).
    this.process.stderr.on("data", () => undefined);
    const output = new WritableStream<Uint8Array>({
      write: async (bytes) => {
        if (this.stopped) throw new Error("ACP connection closed");
        // Authenticate each complete frame at the actual synchronous pipe-write boundary.
        this.outgoing += this.decoder.decode(bytes,{stream:true});
        if(Buffer.byteLength(this.outgoing)>1024*1024)throw new Error("ACP outbound bound exceeded");
        let newline:number;
        while((newline=this.outgoing.indexOf("\n"))>=0){
          const line=this.outgoing.slice(0,newline);this.outgoing=this.outgoing.slice(newline+1);
          const message=JSON.parse(line) as {id?:unknown;method?:string;params?:{sessionId?:string};result?:unknown;error?:unknown};
          let authorize:AcpWriteAuthorization|undefined,pending:Pending|undefined;
          if(message.method==="session/prompt"){
            const id=this.active.get(message.params?.sessionId??"");authorize=id?this.invocationWrites.get(id):undefined;
            if(!authorize)throw new Error("ACP prompt has no final delivery authority");
          }else if(validId(message.id)&&("result" in message||"error" in message)){
            pending=this.permissions.get(key(message.id));
            if(pending?.released){
              if(pending.value.state!=="pending"||!pending.releasedRef||JSON.stringify(pending.releasedRef)!==JSON.stringify(pending.value.ref)||!pending.authorizeWrite)throw new Error("ACP response changed before final pipe write");
              authorize=pending.authorizeWrite;
            }
          }
          await new Promise<void>((resolve,reject)=>{
            let writes=0,open=true;const write=()=>{if(!open||++writes!==1)throw new Error("ACP frame write reused");this.process.stdin.write(Buffer.from(line+"\n"),(error)=>error?reject(error):resolve());};
            try{if(authorize)authorize(write);else write();if(writes!==1)throw new Error("ACP frame delivery not authorized");}catch(error){reject(error);}finally{open=false;}
          });
          if(pending?.released)pending.wrote();
        }
      },
      close: () => { this.process.stdin.end(); },
      abort: () => { this.process.stdin.destroy(); },
    });
    let inbound = "";
    const inboundDecoder = new TextDecoder("utf-8", { fatal: true });
    const guardedInput = (Readable.toWeb(this.process.stdout) as ReadableStream<Uint8Array>).pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, controller) => {
        inbound += inboundDecoder.decode(bytes, { stream: true });
        if (Buffer.byteLength(inbound) > 1024 * 1024) throw new Error("ACP inbound bound exceeded");
        let newline: number;
        while ((newline = inbound.indexOf("\n")) >= 0) {
          const line = inbound.slice(0, newline); inbound = inbound.slice(newline + 1);
          if (line.trim()) this.captureRaw(JSON.parse(line));
        }
        controller.enqueue(bytes);
      },
    }));
    this.connection = acp.client({ name: "Anyvia" })
      .onRequest("session/request_permission", (ctx) => this.permission(ctx))
      .onNotification("session/update", (ctx) => this.update(ctx.params))
      .connect(acp.ndJsonStream(output, guardedInput, { maxMessageBytes: 1024 * 1024 }));
    this.closed = new Promise<void>((resolveClosed,rejectClosed)=>{
      this.rejectClosed=rejectClosed;
      this.process.once("close",()=>{this.processClosed=true;clearTimeout(this.shutdownBound);clearTimeout(this.shutdownForce);resolveClosed();});
    });
    void this.closed.catch(()=>undefined);
    void this.connection.closed.then(()=>this.close(),()=>this.close());
    this.process.once("error", () => this.close());
    this.process.once("exit", () => this.close());
  }

  async initialize(): Promise<acp.InitializeResponse> {
    if (this.initialized || this.stopped) throw new Error("ACP initialization unavailable");
    const response = await this.deadline(this.connection.agent.request("initialize", {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientInfo: { name: "Anyvia", version: "0.1.0" },
      clientCapabilities: {},
    }), 10_000);
    if (response.protocolVersion !== acp.PROTOCOL_VERSION) {
      this.close();
      throw new Error("Unsupported ACP protocol version");
    }
    const methods=response.authMethods??[];if(methods.length>32||methods.some(m=>!validId(m.id)||typeof m.id!=="string"||typeof m.name!=="string"||Buffer.byteLength(m.name)>1024)||new Set(methods.map(m=>m.id)).size!==methods.length){this.close();throw new Error("Invalid source authentication catalog");}
    this.authentication=methods.map(m=>({id:m.id,name:m.name,mode:"type" in m&&m.type==="terminal"?"terminal":"agent"}));
    this.initialized = true;
    return clone(response);
  }

  authenticationMethods(){this.ready();return clone(this.authentication).map(m=>({...m,supported:m.mode==="agent"}));}
  async authenticate(methodId:string):Promise<{state:"protocol_completed";account:"unverified"}>{
    this.ready();const method=this.authentication.find(m=>m.id===methodId);
    if(!method||method.mode!=="agent")throw new Error("Authentication method not offered or requires unsupported interactive terminal");
    if(this.authenticating||this.authenticated||this.sessions.size||this.active.size)throw new Error("Authentication needs a fresh exclusive instance");
    this.authenticating=true;
    try{await this.deadline(this.connection.agent.request("authenticate",{methodId}),120000);this.authenticated=true;return {state:"protocol_completed",account:"unverified"};}
    catch(error){this.close();throw error;}finally{this.authenticating=false;}
  }
  async createSession(cwd: string): Promise<string> {
    this.ready();
    if (this.sessions.size >= 128) throw new Error("ACP session capacity reached");
    const result = await this.deadline(this.connection.agent.request("session/new", { cwd, mcpServers: [] }), 30_000);
    if (!validId(result.sessionId) || typeof result.sessionId !== "string" || this.sessions.has(result.sessionId)) {
      this.close();
      throw new Error("Invalid or reused ACP session identity");
    }
    this.sessions.add(result.sessionId);
    return result.sessionId;
  }

  begin(invocationId: string, sessionId: string, text: string, authorizeWrite?:AcpWriteAuthorization): AcpInvocation {
    this.ready();
    if(!authorizeWrite)throw new Error("ACP prompt requires final delivery authority");
    if (!validId(invocationId) || typeof invocationId !== "string" || !text.trim() || Buffer.byteLength(text) > 128 * 1024) throw new Error("Invalid invocation");
    if (!this.sessions.has(sessionId) || this.active.has(sessionId) || this.invocations.has(invocationId)) throw new Error("ACP invocation cannot be replayed or overlapped");
    if (this.invocations.size >= 1024) throw new Error("ACP invocation capacity reached; reconnect requires explicit reconciliation");
    const value: AcpInvocation = { invocationId, sessionId, state: "local_started", remoteAcceptance: "unknown" };
    this.invocations.set(invocationId, value);
    this.active.set(sessionId, invocationId);
    this.invocationWrites.set(invocationId,authorizeWrite);
    void this.connection.agent.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] }).then((result) => {
      if (!this.stopped) { value.state = "terminal"; value.stopReason = result.stopReason; }
      this.active.delete(sessionId);
      this.clearPending(sessionId);this.emitInvocation(value);
    }, () => {
      value.state = "unknown";
      this.emitInvocation(value);
      // Failure does not establish a stopped remote prompt. Keep this session occupied.
      this.clearPending(sessionId);
    });
    return clone(value);
  }

  subscribeInvocations(listener:(invocation:AcpInvocation)=>void){this.invocationListeners.add(listener);return()=>this.invocationListeners.delete(listener);}
  private emitInvocation(value:AcpInvocation){for(const listener of this.invocationListeners)try{listener(clone(value));}catch{value.state="unknown";this.close();break;}}
  inspect(invocationId: string): AcpInvocation | null { return clone(this.invocations.get(invocationId) ?? null); }
  sessionStatus(sessionId: string): { known: boolean; busy: boolean; connected: boolean } {
    return { known: this.sessions.has(sessionId), busy: this.active.has(sessionId), connected: !this.stopped };
  }
  snapshot(): AcpPermission[] { return Array.from(this.permissions.values(), (p) => clone(p.value)); }
  subscribe(listener: (value: AcpPermission) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  subscribeUpdates(listener: (value: acp.SessionNotification) => void): () => void { this.updateListeners.add(listener); return () => this.updateListeners.delete(listener); }

  async cancel(sessionId: string): Promise<{ sent: true; remoteStopped: "unknown" }> {
    this.ready();
    if (!this.active.has(sessionId)) throw new Error("No active ACP invocation");
    this.clearPending(sessionId);
    await this.connection.agent.notify("session/cancel", { sessionId });
    return { sent: true, remoteStopped: "unknown" };
  }

  validateResponse(ref: AcpPermissionRef, result: unknown): acp.RequestPermissionResponse {
    const pending = this.permissions.get(key(ref.requestId));
    if (this.stopped || !pending || pending.value.state !== "pending" || JSON.stringify(ref) !== JSON.stringify(pending.value.ref)) throw new Error("Stale ACP permission");
    if (!result || typeof result !== "object" || Object.keys(result).length !== 1 || !("outcome" in result)) throw new Error("Invalid ACP permission response");
    const outcome = result.outcome;
    if (!outcome || typeof outcome !== "object" || !("outcome" in outcome)) throw new Error("Invalid ACP permission outcome");
    if (outcome.outcome === "cancelled" && Object.keys(outcome).length === 1) return { outcome: { outcome: "cancelled" } };
    if (outcome.outcome === "selected" && Object.keys(outcome).length === 2 && "optionId" in outcome && pending.value.params.options.some((option) => option.optionId === outcome.optionId)) {
      return { outcome: { outcome: "selected", optionId: outcome.optionId as string } };
    }
    throw new Error("Permission option was not offered by the source");
  }

  async respond(ref: AcpPermissionRef, result: unknown, authorizeWrite?:AcpWriteAuthorization): Promise<{ state: "sent"; execution: "unknown" }> {
    const response = this.validateResponse(ref, result);
    const pending = this.permissions.get(key(ref.requestId))!;
    if(pending.released||!authorizeWrite)throw new Error("ACP response already released or has no final delivery authority");
    pending.authorizeWrite=authorizeWrite;pending.releasedRef=clone(ref);
    pending.released = true;
    pending.finish(response);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([pending.written, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("ACP response write unknown")), 10_000); })]);
      if (pending.value.state === "pending") pending.value.state = "sent";
      this.emit(pending);
      return { state: "sent", execution: "unknown" };
    } catch (error) {
      if (pending.value.state === "pending") pending.value.state = "unknown";
      this.emit(pending);
      throw error;
    } finally { clearTimeout(timer); pending.cleanup(); }
  }

  close(): void {
    this.invalidate();
    if(this.shutdownStarted)return;
    this.shutdownStarted=true;
    this.connection.close();
    if(this.processClosed)return;
    this.shutdownBound=setTimeout(()=>this.rejectClosed(new Error("ACP process shutdown could not be confirmed")),5000);
    this.process.kill();
    this.shutdownForce=setTimeout(()=>{if(!this.processClosed&&this.process.exitCode===null&&this.process.signalCode===null)this.process.kill("SIGKILL");},500);

  }

  private ready(): void { if (!this.initialized || this.stopped) throw new Error("ACP is not initialized"); }
  private async deadline<T>(operation: Promise<T>, milliseconds: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([operation, new Promise<never>((_, reject) => {
        timer = setTimeout(() => { this.close(); reject(new Error("ACP request deadline exceeded; remote result unknown")); }, milliseconds);
      })]);
    } finally { clearTimeout(timer); }
  }
  private emit(p: Pending): void { p.value.sequence = ++this.sequence; p.value.observedAt = Date.now(); for (const listener of this.listeners) { try { listener(clone(p.value)); } catch { /* Observers cannot alter protocol delivery. */ } } }
  private invalidate(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const value of this.invocations.values()) if (value.state === "local_started") {value.state = "unknown";this.emitInvocation(value);}
    for (const p of this.permissions.values()) { if (p.value.state === "pending") { p.value.state = "unknown"; this.emit(p); } p.fail(new Error("ACP connection closed")); p.cleanup(); }
    this.tools.clear();
    this.rawPermissions.clear();
  }
  private clearPending(sessionId: string): void {
    for (const p of this.permissions.values()) if (p.value.ref.sessionId === sessionId && p.value.state === "pending" && !p.released) {
      p.value.state = "cleared";
      p.finish({ outcome: { outcome: "cancelled" } });
      p.cleanup();
      this.emit(p);
    }
  }
  private permission(ctx: acp.ClientRequestContext<acp.RequestPermissionRequest>): Promise<acp.RequestPermissionResponse> {
    this.ready();
    const raw = validId(ctx.requestId) ? this.rawPermissions.get(key(ctx.requestId)) : undefined;
    if (validId(ctx.requestId)) this.rawPermissions.delete(key(ctx.requestId));
    if (!raw || !Array.isArray(raw.options) || raw.options.length !== ctx.params.options.length
      || raw.options.some((option, index) => !option || typeof option !== "object" || Array.isArray(option)
        || option.optionId !== ctx.params.options[index]?.optionId || option.kind !== ctx.params.options[index]?.kind || option.name !== ctx.params.options[index]?.name)) {
      this.close();
      throw acp.RequestError.invalidParams(undefined, "Permission options cannot be silently discarded or rewritten");
    }
    // SDK schemas validate required protocol fields; retain the exact bounded source
    // object for Owner presentation rather than a stripped/normalized substitute.
    const params = raw as acp.RequestPermissionRequest;
    const invocationId = this.active.get(params.sessionId);
    if (!validId(ctx.requestId) || !validId(params.toolCall.toolCallId) || typeof params.toolCall.toolCallId !== "string" || !invocationId || this.permissions.has(key(ctx.requestId)) || this.permissions.size >= 128 || Buffer.byteLength(JSON.stringify(params)) > 256 * 1024 || params.options.length < 1 || params.options.length > 32 || new Set(params.options.map((o) => o.optionId)).size !== params.options.length) throw acp.RequestError.invalidParams(undefined, "Unbound, reused, or oversized permission request");
    let finish!: Pending["finish"];
    let wrote!: Pending["wrote"];
    let fail!: Pending["fail"];
    const response = new Promise<acp.RequestPermissionResponse>((resolve) => { finish = resolve; });
    const written = new Promise<void>((resolve, reject) => { wrote = resolve; fail = reject; });
    void written.catch(() => undefined);
    const toolKey = JSON.stringify([params.sessionId, invocationId, params.toolCall.toolCallId]);
    const previous = this.tools.get(toolKey);
    const toolCall = this.mergeTool(previous, params.toolCall);
    const value: AcpPermission = {
      ref: { protocol: "acp-v1", instanceEpoch: this.instanceEpoch, requestId: ctx.requestId, sessionId: params.sessionId, toolCallId: params.toolCall.toolCallId, revision: 1, local: { invocationId, requestOrdinal: ++this.ordinal } },
      params: clone({ ...params, toolCall }), state: "pending", sequence: 0, observedAt: Date.now(),
      contextComplete: toolCall.rawInput !== undefined && toolCall.rawInput !== null,
      outcome: "unknown",
    };
    const abort = () => {
      if (value.state === "pending") { value.state = "unknown"; this.emit(p); }
      finish({ outcome: { outcome: "cancelled" } });
      fail(new Error("ACP permission withdrawn"));
    };
    const p: Pending = { value, finish, written, wrote, fail, released: false, cleanup: () => ctx.signal.removeEventListener("abort", abort) };
    this.permissions.set(key(ctx.requestId), p);
    ctx.signal.addEventListener("abort", abort, { once: true });
    if (ctx.signal.aborted) abort(); else this.emit(p);
    return response;
  }
  private captureRaw(frame: unknown): void {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) throw new Error("Unsupported ACP frame");
    const value = frame as Record<string, unknown>;
    if (value.method !== "session/request_permission") return;
    if (!validId(value.id) || !value.params || typeof value.params !== "object" || Array.isArray(value.params)) throw new Error("Invalid ACP permission frame");
    if (Buffer.byteLength(JSON.stringify(value.params)) > 256 * 1024 || this.rawPermissions.size >= 128 || this.rawPermissions.has(key(value.id))) throw new Error("ACP permission frame capacity or identity conflict");
    const options=(value.params as Record<string,unknown>).options;
    if(!Array.isArray(options)||options.length<1||options.length>32||options.some(o=>!o||typeof o!=="object"||Array.isArray(o)||typeof o.optionId!=="string"||!o.optionId||Buffer.byteLength(o.optionId)>256||typeof o.name!=="string"||Buffer.byteLength(o.name)>8192||!["allow_once","allow_always","reject_once","reject_always"].includes(String(o.kind)))||new Set(options.map(o=>o.optionId)).size!==options.length){this.close();throw new Error("Unsupported native permission options; original choices cannot be discarded");}
    this.rawPermissions.set(key(value.id), clone(value.params as Record<string, unknown>));
  }
  private mergeTool(previous: acp.ToolCallUpdate | undefined, patch: acp.ToolCallUpdate): acp.ToolCallUpdate {
    const result = clone(previous ?? { toolCallId: patch.toolCallId });
    for (const [name, value] of Object.entries(patch)) if (name !== "sessionUpdate" && value !== null && value !== undefined) Object.assign(result, { [name]: clone(value) });
    if (Buffer.byteLength(JSON.stringify(result)) > 256 * 1024) throw new Error("ACP tool context bound exceeded");
    return result;
  }
  private update(notification: acp.SessionNotification): void {
    const invocationId = this.active.get(notification.sessionId);
    if (!invocationId || this.stopped) return;
    if (Buffer.byteLength(JSON.stringify(notification)) > 256 * 1024) { this.close(); return; }
    const update = notification.update;
    if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const toolKey = JSON.stringify([notification.sessionId, invocationId, update.toolCallId]);
      if (!this.tools.has(toolKey) && this.tools.size >= 256) { this.close(); return; }
      const tool = this.mergeTool(this.tools.get(toolKey), update);
      this.tools.set(toolKey, tool);
      for (const p of this.permissions.values()) {
        if (p.value.ref.sessionId !== notification.sessionId || p.value.ref.local.invocationId !== invocationId || p.value.ref.toolCallId !== update.toolCallId) continue;
        const nextContext = this.mergeTool(p.value.params.toolCall, update);
        const changed = JSON.stringify(nextContext) !== JSON.stringify(p.value.params.toolCall);
        if (changed) {
          p.value.params.toolCall = nextContext;
          p.value.ref.revision += 1;
          p.value.contextComplete = nextContext.rawInput !== undefined && nextContext.rawInput !== null;
          if (p.released && p.value.state !== "cleared") p.value.state = "unknown";
        }
        if (tool.status === "completed" || tool.status === "failed") {
          p.value.state = "cleared";
          p.value.outcome = tool.status;
          if (!p.released) { p.finish({ outcome: { outcome: "cancelled" } }); p.cleanup(); }
          this.emit(p);
        } else if (changed) this.emit(p);
      }
    }
    for (const listener of this.updateListeners) { try { listener(clone(notification)); } catch { /* Observation does not grant permission. */ } }
  }
}
