import { ownerResponseContract, validOwnerResponse } from "./responses.js";
import { t } from "../shared/i18n.js";
import { validConsumptionContract } from "@anyvia/contracts/browser";
import { gatewayEndpoint } from "../shared/endpoint.js";
/** Owner credentials never enter the public Device SDK or localStorage. */
export class OwnerClient {
  readonly base: string;
  private token = "";
  private generation = 0;
  private readonly invalidated = new Set<() => void>();
  onInvalidated(listener: () => void): () => void { this.invalidated.add(listener); return () => { this.invalidated.delete(listener); }; }
  constructor(base: string) { this.base = gatewayEndpoint(base); }
  bind(token: string): void { this.token = token; this.generation++; }
  async request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
    const url = new URL(path, this.base);
    const kind = ownerResponseContract((options.method ?? "GET").toUpperCase(), url.pathname);
    if (!kind) throw new Error("Not an owner API");
    if (url.origin !== this.base || !this.token) throw new Error(t("owner.client.message001"));
    const generation = this.generation;
    const response = await fetch(url, { ...options, signal: options.signal ?? AbortSignal.timeout(15000), redirect: "error", credentials: "omit", cache: "no-store", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": options.body instanceof Uint8Array ? "application/octet-stream" : "application/json", "Octoooo-Protocol-Version": "1.1.0", "Octoooo-Consumption-Version": "1" } });
    if (generation !== this.generation) throw new Error(t("owner.client.message002"));
    if ([401, 403].includes(response.status)) { this.bind(""); for (const listener of this.invalidated) listener(); throw new Error(t("owner.client.message003")); }
    let body: unknown;
    try { body = await response.json(); }
    catch {
      if (generation === this.generation) { this.bind(""); for (const listener of this.invalidated) listener(); }
      throw new Error(t("owner.client.invalidContract"));
    }
    if (generation !== this.generation) throw new Error(t("owner.client.message004"));
    if (!response.ok) throw new Error(body !== null && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
    if (!(kind === "consumption" ? validConsumptionContract(body) : validOwnerResponse(kind, url.pathname, body, options.body))) {
      this.bind(""); for (const listener of this.invalidated) listener();
      throw new Error(t("owner.client.invalidContract"));
    }
    return body as T;
  }
}
