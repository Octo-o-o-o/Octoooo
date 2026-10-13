import { macControlledProfile } from "@anyvia/contracts/host-runtime-policy";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer } from "node:net";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants, openSync, closeSync, fstatSync, readFileSync, existsSync, lstatSync, writeSync, fsyncSync, renameSync, mkdirSync, writeFileSync, realpathSync, copyFileSync, chmodSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { canonicalHost, HostError, identifier, type ExecutionTicket, type NativeApproval } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import { strictSourceJson } from "@anyvia/contracts/source-delivery";
import { opencodeContractIdentity, validateOpenCodeNative, type Operation } from "@anyvia/contracts/opencode-control";
import type { ExecutionConnector, PreparedNativeWrite, NativeEvidence } from "@anyvia/connector-api/execution";
import { OpenCodeHostHttp } from "./opencode-http.js";
import type { ModelBrokerLease } from "./model-broker.js";

export interface OpenCodeHostConfiguration {
  provider: "opencode"; executable: string; executable_digest: string; cwd: string; runtime_home: string;
  instance_id: string; connector_revision: string; checkout_id: string;
  control_scope: { tenant_id: string; actor_id: string; space_ids: string[] };
  model_target?: { providerID: string; id: string; variant?: string };
  provider_configuration?: string; model_broker_token_file?: string;
  model_broker_ref?: string;
  model_broker?: { endpoint: string; token: string; identity: string; lease: ModelBrokerLease };
}
interface Record { binding: string; configuration: string; ticket: ExecutionTicket; evidence: NativeEvidence; admitted_seq: number | null; cursor: number; assistant: string | null; result: string }
export class OpenCodeHostConnector implements ExecutionConnector {
  readonly id = "opencode";
  readonly capabilities = { protocol: "anyvia.connector.execution/1" as const, durable_effects: true, native_evidence: true, approvals: true, transparent_side_effect_retries: false as const, operations: ["create", "resume", "append", "steer", "approval", "cancel"] as const };
  onApproval: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined;
  onApprovalCleared: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined;
  onEvidence: ((ticket: ExecutionTicket, evidence: NativeEvidence) => void) | undefined;
  private readonly records = new Map<string, Record>();
  private readonly approvals = new Map<string, { native: NativeApproval; request: string; session: string; kind: "permission" | "question"; responses: Map<string, unknown> }>();
  private readonly ready: Promise<OpenCodeHostHttp>;
  private child: ChildProcessWithoutNullStreams | undefined;
  private readonly identity: string;
  private timer: NodeJS.Timeout | undefined;
  private scanning = false;
  private closed = false;
  private startupFailure = "unclassified";
  constructor(private readonly config: OpenCodeHostConfiguration) {
    this.config = { ...config, cwd: realpathSync(config.cwd), runtime_home: realpathSync(config.runtime_home), executable: realpathSync(config.executable) };
    this.validate();
    let provider: unknown = {};
    if (config.provider_configuration) { const fd = openSync(config.provider_configuration, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.size > 65536 || process.platform !== "win32" && ((stat.mode & 0o077) || stat.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED"); provider = strictSourceJson(readFileSync(fd)); } finally { closeSync(fd); } }
    const { model_broker: broker, ...identityConfiguration } = config;
    this.identity = hostDigest({ config: identityConfiguration, broker: broker?.identity ?? null, provider });
    this.ready = this.start(provider); void this.ready.catch(() => {});
  }
  private validate() {
    const c = this.config; if (![c.executable, c.cwd, c.runtime_home].every(isAbsolute) || c.provider_configuration && !isAbsolute(c.provider_configuration) || !c.control_scope || !c.control_scope.space_ids.length) throw new HostError("INVALID_REQUEST");
    const home = lstatSync(c.runtime_home); if (!home.isDirectory() || home.isSymbolicLink() || process.platform !== "win32" && ((home.mode & 0o077) || home.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED");
    if (c.executable_digest !== "sha256:" + createHash("sha256").update(readFileSync(c.executable)).digest("hex")) throw new HostError("TARGET_CHANGED");
    identifier(c.control_scope.tenant_id); identifier(c.control_scope.actor_id); c.control_scope.space_ids.forEach(identifier);
  }
  private current() { if (this.closed || !this.child || this.child.exitCode !== null || this.child.signalCode !== null) throw new Error("Native startup unavailable: " + this.startupFailure + "; exit=" + String(this.child?.exitCode) + "; signal=" + String(this.child?.signalCode)); }
  private async start(provider: unknown): Promise<OpenCodeHostHttp> {
    if (this.config.model_broker) {
      const broker = this.config.model_broker, endpoint = new URL(broker.endpoint);
      if (!/^[0-9a-f]{64}$/.test(broker.token) || endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/v1" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || this.config.model_broker_token_file) throw new HostError("AUTH_REVOKED");
      const original = provider as { provider?: { anthropic?: { options?: { [key: string]: unknown } } } };
      if (original.provider?.anthropic?.options?.apiKey) throw new HostError("AUTH_REVOKED");
      provider = { ...(original as object), provider: { ...(original.provider ?? {}), anthropic: { ...(original.provider?.anthropic ?? {}), options: { ...(original.provider?.anthropic?.options ?? {}), baseURL: broker.endpoint } } } };
    }
    const directories = ["home", "data", "cache", "config", "state", "temp"].map(name => { const path = name === "home" ? join(this.config.runtime_home, "home") : name === "temp" ? join(this.config.runtime_home, "tmp") : join(this.config.runtime_home, "home", name); mkdirSync(path, { recursive: true, mode: 0o700 }); return realpathSync(path); });
    const reserve = createServer(); await new Promise<void>((resolve, reject) => { reserve.once("error", reject); reserve.listen(0, "127.0.0.1", resolve); }); const port = (reserve.address() as { port: number }).port; await new Promise<void>(resolve => reserve.close(() => resolve()));
    if (this.closed) throw new HostError("NODE_UNAVAILABLE");
    let brokerToken: string | null = this.config.model_broker?.token ?? null;
    if (this.config.model_broker_token_file) { const fd = openSync(this.config.model_broker_token_file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128 || process.platform !== "win32" && (stat.uid !== process.geteuid?.() || (stat.mode & 0o077))) throw new HostError("AUTH_REVOKED"); brokerToken = readFileSync(fd, "utf8").trim(); } finally { closeSync(fd); } if (!/^[0-9a-f]{64}$/.test(brokerToken)) throw new HostError("AUTH_REVOKED"); }
    const password = randomBytes(32).toString("hex"), configuration = { ...(provider as object), permission: { "*": "deny" }, autoupdate: false, share: "disabled", mcp: {}, plugin: [] };
    const configurationPath = join(realpathSync(this.config.runtime_home), "opencode.json"); writeFileSync(configurationPath, JSON.stringify(configuration), { mode: 0o600 });
    mkdirSync(join(directories[0]!, "opencode"), { recursive: true, mode: 0o700 }); writeFileSync(join(directories[0]!, "opencode", "opencode.json"), JSON.stringify(configuration), { mode: 0o600 });
    const anthropic = (provider as { providers?: { anthropic?: { settings?: { baseURL?: string; apiKey?: string } } }; provider?: { anthropic?: { options?: { baseURL?: string; apiKey?: string } } } }).providers?.anthropic?.settings ?? (provider as { provider?: { anthropic?: { options?: { baseURL?: string; apiKey?: string } } } }).provider?.anthropic?.options;
    const modelUrl = anthropic?.baseURL ? new URL(anthropic.baseURL) : null;
    // Native may only reach a local Host broker. The child receives an opaque
    // broker token; a vendor account key is never an accepted native setting.
    if (modelUrl && (modelUrl.protocol !== "http:" || modelUrl.hostname !== "127.0.0.1" || modelUrl.username || modelUrl.password || modelUrl.pathname !== "/v1")) throw new HostError("AUTH_REVOKED");
    if (anthropic?.apiKey || modelUrl && !brokerToken || Object.keys(provider as object).some(key => !["model", "provider"].includes(key)) || Object.keys((provider as { provider?: object }).provider ?? {}).some(key => key !== "anthropic")) throw new HostError("AUTH_REVOKED");
    const env = { HOME: directories[0]!, PATH: "/usr/bin:/bin", XDG_DATA_HOME: directories[1]!, XDG_CACHE_HOME: directories[2]!, XDG_CONFIG_HOME: directories[0]!, XDG_STATE_HOME: directories[4]!, TMPDIR: directories[5]!, TMP: directories[5]!, TEMP: directories[5]!, GROK_HOME: directories[0]!, OPENCODE_CONFIG: configurationPath, ...(brokerToken || anthropic?.apiKey ? { ANTHROPIC_API_KEY: brokerToken ?? anthropic!.apiKey! } : {}), OPENCODE_CONFIG_DIR: directories[0]!, OPENCODE_DISABLE_PROJECT_CONFIG: "true", OPENCODE_DISABLE_AUTOUPDATE: "true", OPENCODE_DISABLE_MODELS_FETCH: "true", OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: "true", OPENCODE_PURE: "true", OPENCODE_CONFIG_CONTENT: JSON.stringify(configuration), OPENCODE_SERVER_PASSWORD: password };
    let executable = realpathSync(this.config.executable), args = ["serve", "--hostname", "127.0.0.1", "--port", String(port)];
    if (process.platform === "darwin") {
      const root = realpathSync(this.config.runtime_home), native = join(root, "agent");
      if (!existsSync(native)) { copyFileSync(executable, native, constants.COPYFILE_EXCL); chmodSync(native, 0o500); }
      if ("sha256:" + createHash("sha256").update(readFileSync(native)).digest("hex") !== this.config.executable_digest) throw new HostError("TARGET_CHANGED");
      const profile = join(root, "native-sandbox.sb"); writeFileSync(profile, macControlledProfile(root, modelUrl ? Number(modelUrl.port) : null, [native], port), { mode: 0o600 });
      args = ["-f", profile, native, ...args]; executable = "/usr/bin/sandbox-exec";
    }
    this.child = spawn(executable, args, { cwd: this.config.cwd, env, stdio: "pipe", windowsHide: true }); this.child.stdout.resume(); this.child.stderr.on("data", (bytes: Buffer) => { const line = bytes.toString(); if (line.includes("sandbox-exec:")) this.startupFailure = line.includes("Operation not permitted") ? "sandbox-operation-denied" : "sandbox-initialization"; else if (line.includes("permission") || line.includes("denied")) this.startupFailure = "permission-denied"; else if (line.includes("config")) this.startupFailure = "configuration"; }); this.child.on("error", () => { this.closed = true; });
    const http = new OpenCodeHostHttp(port, "Basic " + Buffer.from("opencode:" + password).toString("base64"), () => this.current()), until = Date.now() + 20000;
    for (;;) { this.current(); try { const health = await http.read("global.health"); const agents = await http.read("v2.agent.list"); const entries = (agents.value as { data?: Array<{ permissions?: Array<{ action?: string; resource?: string; effect?: string }> }> }).data; if (health.ok && (health.value as { version: string }).version === opencodeContractIdentity.version && agents.ok && entries?.length && entries.every(agent => { const rule = agent.permissions?.at(-1); return rule?.action === "*" && rule.resource === "*" && rule.effect === "deny"; })) break; } catch { /* Startup reads alone can retry; never an effect. */ } if (Date.now() > until) throw new HostError("PROTOCOL_INCOMPATIBLE"); await new Promise<void>(resolve => setTimeout(resolve, 100)); }
    this.timer = setInterval(() => { if (this.scanning || this.closed) return; this.scanning = true; void this.scan(http).finally(() => { this.scanning = false; }).catch(() => {}); }, 250); this.timer.unref(); return http;
  }
  private scope(ticket: ExecutionTicket) { const c = this.config, t = ticket.target; if (ticket.tenant_id !== c.control_scope.tenant_id || t.target_kind !== "native" || t.instance_id !== c.instance_id || t.connector_revision !== c.connector_revision || t.checkout_id !== c.checkout_id || !c.control_scope.space_ids.some(space => t.authorization_scope === "agent_input:" + space + ":" + c.control_scope.actor_id || ticket.operation === "approval" && t.authorization_scope === "agent_input:" + space + ":" + c.control_scope.actor_id)) throw new HostError("TARGET_CHANGED"); this.current(); }
  private path(id: string) { identifier(id); return join(this.config.runtime_home, "opencode-effect-" + id + ".json"); }
  private stored(ticket: ExecutionTicket): Record | null {
    if (this.records.has(ticket.effect_id)) return this.records.get(ticket.effect_id)!;
    const path = this.path(ticket.effect_id); if (!existsSync(path)) return null; const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 262144 || process.platform !== "win32" && ((stat.mode & 0o077) || stat.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED"); const row = strictSourceJson(readFileSync(fd)) as Record; if (row.binding !== ticket.binding_digest || row.configuration !== this.identity) throw new HostError("TARGET_CHANGED"); this.records.set(ticket.effect_id, row); return row; } finally { closeSync(fd); }
  }
  private persist(row: Record) {
    const destination = this.path(row.ticket.effect_id), temporary = destination + "." + randomUUID(), fd = openSync(temporary, "wx", 0o600); try { const bytes = Buffer.from(canonicalHost(row)); let offset = 0; while (offset < bytes.length) { const written = writeSync(fd, bytes, offset); if (!written) throw new HostError("CAPACITY_EXHAUSTED"); offset += written; } fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, destination);
    if (process.platform !== "win32") { const parent = openSync(this.config.runtime_home, constants.O_RDONLY); try { fsyncSync(parent); } finally { closeSync(parent); } } this.records.set(row.ticket.effect_id, row);
  }
  pendingApproval(id: string): NativeApproval | null { return this.approvals.get(id)?.native ?? null; }
  async probe(): Promise<void> { await this.ready; this.current(); }
  async prepare(ticket: ExecutionTicket): Promise<PreparedNativeWrite> {
    const http = await this.ready; this.scope(ticket); const digest = hostDigest(ticket.target);
    if (ticket.operation === "approval") { const target = ticket.target; if (target.target_kind !== "native") throw new HostError("TARGET_CHANGED"); const approval = this.approvals.get(target.native_request_id!); if (!approval) throw new HostError("APPROVAL_STALE"); await this.refreshApprovals(http, this.records.get([...this.records].find(([, row]) => row.evidence.native_session_id === approval.session && row.evidence.phase !== "terminal")?.[0] ?? "")!); if (this.approvals.get(target.native_request_id!) !== approval) throw new HostError("APPROVAL_STALE"); }
    const prepared = await http.prepare(); let used = false;
    return { targetDigest: digest, discard: prepared.discard, writeNow: (authorized, payload, finalCheck) => {
      this.scope(authorized); if (used || authorized.operation !== ticket.operation || hostDigest(authorized.target) !== digest) throw new HostError("TARGET_CHANGED"); used = true; const target = authorized.target; if (target.target_kind !== "native") throw new HostError("TARGET_CHANGED");
      let operation: Operation, parameters: { [key: string]: string } = {}, body: unknown;
      const session = target.native_session_id, message = "msg_" + authorized.effect_id.replaceAll("-", ""), createdSession = "ses_" + authorized.effect_id.replaceAll("-", "");
      if (authorized.operation === "create") { operation = "v2.session.create"; body = { id: createdSession, location: { directory: this.config.cwd }, ...(this.config.model_target ? { model: this.config.model_target } : {}) }; }
      else if (authorized.operation === "resume") { operation = "v2.session.get"; parameters = { sessionID: session! }; }
      else if (authorized.operation === "append" || authorized.operation === "steer") { const text = (payload as { text?: unknown }).text; if (typeof text !== "string") throw new HostError("INVALID_REQUEST"); operation = "v2.session.prompt"; parameters = { sessionID: session! }; body = { id: message, prompt: { text }, delivery: authorized.operation === "steer" ? "steer" : "queue", resume: true }; }
      else if (authorized.operation === "cancel") { operation = "v2.session.interrupt"; parameters = { sessionID: session! }; }
      else if (authorized.operation === "approval") { const approval = this.approvals.get(target.native_request_id!), decision = payload as { option_id: string; request_revision: string; parameter_digest: string; options_digest: string }; if (!approval || approval.native.binding.request_revision !== decision.request_revision || approval.native.binding.parameter_digest !== decision.parameter_digest || approval.native.binding.options_digest !== decision.options_digest || !approval.responses.has(decision.option_id)) throw new HostError("APPROVAL_STALE"); operation = approval.kind === "permission" ? "v2.session.permission.reply" : decision.option_id === "reject" ? "v2.session.question.reject" : "v2.session.question.reply"; parameters = { sessionID: approval.session, requestID: approval.request }; body = approval.responses.get(decision.option_id); }
      else throw new HostError("CAPABILITY_UNVERIFIED");
      const checked = () => { finalCheck?.(); if (["append", "steer"].includes(authorized.operation)) this.config.model_broker?.lease.activate(authorized); };
      return prepared.writeNow(operation, parameters, body, checked).then(result => {
        if (!result.ok) throw new HostError("DELIVERY_UNKNOWN"); const data = (result.value as { data?: { id: string; sessionID?: string; admittedSeq?: number } } | null)?.data;
        if (authorized.operation === "create" && data?.id !== createdSession || authorized.operation === "resume" && data?.id !== session || ["append", "steer"].includes(authorized.operation) && (data?.id !== message || data.sessionID !== session || !Number.isSafeInteger(data.admittedSeq))) throw new HostError("DELIVERY_UNKNOWN");
        const evidence: NativeEvidence = { phase: ["append", "steer"].includes(authorized.operation) ? "native_accepted" : "terminal", outcome: ["append", "steer"].includes(authorized.operation) ? null : authorized.operation === "cancel" ? "unknown" : "completed", native_session_id: session ?? createdSession, native_turn_id: ["append", "steer"].includes(authorized.operation) ? message : null, native_request_id: target.native_request_id, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest({ operation, data: result.value }) };
        this.persist({ binding: authorized.binding_digest, configuration: this.identity, ticket: authorized, evidence, admitted_seq: data?.admittedSeq ?? null, cursor: data?.admittedSeq === undefined ? 0 : data.admittedSeq - 1, assistant: null, result: "" }); if (authorized.operation === "approval") this.approvals.delete(target.native_request_id!); return evidence;
      }).finally(prepared.discard);
    } };
  }
  private async scan(http: OpenCodeHostHttp) { for (const row of this.records.values()) if (row.evidence.phase !== "terminal") { try { await this.refreshApprovals(http, row); const evidence = await this.query(row.ticket); if (evidence?.phase === "terminal") this.onEvidence?.(row.ticket, evidence); } catch { /* Keep prior evidence and never replay native effects. */ } } }
  private async refreshApprovals(http: OpenCodeHostHttp, row: Record) {
    if (!row) throw new HostError("APPROVAL_STALE"); const sessionID = row.evidence.native_session_id!, turn = row.evidence.native_turn_id!;
    const permissions = await http.read("v2.session.permission.list", { sessionID }); if (!permissions.ok) throw new HostError("DELIVERY_UNKNOWN"); const current = new Set<string>();
    for (const params of (permissions.value as { data: Array<{ id: string; sessionID: string; source?: unknown }> }).data) {
      validateOpenCodeNative("PermissionV2Request", params); if (params.sessionID !== sessionID) throw new HostError("TARGET_CHANGED"); const id = hostDigest({ sessionID, request: params.id, turn }), prior = this.approvals.get(id); current.add(id); if (prior && prior.native.binding.parameter_digest === hostDigest(params)) continue;
      const options: NativeApproval["options"] = [{ id: "reject", label: "拒绝", kind: "reject_once" }, ...(params.source ? [{ id: "once", label: "仅允许此次操作", kind: "allow_once" as const }] : [])];
      const target = row.ticket.target; if (target.target_kind !== "native") throw new HostError("TARGET_CHANGED");
      const native: NativeApproval = { id, binding: { tenant_id: row.ticket.tenant_id, node_id: target.node_id, instance_id: target.instance_id, connector_revision: target.connector_revision, checkout_id: target.checkout_id, native_session_id: sessionID, native_turn_id: turn, native_request_id: id, request_revision: prior ? (BigInt(prior.native.binding.request_revision) + 1n).toString() : "1", action: "permission.v2.asked", parameter_digest: hostDigest(params), options_digest: hostDigest(options), expires_at: Date.now() + 300000 }, parameters: params, options, evidence_digest: hostDigest(params) };
      this.approvals.set(id, { native, request: params.id, session: sessionID, kind: "permission", responses: new Map([["reject", { reply: "reject" }], ["once", { reply: "once" }]]) }); this.onApproval?.(row.ticket, native);
    }
    const questions = await http.read("v2.session.question.list", { sessionID }); if (!questions.ok) throw new HostError("DELIVERY_UNKNOWN");
    for (const params of (questions.value as { data: Array<{ id: string; sessionID: string; questions: Array<{ question: string; options: Array<{ label: string }>; multiple?: boolean; custom?: boolean }>; tool?: { messageID: string } }> }).data) {
      validateOpenCodeNative("QuestionV2Request", params); if (params.sessionID !== sessionID || params.tool && params.tool.messageID !== row.assistant) throw new HostError("TARGET_CHANGED");
      const id = hostDigest({ sessionID, request: params.id, turn }), prior = this.approvals.get(id); current.add(id); if (prior && prior.native.binding.parameter_digest === hostDigest(params)) continue;
      const responses = new Map<string, unknown>([["reject", undefined]]); const options: NativeApproval["options"] = [{ id: "reject", label: "拒绝回答", kind: "reject_once" }];
      if (params.questions.length === 1 && !params.questions[0]!.multiple && params.questions[0]!.options.length <= 32) for (const [index, option] of params.questions[0]!.options.entries()) { const key = "answer-" + index; options.push({ id: key, label: option.label.slice(0, 256), kind: "allow_once" }); responses.set(key, { answers: [[option.label]] }); }
      const target = row.ticket.target; if (target.target_kind !== "native") throw new HostError("TARGET_CHANGED");
      const native: NativeApproval = { id, binding: { tenant_id: row.ticket.tenant_id, node_id: target.node_id, instance_id: target.instance_id, connector_revision: target.connector_revision, checkout_id: target.checkout_id, native_session_id: sessionID, native_turn_id: turn, native_request_id: id, request_revision: prior ? (BigInt(prior.native.binding.request_revision) + 1n).toString() : "1", action: "question.v2.asked", parameter_digest: hostDigest(params), options_digest: hostDigest(options), expires_at: Date.now() + 300000 }, parameters: params, options, evidence_digest: hostDigest(params) };
      this.approvals.set(id, { native, request: params.id, session: sessionID, kind: "question", responses }); this.onApproval?.(row.ticket, native);
    }
    for (const [id, approval] of this.approvals) if (approval.session === sessionID && !current.has(id)) { this.approvals.delete(id); this.onApprovalCleared?.(row.ticket, approval.native); }
  }
  async query(ticket: ExecutionTicket): Promise<NativeEvidence | null> {
    const http = await this.ready; this.scope(ticket); const row = this.stored(ticket); if (!row || row.evidence.phase === "terminal") { if (row?.evidence.phase === "terminal") this.config.model_broker?.lease.revoke(ticket.effect_id); return row?.evidence ?? null; }
    const sessionID = row.evidence.native_session_id!, expectedMessage = row.evidence.native_turn_id!, page = await http.read("v2.session.history", { sessionID, after: String(row.cursor), limit: "100" }); if (!page.ok) return row.evidence;
    const history = page.value as { data: Array<{ id: string; type: string; durable?: { aggregateID: string; seq: number }; data: { sessionID: string; messageID?: string; assistantMessageID?: string; finish?: string; text?: string } }>; hasMore: boolean };
    const next = { ...row }; let admitted = row.cursor >= (row.admitted_seq ?? Infinity);
    for (const event of history.data) {
      if (event.durable?.aggregateID !== sessionID || event.data.sessionID !== sessionID || !Number.isSafeInteger(event.durable.seq) || event.durable.seq <= next.cursor) throw new HostError("DELIVERY_UNKNOWN"); next.cursor = event.durable.seq;
      if (event.type === "session.next.prompt.admitted") { if (event.data.messageID !== expectedMessage) throw new HostError("DELIVERY_UNKNOWN"); admitted = true; }
      if (!admitted) continue; if (event.type === "session.next.step.started") next.assistant = event.data.assistantMessageID ?? null;
      if (event.type === "session.next.text.ended" && event.data.assistantMessageID === next.assistant) next.result = (next.result + (event.data.text ?? "")).slice(0, 16384);
      if (event.data.assistantMessageID === next.assistant && (event.type === "session.next.step.failed" || event.type === "session.next.step.ended" && ["stop", "end_turn", "end-turn"].includes(event.data.finish ?? ""))) { next.evidence = { ...row.evidence, phase: "terminal", outcome: event.type === "session.next.step.failed" ? "failed" : "completed", result: next.result, evidence_digest: hostDigest({ sessionID, message: expectedMessage, event }) }; this.config.model_broker?.lease.revoke(ticket.effect_id); break; }
    }
    this.persist(next); return next.evidence;
  }
  async close() { this.closed = true; clearInterval(this.timer); const child = this.child; if (child && child.exitCode === null && child.signalCode === null) { child.kill("SIGTERM"); await new Promise<void>(resolve => { const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000); child.once("exit", () => { clearTimeout(timer); resolve(); }); }); } }
}
