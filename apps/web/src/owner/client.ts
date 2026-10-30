import { ownerResponseContract, validOwnerResponse } from "./response-policy.js";
import { ownerResponseValidator } from "./response-validator.js";
import { t } from "../shared/i18n.js";
import { validConsumptionContract } from "@anyvia/contracts/browser";
import { gatewayEndpoint } from "../shared/endpoint.js";
/** Owner credentials never enter the public Device SDK or localStorage. */
export class OwnerClient {
  readonly base: string;
  private token = "";
  private generation = 0;
  private readonly streams = new Set<AbortController>();
  private readonly invalidated = new Set<() => void>();
  onInvalidated(listener: () => void): () => void { this.invalidated.add(listener); return () => { this.invalidated.delete(listener); }; }
  constructor(base: string) { this.base = gatewayEndpoint(base); }
  bind(token: string): void { for (const stream of this.streams) stream.abort(); this.streams.clear(); this.token = token; this.generation++; }
  async request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
    // Freeze the routing/body/header choices before waiting for a feature's validator.
    options = { ...options, headers: new Headers(options.headers), ...(options.body instanceof Uint8Array ? { body: options.body.slice() } : {}) };
    const url = new URL(path, this.base);
    const kind = ownerResponseContract((options.method ?? "GET").toUpperCase(), url.pathname);
    if (!kind) throw new Error("Not an owner API");
    if (url.origin !== this.base || !this.token) throw new Error(t("owner.client.message001"));
    const mandateSession=url.pathname==="/v3/owner/personal/mandate-preview"||(url.pathname==="/v3/owner/personal/mandate-actions"&&typeof options.body==="string"&&(JSON.parse(options.body) as {action?:unknown}).action==="activate");
    const humanSession=["decision-session","decision-auth","human-actions"].some(name=>url.pathname==="/v3/owner/personal/"+name)||url.pathname==='/v3/owner/personal/execution'&&(options.method??'GET')==='POST';
    if((humanSession||mandateSession)&&url.origin!==window.location.origin)throw new Error("本人回应会话需在与节点相同来源的页面打开");
    const generation = this.generation, active = new AbortController();
    this.streams.add(active);
    const signal = AbortSignal.any([options.signal ?? AbortSignal.timeout(15000), active.signal]);
    try {
      signal.throwIfAborted();
      const validate = kind === "consumption" ? validConsumptionContract : await ownerResponseValidator(kind, signal);
      if (generation !== this.generation) throw new Error(t("owner.client.message002"));
      signal.throwIfAborted();
      const boundaryHeader = new Headers(options.headers).get("X-Anyvia-Personal-Boundary");
      const response = await fetch(url, { ...options, signal, redirect: "error", credentials: (humanSession||mandateSession)?"same-origin":"omit", cache: "no-store", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": options.body instanceof Uint8Array || options.body instanceof Blob ? "application/octet-stream" : "application/json", "Octoooo-Protocol-Version": "1.1.0", "Octoooo-Consumption-Version": "1", ...(boundaryHeader === null ? {} : { "X-Anyvia-Personal-Boundary": boundaryHeader }) } });
      if (generation !== this.generation) throw new Error(t("owner.client.message002"));
      if ([401, 403].includes(response.status)) { this.bind(""); for (const listener of this.invalidated) listener(); throw new Error(t("owner.client.message003")); }
      let body: unknown;
      try { body = await response.json(); }
      catch (error) {
        // User/navigation cancellation and deadlines are not an invalid server contract.
        if (signal.aborted) throw error;
        if (generation === this.generation) { this.bind(""); for (const listener of this.invalidated) listener(); }
        throw new Error(t("owner.client.invalidContract"), { cause: error });
      }
      if (generation !== this.generation) throw new Error(t("owner.client.message004"));
      signal.throwIfAborted();
      if (!response.ok) throw new Error(body !== null && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
      const valid = kind === "consumption" ? validate(body) : await validOwnerResponse(kind, url.pathname, body, options.body, validate);
      if (generation !== this.generation) throw new Error(t("owner.client.message004"));
      signal.throwIfAborted();
      if (!valid) {
        this.bind(""); for (const listener of this.invalidated) listener();
        throw new Error(t("owner.client.invalidContract"));
      }
      return body as T;
    } finally { this.streams.delete(active); }
  }

  async downloadAttachment(path: string, options: { signal: AbortSignal }): Promise<Response> {
    return this.downloadBinary(path, "/v3/owner/personal/attachment-content", options);
  }
  async downloadPersonalExport(path: string, options: { signal: AbortSignal }): Promise<Response> {
    return this.downloadBinary(path, "/v3/owner/personal/export-content", options);
  }
  /** Only the two named binary routes can carry these credentials; every chunk checks identity. */
  private async downloadBinary(path: string, expectedPath: string, options: { signal: AbortSignal }): Promise<Response> {
    const url = new URL(path, this.base), generation = this.generation;
    if (url.origin !== this.base || url.pathname !== expectedPath || !this.token) throw new Error(t("owner.client.message001"));
    const active = new AbortController(); this.streams.add(active);
    const signal = AbortSignal.any([options.signal, active.signal]);
    const finish = () => { this.streams.delete(active); signal.removeEventListener("abort", finish); };
    signal.addEventListener("abort", finish, { once: true });
    let response: Response;
    try { response = await fetch(url, { signal, redirect: "error", credentials: "omit", cache: "no-store",
      headers: { Authorization: `Bearer ${this.token}`, "Octoooo-Protocol-Version": "1.1.0" } }); }
    catch (error) { finish(); throw error; }
    if (generation !== this.generation) { finish(); await response.body?.cancel(); throw new Error(t("owner.client.message002")); }
    if ([401, 403].includes(response.status)) {
      // Invalidate this identity before awaiting transport cleanup, which may outlive a rebind.
      this.bind(""); for (const listener of this.invalidated) listener();
      await response.body?.cancel().catch(() => undefined); throw new Error(t("owner.client.message003"));
    }
    if (!response.ok) {
      let error: unknown;
      try { error = await response.json(); }
      catch { /* No successful binary response is inferred from an error body. */ }
      finally { finish(); }
      if (generation !== this.generation || signal.aborted) throw new Error(t("owner.client.message002"));
      throw new Error(error !== null && typeof error === "object" && "error" in error && typeof error.error === "string" ? error.error : `HTTP ${response.status}`);
    }
    if (!response.body || response.headers.get("content-type") !== "application/octet-stream") {
      finish(); await response.body?.cancel(); throw new Error(t("owner.client.invalidContract"));
    }
    const reader = response.body.getReader();
    const body = new ReadableStream<Uint8Array>({
      pull: async controller => {
        try {
          if (generation !== this.generation || signal.aborted) throw new Error(t("owner.client.message002"));
          const next = await reader.read();
          if (generation !== this.generation || signal.aborted) { next.value?.fill(0); throw new Error(t("owner.client.message002")); }
          if (next.done) { finish(); controller.close(); } else controller.enqueue(next.value);
        } catch (error) { finish(); await reader.cancel().catch(() => undefined); controller.error(error); }
      },
      cancel: reason => { finish(); active.abort(); return reader.cancel(reason); },
    }, { highWaterMark: 0 });
    return new Response(body, { status: response.status, headers: response.headers });
  }
}
