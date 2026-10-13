import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, statSync, lstatSync, existsSync, openSync, closeSync, constants, fstatSync, writeSync, fsyncSync, renameSync, unlinkSync } from "node:fs";
import { isAbsolute, dirname, join } from "node:path";
import { HostError, canonicalHost, parseHostBytes, identifier, type ExecutionTicket, type NativeApproval } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import type { ExecutionConnector, ExecutionCapabilities, NativeEvidence, PreparedNativeWrite } from "@anyvia/connector-api/execution";
import { WindowsNativeProcess } from "./windows-native-process.js";
import { minimalRuntimeEnvironment } from "./broker.js";
import { spawnLinuxWorker, validateLinuxWorker, linuxWorkerFits, type LinuxWorkerPolicy } from "./linux-worker.js";
import type { ModelBrokerLease } from "./model-broker.js";

export interface NativeRpcConfiguration { provider: "codex" | "acp"; executable: string; executable_digest: string; args: string[]; cwd: string; runtime_home: string; instance_id: string; connector_revision: string; checkout_id: string; model: string | null; control_scope?: { tenant_id: string; actor_id: string; space_ids: string[] }; linux_worker?: LinuxWorkerPolicy; model_broker_ref?: string; model_broker?: { endpoint: string; token: string; identity: string; lease: ModelBrokerLease } }
/** Dedicated explicitly pinned process. No inherited credentials, automatic retries, or observer control. */
export class NativeRpcConnector implements ExecutionConnector {
  readonly id: string;
  readonly capabilities: ExecutionCapabilities = { protocol: "anyvia.connector.execution/1" as const, durable_effects: true, native_evidence: true, approvals: true, transparent_side_effect_retries: false as const, operations: ["create", "resume", "append", "steer", "approval", "cancel"] as const };
  private readonly process: ChildProcessWithoutNullStreams | WindowsNativeProcess;
  private readonly pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
  private readonly approvals = new Map<string, NativeApproval>();
  private readonly approvalResponses = new Map<string, { wireId: unknown; decisions: Map<string, unknown> }>();
  private readonly effects = new Map<string, NativeEvidence>();
  private readonly nativeSessions = new Set<string>();
  private readonly turns = new Map<string, { thread: string; evidence: NativeEvidence; ticket: ExecutionTicket; result: string }>();
  private readonly ready: Promise<unknown>;
  private incoming = Buffer.alloc(0);
  private deferred = false;
  private closed = false;
  onApproval: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined;
  onApprovalCleared: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined;
  async probe(): Promise<void> { await this.ready; if (this.closed) throw new HostError("NODE_UNAVAILABLE"); }
  onEvidence: ((ticket: ExecutionTicket, evidence: NativeEvidence) => void) | undefined;
  private activeTicket: ExecutionTicket | null = null;
  constructor(private readonly config: NativeRpcConfiguration) {
    if (![config.executable, config.cwd, config.runtime_home].every(isAbsolute) || !statSync(config.executable).isFile() || `sha256:${createHash("sha256").update(readFileSync(config.executable)).digest("hex")}` !== config.executable_digest) throw new HostError("TARGET_CHANGED");
    if (config.linux_worker) validateLinuxWorker(config.linux_worker, config.cwd, config.runtime_home);
    const home = lstatSync(config.runtime_home); if (!home.isDirectory() || home.isSymbolicLink() || process.platform !== "win32" && ((home.mode & 0o077) !== 0 || home.uid !== (config.linux_worker?.task_uid ?? process.geteuid?.()))) throw new HostError("AUTH_REVOKED");
    if (config.control_scope) { identifier(config.control_scope.tenant_id); identifier(config.control_scope.actor_id); if (!config.control_scope.space_ids.length || config.control_scope.space_ids.length > 64) throw new HostError("INVALID_REQUEST"); config.control_scope.space_ids.forEach(identifier); }
    this.id = config.provider; if (config.provider === "acp") this.capabilities = { ...this.capabilities, operations: ["create", "resume", "approval", "cancel"] };
    const args = [...config.args], environment = minimalRuntimeEnvironment(config.runtime_home, dirname(config.executable));
    if (config.model_broker) {
      if (config.provider !== "codex" || config.args.some(arg => arg === "-c" || arg === "--config" || arg.startsWith("--config=")) || !/^[a-f0-9]{64}$/.test(config.model_broker.token)) throw new HostError("CAPABILITY_UNVERIFIED");
      environment.ANYVIA_MODEL_CAPABILITY = config.model_broker.token;
      args.unshift("-c", 'model_provider="anyvia"', "-c", 'model_providers.anyvia.name="Anyvia scoped broker"', "-c", `model_providers.anyvia.base_url=${JSON.stringify(config.model_broker.endpoint)}`, "-c", 'model_providers.anyvia.wire_api="responses"', "-c", 'model_providers.anyvia.env_key="ANYVIA_MODEL_CAPABILITY"');
    }
    this.process = config.linux_worker ? spawnLinuxWorker(config.linux_worker, config.executable, args, config.cwd, config.runtime_home, config.model_broker?.token) : process.platform === "win32" ? new WindowsNativeProcess(config.executable, args, config.cwd, environment) : spawn(config.executable, args, { cwd: config.cwd, env: environment, stdio: "pipe", windowsHide: true });
    this.process.stdout.on("data", (chunk: Buffer) => this.consume(chunk)); this.process.stderr.on("data", () => { /* native stderr may contain prompt/credentials; never forward it */ });
    this.process.once("error", () => this.fail()); this.process.once("exit", () => this.fail());
    this.process.stdin.on("error", () => this.fail());
    this.ready = this.rpc("initialize", config.provider === "codex" ? { clientInfo: { name: "anyvia-host", version: "0.1.0" }, capabilities: { experimentalApi: false } } : { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "anyvia-host", version: "0.1.0" } }).then(result => { if (config.provider === "codex") this.send({ method: "initialized" }); return result; });
    void this.ready.catch(() => {}); // prepare/query still observe failure; early shutdown must not create an unhandled rejection.
  }
  private fail(): void { this.closed = true; for (const item of this.pending.values()) item.reject(new HostError("DELIVERY_UNKNOWN")); this.pending.clear(); }
  private send(value: unknown, finalCheck?: () => void): void {
    if (this.closed || this.process.stdin.destroyed || this.process.stdin.writableNeedDrain || this.process.stdin.writableLength !== 0) throw new HostError("DELIVERY_UNKNOWN");
    // Pinned Node ABI exposes the already-open POSIX pipe descriptor. A queued
    // stream write would permit an expired ticket to reach native I/O later.
    if (this.process instanceof WindowsNativeProcess) { this.process.writeSync(Buffer.from(`${JSON.stringify(value)}\n`), finalCheck); return; }
    const descriptor = (this.process.stdin as unknown as { _handle?: { fd?: number } })._handle?.fd;
    if (!Number.isInteger(descriptor) || descriptor! < 0) throw new HostError("CAPABILITY_UNVERIFIED");
    const bytes = Buffer.from(`${JSON.stringify(value)}\n`); if (bytes.byteLength > 1048576) throw new HostError("CAPACITY_EXHAUSTED");
    let offset = 0; try { while (offset < bytes.length) { finalCheck?.(); const n = writeSync(descriptor!, bytes, offset, bytes.length - offset); if (!n) throw new HostError("DELIVERY_UNKNOWN"); offset += n; } } catch (error) { this.fail(); this.process.stdin.destroy(); throw error; }
  }
  private rpc(method: string, params: unknown, requestId: string = randomUUID(), finalCheck?: () => void): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { this.pending.delete(requestId); reject(new HostError("DELIVERY_UNKNOWN")); }, 10000);
      this.pending.set(requestId, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
      try { this.send({ jsonrpc: "2.0", id: requestId, method, params }, finalCheck); } catch (error) { const pending = this.pending.get(requestId); pending?.reject(error as Error); this.pending.delete(requestId); }
    });
  }
  private consume(chunk: Buffer): void {
    this.incoming = Buffer.concat([this.incoming, chunk]); if (this.incoming.byteLength > 1048576) { this.fail(); return; }
    if (this.deferred || this.closed) return;
    for (;;) { const newline = this.incoming.indexOf(10); if (newline < 0) break; const line = this.incoming.subarray(0, newline); this.incoming = this.incoming.subarray(newline + 1);
      let message: Record<string, unknown>; try { message = parseHostBytes(line) as Record<string, unknown>; if (!message || typeof message !== "object" || Array.isArray(message)) throw new Error("Invalid native frame"); } catch { this.fail(); return; }
      const id = message.id === undefined ? null : String(message.id); const pending = id ? this.pending.get(id) : null;
      if (pending) { this.pending.delete(id!); if (message.error) pending.reject(new HostError("DELIVERY_UNKNOWN")); else pending.resolve(message.result);
        // A response and notifications can arrive in the same read. Let the
        // response owner persist the turn and its accepted receipt first.
        this.deferred = true; setImmediate(() => { this.deferred = false; this.consume(Buffer.alloc(0)); }); return;
      }
      if (message.method === "serverRequest/resolved" && this.config.provider === "codex") { const params = message.params as { threadId?: string; requestId?: unknown }; for (const [id, response] of this.approvalResponses) { const approval = this.approvals.get(id); if (approval && response.wireId === params.requestId && approval.binding.native_session_id === params.threadId) { const ticket = this.turns.get(approval.binding.native_turn_id)?.ticket; this.approvals.delete(id); this.approvalResponses.delete(id); if (ticket) this.onApprovalCleared?.(ticket, approval); } } }
      else if (message.method && message.id !== undefined) this.nativeRequest(message);
      else if (message.method === "item/completed" && this.config.provider === "codex") {
        const params = message.params as { turnId?: string; item?: { type?: string; text?: string } }; const turn = this.turns.get(String(params.turnId)); if (turn && params.item?.type === "agentMessage" && typeof params.item.text === "string") turn.result = (turn.result + params.item.text).slice(0, 16384);
      }
      else if (message.method === "turn/completed" && this.config.provider === "codex") this.turnComplete(message.params as Record<string, unknown>);
    }
  }
  private turnComplete(params: Record<string, unknown>): void {
    const turn = params.turn as Record<string, unknown>; const stored = this.turns.get(String(turn?.id)); if (!stored || stored.thread !== params.threadId ) return;
    if (!["completed", "failed", "interrupted"].includes(String(turn.status))) return;
    const evidence: NativeEvidence = { ...stored.evidence, phase: "terminal", outcome: turn.status === "completed" ? "completed" : "failed", evidence_digest: hostDigest({ thread: params.threadId, turn: turn.id, status: turn.status }) }; evidence.result = stored.result; this.remember(stored.ticket, evidence); this.onEvidence?.(stored.ticket, evidence);
    this.config.model_broker?.lease.revoke(stored.ticket.effect_id);
  }
  private nativeRequest(message: Record<string, unknown>): void {
    if (!(typeof message.id === "string" && message.id.length > 0 && message.id.length <= 256 || typeof message.id === "number" && Number.isSafeInteger(message.id))) { this.fail(); return; }
    const params = message.params as Record<string, unknown>; const ticket = this.turns.get(String(params?.turnId))?.ticket ?? this.activeTicket;
    if (!ticket || ticket.target.target_kind !== "native" || !["item/commandExecution/requestApproval", "item/fileChange/requestApproval", "session/request_permission"].includes(String(message.method))) { this.send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Unsupported approval request" } }); return; }
    const target = ticket.target; const session = params.threadId ?? params.sessionId;
    if (session !== target.native_session_id || typeof (params.turnId ?? "") !== "string" || !this.turns.has(String(params.turnId)) && !this.pending.has(ticket.effect_id)) { this.send({ jsonrpc: "2.0", id: message.id, error: { code: -32600, message: "Request has no current owned execution context" } }); return; }
    const nativeId = hostDigest({ type: typeof message.id, id: message.id, session, turn: params.turnId ?? null });
    const decisions = new Map<string, unknown>(); let options: NativeApproval["options"];
    if (this.config.provider === "acp") {
      if (!Array.isArray(params.options)) throw new HostError("CAPABILITY_UNVERIFIED");
      options = (params.options as Array<{ optionId: string; name: string; kind: NativeApproval["options"][number]["kind"] }>).map(o => { decisions.set(o.optionId, o.optionId); return { id: o.optionId, label: o.name, kind: o.kind }; });
    } else {
      // Defaults are the pinned native request/response contract; an explicit subset is authoritative.
      const available = Array.isArray(params.availableDecisions) ? params.availableDecisions : ["accept", "acceptForSession", "decline", "cancel"];
      options = available.map((decision, index) => { const id = typeof decision === "string" ? decision : `native-option-${index}`; decisions.set(id, decision); return { id, label: typeof decision === "string" ? ({ accept: "仅此一次允许", acceptForSession: "本会话允许", decline: "拒绝", cancel: "取消请求" } as Record<string, string>)[decision] ?? decision : JSON.stringify(decision), kind: (id === "decline" ? "reject_once" : id === "cancel" ? "cancel" : id === "accept" ? "allow_once" : "allow_always") as NativeApproval["options"][number]["kind"] }; });
    }
    if (!options.length || new Set(options.map(option => option.id)).size !== options.length) throw new HostError("CAPABILITY_UNVERIFIED");
    const old = this.approvals.get(nativeId), parameterDigest = hostDigest(params), optionsDigest = hostDigest(options); if (old && old.binding.parameter_digest === parameterDigest && old.binding.options_digest === optionsDigest) return;
    this.approvalResponses.set(nativeId, { wireId: message.id, decisions });
    const approval: NativeApproval = { id: nativeId, binding: { tenant_id: ticket.tenant_id, node_id: target.node_id, instance_id: target.instance_id, connector_revision: target.connector_revision, checkout_id: target.checkout_id, native_session_id: target.native_session_id!, native_turn_id: String(params.turnId ?? "pending-turn"), native_request_id: nativeId, request_revision: old ? (BigInt(old.binding.request_revision) + 1n).toString() : "1", action: String(message.method), parameter_digest: parameterDigest, options_digest: optionsDigest, expires_at: Date.now() + 300000 }, parameters: params, options, evidence_digest: hostDigest({ method: message.method, id: message.id, params }) };
    this.approvals.set(nativeId, approval); this.onApproval?.(ticket, approval);
  }
  pendingApproval(id: string): NativeApproval | null { return this.approvals.get(id) ?? null; }
  private scope(ticket: ExecutionTicket): void { const scope = this.config.control_scope; if (scope && (ticket.tenant_id !== scope.tenant_id || ticket.target.target_kind !== "native" || !scope.space_ids.some(space => ticket.target.authorization_scope === `agent_input:${space}:${scope.actor_id}`))) throw new HostError("AUTH_REVOKED"); }
  async prepare(ticket: ExecutionTicket): Promise<PreparedNativeWrite> {
    this.scope(ticket); await this.ready; if (ticket.target.target_kind !== "native" || ticket.target.instance_id !== this.config.instance_id || ticket.target.connector_revision !== this.config.connector_revision || ticket.target.checkout_id !== this.config.checkout_id || this.closed) throw new HostError("TARGET_CHANGED");
    const targetDigest = hostDigest(ticket.target), operation = ticket.operation;
    return { targetDigest, writeNow: (authorized, payload, finalCheck) => { this.scope(authorized); if (operation !== authorized.operation || targetDigest !== hostDigest(authorized.target)) throw new HostError("TARGET_CHANGED"); if ((this.config.linux_worker || this.config.model_broker) && !finalCheck) throw new HostError("CAPABILITY_UNVERIFIED"); if (this.config.linux_worker && ["create", "resume", "append", "steer"].includes(authorized.operation)) linuxWorkerFits(this.config.linux_worker, authorized); const guarded = () => { finalCheck?.(); if (this.config.model_broker && ["append", "steer"].includes(authorized.operation)) this.config.model_broker.lease.activate(authorized); }; return this.write(authorized, payload, guarded); } };
  }
  private write(ticket: ExecutionTicket, payload: unknown, finalCheck?: () => void): Promise<NativeEvidence> {
    const target = ticket.target; if (target.target_kind !== "native") throw new HostError("TARGET_CHANGED"); this.activeTicket = ticket;
    const text = (payload as { text?: unknown })?.text; const codex = this.config.provider === "codex";
    const basic: NativeEvidence = { phase: "native_accepted", outcome: null, native_session_id: target.native_session_id, native_turn_id: null, native_request_id: target.native_request_id, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest({ effect: ticket.effect_id }) };
    if (ticket.operation === "approval") {
      const approval = this.approvals.get(target.native_request_id!); const value = payload as { option_id: string; request_revision: string; parameter_digest: string; options_digest: string };
      if (!approval || approval.binding.request_revision !== value.request_revision || approval.binding.parameter_digest !== value.parameter_digest || approval.binding.options_digest !== value.options_digest || !approval.options.some(o => o.id === value.option_id)) throw new HostError("APPROVAL_STALE");
      const response = this.approvalResponses.get(target.native_request_id!); if (!response || !response.decisions.has(value.option_id)) throw new HostError("APPROVAL_STALE");
      const result = codex ? { decision: response.decisions.get(value.option_id) } : { outcome: value.option_id === "cancel" ? { outcome: "cancelled" } : { outcome: "selected", optionId: value.option_id } };
      this.send({ jsonrpc: "2.0", id: response.wireId, result }, finalCheck); this.approvals.delete(target.native_request_id!); this.approvalResponses.delete(target.native_request_id!);
      // JSON-RPC response has no native ACK. Sending it cannot manufacture confirmation.
      return Promise.resolve({ ...basic, phase: "terminal", outcome: "unknown" });
    }
    const requestId = ticket.effect_id;
    let method: string, params: unknown;
    if (ticket.operation === "create") { method = codex ? "thread/start" : "session/new"; params = codex ? { cwd: this.config.cwd, approvalPolicy: "on-request", sandbox: "workspace-write", ...(this.config.model ? { model: this.config.model } : {}) } : { cwd: this.config.cwd, mcpServers: [] }; }
    else if (ticket.operation === "resume") { method = codex ? "thread/resume" : "session/load"; params = codex ? { threadId: target.native_session_id, cwd: this.config.cwd } : { sessionId: target.native_session_id, cwd: this.config.cwd, mcpServers: [] }; }
    else if (ticket.operation === "append") { if (typeof text !== "string") throw new HostError("INVALID_REQUEST"); method = codex ? "turn/start" : "session/prompt"; params = codex ? { threadId: target.native_session_id, input: [{ type: "text", text }] } : { sessionId: target.native_session_id, prompt: [{ type: "text", text }] }; }
    else if (ticket.operation === "steer" && codex) { const turn = (payload as { native_turn_id?: unknown }).native_turn_id; if (typeof text !== "string" || typeof turn !== "string") throw new HostError("INVALID_REQUEST"); method = "turn/steer"; params = { threadId: target.native_session_id, expectedTurnId: turn, input: [{ type: "text", text }] }; }
    else if (ticket.operation === "cancel") { method = codex ? "turn/interrupt" : "session/cancel"; params = codex ? { threadId: target.native_session_id, turnId: (payload as { native_turn_id: string }).native_turn_id } : { sessionId: target.native_session_id }; }
    else throw new HostError("CAPABILITY_UNVERIFIED");
    // rpc calls send synchronously in its Promise constructor and never repeats a write.
    return this.rpc(method, params, requestId, finalCheck).then(raw => {
      const result = raw as Record<string, unknown>; const thread = result.thread as { id?: string } | undefined, turn = result.turn as { id?: string } | undefined;
      const nativeSession = codex ? thread?.id ?? target.native_session_id : result.sessionId as string | undefined ?? target.native_session_id;
      if (ticket.operation === "create" && !nativeSession) throw new HostError("DELIVERY_UNKNOWN"); if (nativeSession) this.nativeSessions.add(nativeSession);
      const nativeTurn = codex ? turn?.id ?? (typeof result.turnId === "string" ? result.turnId : null) : null;
      const evidence: NativeEvidence = { ...basic, native_session_id: nativeSession, native_turn_id: nativeTurn, evidence_digest: hostDigest({ method, request_id: requestId, native_session_id: nativeSession, native_turn_id: nativeTurn }) };
      if (!codex && ticket.operation === "append") { evidence.phase = "terminal"; evidence.outcome = result.stopReason === "end_turn" ? "completed" : "failed"; }
      if (ticket.operation === "create" || ticket.operation === "resume") { evidence.phase = "terminal"; evidence.outcome = "completed"; }
      this.remember(ticket, evidence); if (nativeTurn && nativeSession) this.turns.set(nativeTurn, { thread: nativeSession, evidence, ticket, result: "" }); return evidence;
    });
  }
  private evidenceHome(): string { return this.config.linux_worker?.controller_evidence_home ?? this.config.runtime_home; }
  private configurationDigest(): string { const { model_broker: broker, ...config } = this.config; return hostDigest({ ...config, ...(broker ? { model_broker_identity: broker.identity } : {}) }); }
  private evidencePath(ticket: ExecutionTicket): string { identifier(ticket.effect_id); return join(this.evidenceHome(), `anyvia-effect-${ticket.effect_id}.json`); }
  private stored(ticket: ExecutionTicket): NativeEvidence | null {
    const path = this.evidencePath(ticket); if (!existsSync(path)) return null; const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576 || process.platform !== "win32" && ((stat.mode & 0o077) !== 0 || stat.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED"); const row = parseHostBytes(readFileSync(fd)) as { binding: string; configuration: string; evidence: NativeEvidence }; if (row.binding !== ticket.binding_digest || row.configuration !== this.configurationDigest()) throw new HostError("TARGET_CHANGED"); return row.evidence; } finally { closeSync(fd); }
  }
  private remember(ticket: ExecutionTicket, evidence: NativeEvidence): void {
    const home = lstatSync(this.evidenceHome()); if (!home.isDirectory() || home.isSymbolicLink() || process.platform !== "win32" && ((home.mode & 0o077) !== 0 || home.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED");
    const old = this.stored(ticket); if (old?.phase === "terminal" && old.outcome !== "unknown") { if (evidence.phase !== "terminal") return; if (canonicalHost(old) !== canonicalHost(evidence)) throw new HostError("RECEIPT_CONFLICT"); }
    const destination = this.evidencePath(ticket), temporary = `${destination}.${randomUUID()}.tmp`, fd = openSync(temporary, "wx", 0o600);
    try { const bytes = Buffer.from(canonicalHost({ binding: ticket.binding_digest, configuration: this.configurationDigest(), evidence })); let offset = 0; while (offset < bytes.length) { const n = writeSync(fd, bytes, offset); if (!n) throw new HostError("CAPACITY_EXHAUSTED"); offset += n; } fsyncSync(fd); } finally { closeSync(fd); }
    try { renameSync(temporary, destination); if (process.platform !== "win32") { const directory = openSync(this.evidenceHome(), constants.O_RDONLY); try { fsyncSync(directory); } finally { closeSync(directory); } } } catch (error) { try { unlinkSync(temporary); } catch { /* Preserve a successful evidence destination. */ } throw error; }
    this.effects.set(ticket.effect_id, evidence);
  }
  async query(ticket: ExecutionTicket): Promise<NativeEvidence | null> {
    this.scope(ticket); await this.ready; const known = this.effects.get(ticket.effect_id) ?? this.stored(ticket); if (!known || known.phase === "terminal" || this.config.provider !== "codex" || !known.native_session_id || !known.native_turn_id) return known;
    try {
      const raw = await this.rpc("thread/read", { threadId: known.native_session_id, includeTurns: true }) as { thread?: { id?: string; turns?: Array<{ id: string; status: string; items?: Array<{ type: string; text?: string }> }> } };
      if (raw.thread?.id !== known.native_session_id) return known; const turn = raw.thread.turns?.find(turn => turn.id === known.native_turn_id); if (!turn || !["completed", "failed", "interrupted"].includes(turn.status)) return known;
      const evidence: NativeEvidence = { ...known, phase: "terminal", outcome: turn.status === "completed" ? "completed" : "failed", result: (turn.items ?? []).filter(item => item.type === "agentMessage").map(item => item.text ?? "").join("").slice(0, 16384), evidence_digest: hostDigest({ thread: raw.thread.id, turn: turn.id, status: turn.status }) }; this.remember(ticket, evidence); return evidence;
    } catch { return known; } // Empty/failed reads never imply non-execution.
  }
  async close(): Promise<void> { if (this.closed) return; this.process.stdin.end(); this.process.kill("SIGTERM"); await new Promise<void>(resolve => { this.process.once("exit", () => resolve()); setTimeout(() => { if (this.process.exitCode === null) this.process.kill("SIGKILL"); resolve(); }, 5000).unref(); }); this.fail(); }
}
