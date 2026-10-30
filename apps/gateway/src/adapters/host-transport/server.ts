import { executionRoutes } from "@anyvia/contracts/execution-routes";
import { hostFrames, HostFrameAssembler } from "@anyvia/contracts/host-frames";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { TLSSocket } from "node:tls";
import { WebSocketServer, WebSocket } from "ws";
import { HOST_LIMITS, HostError, decodeHostStats, type HostStats, parseHostBytes, type ExecutionTicket, type HostHandshake, type Receipt, type TaskSubmission, type NativeApproval, type ResourceVector } from "@anyvia/contracts/host";
import type { ExecutionTransactions } from "../../modules/execution/application/transactions.js";
import { auditedDecision } from "../../modules/execution/application/audited-decision.js";
import type { HostDirectory, HeartbeatRetirement } from "../../modules/execution/application/host-directory.js";
import type { CollaborationService } from "../../modules/execution/application/collaboration.js";
import type { TxScope } from "../../modules/execution/ports/database.js";
import type { HostDeliveryReader } from "./delivery.js";
import type { ExecutionVaults } from "../../modules/execution/application/vaults.js";
import type { ExecutionSources } from "../../modules/execution/application/sources.js";
import type { ArtifactService } from "../../modules/execution/application/artifacts.js";
import type { HostedLifecycleTransactions, AllocationRequest } from "../../modules/personal/application/hosted-lifecycle.js";
import type { HostedExecutionController } from "../hosted-execution/controller.js";
import { projection } from "../../modules/execution/application/transactions.js";
import type { ExecutionManagement } from "../../modules/execution/application/management.js";
import type { WorkspacePrerequisites } from "../../modules/personal/application/workspace-prerequisites.js";
import type { HostPrepareQueue } from "./prepare-queue.js";
import { preparationResult } from "./prepare-result.js";
import type { PasskeySessions } from "./passkey.js";
import type { RegistrationResponseJSON, AuthenticationResponseJSON } from "@simplewebauthn/server";
import type { EnrollmentService, EnrollmentProof } from "./enrollment.js";
import type { AuthenticatedSession, OidcSessions } from "./identity.js";
import type { IntegrationExecutionTransactions } from '../../modules/execution/application/integration-transactions.js';
import type { IntegrationCommands } from '../../modules/personal/application/integration-commands.js';
import type { IntegrationHistoryReceipt as IntegrationReceipt } from '@anyvia/contracts/integration-history';
import type {IntegrationHostDirectory} from '../../modules/execution/application/integration-host-directory.js';
import type {OriginalMemoryPrivateAuthority} from '../../modules/personal/ports/integration-memory-exchange.js';
import {decodeIntegrationMemoryPrivateRequest,decodeIntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OriginalIntegrationStrongAuthority} from '../../modules/personal/ports/integration-strong-exchange.js';
import {decodeIntegrationStrongRequest,decodeIntegrationStrongResponse} from '@anyvia/contracts/integration-strong-auth';

export interface CertifiedNode { tenant: string; node: string; generation: string; certificateThumbprint: string }
export interface ExecutionServerDependencies {
  /** Ordinary Personal Gateway admits all human commands through its original
   * application/BFF. This listener exposes only certified Host transport and
   * enrollment; standalone deployments retain their existing explicit API. */
  hostOnly?:boolean;
  integration?: { execution: IntegrationExecutionTransactions; commands: Pick<IntegrationCommands, 'finalOffer'|'reconcileReceipts'>;directory:IntegrationHostDirectory;memory?:OriginalMemoryPrivateAuthority;strongAuthentication?:OriginalIntegrationStrongAuthority };
  transactions: ExecutionTransactions; directory: HostDirectory; collaboration: CollaborationService; delivery: HostDeliveryReader;
  receiptWake?: (tenant: string) => void;
  vaults?: ExecutionVaults; sources?: ExecutionSources; artifacts?: ArtifactService; enrollment?: EnrollmentService; passkeys?: PasskeySessions; management?: ExecutionManagement; workspaces?: WorkspacePrerequisites;
  hosted?: { lifecycle: HostedLifecycleTransactions; controller: HostedExecutionController; accounts: string[] };
  sessions: Pick<OidcSessions, "authenticate" | "csrf" | "logout" | "rotate" | "begin" | "callback">;
  nodeIdentity(request: IncomingMessage): Promise<CertifiedNode>;
  resolveEffectActor(tenant: string, effect: string): Promise<string>;
  staticResponse?(request: IncomingMessage, response: ServerResponse): Promise<boolean>;
  now?: () => number;
  schedule?(tenant: string): void;
  controlFailure?(code: string, context?: { superseded_socket: boolean; kind: string; tenant: string; node: string; observed_at: number }): void;
  controlRetirement?(witness: HeartbeatRetirement & { tenant: string; kind: "heartbeat"; observed_at: number; confirmed_at: number }): void;
  prepareQueue?: HostPrepareQueue;
}
export const EXECUTION_HTTP_OPERATIONS = executionRoutes.map(route => ({ method: route[0], path: route[1], actor: route[3], effect: route[2] }));

/** Separate TLS/cookie control domain; local Owner/unlock routes are absent. */
export class ExecutionServer {
  readonly server: Server;
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: HOST_LIMITS.frameBytes, perMessageDeflate: false });
  private readonly connections = new Map<string, { socket: WebSocket; identity: CertifiedNode; epoch: string; stream: string; cursor: string }>();
  private readonly pollConnections = new Map<string, { identity: CertifiedNode; epoch: string; stream: string; cursor: string; prepares: Array<{ kind: "prepare"; request_id: string; draft: unknown }>; wake: (() => void) | null }>();
  private readonly preparing = new Map<string, { resolve(value: { attempt_id: string; binding_digest: string; prepared_at: number }): void; reject(error: Error): void; tenant: string; node: string; epoch: string; draft: ExecutionTicket; timer: NodeJS.Timeout }>();
  private readonly retiredPrepares = new Map<string, { tenant: string; node: string; epoch: string; draft: ExecutionTicket; until: number }>();
  private polling = false;
  private stopping = false;
  private readonly pumpingTenants = new Map<string, Promise<void>>();
  private readonly tenantScans = new Set<string>();
  private readonly forwardedPrepares = new Map<string, number>();
  private readonly nodeWakeups = new Map<string, Set<string>>();
  private readonly remotePrepareWaiters = new Map<string, Set<() => void>>();
  private nextConnectionScan = 0;
  private readonly sentWindows = new Map<string, { epoch: string; sequence: string; until: number }>();
  private deliveryCursor(connection: { identity: CertifiedNode; epoch: string; cursor: string }): string {
    const sent = this.sentWindows.get(`${connection.identity.tenant}:${connection.identity.node}`);
    return sent?.epoch === connection.epoch && sent.until > performance.now() && BigInt(sent.sequence) > BigInt(connection.cursor) ? sent.sequence : connection.cursor;
  }
  private sent(connection: { identity: CertifiedNode; epoch: string; cursor: string }, frames: Array<{ stream: { seq: string } }>): void {
    if (!frames.length) return;
    // A wire window suppresses only redundant polling until durable ACK or a
    // bounded retransmission deadline. It never commits ACK, admits an effect
    // or survives replacement of the authenticated connection.
    const key = `${connection.identity.tenant}:${connection.identity.node}`, prior = this.sentWindows.get(key), now = performance.now();
    const until = prior?.epoch === connection.epoch && BigInt(prior.sequence) > BigInt(connection.cursor) && prior.until > now ? prior.until : now + 1000;
    this.sentWindows.set(key, { epoch: connection.epoch, sequence: frames.at(-1)!.stream.seq, until });
  }
  wake(tenant: string, node: string | null): void { if (!node) return; for (const waiter of this.remotePrepareWaiters.get(`${tenant}:${node}`) ?? []) waiter(); const nodes = this.nodeWakeups.get(tenant) ?? new Set<string>(); nodes.add(node); this.nodeWakeups.set(tenant, nodes); void this.pump(); }
  private heartbeatTimer: NodeJS.Timeout | undefined;
  private heartbeatDrain: Promise<void> | undefined;
  private readonly heartbeatQueue = new Map<string, Map<string, { epoch: string; stats?: HostStats; waiters: Array<{ resolve(retirement?: HeartbeatRetirement): void; reject(error: Error): void }> }>>();
  private queuedHeartbeat(identity: CertifiedNode, epoch: string, stats?: unknown): Promise<HeartbeatRetirement | undefined> {
    const parsed = stats === undefined ? undefined : decodeHostStats(stats);
    return new Promise((resolve, reject) => { const group = this.heartbeatQueue.get(identity.tenant) ?? new Map<string, { epoch: string; stats?: HostStats; waiters: Array<{ resolve(retirement?: HeartbeatRetirement): void; reject(error: Error): void }> }>(); this.heartbeatQueue.set(identity.tenant, group); const old = group.get(identity.node); if (old && old.epoch !== epoch) { old.waiters.forEach(waiter => waiter.reject(new HostError("FENCE_STALE"))); group.delete(identity.node); } const entry = group.get(identity.node) ?? { epoch, waiters: [] }; if (entry.waiters.length >= 16 || group.size >= 512 && !group.has(identity.node)) { reject(new HostError("CAPACITY_EXHAUSTED")); return; } if (parsed) entry.stats = parsed; entry.waiters.push({ resolve, reject }); group.set(identity.node, entry); if (!this.heartbeatTimer) this.heartbeatTimer = setTimeout(() => { this.heartbeatTimer = undefined; void this.flushHeartbeats(); }, 100); });
  }
  private flushHeartbeats(): Promise<void> {
    return this.heartbeatDrain ??= (async () => {
      // One fleet heartbeat burst must not enqueue a hundred tenant writers
      // ahead of original task/receipt work. Keep every waiter and witness;
      // bounded workers admit them using fresh scope/time and the same original
      // transaction. A second flush joins this drain rather than multiplying it.
      const worker = async () => {
        for (;;) {
          const next = this.heartbeatQueue.entries().next().value; if (!next) return;
          const [tenant, group] = next; this.heartbeatQueue.delete(tenant);
          try { const result = await this.deps.directory.heartbeatBatch(this.scope(tenant, "hub-heartbeat-witness", null, true), [...group].map(([node, row]) => ({ node, epoch: row.epoch, ...(row.stats ? { stats: row.stats } : {}) }))); const accepted = new Set(result.accepted), retired = new Map(result.retired.map(witness => [witness.node, witness])); for (const [node, row] of group) row.waiters.forEach(waiter => accepted.has(node) ? waiter.resolve() : retired.has(node) ? waiter.resolve(retired.get(node)) : waiter.reject(new HostError("FENCE_STALE"))); }
          catch (error) { for (const row of group.values()) row.waiters.forEach(waiter => waiter.reject(error instanceof Error ? error : new HostError("AUTH_REVOKED"))); }
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
    })().finally(() => { this.heartbeatDrain = undefined; });
  }
  private timer: NodeJS.Timeout | undefined;
  private retirePrepare(id: string, value: { tenant: string; node: string; epoch: string; draft: ExecutionTicket }): void {
    if (this.retiredPrepares.size >= 8192) this.retiredPrepares.delete(this.retiredPrepares.keys().next().value!);
    this.retiredPrepares.set(id, { tenant: value.tenant, node: value.node, epoch: value.epoch, draft: value.draft, until: performance.now() + 75000 });
  }
  private async recordPreparation(identity: CertifiedNode, epoch: string, id: string, result: { attempt_id: string; binding_digest: string; prepared_at: number }): Promise<boolean> {
    const pending = this.preparing.get(id);
    if (pending) {
      if (pending.tenant !== identity.tenant || pending.node !== identity.node || pending.epoch !== epoch) throw new HostError("FENCE_STALE");
      const ready = preparationResult(pending.draft, result); clearTimeout(pending.timer); this.preparing.delete(id); this.retirePrepare(id,pending); pending.resolve(ready); return true;
    }
    const retired = this.retiredPrepares.get(id);
    if (retired && retired.until > performance.now() && retired.tenant === identity.tenant && retired.node === identity.node && retired.epoch === epoch) { preparationResult(retired.draft,result); return false; }
    if (this.deps.prepareQueue) return this.deps.prepareQueue.respond(identity.tenant,identity.node,epoch,id,result);
    throw new HostError("FENCE_STALE");
  }
  private readonly hub = randomUUID();
  constructor(options: { key: string | Buffer; cert: string | Buffer; ca: string | Buffer }, private readonly deps: ExecutionServerDependencies) {
    this.server = createServer({ ...options, minVersion: "TLSv1.3", requestCert: true, rejectUnauthorized: false }, (request, response) => { void this.http(request, response); });
    this.server.requestTimeout = 35000; this.server.headersTimeout = 10000; this.server.keepAliveTimeout = 60000;
    this.server.on("upgrade", (request, socket, head) => {
      if (new URL(request.url ?? "/", "https://localhost").pathname !== "/v1/execution/host/ws") { socket.destroy(); return; }
      void deps.nodeIdentity(request).then(identity => { if (!(request.socket instanceof TLSSocket) || !request.socket.authorized) throw new HostError("AUTH_REVOKED"); this.sockets.handleUpgrade(request, socket, head, ws => this.attach(ws, identity)); }, () => socket.destroy()).catch(() => socket.destroy());
    });
  }
  async start(host: string, port: number): Promise<{ host: string; port: number }> {
    await new Promise<void>((resolve, reject) => { this.server.once("error", reject); this.server.listen(port, host, () => { this.server.off("error", reject); resolve(); }); });
    this.timer = setInterval(() => { void this.pump(); }, 250); this.timer.unref(); const address = this.server.address(); if (!address || typeof address === "string") throw new Error("Missing listener"); return { host, port: address.port };
  }
  private scope(tenant: string, actor: string, device: string | null = null, service = false): TxScope { return { tenant, actor, device, service, requestId: randomUUID(), observedAt: (this.deps.now ?? Date.now)() }; }
  private async http(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader("cache-control", "no-store"); response.setHeader("x-content-type-options", "nosniff");
    try {
      const url = new URL(request.url ?? "/", "https://localhost"); const path = url.pathname;
      if (path === "/health") { this.json(response, 200, { ready: true, protocol: "anyvia.host/1" }); return; }
      if (path.startsWith("/v1/execution/host/")) { await this.hostHttp(request, response, url); return; }
      if(this.deps.hostOnly&&!(request.method==='POST'&&['/v1/execution/pairing/start','/v1/execution/pairing/poll','/v1/execution/pairing/status','/v1/execution/pairing/renew','/v1/execution/pairing/certificate/status'].includes(path)))throw new HostError('AUTH_REVOKED');
      const tenant = String(request.headers["x-anyvia-tenant"] ?? url.searchParams.get("tenant") ?? "");
      if (path.startsWith("/v1/execution/passkey/") && request.method === "POST") {
        if (!this.deps.passkeys) throw new HostError("CAPABILITY_UNVERIFIED"); const value = await body(request) as { tenant: string; device: string; id: string; token: string; response: unknown };
        if (path.endsWith("/register/options")) this.json(response, 200, await this.deps.passkeys.registrationOptions(value.tenant, value.device, value.token));
        else if (path.endsWith("/register/finish")) this.json(response, 200, await this.deps.passkeys.registrationFinish(value.tenant, value.id, value.response as RegistrationResponseJSON));
        else if (path.endsWith("/login/options")) this.json(response, 200, await this.deps.passkeys.loginOptions(value.tenant, value.device));
        else if (path.endsWith("/login/finish")) { const result = await this.deps.passkeys.loginFinish(value.tenant, value.id, value.response as AuthenticationResponseJSON); response.setHeader("set-cookie", `__Host-anyvia-session=${result.cookie}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900`); this.json(response, 200, { authenticated: true }); }
        else this.json(response, 404, { error: "not_found" }); return;
      }
      if(path==='/v1/execution/pairing/renew'&&request.method==='POST'){if(!this.deps.enrollment)throw new HostError('CAPABILITY_UNVERIFIED');this.json(response,200,await this.deps.enrollment.renewDurable(await body(request)));return;}
      if(path==='/v1/execution/pairing/certificate/status'&&request.method==='POST'){if(!this.deps.enrollment)throw new HostError('CAPABILITY_UNVERIFIED');this.json(response,200,await this.deps.enrollment.certificateRecoveryStatus(await body(request)));return;}
      if(path==='/v1/execution/pairing/status'&&request.method==='POST'){if(!this.deps.enrollment)throw new HostError('CAPABILITY_UNVERIFIED');this.json(response,200,await this.deps.enrollment.statusDurable(await body(request)));return;}
      if ((path === "/v1/execution/pairing/start" || path === "/v1/execution/pairing/poll") && request.method === "POST") { if (!this.deps.enrollment) throw new HostError("CAPABILITY_UNVERIFIED"); const proof = await body(request) as EnrollmentProof; this.json(response, 200, path.endsWith("/start") ? Object.hasOwn(proof,'format')?await this.deps.enrollment.startDurable(proof):await this.deps.enrollment.start(proof) : await this.deps.enrollment.poll(proof)); return; }
      if (path === "/v1/execution/login") { const started = await this.deps.sessions.begin(tenant, url.searchParams.get("device") ?? "", url.searchParams.get("invitation")); response.setHeader("set-cookie", `__Host-anyvia-login=${started.state_cookie}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`); response.writeHead(302, { location: started.url }); response.end(); return; }
      if (path === "/v1/execution/callback") { const result = await this.deps.sessions.callback(tenant, url.searchParams.get("state") ?? "", cookie(request, "__Host-anyvia-login"), url.searchParams.get("code") ?? ""); response.setHeader("set-cookie", `__Host-anyvia-session=${result.cookie}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900`); response.writeHead(302, { location: `/execution/?tenant=${encodeURIComponent(result.session.tenant)}` }); response.end(); return; }
      if (!path.startsWith("/v1/execution/")) { if (await this.deps.staticResponse?.(request, response)) return; this.json(response, 404, { error: "not_found" }); return; }
      const session = await this.deps.sessions.authenticate(tenant, cookie(request, "__Host-anyvia-session")); const scope = { ...this.scope(session.tenant, session.actor, session.device), session: { id: session.sessionId, generation: session.sessionGeneration ?? "1" } };
      if (request.method !== "GET") this.deps.sessions.csrf(session, String(request.headers["x-anyvia-csrf"] ?? ""), String(request.headers.origin ?? ""));
      if (path === "/v1/execution/session" && request.method === "GET") { this.json(response, 200, { actor: session.actor, tenant: session.tenant, csrf: session.csrf, strong_auth_at: session.strongAuthAt }); return; }
      if (path === "/v1/execution/manage/budgets" && request.method === "GET") { if (!this.deps.management) throw new HostError("CAPABILITY_UNVERIFIED"); this.json(response, 200, await this.deps.management.budgetStatus(scope)); return; }
      if (path.startsWith("/v1/execution/manage/") && request.method === "POST") { if (!this.deps.management || session.strongAuthAt > scope.observedAt || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED"); const value = await body(request); const m = this.deps.management;
        if (path.endsWith("/budgets")) this.json(response, 200, await m.budget(scope, value as Parameters<ExecutionManagement["budget"]>[1]));
        else if (path.endsWith("/profiles")) this.json(response, 200, await m.profile(scope, value as Parameters<ExecutionManagement["profile"]>[1]));
        else if (path.endsWith("/grants")) this.json(response, 200, await m.grant(scope, value as Parameters<ExecutionManagement["grant"]>[1]));
        else if (path.endsWith("/invitations")) this.json(response, 200, await m.invite(scope, value as Parameters<ExecutionManagement["invite"]>[1]));
        else if (path.endsWith("/space-members")) { const input = value as { id: string; members: string[] }; this.json(response, 200, await m.spaceMembers(scope, input.id, input.members)); }
        else this.json(response, 404, { error: "not_found" }); return;
      }
      if (path === "/v1/execution/pairing/approve" && request.method === "POST") { const input = await body(request) as { user_code: string; key_thumbprint: string; capacity: ResourceVector }; this.json(response, 200, await this.deps.directory.approvePairing(scope, input.user_code, input.key_thumbprint, input.capacity, session.strongAuthAt)); return; }
      if (path === "/v1/execution/snapshots" && request.method === "POST") { const value = await body(request) as { view?: "all" | "recent" }; if (!value || Object.keys(value).some(key => key !== "view")) throw new HostError("INVALID_REQUEST"); this.json(response, 201, await this.deps.collaboration.snapshot(scope, task => projection(task, scope.actor), value.view ?? "all")); return; }
      const snapshot = /^\/v1\/execution\/snapshots\/([^/]+)\/pages\/([0-9]+)$/.exec(path); if (snapshot && request.method === "GET") { this.json(response, 200, await this.deps.collaboration.snapshotPage(scope, snapshot[1]!, Number(snapshot[2]))); return; }
      if (path === "/v1/execution/delta" && request.method === "GET") { this.json(response, 200, await this.deps.collaboration.delta(scope, url.searchParams.get("stream") ?? "", url.searchParams.get("generation") ?? "", url.searchParams.get("cursor") ?? "0")); return; }
      const manifest = /^\/v1\/execution\/nodes\/([^/]+)\/manifest$/.exec(path); if (manifest && request.method === "POST") { if (session.strongAuthAt > scope.observedAt || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED"); await this.deps.directory.approveManifest(scope, manifest[1]!, await body(request) as Parameters<HostDirectory["approveManifest"]>[2]); this.json(response, 200, { recorded: true }); return; }
      const probe = /^\/v1\/execution\/nodes\/([^/]+)\/probe$/.exec(path); if (probe && request.method === "POST") { if (session.strongAuthAt > scope.observedAt || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED"); this.json(response, 200, await this.deps.directory.beginCapabilityProbe(scope, probe[1]!)); return; }
      if (path === "/v1/execution/vault" && request.method === "GET") { if (!this.deps.vaults) throw new HostError("CAPABILITY_UNVERIFIED"); this.json(response, 200, await this.deps.vaults.status(scope)); return; }
      const vaultAction = /^\/v1\/execution\/vault\/(unlock|lock|rotate)$/.exec(path); if (vaultAction && request.method === "POST") { if (!this.deps.vaults) throw new HostError("CAPABILITY_UNVERIFIED"); const value = await body(request) as { revision: string | null }; this.json(response, 200, await this.deps.vaults.change(scope, vaultAction[1] as "unlock" | "lock" | "rotate", value.revision, session.strongAuthAt)); return; }
      if (path === "/v1/execution/sources") { if (!this.deps.sources) throw new HostError("CAPABILITY_UNVERIFIED"); if (request.method === "GET") this.json(response, 200, await this.deps.sources.list(scope)); else if (request.method === "POST" && session.strongAuthAt + 300000 > scope.observedAt) this.json(response, 201, await this.deps.sources.create(scope, await body(request) as Parameters<ExecutionSources["create"]>[1])); else throw new HostError("AUTH_REVOKED"); return; }
      const consent = /^\/v1\/execution\/sources\/([^/]+)\/consent$/.exec(path), deletion = /^\/v1\/execution\/sources\/([^/]+)\/delete$/.exec(path);
      if ((consent || deletion) && request.method === "POST") { if (!this.deps.sources || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED"); const value = await body(request) as { revision: string; readers: string[]; recipients: string[]; trust_domains: string[] }; this.json(response, 200, consent ? await this.deps.sources.consent(scope, consent[1]!, value.revision, value) : await this.deps.collaboration.deleteSource(scope, deletion![1]!)); return; }
      if (path === "/v1/execution/directory" && request.method === "GET") { this.json(response, 200, await this.deps.transactions.directory(scope)); return; }
      if (path === "/v1/execution/view" && request.method === "GET") { const selection = url.searchParams.get("directory"); if (selection !== null && !["full","profiles"].includes(selection)) throw new HostError("INVALID_REQUEST"); const cursor = url.searchParams.has("stream") || url.searchParams.has("generation") || url.searchParams.has("cursor") ? { stream: url.searchParams.get("stream") ?? "", generation: url.searchParams.get("generation") ?? "", cursor: url.searchParams.get("cursor") ?? "0" } : undefined; this.json(response, 200, await this.deps.transactions.workspaceView(scope, cursor, selection === "profiles")); return; }
      const workspace = /^\/v1\/execution\/tasks\/([^/]+)\/workspace$/.exec(path);
      if (workspace && request.method === "POST") { if (!this.deps.workspaces || session.strongAuthAt > scope.observedAt || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED"); const result = await this.deps.workspaces.request(scope, workspace[1]!, await body(request) as Parameters<WorkspacePrerequisites["request"]>[2]); this.deps.schedule?.(scope.tenant); this.json(response, 202, result); return; }
      if (path === "/v1/execution/hosted/accounts" && request.method === "GET") { this.json(response, 200, { accounts: this.deps.hosted ? await this.deps.hosted.lifecycle.accounts(scope, this.deps.hosted.accounts) : [] }); return; }
      if (path === "/v1/execution/hosted/allocations" && request.method === "GET") { this.json(response, 200, this.deps.hosted ? await this.deps.hosted.lifecycle.list(scope) : []); return; }
      const allocationAction = /^\/v1\/execution\/hosted\/allocations\/([^/]+)\/(stop|reconcile|ready)$/.exec(path);
      if (allocationAction && request.method === "POST") {
        const hosted = this.deps.hosted; if (!hosted || session.strongAuthAt > scope.observedAt || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED");
        const value = await body(request); const id = allocationAction[1]!, action = allocationAction[2];
        this.json(response, 200, action === "stop" ? await hosted.lifecycle.requestStop(scope, id) : action === "ready" ? await hosted.lifecycle.attachReady(scope, id, value as Parameters<HostedLifecycleTransactions["attachReady"]>[2]) : await hosted.controller.execute(scope, id, "vm_create", true)); return;
      }
      if (path === "/v1/execution/hosted/allocations" && request.method === "POST") {
        const hosted = this.deps.hosted; if (!hosted || session.strongAuthAt + 300000 <= scope.observedAt) throw new HostError("CAPABILITY_UNVERIFIED"); const value = await body(request) as AllocationRequest; if (!hosted.accounts.includes(value.cloud_account)) throw new HostError("AUTH_REVOKED"); const allocation = await hosted.lifecycle.createIntent(scope, value); this.json(response, 201, await hosted.controller.execute(scope, allocation.id, "vm_create")); return;
      }
      if (path === "/v1/execution/tasks") {
        if (request.method === "GET") this.json(response, 200, await this.deps.transactions.listTasks(scope));
        else if (request.method === "POST") { const task = await this.deps.transactions.submitTask(scope, await body(request) as TaskSubmission); this.deps.schedule?.(scope.tenant); this.json(response, 201, task); } else this.json(response, 405, { error: "method_not_allowed" }); return;
      }
      if (path === "/v1/execution/tasks/page" && request.method === "GET") { this.json(response, 200, await this.deps.transactions.taskHistory(scope, url.searchParams.get("cursor"))); return; }
      const cancel = /^\/v1\/execution\/tasks\/([^/]+)\/cancel$/.exec(path); if (cancel && request.method === "POST") { this.json(response, 200, await this.deps.transactions.cancelTask(scope, decodeURIComponent(cancel[1]!))); return; }
      const detail = /^\/v1\/execution\/tasks\/([^/]+)$/.exec(path); if (detail && request.method === "GET") { this.json(response, 200, await this.deps.transactions.taskDetail(scope, detail[1]!)); return; }
      if (path === "/v1/execution/artifact-uploads" && request.method === "POST") { if (!this.deps.artifacts) throw new HostError("CAPABILITY_UNVERIFIED"); this.json(response, 201, await this.deps.artifacts.beginUpload(scope, await body(request) as Parameters<ArtifactService["beginUpload"]>[1])); return; }
      const chunk = /^\/v1\/execution\/artifact-uploads\/([^/]+)\/chunks\/([0-9]+)$/.exec(path); if (chunk && request.method === "POST") { if (!this.deps.artifacts || request.headers["content-type"] !== "application/octet-stream") throw new HostError("INVALID_REQUEST"); this.json(response, 200, await this.deps.artifacts.uploadChunk(scope, chunk[1]!, Number(chunk[2]), await binaryBody(request, 8388608), String(request.headers["x-anyvia-digest"] ?? ""))); return; }
      const finish = /^\/v1\/execution\/artifact-uploads\/([^/]+)\/commit$/.exec(path); if (finish && request.method === "POST") { if (!this.deps.artifacts) throw new HostError("CAPABILITY_UNVERIFIED"); this.json(response, 200, await this.deps.artifacts.finishUpload(scope, finish[1]!)); return; }
      const artifact = /^\/v1\/execution\/artifacts\/([^/]+)$/.exec(path); if (artifact && request.method === "GET") {
        if (!this.deps.artifacts) throw new HostError("CAPABILITY_UNVERIFIED"); let started = false; for await (const bytes of this.deps.artifacts.downloadChunks(scope, artifact[1]!)) { if (!started) { response.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment" }); started = true; } if (response.destroyed) break; if (!response.write(Buffer.from(bytes))) await new Promise<void>((resolve, reject) => { const done = () => { response.off("close", closed); resolve(); }; const closed = () => { response.off("drain", done); reject(new HostError("AUTH_REVOKED")); }; response.once("drain", done); response.once("close", closed); }); } response.end(); return;
      }
      if (path === "/v1/execution/approvals" && request.method === "GET") { this.json(response, 200, await this.deps.transactions.approvals(scope)); return; }
      const approval = /^\/v1\/execution\/approvals\/([^/]+)\/decide$/.exec(path); if (approval && request.method === "POST") { const value = await body(request) as { id: string; revision: string; request_revision: string; option_id: string }; if (value.id !== decodeURIComponent(approval[1]!)) throw new HostError("APPROVAL_STALE"); this.json(response, 200, await this.deps.transactions.decideApproval(scope, { ...value, strong_auth_at: session.strongAuthAt, human: true })); return; }
      const nodeAction = /^\/v1\/execution\/nodes\/([^/]+)\/(drain|resume|revoke)$/.exec(path); if (nodeAction && request.method === "POST") { if (nodeAction[2] === "revoke") await this.deps.directory.revoke(scope, nodeAction[1]!); else await this.deps.directory.manage(scope, nodeAction[1]!, nodeAction[2] as "drain" | "resume"); this.closeNode(session.tenant, nodeAction[1]!); this.json(response, 200, { recorded: true }); return; }
      const share = /^\/v1\/execution\/tasks\/([^/]+)\/share$/.exec(path); if (share && request.method === "POST") { const value = await body(request) as { recipient: string; history: boolean; artifacts: boolean; append: boolean; expires_at?: number; future?: boolean }; this.json(response, 200, await this.deps.collaboration.share(scope, share[1]!, value.recipient, value.history, value.artifacts, value.append, value.expires_at, value.future ?? false)); return; }
      const revokeShare = /^\/v1\/execution\/shares\/([^/]+)\/revoke$/.exec(path); if (revokeShare && request.method === "POST") { await this.deps.collaboration.revokeShare(scope, revokeShare[1]!); this.json(response, 200, { recorded: true }); return; }
      if (path === "/v1/execution/logout" && request.method === "POST") { await this.deps.sessions.logout(session); response.setHeader("set-cookie", "__Host-anyvia-session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"); this.json(response, 200, { revoked: true }); return; }
      if (path === "/v1/execution/refresh" && request.method === "POST") { const replacement = await this.deps.sessions.rotate(session, cookie(request, "__Host-anyvia-session")); response.setHeader("set-cookie", `__Host-anyvia-session=${replacement}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900`); this.json(response, 200, { rotated: true }); return; }
      this.json(response, 404, { error: "not_found" });
    } catch (error) { if (response.headersSent) { response.destroy(); return; } this.json(response, error instanceof HostError ? error.code === "AUTH_REVOKED" ? 403 : error.code === "INVALID_REQUEST" ? 400 : 409 : 503, { error: error instanceof HostError ? error.code : "temporarily_unavailable" }); }
  }
  private async hostHttp(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    if (!(request.socket instanceof TLSSocket) || !request.socket.authorized) throw new HostError("AUTH_REVOKED"); const identity = await this.deps.nodeIdentity(request); const scope = this.scope(identity.tenant, identity.node, null, true);
    if (url.pathname.startsWith('/v1/execution/host/integration/')) {
      const service = this.deps.integration; if (!service) throw new HostError('CAPABILITY_UNVERIFIED');
      if(url.pathname==='/v1/execution/host/integration/strong-authentication'&&request.method==='POST'){
        if(!service.strongAuthentication)throw new HostError('CAPABILITY_UNVERIFIED');
        const input=decodeIntegrationStrongRequest(await body(request)),epoch=String(request.headers['x-anyvia-epoch']??'');
        if(input.ownerMapping.remote.tenantId!==identity.tenant||input.ownerMapping.remote.hostId!==identity.node)throw new HostError('AUTH_REVOKED');
        await service.directory.strongTransport(scope,identity,epoch,input);
        const result=await service.strongAuthentication.authorize(input);await result.revalidate();
        if(!result.executionIdentity)throw new HostError('AUTH_REVOKED');
        const current=await this.deps.nodeIdentity(request);
        if(current.tenant!==identity.tenant||current.node!==identity.node||current.generation!==identity.generation||current.certificateThumbprint!==identity.certificateThumbprint)throw new HostError('AUTH_REVOKED');
        await service.directory.strongTransport(scope,current,epoch,input,result.executionIdentity);
        const bytes=JSON.stringify(decodeIntegrationStrongResponse(result.response));
        if(response.destroyed||response.writableEnded)throw new HostError('DELIVERY_UNKNOWN');
        result.assertCurrent();service.directory.strongTransportNow(scope,current,epoch,input,result.executionIdentity);
        response.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});response.end(bytes);return;
      }
      if(url.pathname==='/v1/execution/host/integration/memory-source'&&request.method==='POST'){
        if(!service.memory)throw new HostError('CAPABILITY_UNVERIFIED');
        const input=decodeIntegrationMemoryPrivateRequest(await body(request)),epoch=String(request.headers['x-anyvia-epoch']??'');
        if(input.tenantId!==identity.tenant||input.hostId!==identity.node)throw new HostError('AUTH_REVOKED');
        await service.directory.sourceTransport(scope,identity,epoch,input);
        const result=await service.memory.authorize(input);await result.revalidate();
        if(!result.executionIdentity)throw new HostError('AUTH_REVOKED');
        const current=await this.deps.nodeIdentity(request);
        if(current.tenant!==identity.tenant||current.node!==identity.node||current.generation!==identity.generation||current.certificateThumbprint!==identity.certificateThumbprint)throw new HostError('AUTH_REVOKED');
        await service.directory.sourceTransport(scope,current,epoch,input,result.executionIdentity);
        const bytes=JSON.stringify(decodeIntegrationMemoryPrivateResponse(result.response));
        if(response.destroyed||response.writableEnded)throw new HostError('DELIVERY_UNKNOWN');
        // The original Source journal is already durable. No await, generic
        // async callback or response construction follows the final guard.
        result.assertCurrent();
        service.directory.sourceTransportNow(scope,current,epoch,input,result.executionIdentity);
        response.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});response.end(bytes);return;
      }
      if(url.pathname==='/v1/execution/host/integration/hello'&&request.method==='POST'){this.json(response,200,await service.directory.hello(scope,identity,await body(request)));return;}
      if(url.pathname==='/v1/execution/host/integration/probe/challenge'&&request.method==='GET'){this.json(response,200,await service.directory.challenge(scope,identity));return;}
      if(url.pathname==='/v1/execution/host/integration/probe'&&request.method==='POST'){this.json(response,200,await service.directory.record(scope,identity,await body(request) as Parameters<IntegrationHostDirectory['record']>[2]));return;}
      if (url.pathname.endsWith('/receipt') && request.method === 'POST') {
        const value = await body(request) as { effectId: string; receipt: IntegrationReceipt };
        if (!value || Object.keys(value).sort().join(',') !== 'effectId,receipt') throw new HostError('INVALID_REQUEST');
        await service.execution.receipt(scope, identity.node, value.effectId, value.receipt);
        const accounting=await service.commands.reconcileReceipts(scope,identity.node);
        this.json(response, 200, { durable: true,personalAccounting:accounting }); return;
      }
      if (url.pathname.endsWith('/queries') && request.method === 'GET') { await service.commands.reconcileReceipts(scope,identity.node);this.json(response, 200, await service.execution.queries(scope, identity.node)); return; }
      if (url.pathname.endsWith('/offers') && request.method === 'GET') {
        await service.commands.reconcileReceipts(scope,identity.node);
        await this.deps.directory.heartbeat(scope, identity.node, String(request.headers['x-anyvia-epoch'] ?? ''));
        const offers = await service.execution.offer(scope, identity.node);
        if (!offers.length) this.json(response, 200, []);
        else service.commands.finalOffer(offers[0]!, () => { if (response.destroyed || response.writableEnded) throw new HostError('DELIVERY_UNKNOWN'); this.json(response, 200, offers); });
        return;
      }
      throw new HostError('INVALID_REQUEST');
    }
    if(this.deps.integration?.execution.hostPollingRestricted)throw new HostError('AUTH_REVOKED');
    if (url.pathname.endsWith("/hello") && request.method === "POST") { const hello = await body(request) as HostHandshake; const welcome = await this.deps.directory.connect(scope, identity, hello, this.hub); this.closeNode(identity.tenant, identity.node); this.pollConnections.set(`${identity.tenant}:${identity.node}`, { identity, epoch: welcome.connection_epoch, stream: welcome.stream_id, cursor: hello.cursor, prepares: [], wake: null }); this.json(response, 200, welcome); return; }
    if (url.pathname === "/v1/execution/host/probe/challenge" && request.method === "GET") { this.json(response, 200, await this.deps.directory.capabilityChallenge(scope, identity)); return; }
    if (url.pathname === "/v1/execution/host/probe" && request.method === "POST") { await this.deps.directory.recordCapabilityProbe(scope, identity, await body(request) as Parameters<HostDirectory["recordCapabilityProbe"]>[2]); this.json(response, 200, { recorded: true }); return; }
    if (url.pathname.endsWith("/approval-cleared") && request.method === "POST") { const value = await body(request) as { effect_id: string; task_id: string; cleared: Parameters<ExecutionTransactions["clearNativeApproval"]>[2] }; const actor = await this.deps.resolveEffectActor(identity.tenant, value.effect_id); await this.deps.transactions.clearNativeApproval(this.scope(identity.tenant, actor, null, true), value.task_id, value.cleared, identity.node, value.effect_id); this.json(response, 200, { recorded: true }); return; }
    if (url.pathname.endsWith("/rotate") && request.method === "POST") { if (!this.deps.enrollment) throw new HostError("CAPABILITY_UNVERIFIED"); const proof = await body(request) as EnrollmentProof; const next = await this.deps.enrollment.rotate(scope, identity.node, proof); this.closeNode(identity.tenant, identity.node); this.json(response, 200, next); return; }
    if (url.pathname.startsWith("/v1/execution/host/artifact-uploads") && request.method === "POST") {
      if (!this.deps.artifacts) throw new HostError("CAPABILITY_UNVERIFIED");
      const effect = String(request.headers["x-anyvia-effect"] ?? ""), actor = await this.deps.resolveEffectActor(identity.tenant, effect);
      const artifactScope = { ...this.scope(identity.tenant, actor, null, true), hostEvidence: { effect, node: identity.node, generation: identity.generation } };
      if (url.pathname === "/v1/execution/host/artifact-uploads") this.json(response, 200, await this.deps.artifacts.beginUpload(artifactScope, await body(request) as Parameters<ArtifactService["beginUpload"]>[1]));
      else { const chunk = /^\/v1\/execution\/host\/artifact-uploads\/([^/]+)\/chunks\/([0-9]+)$/.exec(url.pathname), commit = /^\/v1\/execution\/host\/artifact-uploads\/([^/]+)\/commit$/.exec(url.pathname);
        if (chunk && request.headers["content-type"] === "application/octet-stream") this.json(response, 200, await this.deps.artifacts.uploadChunk(artifactScope, chunk[1]!, Number(chunk[2]), await binaryBody(request, 8388608), String(request.headers["x-anyvia-digest"] ?? "")));
        else if (commit) this.json(response, 200, await this.deps.artifacts.finishUpload(artifactScope, commit[1]!)); else throw new HostError("INVALID_REQUEST");
      } return;
    }
    const epoch = String(request.headers["x-anyvia-epoch"] ?? "");
    if (url.pathname.endsWith("/poll") && request.method === "GET") {
      const rawStats = request.headers["x-anyvia-stats"]; if (rawStats !== undefined && (typeof rawStats !== "string" || rawStats.length > 4096)) throw new HostError("INVALID_REQUEST"); await this.deps.directory.heartbeat(scope, identity.node, epoch, typeof rawStats === "string" ? decodeHostStats(parseHostBytes(Buffer.from(rawStats, "base64url"))) : undefined); const stream = url.searchParams.get("stream") ?? "", cursor = url.searchParams.get("cursor") ?? "0";
      const connection = this.pollConnections.get(`${identity.tenant}:${identity.node}`); if (!connection || connection.epoch !== epoch || connection.stream !== stream) throw new HostError("FENCE_STALE"); connection.cursor = cursor;
      let result = await this.deps.delivery.poll(scope, identity.node, epoch, stream, cursor);
      if (!result.length && !connection.prepares.length) { await new Promise<void>(resolve => { const timeout = setTimeout(resolve, HOST_LIMITS.pollMs); connection.wake = () => { clearTimeout(timeout); connection.wake = null; resolve(); }; response.once("close", connection.wake); }); if (!response.destroyed) result = await this.deps.delivery.poll(this.scope(identity.tenant, identity.node, null, true), identity.node, epoch, stream, cursor); }
      const prepares = connection.prepares.splice(0); this.json(response, 200, [...prepares, ...result]); return;
    }
    if (url.pathname.endsWith("/receipt") && request.method === "POST") { const receipt = await body(request) as Receipt; const actor = await this.deps.resolveEffectActor(identity.tenant, receipt.effect_id); this.json(response, 200, await this.deps.transactions.applyNativeEvidence(this.scope(identity.tenant, actor, null, true), receipt, identity.node)); return; }
    if (url.pathname.endsWith("/receipts") && request.method === "POST") { const receipts = await body(request) as Receipt[]; if (!Array.isArray(receipts) || !receipts.length || receipts.length > 16) throw new HostError("INVALID_REQUEST"); const actor = await this.deps.resolveEffectActor(identity.tenant, receipts[0]!.effect_id); this.json(response, 200, await this.deps.transactions.applyNativeEvidence(this.scope(identity.tenant, actor, null, true), receipts, identity.node)); return; }
    if (url.pathname.endsWith("/ack") && request.method === "POST") { const value = await body(request) as { stream: string; seq: string }; await this.deps.delivery.acknowledge(scope, identity.node, epoch, value.stream, value.seq); this.json(response, 200, { durable: true }); return; }
    if (url.pathname.endsWith("/prepared") && request.method === "POST") { const value = await body(request) as { request_id: string; result: { attempt_id: string; binding_digest: string; prepared_at: number } }; const recorded = await this.recordPreparation(identity,epoch,value.request_id,value.result); this.json(response, 200, { recorded }); return; }
    if (url.pathname.endsWith("/approval") && request.method === "POST") { const value = await body(request) as { effect_id: string; task_id: string; approval: NativeApproval }; const actor = await this.deps.resolveEffectActor(identity.tenant, value.effect_id); await this.deps.transactions.recordNativeApproval(this.scope(identity.tenant, actor, null, true), value.task_id, value.approval, identity.node); this.json(response, 200, { recorded: true }); return; }
    await auditedDecision(this.deps.transactions.database, scope, [], "host.control", () => { throw new HostError("AUTH_REVOKED"); });
  }
  private attach(socket: WebSocket, identity: CertifiedNode): void {
    const assembler = new HostFrameAssembler();
    let active: { epoch: string; stream: string; cursor: string } | null = null; let serial = Promise.resolve(); let frameKind = "handshake", retired = false;
    socket.on("message", data => { const observedAt = (this.deps.now ?? Date.now)(); serial = serial.then(async () => {
      if (retired) return;
      const assembled = assembler.accept(Buffer.from(data.toString()), (this.deps.now ?? Date.now)()); if (assembled === null) return; const value = assembled as Record<string, unknown>;
      frameKind = String(value.kind ?? "handshake");
      if (!active) { const hello = value as unknown as HostHandshake; const welcome = await this.deps.directory.connect(this.scope(identity.tenant, identity.node, null, true), identity, hello, this.hub); this.closeNode(identity.tenant, identity.node); active = { epoch: welcome.connection_epoch, stream: welcome.stream_id, cursor: hello.cursor }; this.connections.set(`${identity.tenant}:${identity.node}`, { socket, identity, ...active }); socket.send(JSON.stringify({ kind: "welcome", ...welcome })); return; }
      if (value.connection_epoch !== active.epoch) throw new HostError("FENCE_STALE");
      if(this.deps.integration?.execution.hostPollingRestricted&&value.kind!=='heartbeat')throw new HostError('AUTH_REVOKED');
      if (value.kind === "heartbeat") { const witness = await this.queuedHeartbeat(identity, active.epoch, value.stats); if (witness) { retired = true; this.deps.controlRetirement?.({ ...witness, tenant: identity.tenant, kind: "heartbeat", observed_at: observedAt, confirmed_at: (this.deps.now ?? Date.now)() }); socket.close(4403, "authorization_changed"); } }
      else if (value.kind === "ack") { await this.deps.delivery.acknowledge(this.scope(identity.tenant, identity.node, null, true), identity.node, active.epoch, active.stream, String(value.seq)); if (BigInt(String(value.seq)) > BigInt(active.cursor)) active.cursor = String(value.seq); const connection = this.connections.get(`${identity.tenant}:${identity.node}`); if (connection?.socket === socket) { connection.cursor = active.cursor; const sent = this.sentWindows.get(`${identity.tenant}:${identity.node}`); if (sent?.epoch === active.epoch && BigInt(active.cursor) >= BigInt(sent.sequence)) this.sentWindows.delete(`${identity.tenant}:${identity.node}`); } }
      else if (value.kind === "prepare.result") await this.recordPreparation(identity,active.epoch,String(value.request_id),value.result as { attempt_id: string; binding_digest: string; prepared_at: number });
      else if (value.kind === "receipt") { const receipt = value.receipt as Receipt; const actor = await this.deps.resolveEffectActor(identity.tenant, receipt.effect_id); await this.deps.transactions.applyNativeEvidence(this.scope(identity.tenant, actor, null, true), receipt, identity.node); if (receipt.phase === "terminal") (this.deps.receiptWake ?? this.deps.schedule)?.(identity.tenant); socket.send(JSON.stringify({ kind: "receipt.ack", journal_seq: receipt.journal_seq })); }
      else if (value.kind === "receipt.batch") { const receipts = value.receipts as Receipt[]; if (!Array.isArray(receipts) || !receipts.length || receipts.length > 16) throw new HostError("INVALID_REQUEST"); const actor = await this.deps.resolveEffectActor(identity.tenant, receipts[0]!.effect_id); await this.deps.transactions.applyNativeEvidence(this.scope(identity.tenant, actor, null, true), receipts, identity.node); if (receipts.at(-1)!.phase === "terminal") (this.deps.receiptWake ?? this.deps.schedule)?.(identity.tenant); socket.send(JSON.stringify({ kind: "receipt.acks", journal_seqs: receipts.map(receipt => receipt.journal_seq) })); }
      else if (value.kind === "approval.cleared") { const actor = await this.deps.resolveEffectActor(identity.tenant, String(value.effect_id)); await this.deps.transactions.clearNativeApproval(this.scope(identity.tenant, actor, null, true), String(value.task_id), value.cleared as Parameters<ExecutionTransactions["clearNativeApproval"]>[2], identity.node, String(value.effect_id)); socket.send(JSON.stringify({ kind: "approval.ack", id: "clear:" + (value.cleared as { id: string; request_revision: string }).id + ":" + (value.cleared as { request_revision: string }).request_revision })); }
      else if (value.kind === "approval") { const native = value.approval as NativeApproval; const actor = await this.deps.resolveEffectActor(identity.tenant, String(value.effect_id)); await this.deps.transactions.recordNativeApproval(this.scope(identity.tenant, actor, null, true), String(value.task_id), native, identity.node); socket.send(JSON.stringify({ kind: "approval.ack", id: native.id })); }
    }).catch(error => { const current = this.connections.get(`${identity.tenant}:${identity.node}`); this.deps.controlFailure?.(error instanceof HostError ? error.code : typeof error?.code === "string" ? error.code : error instanceof Error ? error.name : "CONTROL_FAILURE", { superseded_socket: !!active && !!current && current.socket !== socket && current.epoch !== active.epoch, kind: frameKind, tenant: identity.tenant, node: identity.node, observed_at: observedAt }); socket.close(4403, "control_rejected"); }); });
    socket.on("close", () => { const id = `${identity.tenant}:${identity.node}`; if (this.connections.get(id)?.socket === socket) { this.connections.delete(id); this.sentWindows.delete(id); } });
  }
  async requestPrepare(tenant: string, node: string, draft: unknown): Promise<{ attempt_id: string; binding_digest: string; prepared_at: number }> {
    if(this.deps.integration?.execution.hostPollingRestricted)throw new HostError('AUTH_REVOKED');
    if (!this.connections.has(`${tenant}:${node}`) && !this.pollConnections.has(`${tenant}:${node}`) && this.deps.prepareQueue) {
      const id = await this.deps.prepareQueue.enqueue(tenant, node, draft as ExecutionTicket), until = performance.now() + 5000, key = `${tenant}:${node}`;
      while (performance.now() < until) {
        let release!: () => void; const signal = new Promise<void>(resolve => { release = resolve; });
        const waiters = this.remotePrepareWaiters.get(key) ?? new Set<() => void>(); waiters.add(release); this.remotePrepareWaiters.set(key, waiters);
        const timer = setTimeout(release, Math.min(1000, Math.max(1, until - performance.now())));
        try { const result = await this.deps.prepareQueue.result(tenant, id); if (result) return result; await signal; }
        finally { clearTimeout(timer); waiters.delete(release); if (!waiters.size) this.remotePrepareWaiters.delete(key); }
      }
      throw new HostError("NODE_UNAVAILABLE");
    }
    const connection = this.connections.get(`${tenant}:${node}`), poll = this.pollConnections.get(`${tenant}:${node}`); if (!connection && !poll || connection && connection.socket.bufferedAmount > HOST_LIMITS.bufferBytes || poll && poll.prepares.length >= HOST_LIMITS.inflight) return Promise.reject(new HostError("NODE_UNAVAILABLE")); const id = randomUUID(), epoch = connection?.epoch ?? poll!.epoch;
    return new Promise((resolve, reject) => { const timer = setTimeout(() => { this.preparing.delete(id); this.retirePrepare(id,{tenant,node,epoch,draft:draft as ExecutionTicket}); reject(new HostError("NODE_UNAVAILABLE")); }, 5000); this.preparing.set(id, { resolve, reject, tenant, node, epoch, draft: draft as ExecutionTicket, timer }); if (connection) for (const frame of hostFrames({ kind: "prepare", request_id: id, connection_epoch: epoch, draft }, randomUUID())) connection.socket.send(frame); else { poll!.prepares.push({ kind: "prepare", request_id: id, draft }); poll!.wake?.(); } });
  }
  hasLocalNode(tenant: string, node: string): boolean { return this.connections.get(`${tenant}:${node}`)?.socket.readyState === WebSocket.OPEN || this.pollConnections.has(`${tenant}:${node}`); }
  private async pump(): Promise<void> {
    if (this.polling || this.stopping) return;
    this.polling = true;
    const work: Promise<void>[] = [];
    try {
      const fullScan = performance.now() >= this.nextConnectionScan;
      if (fullScan) {
        this.nextConnectionScan = performance.now() + 1000;
        for (const connection of [...this.connections.values(), ...this.pollConnections.values()]) this.tenantScans.add(connection.identity.tenant);
      }
      for (const [id, expires] of this.forwardedPrepares) if (expires <= (this.deps.now ?? Date.now)()) this.forwardedPrepares.delete(id);
      for (const tenant of new Set([...this.nodeWakeups.keys(), ...this.tenantScans])) {
        if (this.pumpingTenants.has(tenant)) continue;
        const nodes = this.nodeWakeups.get(tenant) ?? new Set<string>(); this.nodeWakeups.delete(tenant);
        const scan = this.tenantScans.delete(tenant);
        const pending = this.pumpTenant(tenant, nodes, scan).finally(() => {
          this.pumpingTenants.delete(tenant);
          // Retain wakes arriving during this tenant's original reads. A slow
          // different tenant cannot hold them behind a fleet-wide barrier.
          if (!this.stopping && (this.nodeWakeups.has(tenant) || this.tenantScans.has(tenant))) queueMicrotask(() => { void this.pump(); });
        });
        this.pumpingTenants.set(tenant, pending); work.push(pending);
      }
    } finally { this.polling = false; }
    await Promise.allSettled(work);
  }
  private async pumpTenant(tenant: string, nodes: Set<string>, fullScan: boolean): Promise<void> {
    if(this.deps.integration?.execution.hostPollingRestricted)return;
    const connections = fullScan ? [...this.connections.values()].filter(value => value.identity.tenant === tenant) : [...nodes].map(node => this.connections.get(`${tenant}:${node}`)).filter((connection): connection is NonNullable<typeof connection> => !!connection);
    for (let offset = 0; offset < connections.length; offset += 512) {
      const group = connections.slice(offset, offset + 512); let windows: Awaited<ReturnType<HostDeliveryReader["windows"]>>;
      try { windows = await this.deps.delivery.windows(this.scope(tenant, "hub-lease-monitor", null, true), group.map(connection => ({ node: connection.identity.node, epoch: connection.epoch, stream: connection.stream, cursor: this.deliveryCursor(connection) })), !!this.deps.prepareQueue); }
      catch { for (const connection of group) connection.socket.close(1013, "authority_unavailable"); continue; }
      for (let first = 0; first < group.length; first += 4) {
        await Promise.allSettled(group.slice(first, first + 4).map(async (connection, index) => {
          const window = windows[first + index]!;
          if (!window.active) { connection.socket.close(4403, "authorization_changed"); return; }
          if (connection.socket.bufferedAmount > HOST_LIMITS.bufferBytes) return;
          for (const prepare of window.prepares) {
            if (this.forwardedPrepares.has(prepare.id)) continue;
            this.forwardedPrepares.set(prepare.id, Number(prepare.expires_at));
            for (const frame of hostFrames({ kind: "prepare", request_id: prepare.id, connection_epoch: connection.epoch, draft: prepare.draft }, randomUUID())) connection.socket.send(frame);
          }
          if (!window.pending) return;
          try {
            const frames = await this.deps.delivery.poll(this.scope(tenant, connection.identity.node, null, true), connection.identity.node, connection.epoch, connection.stream, this.deliveryCursor(connection)); this.sent(connection, frames);
            for (const frame of frames) for (const part of hostFrames(frame, randomUUID())) connection.socket.send(part);
          } catch { connection.socket.close(4403, "authorization_changed"); }
        }));
      }
    }
    const polls = [...this.pollConnections.values()].filter(value => value.identity.tenant === tenant && (fullScan || nodes.has(value.identity.node)));
    if (this.deps.prepareQueue) for (let offset = 0; offset < polls.length; offset += 512) {
      for (const row of await this.deps.prepareQueue.pending(tenant, polls.slice(offset, offset + 512).map(value => value.identity.node))) {
        const poll = this.pollConnections.get(`${tenant}:${row.node_id}`);
        if (this.forwardedPrepares.has(row.id) || !poll || poll.epoch !== row.epoch || poll.prepares.length >= HOST_LIMITS.inflight) continue;
        const command = { kind: "prepare" as const, request_id: row.id, connection_epoch: poll.epoch, draft: row.draft };
        this.forwardedPrepares.set(row.id, Number(row.expires_at)); poll.prepares.push(command); poll.wake?.();
      }
    }
    if (fullScan) await Promise.allSettled(polls.map(async connection => {
      if (!connection.wake) return;
      try { const frames = await this.deps.delivery.poll(this.scope(tenant, connection.identity.node, null, true), connection.identity.node, connection.epoch, connection.stream, connection.cursor); if (frames.length) connection.wake(); }
      catch { connection.wake?.(); }
    }));
  }
  closeNode(tenant: string, node: string): void { const id = `${tenant}:${node}`; this.sentWindows.delete(id); const old = this.connections.get(id); if (old) { this.connections.delete(id); old.socket.close(4403, "connection_replaced"); } const poll = this.pollConnections.get(id); if (poll) { poll.wake?.(); this.pollConnections.delete(id); } }
  private json(response: ServerResponse, status: number, value: unknown): void { if (response.destroyed || response.writableEnded) return; response.writeHead(status, { "content-type": "application/json; charset=utf-8" }); response.end(JSON.stringify(value)); }
  async stop(): Promise<void> { this.stopping = true; this.nodeWakeups.clear(); this.tenantScans.clear(); clearInterval(this.timer); clearTimeout(this.heartbeatTimer); await this.flushHeartbeats(); clearTimeout(this.heartbeatTimer); for (const poll of this.pollConnections.values()) poll.wake?.(); this.pollConnections.clear(); for (const value of this.preparing.values()) { clearTimeout(value.timer); value.reject(new HostError("NODE_UNAVAILABLE")); } this.preparing.clear(); this.retiredPrepares.clear(); await Promise.allSettled(this.pumpingTenants.values()); for (const c of this.connections.values()) c.socket.close(1001); this.connections.clear(); this.sentWindows.clear(); await new Promise<void>(resolve => this.server.close(() => resolve())); }
}
function cookie(request: IncomingMessage, name: string): string { const fields = String(request.headers.cookie ?? "").split(";").map(v => v.trim()).filter(v => v.startsWith(`${name}=`)); if (fields.length !== 1) throw new HostError("AUTH_REVOKED"); return fields[0]!.slice(name.length + 1); }
async function body(request: IncomingMessage): Promise<unknown> { if (!String(request.headers["content-type"] ?? "").startsWith("application/json")) throw new HostError("INVALID_REQUEST"); const chunks: Buffer[] = []; let size = 0; for await (const piece of request) { const chunk = Buffer.from(piece); size += chunk.length; if (size > HOST_LIMITS.messageBytes) throw new HostError("CAPACITY_EXHAUSTED"); chunks.push(chunk); } return parseHostBytes(Buffer.concat(chunks)); }
export function scopeFromSession(session: AuthenticatedSession, now = Date.now()): TxScope { return { tenant: session.tenant, actor: session.actor, device: session.device, service: false, requestId: randomUUID(), observedAt: now }; }

async function binaryBody(request: IncomingMessage, limit: number): Promise<Uint8Array> { const chunks: Buffer[] = []; let bytes = 0; for await (const chunk of request) { bytes += chunk.length; if (bytes > limit) throw new HostError("CAPACITY_EXHAUSTED"); chunks.push(Buffer.from(chunk)); } return Buffer.concat(chunks); }
