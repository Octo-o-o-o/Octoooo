// src/client/cache.ts
var SyncCache = class {
  epoch = 0;
  values = /* @__PURE__ */ new Map();
  pending = null;
  committedCursor = null;
  fingerprint = null;
  sequence = 0;
  begin() {
    this.invalidate();
    return this.epoch;
  }
  invalidate() {
    this.epoch += 1;
    this.values.clear();
    this.pending = null;
    this.committedCursor = null;
    this.fingerprint = null;
    this.sequence = 0;
  }
  get cursor() {
    return this.committedCursor;
  }
  list() {
    return [...this.values.values()];
  }
  acceptSnapshot(epoch, page) {
    if (epoch !== this.epoch || this.committedCursor !== null) return false;
    if (page.schema_version !== "1.2.0" || !Number.isSafeInteger(page.total) || page.total < 0 || !Number.isSafeInteger(page.offset) || page.offset < 0 || !Number.isSafeInteger(page.watermark) || page.watermark < 0 || Date.parse(page.expires_at) <= Date.now() || !Number.isFinite(Date.parse(page.expires_at))) return this.fail();
    if (this.pending === null) {
      if (page.offset !== 0) return this.fail();
      this.pending = { id: page.snapshot_id, authorization: page.authorization, total: page.total, watermark: page.watermark, items: [] };
    }
    const pending = this.pending;
    if (page.snapshot_id !== pending.id || page.authorization !== pending.authorization || page.total !== pending.total || page.watermark !== pending.watermark || page.offset !== pending.items.length || page.offset + page.items.length > page.total || (page.complete ? page.next_page !== null || !page.cursor : page.cursor !== null || !page.next_page || page.items.length === 0)) return this.fail();
    const keys = new Set(pending.items.map((item) => `${item.kind}:${item.id}`));
    for (const item of page.items) {
      const key = `${item.kind}:${item.id}`;
      if (!this.validItem(item) || keys.has(key)) return this.fail();
      keys.add(key);
      pending.items.push(structuredClone(item));
    }
    if (page.complete) {
      if (pending.items.length !== pending.total) return this.fail();
      this.values = new Map(pending.items.map((item) => [`${item.kind}:${item.id}`, item]));
      this.committedCursor = page.cursor;
      this.fingerprint = pending.authorization;
      this.sequence = pending.watermark;
      this.pending = null;
    }
    return true;
  }
  acceptDelta(epoch, requestedCursor, page) {
    if (epoch !== this.epoch || requestedCursor !== this.committedCursor) return false;
    if (page.schema_version !== "1.2.0" || page.authorization !== this.fingerprint || page.from !== this.sequence || !Number.isSafeInteger(page.through) || page.through < page.from || !page.cursor) return this.fail();
    const values = new Map(this.values);
    let previous = page.from;
    for (const change of page.changes) {
      if (!Number.isSafeInteger(change.sequence) || change.sequence <= previous || change.sequence > page.through || !["activity", "source", "usage"].includes(change.kind) || typeof change.id !== "string" || !["upsert", "remove"].includes(change.operation)) return this.fail();
      previous = change.sequence;
      const key = `${change.kind}:${change.id}`;
      if (change.operation === "remove") values.delete(key);
      else {
        const item = { kind: change.kind, id: change.id, value: change.value };
        if (!this.validItem(item)) return this.fail();
        values.set(key, structuredClone(item));
      }
    }
    this.values = values;
    this.sequence = page.through;
    this.committedCursor = page.cursor;
    return true;
  }
  validItem(item) {
    return ["activity", "source", "usage"].includes(item.kind) && typeof item.id === "string" && item.id.length > 0 && item.value !== null && typeof item.value === "object" && !Array.isArray(item.value);
  }
  fail() {
    this.invalidate();
    return false;
  }
};

// src/client/client.ts
var ClientFailure = class extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
  status;
};
var DeviceClient = class {
  cache = new SyncCache();
  identity = null;
  generation = 0;
  cacheEpoch = this.cache.begin();
  syncPending = null;
  base;
  fetcher;
  constructor(options) {
    this.base = new URL(options.baseUrl);
    if (this.base.username || this.base.password || this.base.pathname !== "/" || this.base.search || this.base.hash || this.base.protocol !== "https:" && !(this.base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname))) throw new Error("Gateway requires HTTPS or loopback");
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
  }
  url(path) {
    if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Relative API path required");
    const url = new URL(path, this.base);
    if (url.origin !== this.base.origin) throw new Error("Gateway origin mismatch");
    return url.href;
  }
  socketUrl() {
    return this.url("/ws").replace(/^http/u, "ws");
  }
  bind(identity) {
    if (identity?.id === this.identity?.id && identity?.token === this.identity?.token) return;
    this.identity = identity ? { ...identity } : null;
    this.invalidate();
  }
  invalidate() {
    this.generation++;
    this.cacheEpoch = this.cache.begin();
    this.syncPending = null;
  }
  headers() {
    if (!this.identity) throw new ClientFailure("Device is not paired", 401);
    return { Authorization: `Bearer ${this.identity.token}`, "X-Octo-Device-Id": this.identity.id, "Octoooo-Protocol-Version": "1.1.0" };
  }
  authMessage(protocol, capabilities) {
    if (!this.identity) throw new ClientFailure("Device is not paired", 401);
    return {
      type: "auth",
      device_id: this.identity.id,
      token: this.identity.token,
      ...protocol === "1.1.0" ? { protocol_version: protocol, capabilities } : {}
    };
  }
  pairingMessage(id, label, protocol, capabilities) {
    return {
      type: "pair.request",
      device_id: id,
      label,
      ...protocol === "1.1.0" ? { protocol_version: protocol, capabilities } : {}
    };
  }
  async request(path, options = {}) {
    const url = this.url(path);
    if (!/^\/v[12]\/(?:activities(?:[/?]|$)|quota(?:[/?]|$)|usage(?:[/?]|$)|source-observations(?:[/?]|$)|sync\/|agent-input\/|assistant\/)/u.test(new URL(url).pathname)) throw new Error("Not a device API");
    const generation = this.generation;
    const response = await this.fetcher(url, {
      ...options,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...this.headers() }
    });
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (response.status === 401 || response.status === 403 || response.status === 423) {
      this.invalidate();
      throw new ClientFailure("\u8BBE\u5907\u6388\u6743\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5", response.status);
    }
    const body = await response.json();
    if (generation !== this.generation) throw new ClientFailure("Obsolete device response", 0);
    if (!response.ok) {
      throw new ClientFailure(body.error ?? `HTTP ${response.status}`, response.status);
    }
    return body;
  }
  catalog() {
    return this.request("/v2/agent-input/catalog");
  }
  queue(session) {
    return this.request(`/v2/agent-input/queue?session_id=${encodeURIComponent(session)}`);
  }
  receipt(request) {
    return this.request(`/v2/agent-input/request?request_id=${encodeURIComponent(request)}`);
  }
  submit(input) {
    return this.request("/v2/agent-input/requests", { method: "POST", body: JSON.stringify(input) });
  }
  sync() {
    if (this.syncPending) return this.syncPending;
    const generation = this.generation;
    const pending = this.synchronize(generation).catch((error) => {
      if (generation === this.generation) this.invalidate();
      throw error;
    });
    this.syncPending = pending;
    void pending.finally(() => {
      if (generation === this.generation) this.syncPending = null;
    }).catch(() => {
    });
    return pending;
  }
  async synchronize(generation) {
    const epoch = this.cacheEpoch;
    if (this.cache.cursor) {
      try {
        for (; ; ) {
          const cursor = this.cache.cursor;
          const page = await this.request(`/v2/sync/delta?cursor=${encodeURIComponent(cursor)}`);
          if (generation !== this.generation || !this.cache.acceptDelta(epoch, cursor, page)) throw new ClientFailure("Invalid delta", 409);
          if (!page.has_more) return;
        }
      } catch (error) {
        if (generation !== this.generation || !(error instanceof ClientFailure) || error.status !== 409) throw error;
        this.cacheEpoch = this.cache.begin();
      }
    }
    let next = null;
    do {
      const page = await this.request(`/v2/sync/snapshot${next ? `?page=${encodeURIComponent(next)}` : ""}`);
      if (generation !== this.generation || !this.cache.acceptSnapshot(this.cacheEpoch, page)) throw new ClientFailure("Invalid snapshot", 409);
      next = page.next_page;
    } while (next);
  }
};
export {
  ClientFailure,
  DeviceClient,
  SyncCache
};
