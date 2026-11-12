import { ClientFailure, createRequestId, type DeviceClient, type AgentInputTarget } from "./client.js";
import type { AgentCatalog, AgentMessageView, AgentQueue, AssistantReply } from "@anyvia/contracts/resources";
import type { SnapshotPage, SyncItem } from "./sync-types.js";

/** Local interaction budgets, NOT wire capabilities or an authorization grant. */
export interface OnDemandProfile {
  pageSize: number;
  summaryCharacters: number;
  displayLeaseMs: number;
}
export const pocketProfile: Readonly<OnDemandProfile> = Object.freeze({ pageSize: 16, summaryCharacters: 160, displayLeaseMs: 60_000 });
export interface OnDemandRecord {
  version: 1;
  binding: string;
  requestId: string;
  target: AgentInputTarget;
  phase: "uncertain" | "accepted";
  storageVersion: number;
  receiptRevision: number | null;
  resolvedSessionId: string | null;
  createdAt: number;
}
/** Implement replace as an atomic compare-and-swap (e.g. an IndexedDB transaction).
 * Keep old binding journals isolated; never clear an uncertain write on a network/auth failure. */
export interface OnDemandJournal {
  read(): Promise<OnDemandRecord | null>;
  replace(expected: OnDemandRecord | null, value: OnDemandRecord): Promise<void>;
}
export type OnDemandPhase = "idle" | "loading" | "sending" | "accepted" | "unknown" | "offline" | "failed" | "unauthorized";
export interface OnDemandState {
  phase: OnDemandPhase;
  error: string | null;
  catalog: AgentCatalog | null;
  receipt: AgentMessageView | null;
  queue: AgentQueue | null;
  answer: AssistantReply | null;
  items: SyncItem[];
  page: { offset: number; total: number; hasMore: boolean } | null;
  fetchedAt: number | null;
  stale: boolean;
  unchanged: boolean;
  record: OnDemandRecord | null;
}
const empty = (): OnDemandState => ({ phase: "idle", error: null, catalog: null, receipt: null, queue: null, answer: null,
  items: [], page: null, fetchedAt: null, stale: true, unchanged: false, record: null });
function recordValid(value: OnDemandRecord, binding: string): boolean {
  if (!value || value.version !== 1 || value.binding !== binding || !/^[a-f0-9-]{36}$/i.test(value.requestId)
    || !["uncertain", "accepted"].includes(value.phase) || !Number.isSafeInteger(value.createdAt) || value.createdAt < 0
    || !Number.isSafeInteger(value.storageVersion) || value.storageVersion < 1
    || !(value.receiptRevision === null || Number.isSafeInteger(value.receiptRevision) && value.receiptRevision >= 1)
    || !(value.resolvedSessionId === null || typeof value.resolvedSessionId === "string" && !!value.resolvedSessionId)) return false;
  const target = value.target;
  return !!target && (typeof target.session_id === "string" && !!target.session_id && target.project_id === undefined && target.workspace_revision === undefined
    || typeof target.project_id === "string" && !!target.project_id && typeof target.workspace_revision === "string" && !!target.workspace_revision && target.session_id === undefined);
}
export function shortResult(text: string, maxCharacters = 160): { text: string; truncated: boolean } {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 1 || maxCharacters > 2000) throw new Error("Invalid summary budget");
  // Code point safe: do not split UTF-16 surrogate pairs; this is an excerpt, not an AI summary.
  const chars = Array.from(text), truncated = chars.length > maxCharacters;
  return { text: chars.slice(0, maxCharacters).join("") + (truncated ? "…" : ""), truncated };
}

/** Owns one dedicated DeviceClient. No socket, polling, background fetch, automatic write retry or offline outbox. */
export class OnDemandClient {
  private state: OnDemandState = empty();
  private readonly listeners = new Set<() => void>();
  private generation = 0;
  private busy = false;
  private closed = false;
  private lease: ReturnType<typeof setTimeout> | undefined;
  private displayDeadline = 0;
  private displayMonotonicDeadline = 0;
  private snapshot: Pick<SnapshotPage, "snapshot_id" | "authorization" | "watermark" | "total" | "expires_at"> & { next: string | null; offset: number } | null = null;
  private readonly detach: () => void;
  private readonly detachInvalidation: () => void;
  readonly profile: Readonly<OnDemandProfile>;
  constructor(readonly device: DeviceClient, private readonly options: { binding: string; journal: OnDemandJournal; profile?: OnDemandProfile }) {
    this.profile = Object.freeze({ ...(options.profile ?? pocketProfile) });
    const { pageSize, summaryCharacters, displayLeaseMs } = this.profile;
    if (!options.binding || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 16 || !Number.isInteger(summaryCharacters)
      || summaryCharacters < 1 || summaryCharacters > 2000 || !Number.isInteger(displayLeaseMs) || displayLeaseMs < 1 || displayLeaseMs > 60_000) throw new Error("Invalid on-demand budgets");
    this.detachInvalidation = device.onInvalidation(reason => {
      this.generation++; this.busy = false; this.clearContent();
      if (reason === "identity") this.closed = true;
      this.update({ phase: reason === "identity" ? "unauthorized" : "idle" });
    });
    this.detach = device.onAuthorizationFailure(() => {
      this.generation++; this.busy = false; this.clearContent();
      this.update({ phase: "unauthorized", error: "authorization_changed" });
    });
  }
  getSnapshot = (): OnDemandState => this.state;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  private update(patch: Partial<OnDemandState>): void {
    this.state = { ...this.state, ...patch };
    if (this.state.record?.phase === "uncertain" && !["sending", "loading", "unauthorized"].includes(this.state.phase)) this.state = { ...this.state, phase: "unknown" };
    for (const listener of this.listeners) listener();
  }
  private requireDisplayLease(): void {
    if (this.state.stale || this.displayDeadline <= Date.now() || this.displayMonotonicDeadline <= performance.now()) {
      this.clearContent(); throw new ClientFailure("Refresh expired display content", 409);
    }
  }
  private clearContent(): void {
    clearTimeout(this.lease); this.snapshot = null; this.displayDeadline = 0; this.displayMonotonicDeadline = 0;
    this.update({ catalog: null, receipt: null, queue: null, answer: null, items: [], page: null, stale: true, unchanged: false });
  }
  /** A local timer erases display content, never refreshes it over the network. */
  private fresh(expiresAt?: number): void {
    const now = Date.now(), monotonic = performance.now();
    const duration = Math.min(this.profile.displayLeaseMs, expiresAt === undefined ? this.profile.displayLeaseMs : expiresAt - now);
    if (duration <= 0) throw new ClientFailure("Display lease expired", 409);
    // One small-device view at a time. A successful explicit read replaces old projections,
    // rather than renewing stale content from another resource or expiring the new result early.
    this.clearContent();
    this.displayDeadline = now + duration; this.displayMonotonicDeadline = monotonic + duration;
    this.update({ fetchedAt: now, stale: false });
    this.lease = setTimeout(() => this.clearContent(), duration);
  }
  private current(generation: number): boolean { return !this.closed && this.generation === generation; }
  private async operation(phase: "loading" | "sending", run: (generation: number) => Promise<void>): Promise<void> {
    if (this.closed || this.busy) throw new ClientFailure("Client is closed or busy", 409);
    this.busy = true; const generation = this.generation;
    this.update({ phase, error: null, unchanged: false });
    try { await run(generation); }
    catch (error) {
      try {
        const latest = await this.options.journal.read();
        if (this.current(generation) && latest && recordValid(latest, this.options.binding)) this.update({ record: latest });
      } catch { /* Storage failure must not discard the in-memory original request. */ }
      if (this.current(generation)) {
        const status = error instanceof ClientFailure ? error.status : 0;
        if ([401, 403, 409, 423, 502].includes(status)) this.clearContent();
        this.update({ phase: this.state.record?.phase === "uncertain" ? "unknown" : status === 0 ? "offline" : "failed",
          error: error instanceof Error ? error.message : "request_failed", stale: true });
      }
      throw error;
    } finally { if (this.current(generation)) this.busy = false; }
  }
  /** Local-only recovery. Calling this does not resend or even query the original request. */
  async restore(): Promise<void> {
    return this.operation("loading", async generation => {
      const record = await this.options.journal.read();
      if (!this.current(generation)) return;
      if (record && !recordValid(record, this.options.binding)) throw new ClientFailure("Journal binding or format mismatch; retained for reconciliation", 409);
      this.update({ record, phase: record ? record.phase === "uncertain" ? "unknown" : "accepted" : "idle" });
    });
  }
  async catalog(): Promise<void> {
    return this.operation("loading", async generation => {
      const catalog = await this.device.catalog(); if (!this.current(generation)) return;
      this.fresh(); this.update({ catalog, phase: "idle" });
    });
  }
  async submit(target: AgentInputTarget, text: string): Promise<void> {
    target = structuredClone(target);
    this.requireDisplayLease();
    if (!text.trim() || new TextEncoder().encode(text).length > 16384 || text.includes("\0")) throw new ClientFailure("Invalid draft", 400);
    const catalog = this.state.catalog;
    if (!catalog || this.state.stale || (target.session_id !== undefined
      ? !catalog.sessions.some(session => session.id === target.session_id && !session.paused)
      : !catalog.projects.some(project => project.id === target.project_id && project.workspace_revision === target.workspace_revision))) throw new ClientFailure("Refresh and select an authorized target", 409);
    return this.operation("sending", async generation => {
      const prior = await this.options.journal.read();
      if (!this.current(generation)) return;
      if (prior && (!recordValid(prior, this.options.binding) || prior.phase === "uncertain")) throw new ClientFailure("Original request requires reconciliation; not resent", 409);
      this.requireDisplayLease();
      const record: OnDemandRecord = { version: 1, binding: this.options.binding, requestId: createRequestId(), target, phase: "uncertain", storageVersion: (prior?.storageVersion ?? 0) + 1, receiptRevision: null, resolvedSessionId: null, createdAt: Date.now() };
      await this.options.journal.replace(prior, record);
      if (!this.current(generation)) return;
      this.update({ record });
      // Storage can outlive the displayed target's lease. Keep the original metadata,
      // but never issue a write using an expired target merely because CAS completed.
      this.requireDisplayLease();
      const receipt = await this.device.submit({ ...target, request_id: record.requestId, text });
      if (!this.current(generation)) return;
      await this.accept(record, receipt, generation);
    });
  }
  private async accept(record: OnDemandRecord, receipt: AgentMessageView, generation: number): Promise<void> {
    // The wire allows future strings; unfamiliar outcomes must retain the original-ID lock.
    const known = ["queued", "dispatching", "delivered", "completed", "cancelled", "expired", "failed"].includes(receipt.state);
    if (receipt.id !== record.requestId || (record.target.session_id !== undefined && receipt.session_id !== record.target.session_id)
      || (record.resolvedSessionId !== null && receipt.session_id !== record.resolvedSessionId)
      || (record.receiptRevision !== null && (receipt.revision < record.receiptRevision || receipt.revision === record.receiptRevision && record.phase === "uncertain" && known))) throw new ClientFailure("Receipt target/revision mismatch; outcome unknown", 502);
    if (record.target.project_id !== undefined && record.resolvedSessionId === null) {
      const catalog = await this.device.catalog();
      if (!this.current(generation)) return;
      if (!catalog.sessions.some(session => session.id === receipt.session_id && session.project_id === record.target.project_id)) throw new ClientFailure("New session project mismatch; outcome unknown", 502);
    }
    const accepted: OnDemandRecord = { ...record, phase: known ? "accepted" : "uncertain",
      storageVersion: record.storageVersion + 1, receiptRevision: receipt.revision, resolvedSessionId: receipt.session_id };
    await this.options.journal.replace(record, accepted);
    if (!this.current(generation)) return;
    this.fresh(); this.update({ record: accepted, receipt, phase: accepted.phase === "uncertain" ? "unknown" : "accepted" });
  }
  async reconcile(): Promise<void> {
    return this.operation("loading", async generation => {
      const record = await this.options.journal.read();
      if (!this.current(generation)) return;
      if (!record || !recordValid(record, this.options.binding)) throw new ClientFailure("No matching original request; journal retained", 409);
      this.update({ record });
      const receipt = await this.device.receipt(record.requestId);
      if (!this.current(generation)) return;
      await this.accept(record, receipt, generation);
    });
  }
  /** Existing server queue is bounded to its most recent 100 messages; retain only a small local tail. */
  async queue(sessionId: string): Promise<void> {
    return this.operation("loading", async generation => {
      const record = await this.options.journal.read();
      if (!this.current(generation)) return;
      if (record && !recordValid(record, this.options.binding)) throw new ClientFailure("Journal binding or format mismatch; retained for reconciliation", 409);
      if (record) this.update({ record });
      const queue = await this.device.queue(sessionId); if (!this.current(generation)) return;
      // A queue row is an authoritative receipt too. Persist new uncertainty before
      // showing it, even when that row falls outside the small displayed tail.
      const original = record && queue.messages.find(message => message.id === record.requestId);
      if (record && original) await this.accept(record, original, generation);
      if (!this.current(generation)) return;
      this.fresh(); this.update({ queue: { ...queue, messages: queue.messages.slice(-this.profile.pageSize) }, phase: "idle" });
    });
  }
  async query(text: string): Promise<void> {
    return this.operation("loading", async generation => {
      const answer = await this.device.assistantTurn({ conversation_id: createRequestId(), turn_id: createRequestId(), text });
      if (!this.current(generation)) return;
      this.fresh(); this.update({ answer, phase: "idle" });
    });
  }
  async refreshPage(): Promise<void> { return this.loadPage(false); }
  async nextPage(): Promise<void> { return this.loadPage(true); }
  private async loadPage(next: boolean): Promise<void> {
    if (next) this.requireDisplayLease();
    const previous = this.snapshot, previousKeys = new Set(this.state.items.map(item => `${item.kind}:${item.id}`));
    if (next && (!previous?.next || Date.parse(previous.expires_at) <= Date.now())) throw new ClientFailure("Refresh expired snapshot", 409);
    return this.operation("loading", async generation => {
      const page = await this.device.request<SnapshotPage>(`/v2/sync/snapshot?limit=${this.profile.pageSize}${next ? `&page=${encodeURIComponent(previous!.next!)}` : ""}`);
      if (!this.current(generation)) return;
      const offset = next ? previous!.offset : 0;
      const keys = new Set(page.items.map(item => `${item.kind}:${item.id}`));
      if (page.offset !== offset || page.items.length > this.profile.pageSize || keys.size !== page.items.length
        || page.offset + page.items.length > page.total || !Number.isFinite(Date.parse(page.expires_at)) || Date.parse(page.expires_at) <= Date.now()
        || (page.complete ? page.offset + page.items.length !== page.total || page.next_page !== null || !page.cursor : !page.next_page || page.cursor !== null || !page.items.length || page.offset + page.items.length >= page.total)
        || (next && page.items.some(item => previousKeys.has(`${item.kind}:${item.id}`)))
        || (next && (page.snapshot_id !== previous!.snapshot_id || page.authorization !== previous!.authorization || page.watermark !== previous!.watermark || page.total !== previous!.total || page.expires_at !== previous!.expires_at))) throw new ClientFailure("Invalid snapshot sequence", 502);
      const unchanged = this.state.page !== null && JSON.stringify(this.state.items) === JSON.stringify(page.items) && this.state.page.total === page.total;
      this.fresh(Date.parse(page.expires_at));
      this.snapshot = { snapshot_id: page.snapshot_id, authorization: page.authorization, watermark: page.watermark, total: page.total, expires_at: page.expires_at, next: page.next_page, offset: page.offset + page.items.length };
      this.update({ items: structuredClone(page.items), page: { offset: page.offset, total: page.total, hasMore: page.next_page !== null }, phase: "idle", unchanged });
      // Intentionally never retain page.cursor: a single page is not a complete replica.
    });
  }
  async markRead(activityId: string): Promise<void> {
    this.requireDisplayLease();
    if (!this.state.items.some(item => item.kind === "activity" && item.id === activityId) || this.state.stale) throw new ClientFailure("Refresh before marking read", 409);
    return this.operation("loading", async generation => {
      await this.device.request(`/v1/activities/${encodeURIComponent(activityId)}/read`, { method: "POST", body: "{}" });
      if (!this.current(generation)) return;
      // An old frozen snapshot must never restore the old unread state after this receipt.
      this.clearContent(); this.update({ phase: "idle" });
    });
  }
  /** Privacy/sleep clears content and cancels requests; never deletes the original operation journal. */
  sleep(): void { this.generation++; this.busy = false; this.device.invalidate(); this.clearContent(); this.update({ phase: "idle" }); }
  dispose(): void { this.sleep(); this.closed = true; this.detach(); this.detachInvalidation(); this.listeners.clear(); }
}

export { OnDemandAudio } from "./on-demand-audio.js";
