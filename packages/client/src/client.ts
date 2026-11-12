export { createRequestId } from "./request-id.js";
export { PersonalArtifactClient } from "./personal-artifacts.js";
export type { DeviceArtifactReference } from "./personal-artifacts.js";
export { PersonalInputClient } from "./personal-input.js";
export type { PersonalInputBoundary, PersonalInputPermission, PersonalInputSubmission, PersonalInputReceipt } from "./personal-input.js";
import { validateContract, validDeviceHttpContract, validR6Contract, validConsumptionContract, validAssistantContract, validPresentationContract, validAgentInputContract } from "@anyvia/contracts/browser";
import type { Activity, ReplyRecord, EventEnvelope } from "@anyvia/contracts/types";
import type { AgentCatalog, AgentQueue, AgentMessageView, SourceObservation, UsageView, ConsumptionResponse, QuotaProjection, AssistantReply, AssistantActionResult } from "@anyvia/contracts/resources";
import { SyncCache } from "./cache.js";
import type { DeltaPage, SnapshotPage } from "./sync-types.js";
import type { DeviceTransport } from "./device-transport.js";
export { SyncCache } from "./cache.js";
export type { DeltaPage, SnapshotPage, SyncItem } from "./sync-types.js";

export class ClientFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export type AgentInputTarget = { session_id: string; project_id?: never; workspace_revision?: never }
  | { project_id: string; workspace_revision: string; session_id?: never };
export type AgentInputRequest = AgentInputTarget & { request_id: string; text: string };
export interface DeviceIdentity { id: string; token: string }
export interface ClientOptions { baseUrl: string; fetch?: typeof fetch; requestTimeoutMs?: number }
export class DeviceClient implements DeviceTransport {
  readonly cache = new SyncCache();
  private identity: DeviceIdentity | null = null;
  private generation = 0;
  private cacheEpoch = this.cache.begin();
  private syncPending: Promise<void> | null = null;
  private syncDirty = false;
  private syncSession: string | null = null;
  private readonly pageReceipts = new WeakMap<object, string>();
  enablePagedSync(session: string | null): void { this.syncSession = session; }
  private lifetime = new AbortController();
  private readonly base: URL;
  private readonly fetcher: typeof fetch;
  private readonly requestTimeoutMs: number;
  private readonly authorizationFailures = new Set<(status: number) => void>();
  private readonly invalidations = new Set<(reason: "identity" | "projection") => void>();
  onInvalidation(listener: (reason: "identity" | "projection") => void): () => void {
    this.invalidations.add(listener); return () => { this.invalidations.delete(listener); };
  }
  /** Share fail-closed invalidation with authenticated non-HTTP transports. Never grants access. */
  authorizationFailed(status: 401 | 403 | 423): void {
    this.invalidate(); for (const listener of this.authorizationFailures) listener(status);
  }
  onAuthorizationFailure(listener: (status: number) => void): () => void {
    this.authorizationFailures.add(listener); return () => { this.authorizationFailures.delete(listener); };
  }
  constructor(options: ClientOptions) {
    this.base = new URL(options.baseUrl);
    if (this.base.username || this.base.password || this.base.pathname !== "/" || this.base.search || this.base.hash ||
      (this.base.protocol !== "https:" && !(this.base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname)))) throw new Error("Gateway requires HTTPS or loopback");
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    if (!Number.isSafeInteger(this.requestTimeoutMs) || this.requestTimeoutMs < 1 || this.requestTimeoutMs > 300_000) throw new Error("Invalid request deadline");
  }
  url(path: string): string {
    if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Relative API path required");
    const url = new URL(path, this.base);
    if (url.origin !== this.base.origin) throw new Error("Gateway origin mismatch");
    return url.href;
  }
  socketUrl(): string { return this.url("/ws").replace(/^http/u, "ws"); }
  bind(identity: DeviceIdentity | null): void {
    if (identity?.id === this.identity?.id && identity?.token === this.identity?.token) return;
    this.identity = identity ? { ...identity } : null; this.invalidate("identity");
  }
  invalidate(reason: "identity" | "projection" = "projection"): void {
    this.syncSession = null;
    this.generation++; this.lifetime.abort(); this.lifetime = new AbortController();
    this.cacheEpoch = this.cache.begin(); this.syncPending = null; this.syncDirty = false;
    for (const listener of this.invalidations) listener(reason);
  }
  headers(): Record<string, string> {
    if (!this.identity) throw new ClientFailure("Device is not paired", 401);
    return { Authorization: `Bearer ${this.identity.token}`, "X-Octo-Device-Id": this.identity.id, "Octoooo-Protocol-Version": "1.1.0", ...(this.syncSession ? { "Octoooo-Sync-Session": this.syncSession } : {}) };
  }
  authMessage(protocol: string, capabilities: string[]): object {
    if (!this.identity) throw new ClientFailure("Device is not paired", 401);
    return { type: "auth", device_id: this.identity.id, token: this.identity.token,
      ...(protocol === "1.1.0" ? { protocol_version: protocol, capabilities } : {}) };
  }
  pairingMessage(id: string, label: string, protocol: string, capabilities: string[]): object {
    return { type: "pair.request", device_id: id, label,
      ...(protocol === "1.1.0" ? { protocol_version: protocol, capabilities } : {}) };
  }
  async request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
    const url = this.url(path);
    const personalInput = path === "/v3/device/personal/input" && options.method === "POST";
    const personalArtifacts = (options.method ?? "GET") === "GET" && /^\/v3\/device\/personal\/artifacts(?:\?grantId=[a-f0-9-]{36})?$/.test(path);
    if (!personalInput && !personalArtifacts && !/^\/v[12]\/(?:activities(?:[/?]|$)|replies(?:[/?]|$)|quota(?:[/?]|$)|usage(?:[/?]|$)|source-observations(?:[/?]|$)|sync\/|agent-input\/|assistant\/|consumption(?:[/?]|$)|presentation\/)/u.test(new URL(url).pathname)) throw new Error("Not a device API");
    const generation = this.generation;
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(this.requestTimeoutMs), ...(options.signal ? [options.signal] : [])]);
    const response = await this.fetcher(url, { ...options, credentials: "omit", cache: "no-store", redirect: "error",
      signal,
      headers: { "Content-Type": "application/json", "Octoooo-Consumption-Version": "1", ...this.headers() } });
    if (generation !== this.generation) { await response.body?.cancel(); throw new ClientFailure("Obsolete device response", 0); }
    if (response.status === 401 || response.status === 403 || response.status === 423) {
      await response.body?.cancel();
      if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
      this.authorizationFailed(response.status);
      throw new ClientFailure("设备授权已失效，请重新连接", response.status);
    }
    const body = await response.json() as T & { error?: string };
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (!response.ok) {
      throw new ClientFailure(body.error ?? `HTTP ${response.status}`, response.status);
    }
    const pathname = new URL(url).pathname;
    const contract = pathname === "/v2/sync/snapshot" ? "snapshot-page" : pathname === "/v2/sync/delta" ? "delta-page" : null;
    const method = (options.method ?? "GET").toUpperCase();
    const httpContract = personalArtifacts ? "personal-device-artifacts" : personalInput ? "personal-device-input" : pathname === "/v1/activities" ? "activities"
      : /^\/v1\/activities\/[0-9a-f-]{36}\/(read|dismiss)$/.test(pathname) ? "activity-result"
      : pathname === "/v1/quota" ? "quota" : pathname === "/v2/source-observations" ? "sources"
      : pathname === "/v2/usage" ? "usage"
      : (method === "PATCH" || method === "POST") && pathname === "/v2/presentation/preferences" ? "preferences-receipt"
      : method === "POST" && /^\/v2\/presentation\/speech-jobs\/[a-f0-9]{32}\/cancel$/.test(pathname) ? "cancel-receipt"
      : method === "POST" && /^\/v2\/presentation\/speech-jobs\/[a-f0-9]{32}\/playback$/.test(pathname) ? "playback-receipt"
      : /^\/v2\/presentation\/envelopes\/[a-f0-9]{32}$/.test(pathname) ? "energy-envelope" : null;
    const assistantKind = pathname === "/v1/assistant/turns" ? "reply" : pathname === "/v1/assistant/confirmations" ? "action-result" : null;
    if ((httpContract && !validDeviceHttpContract(httpContract, body)) || (assistantKind && !validAssistantContract(assistantKind, body)) || (pathname === "/v2/consumption" && !validConsumptionContract(body)) || (contract && !validR6Contract(contract, body))) {
      this.invalidate();
      throw new ClientFailure("Invalid Gateway response contract", 502);
    }
    if (httpContract === "activities" && !(body as unknown as { activities: unknown[] }).activities.every(activity => validateContract("activity", activity).valid)) {
      this.invalidate(); throw new ClientFailure("Invalid Gateway activity semantics", 502);
    }
    if (httpContract === "activity-result") {
      const result = body as unknown as { activity: Activity; event: EventEnvelope | null };
      const parts = pathname.split("/"), id = parts[3], status = parts[4] === "read" ? "read" : "dismissed";
      if (!validateContract("activity", result.activity).valid || (result.event !== null && !validateContract("event-envelope", result.event).valid) || result.activity.id !== id || result.activity.status !== status || (result.event !== null && (result.event.subject.id !== id || result.event.type !== `activity.${status}`))) {
        this.invalidate(); throw new ClientFailure("Activity receipt binding mismatch; outcome unknown", 502);
      }
    }
    if (pathname.startsWith("/v2/agent-input/")) {
      const kind = pathname.endsWith("/catalog") ? "catalog" : pathname.endsWith("/queue") ? "queue" : "message";
      if (!validAgentInputContract(kind, body)) { this.invalidate(); throw new ClientFailure("Invalid agent response contract; outcome unknown", 502); }
    }
    if (pathname.startsWith("/v2/presentation/")) {
      const method = (options.method ?? "GET").toUpperCase();
      const kind = method === "GET" && pathname.endsWith("/bootstrap") ? "bootstrap"
        : method === "GET" && pathname.endsWith("/preferences") ? "preferences"
        : method === "GET" && pathname.endsWith("/references") ? "references"
        : method === "GET" && pathname.endsWith("/speech-jobs") ? "jobs"
        : method === "GET" && pathname.endsWith("/manifest") ? "avatar-manifest"
        : method === "POST" && pathname.endsWith("/start") ? "start"
        : method === "POST" && pathname.endsWith("/renew") ? "renew"
        : (method === "POST" && /\/(previews|speech-jobs)$/.test(pathname)) || (method === "GET" && /\/speech-jobs\/[a-f0-9]{32}$/.test(pathname)) ? "job" : null;
      if (kind && !validPresentationContract(kind, body)) throw new ClientFailure("Invalid presentation response contract", 502);
    }
    if (pathname === "/v2/sync/snapshot" && this.syncSession && body && typeof body === "object") {
      const receipt = response.headers.get("Octoooo-Sync-Receipt");
      if (!receipt || receipt.length > 1024) throw new ClientFailure("Missing bound sync receipt", 502);
      this.pageReceipts.set(body, receipt);
    }
    return body;
  }
  async media(path: string, options: { type: "audio/wav" | "image/png" | "image/webp" | "application/octet-stream"; maxBytes: number; signal?: AbortSignal }): Promise<Blob> {
    const artifact = options.type === "application/octet-stream" && /^\/v3\/device\/personal\/artifacts\?grantId=[a-f0-9-]{36}&content=1$/.test(path);
    if ((!artifact && !/^\/v2\/presentation\/(?:audio\/[a-f0-9]{32}|avatars\/[a-f0-9]{32}\/assets\/[A-Za-z0-9._-]{1,64})$/.test(path))
      || !Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1 || options.maxBytes > 16777216) throw new ClientFailure("Invalid media request", 400);
    const generation = this.generation, signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(10000), ...(options.signal ? [options.signal] : [])]);
    const response = await this.fetcher(this.url(path), { credentials: "omit", cache: "no-store", redirect: "error", signal, headers: this.headers() });
    if (generation !== this.generation) { await response.body?.cancel(); throw new ClientFailure("Obsolete media response", 0); }
    if (response.status === 401 || response.status === 403 || response.status === 423) this.authorizationFailed(response.status);
    if (!response.ok) { await response.body?.cancel(); throw new ClientFailure(`Media HTTP ${response.status}`, response.status); }
    if (response.headers.get("content-type")?.split(";")[0] !== options.type || !response.body) { await response.body?.cancel(); throw new ClientFailure("Invalid media type", 502); }
    const reader = response.body.getReader(), parts: Uint8Array<ArrayBuffer>[] = []; let size = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (generation !== this.generation || signal.aborted) throw new ClientFailure("Obsolete media response", 0);
        if (next.done) break;
        size += next.value.length; if (size > options.maxBytes) throw new ClientFailure("Media exceeds budget", 502);
        parts.push(new Uint8Array(next.value));
      }
    } catch (error) { await reader.cancel(); throw error; } finally { reader.releaseLock(); }
    return new Blob(parts, { type: options.type });
  }
  async assistantTurn(input: { conversation_id: string; turn_id: string; text: string }): Promise<AssistantReply> {
    const reply = await this.request<AssistantReply>("/v1/assistant/turns", { method: "POST", body: JSON.stringify({ ...input, channel: "device" }) });
    if (reply.conversation_id !== input.conversation_id || reply.turn_id !== input.turn_id) throw new ClientFailure("Assistant response binding mismatch", 502);
    return reply;
  }
  async assistantConfirmation(input: { conversation_id: string; turn_id: string; confirmation_id: string; option: "confirm" | "cancel" }): Promise<AssistantActionResult> {
    const result = await this.request<AssistantActionResult>("/v1/assistant/confirmations", { method: "POST", body: JSON.stringify({ ...input, channel: "device" }) });
    if (result.conversation_id !== input.conversation_id || result.turn_id !== input.turn_id || result.confirmation_id !== input.confirmation_id) throw new ClientFailure("Assistant confirmation binding mismatch; outcome unknown", 502);
    return result;
  }
  consumption(days: 7 | 30 | 90 = 30): Promise<ConsumptionResponse> { return this.request(`/v2/consumption?days=${days}`); }
  async health(): Promise<{ status: string; version: string }> {
    const response = await this.fetcher(this.url("/health"), { credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
    const value = await response.json() as { status?: unknown; version?: unknown };
    if (!response.ok || typeof value?.status !== "string" || typeof value.version !== "string") throw new ClientFailure("Invalid Gateway health response", response.status || 502);
    return { status: value.status, version: value.version };
  }
  async quota(): Promise<QuotaProjection> {
    const value = await this.request<{ quota: QuotaProjection }>("/v1/quota", { signal: AbortSignal.timeout(8000) });
    if (!value || !validateContract("quota", value.quota).valid) throw new ClientFailure("Invalid quota projection", 502);
    return value.quota;
  }
  activities(history = false): Promise<{ activities: Activity[] }> { return this.request(`/v1/activities${history ? "?scope=history" : ""}`); }
  async reply(input: { text: string; request_id: string; activity_id?: string }): Promise<{ reply: ReplyRecord; event: EventEnvelope | null; destination: "test-inbox" }> {
    const value = await this.request<{ reply?: ReplyRecord; event?: EventEnvelope | null; destination?: string }>("/v1/replies", { method: "POST", body: JSON.stringify(input) });
    const reply = value?.reply;
    if (!reply || typeof reply.id !== "string" || typeof reply.correlation_id !== "string" || !Number.isFinite(Date.parse(reply.created_at))
      || reply.device_id !== this.identity?.id || reply.request_id !== input.request_id || reply.text !== input.text || reply.activity_id !== (input.activity_id ?? null)
      || value.destination !== "test-inbox" || (value.event !== null && (!validateContract("event-envelope", value.event).valid || value.event?.type !== "reply.received" || value.event.subject.id !== reply.id || value.event.correlation_id !== reply.correlation_id))) {
      throw new ClientFailure("Invalid reply receipt; delivery remains unknown", 502);
    }
    return { reply, event: value.event ?? null, destination: "test-inbox" };
  }
  sources(): Promise<{ observations: SourceObservation[]; granted: boolean }> { return this.request("/v2/source-observations"); }
  usage(): Promise<{ facts: UsageView[]; health: [] }> { return this.request("/v2/usage"); }
  catalog(): Promise<AgentCatalog> { return this.request<AgentCatalog>("/v2/agent-input/catalog"); }
  async queue(session: string): Promise<AgentQueue> {
    const queue = await this.request<AgentQueue>(`/v2/agent-input/queue?session_id=${encodeURIComponent(session)}`);
    if (queue.session.id !== session || queue.messages.some(message => message.session_id !== session)) throw new ClientFailure("Agent queue binding mismatch", 502);
    return queue;
  }
  async receipt(request: string): Promise<AgentMessageView> {
    const message = await this.request<AgentMessageView>(`/v2/agent-input/request?request_id=${encodeURIComponent(request)}`);
    if (message.id !== request) throw new ClientFailure("Agent receipt binding mismatch; outcome unknown", 502);
    return message;
  }
  async submit(input: AgentInputRequest): Promise<AgentMessageView> {
    input = structuredClone(input);
    const generation = this.generation;
    const { request_id, session_id } = input;
    if (!!input.project_id === !!session_id || (input.project_id && !input.workspace_revision)) throw new ClientFailure("Explicit project revision or session required", 400);
    const message = await this.request<AgentMessageView>("/v2/agent-input/requests", { method: "POST", body: JSON.stringify(input) });
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (message.id !== request_id || (session_id !== undefined && message.session_id !== session_id) || message.text !== input.text) {
      this.invalidate();
      throw new ClientFailure("Agent submission binding mismatch; outcome unknown", 502);
    }
    if (input.project_id !== undefined) {
      const catalog = await this.catalog();
      if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
      if (!catalog.sessions.some(session => session.id === message.session_id && session.project_id === input.project_id)) {
        this.invalidate(); throw new ClientFailure("Agent project binding mismatch; outcome unknown", 502);
      }
    }
    return message;
  }
  sync(): Promise<void> {
    if (this.syncPending) { this.syncDirty = true; return this.syncPending; }
    const generation = this.generation;
    const pending = (async () => {
      try {
        do {
          this.syncDirty = false;
          await this.synchronize(generation);
        } while (generation === this.generation && this.syncDirty);
      } finally { if (generation === this.generation) this.syncPending = null; }
    })().catch((error: unknown) => {
      if (generation === this.generation) this.invalidate();
      throw error;
    });
    this.syncPending = pending;
    return pending;
  }
  private async synchronize(generation: number): Promise<void> {
    const epoch = this.cacheEpoch;
    if (this.cache.cursor) {
      try {
        for (;;) {
          const cursor = this.cache.cursor!;
          const page = await this.request<DeltaPage>(`/v2/sync/delta?cursor=${encodeURIComponent(cursor)}`);
          if (generation !== this.generation || !this.cache.acceptDelta(epoch, cursor, page)) throw new ClientFailure("Invalid delta", 409);
          if (!page.has_more) return;
        }
      } catch (error) {
        if (generation !== this.generation || !(error instanceof ClientFailure) || error.status !== 409) throw error;
        this.cacheEpoch = this.cache.begin();
      }
    }
    let next: string | null = null;
    const receipts: string[] = [];
    do {
      const page: SnapshotPage = await this.request<SnapshotPage>(`/v2/sync/snapshot${next ? `?page=${encodeURIComponent(next)}` : ""}`);
      if (generation !== this.generation || !this.cache.acceptSnapshot(this.cacheEpoch, page)) throw new ClientFailure("Invalid snapshot", 409);
      const receipt = this.pageReceipts.get(page); if (receipt) receipts.push(receipt);
      next = page.next_page;
    } while (next);
    // A completed cache generation has received these pages. Never acknowledge partial/late snapshots.
    for (let offset = 0; offset < receipts.length; offset += 20) {
      if (generation !== this.generation) throw new ClientFailure("Obsolete sync receipt", 0);
      const batch = receipts.slice(offset, offset + 20);
      const result = await this.request<{ received: number }>("/v2/sync/received", { method: "POST", body: JSON.stringify({ receipts: batch }) });
      if (result.received !== batch.length) throw new ClientFailure("Invalid sync receipt response", 502);
    }
    if (receipts.length) this.syncDirty = true; // One finite delta pass observes delivery changes, even without a push.

  }
}
