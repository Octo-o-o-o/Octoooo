import { createServer, type Server } from "node:http";
import { request } from "node:https";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { HostError, parseHostBytes, identifier, type ExecutionTicket } from "@anyvia/contracts/host";

export interface ModelBrokerPolicy {
  tenant: string; actor: string; instance: string; checkout: string; revision: string; spaces: readonly string[];
  origin: string; secret: string; authentication: "bearer" | "x-api-key";
  paths: readonly string[]; maxRequests: number; maxRequestBytes: number; maxResponseBytes: number;
  ca?: string | Buffer;
}
export interface ModelBrokerLease { activate(ticket: ExecutionTicket): void; revoke(effect: string): void }

/** Only this controller sends vendor credentials. The native side receives an
 * opaque instance token; it cannot choose an account, origin, headers or URL. */
export class HostModelBroker implements ModelBrokerLease {
  readonly token = randomBytes(32).toString("hex");
  private server: Server | undefined;
  private lease: { ticket: ExecutionTicket; requests: number } | undefined;
  private readonly pending = new Set<ReturnType<typeof request>>();
  private unixSocket: string | undefined;
  constructor(private readonly policy: ModelBrokerPolicy, private readonly handoff: (ticket: ExecutionTicket) => boolean, private readonly now: () => number = Date.now) {
    [policy.tenant, policy.actor, policy.instance, policy.checkout, policy.revision].forEach(identifier); if (!policy.spaces.length || policy.spaces.length > 64) throw new HostError("AUTH_REVOKED"); policy.spaces.forEach(identifier);
    const origin = new URL(policy.origin);
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/" || !["bearer", "x-api-key"].includes(policy.authentication) || !policy.secret || /[\r\n]/.test(policy.secret) || !policy.paths.length || policy.paths.length > 16 || policy.paths.some(path => !/^\/v1\/[a-z][a-z0-9_/-]*$/.test(path)) || !Number.isSafeInteger(policy.maxRequests) || policy.maxRequests < 1 || policy.maxRequests > 128 || !Number.isSafeInteger(policy.maxRequestBytes) || policy.maxRequestBytes < 1 || policy.maxRequestBytes > 1048576 || !Number.isSafeInteger(policy.maxResponseBytes) || policy.maxResponseBytes < 1 || policy.maxResponseBytes > 8388608) throw new HostError("AUTH_REVOKED");
    this.policy = { ...policy, spaces: Object.freeze([...policy.spaces]), paths: Object.freeze([...policy.paths]), ...(Buffer.isBuffer(policy.ca) ? { ca: Buffer.from(policy.ca) } : {}) };
  }
  activate(ticket: ExecutionTicket): void {
    const p = this.policy, target = ticket.target;
    if (target.target_kind !== "native" || ticket.tenant_id !== p.tenant || !p.spaces.some(space => target.authorization_scope === `agent_input:${space}:${p.actor}`) || target.instance_id !== p.instance || target.checkout_id !== p.checkout || target.connector_revision !== p.revision || !["append", "steer"].includes(ticket.operation) || !ticket.execution_limits || ticket.execution_limits.expires_at <= this.now() || !this.handoff(ticket)) throw new HostError("AUTH_REVOKED");
    if (this.lease?.ticket.effect_id === ticket.effect_id) return;
    if (this.lease && this.lease.ticket.execution_limits!.expires_at > this.now() && this.handoff(this.lease.ticket)) throw new HostError("DELIVERY_UNKNOWN");
    this.lease = { ticket, requests: 0 };
  }
  revoke(effect: string): void { if (this.lease?.ticket.effect_id === effect) { this.lease = undefined; for (const req of this.pending) req.destroy(); } }
  private current(): { ticket: ExecutionTicket; requests: number } {
    const lease = this.lease; if (!lease || lease.ticket.execution_limits!.expires_at <= this.now() || !this.handoff(lease.ticket)) throw new HostError("AUTH_REVOKED"); return lease;
  }
  async start(unixSocket?: string): Promise<string> {
    if (this.server) throw new HostError("IDEMPOTENCY_CONFLICT");
    if (unixSocket && (process.platform !== "linux" || process.geteuid?.() !== 0 || !isAbsolute(unixSocket) || unixSocket.length >= 100)) throw new HostError("CAPABILITY_UNVERIFIED");
    this.server = createServer((incoming, outgoing) => { void (async () => {
      try {
        const token = incoming.headers["x-api-key"] ?? (incoming.headers.authorization?.startsWith("Bearer ") ? incoming.headers.authorization.slice(7) : null);
        if (typeof token !== "string" || token.length !== this.token.length || !timingSafeEqual(Buffer.from(token), Buffer.from(this.token)) || incoming.method !== "POST" || !this.policy.paths.includes(incoming.url ?? "")) throw new HostError("AUTH_REVOKED");
        const lease = this.current(), chunks: Buffer[] = []; let total = 0;
        for await (const chunk of incoming) { const bytes = Buffer.from(chunk); if ((total += bytes.length) > this.policy.maxRequestBytes) throw new HostError("CAPACITY_EXHAUSTED"); chunks.push(bytes); }
        const body = Buffer.concat(chunks); parseHostBytes(body); if (lease !== this.current() || lease.requests >= this.policy.maxRequests) throw new HostError("QUOTA_EXHAUSTED");
        lease.requests++;
        const target = new URL(incoming.url!, this.policy.origin);
        const headers = { "content-type": "application/json", "content-length": String(body.length), ...(this.policy.authentication === "x-api-key" ? { "x-api-key": this.policy.secret, "anthropic-version": "2023-06-01" } : { authorization: `Bearer ${this.policy.secret}` }) };
        await new Promise<void>((resolve, reject) => {
          const req = request(target, { method: "POST", headers, ca: this.policy.ca, agent: false, minVersion: "TLSv1.3", rejectUnauthorized: true }, response => {
            let received = 0; const status = response.statusCode ?? 502;
            // Redirects are never followed, and vendor authorization is never returned.
            if (status >= 300 && status < 400) { response.destroy(); reject(new HostError("AUTH_REVOKED")); return; }
            outgoing.writeHead(status, { "content-type": String(response.headers["content-type"] ?? "application/json"), "cache-control": "no-store" });
            response.on("data", (bytes: Buffer) => { try { if ((received += bytes.length) > this.policy.maxResponseBytes || lease !== this.current()) throw new HostError("CAPACITY_EXHAUSTED"); if (!outgoing.write(bytes)) response.pause(); } catch { response.destroy(); req.destroy(); outgoing.destroy(); } });
            outgoing.on("drain", () => response.resume()); response.once("end", () => { outgoing.end(); resolve(); }); response.once("error", () => reject(new HostError("DELIVERY_UNKNOWN"))); response.once("aborted", () => reject(new HostError("DELIVERY_UNKNOWN"))); response.once("close", () => { if (!response.complete) reject(new HostError("DELIVERY_UNKNOWN")); });
          });
          this.pending.add(req); const timer = setTimeout(() => req.destroy(new HostError("DELIVERY_UNKNOWN")), Math.min(60000, Math.max(1, lease.ticket.execution_limits!.expires_at - this.now())));
          req.once("close", () => { clearTimeout(timer); this.pending.delete(req); }); req.once("error", () => reject(new HostError("DELIVERY_UNKNOWN"))); incoming.once("aborted", () => req.destroy()); outgoing.once("close", () => { if (!outgoing.writableFinished) req.destroy(); });
          // The lease and handoff are checked immediately before the only send.
          if (lease !== this.current()) { req.destroy(); reject(new HostError("AUTH_REVOKED")); return; } req.end(body);
        });
      } catch (error) { if (!outgoing.headersSent && !outgoing.destroyed) { outgoing.writeHead(error instanceof HostError && error.code === "AUTH_REVOKED" ? 403 : 502, { "content-type": "application/json", "cache-control": "no-store" }); outgoing.end('{"error":"broker_request_denied"}'); } else outgoing.destroy(); }
    })(); });
    this.server.maxConnections = 8; this.server.requestTimeout = 10000; this.server.headersTimeout = 10000;
    if (unixSocket) { await new Promise<void>((resolve, reject) => { this.server!.once("error", reject); this.server!.listen(unixSocket, resolve); }); const st = lstatSync(unixSocket); if (!st.isSocket() || st.uid !== 0) throw new HostError("AUTH_REVOKED"); chmodSync(unixSocket, 0o666); this.unixSocket = unixSocket; return "unix:" + unixSocket; }
    await new Promise<void>((resolve, reject) => { this.server!.once("error", reject); this.server!.listen(0, "127.0.0.1", resolve); });
    const address = this.server.address(); if (!address || typeof address === "string") throw new HostError("NODE_UNAVAILABLE"); return `http://127.0.0.1:${address.port}/v1`;
  }
  async close(): Promise<void> { this.lease = undefined; for (const req of this.pending) req.destroy(); if (this.server) { const server = this.server; this.server = undefined; server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } if (this.unixSocket) { const path = this.unixSocket; this.unixSocket = undefined; try { const st = lstatSync(path); if (st.isSocket() && st.uid === 0) unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } } }
}
