import { HostError, type SnapshotPage, type TaskProjection, type TaskSubmission } from "@anyvia/contracts/host";

export interface ExecutionClientTransport { request<T>(path: string, input?: { method: "GET" | "POST"; body?: unknown }): Promise<T> }
export class ExecutionClient {
  constructor(private readonly transport: ExecutionClientTransport) {}
  directory(): Promise<{ nodes: Record<string, unknown>[]; instances: Record<string, unknown>[]; checkouts: Record<string, unknown>[]; profiles: Record<string, unknown>[] }> { return this.transport.request("/v1/execution/directory"); }
  submit(input: TaskSubmission): Promise<TaskProjection> { return this.transport.request("/v1/execution/tasks", { method: "POST", body: input }); }
  tasks(): Promise<TaskProjection[]> { return this.transport.request("/v1/execution/tasks"); }
  task(id: string): Promise<{ task: TaskProjection; result: string | null }> { return this.transport.request(`/v1/execution/tasks/${encodeURIComponent(id)}`); }
  snapshot(view: "all" | "recent" = "all"): Promise<{ snapshot_id: string; pages: number }> { return this.transport.request("/v1/execution/snapshots", { method: "POST", body: { view } }); }
  taskHistory(cursor: string | null = null): Promise<{ items: TaskProjection[]; next: string | null }> { return this.transport.request(`/v1/execution/tasks/page${cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`}`); }
  snapshotPage(id: string, page: number): Promise<SnapshotPage<TaskProjection>> { return this.transport.request(`/v1/execution/snapshots/${encodeURIComponent(id)}/pages/${page}`); }
  share(id: string, input: { recipient: string; history: boolean; artifacts: boolean; append: boolean; future?: boolean }): Promise<Record<string, unknown>> { return this.transport.request(`/v1/execution/tasks/${encodeURIComponent(id)}/share`, { method: "POST", body: input }); }
  workspace(id: string, input: { request_id: string; checkout_id: string; operation: "checkout_create" | "patch_export" }): Promise<{ recorded: true; request_id: string }> { return this.transport.request(`/v1/execution/tasks/${encodeURIComponent(id)}/workspace`, { method: "POST", body: input }); }
  beginProbe(node: string): Promise<{ nonce: string; expires_at: number }> { return this.transport.request(`/v1/execution/nodes/${encodeURIComponent(node)}/probe`, { method: "POST", body: {} }); }
  approveManifest(node: string, input: { digest: string; instance: Record<string, unknown>; checkout: Record<string, unknown> }): Promise<{ recorded: true }> { return this.transport.request(`/v1/execution/nodes/${encodeURIComponent(node)}/manifest`, { method: "POST", body: input }); }
  vault(): Promise<{ exists: boolean; locked: boolean; revision: string | null; generation: string | null }> { return this.transport.request("/v1/execution/vault"); }
  changeVault(operation: "lock" | "unlock" | "rotate", revision: string | null): Promise<unknown> { return this.transport.request(`/v1/execution/vault/${operation}`, { method: "POST", body: { revision } }); }
  allocations(): Promise<Record<string, unknown>[]> { return this.transport.request("/v1/execution/hosted/allocations"); }
  allocationOperation(id: string, operation: "stop" | "reconcile" | "ready", input: unknown): Promise<unknown> { return this.transport.request(`/v1/execution/hosted/allocations/${encodeURIComponent(id)}/${operation}`, { method: "POST", body: input }); }
  revokeShare(id: string): Promise<{ recorded: boolean }> { return this.transport.request(`/v1/execution/shares/${encodeURIComponent(id)}/revoke`, { method: "POST", body: {} }); }
  cancel(id: string): Promise<TaskProjection> { return this.transport.request(`/v1/execution/tasks/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} }); }
  approvals(): Promise<Record<string, unknown>[]> { return this.transport.request("/v1/execution/approvals"); }
  decide(input: { id: string; revision: string; request_revision: string; option_id: string }): Promise<Record<string, unknown>> { return this.transport.request(`/v1/execution/approvals/${encodeURIComponent(input.id)}/decide`, { method: "POST", body: input }); }
}
/** Keep the old projection until every authorized page has been checked. */
export class ExecutionSnapshotAssembler<T> {
  private pages = new Map<number, SnapshotPage<T>>();
  private installed: T[] = [];
  accept(page: SnapshotPage<T>, verifyDigest: (items: T[], digest: string) => boolean): { complete: boolean; cursor: string | null } {
    if (!Number.isSafeInteger(page.pages) || page.pages < 1 || page.pages > 1000 || !Number.isSafeInteger(page.page) || page.page < 0 || page.page >= page.pages || !verifyDigest(page.items, page.digest)) throw new HostError("INVALID_REQUEST");
    const first = this.pages.values().next().value as SnapshotPage<T> | undefined;
    if (first && ["snapshot_id", "stream_id", "stream_generation", "authorization_generation", "authority_id", "base_seq", "pages"].some(key => first[key as keyof SnapshotPage<T>] !== page[key as keyof SnapshotPage<T>])) { this.pages.clear(); throw new HostError("CURSOR_EXPIRED"); }
    const prior = this.pages.get(page.page); if (prior && prior.digest !== page.digest) { this.pages.clear(); throw new HostError("IDEMPOTENCY_CONFLICT"); }
    this.pages.set(page.page, page); if (this.pages.size < page.pages) return { complete: false, cursor: null };
    const items: T[] = []; for (let i = 0; i < page.pages; i++) items.push(...this.pages.get(i)!.items); this.installed = items; this.pages.clear(); return { complete: true, cursor: page.base_seq };
  }
  invalidate(): void { this.pages.clear(); this.installed = []; }
  value(): readonly T[] { return this.installed; }
}
