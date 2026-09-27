import { SyncCache } from "./cache.js";
import type { DeltaPage, SnapshotPage } from "./sync-types.js";
export { SyncCache } from "./cache.js";
export type { DeltaPage, SnapshotPage, SyncItem } from "./sync-types.js";

export class ClientFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export interface DeviceIdentity { id: string; token: string }
export interface ClientOptions { baseUrl: string; fetch?: typeof fetch }
export class DeviceClient {
  readonly cache = new SyncCache();
  private identity: DeviceIdentity | null = null;
  private generation = 0;
  private cacheEpoch = this.cache.begin();
  private syncPending: Promise<void> | null = null;
  private readonly base: URL;
  private readonly fetcher: typeof fetch;
  constructor(options: ClientOptions) {
    this.base = new URL(options.baseUrl);
    if (this.base.username || this.base.password || this.base.pathname !== "/" || this.base.search || this.base.hash ||
      (this.base.protocol !== "https:" && !(this.base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname)))) throw new Error("Gateway requires HTTPS or loopback");
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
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
    this.identity = identity ? { ...identity } : null; this.invalidate();
  }
  invalidate(): void { this.generation++; this.cacheEpoch = this.cache.begin(); this.syncPending = null; }
  headers(): Record<string, string> {
    if (!this.identity) throw new ClientFailure("Device is not paired", 401);
    return { Authorization: `Bearer ${this.identity.token}`, "X-Octo-Device-Id": this.identity.id, "Octoooo-Protocol-Version": "1.1.0" };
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
    if (!/^\/v[12]\/(?:activities(?:[/?]|$)|quota(?:[/?]|$)|usage(?:[/?]|$)|source-observations(?:[/?]|$)|sync\/|agent-input\/|assistant\/)/u.test(new URL(url).pathname)) throw new Error("Not a device API");
    const generation = this.generation;
    const response = await this.fetcher(url, { ...options, credentials: "omit", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json", ...this.headers() } });
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (response.status === 401 || response.status === 403 || response.status === 423) {
      this.invalidate();
      throw new ClientFailure("设备授权已失效，请重新连接", response.status);
    }
    const body = await response.json() as T & { error?: string };
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (!response.ok) {
      throw new ClientFailure(body.error ?? `HTTP ${response.status}`, response.status);
    }
    return body;
  }
  catalog<T = unknown>(): Promise<T> { return this.request<T>("/v2/agent-input/catalog"); }
  queue<T = unknown>(session: string): Promise<T> { return this.request<T>(`/v2/agent-input/queue?session_id=${encodeURIComponent(session)}`); }
  receipt<T = unknown>(request: string): Promise<T> { return this.request<T>(`/v2/agent-input/request?request_id=${encodeURIComponent(request)}`); }
  submit<T = unknown>(input: object): Promise<T> { return this.request<T>("/v2/agent-input/requests", { method: "POST", body: JSON.stringify(input) }); }
  sync(): Promise<void> {
    if (this.syncPending) return this.syncPending;
    const generation = this.generation;
    const pending = this.synchronize(generation).catch((error: unknown) => {
      if (generation === this.generation) this.invalidate();
      throw error;
    });
    this.syncPending = pending;
    void pending.finally(() => { if (generation === this.generation) this.syncPending = null; }).catch(() => {});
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
    do {
      const page: SnapshotPage = await this.request<SnapshotPage>(`/v2/sync/snapshot${next ? `?page=${encodeURIComponent(next)}` : ""}`);
      if (generation !== this.generation || !this.cache.acceptSnapshot(this.cacheEpoch, page)) throw new ClientFailure("Invalid snapshot", 409);
      next = page.next_page;
    } while (next);
  }
}
