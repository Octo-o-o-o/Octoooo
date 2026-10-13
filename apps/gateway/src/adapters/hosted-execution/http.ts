import { HostError, closedObject, parseHostBytes, identifier, decimal } from "@anyvia/contracts/host";
import { isIP } from "node:net";
import { connect, type TLSSocket } from "node:tls";
import { request, Agent } from "node:https";
import type { StoredEntity } from "../../modules/execution/ports/database.js";
import type { IaasAdapter, IaasObservation } from "./controller.js";
import { infrastructurePayload, verifyNativeExpiry } from "./native-expiry.js";
import { hostDigest } from "@anyvia/contracts/host-ticket";

/** Explicitly configured IaaS bridge; no provider, region, account, or paid fallback is selected implicitly. */
export class HttpIaasAdapter implements IaasAdapter {
  readonly hardCostBound: boolean;
  readonly nativeExpiry?: true;
  private readonly agent: Agent;
  constructor(readonly account: string, private readonly endpoint: string, private readonly tls: { ca: string | Buffer; key: string | Buffer; cert: string | Buffer }, hardCostBound: boolean, private readonly now: () => number = Date.now, nativeExpiry = false) {
    const url = new URL(endpoint); if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new HostError("AUTH_REVOKED"); this.hardCostBound = hardCostBound; if (nativeExpiry) this.nativeExpiry = true; this.agent = new Agent({ ...tls, keepAlive: true, maxSockets: 4, minVersion: "TLSv1.3", rejectUnauthorized: true });
  }
  async prepare(operation: "vm_create" | "vm_hard_stop" | "vm_delete") {
    if (operation === "vm_create" && !this.nativeExpiry) throw new HostError("CAPABILITY_UNVERIFIED");
    const url = new URL(this.endpoint), socket = connect({ ...this.tls, host: url.hostname, port: Number(url.port || 443), servername: isIP(url.hostname) ? undefined : url.hostname, minVersion: "TLSv1.3", rejectUnauthorized: true });
    await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => { socket.destroy(); reject(new HostError("NODE_UNAVAILABLE")); }, 10000); socket.once("secureConnect", () => { clearTimeout(timer); if (!socket.authorized) reject(new HostError("AUTH_REVOKED")); else resolve(); }); socket.once("error", () => { clearTimeout(timer); reject(new HostError("NODE_UNAVAILABLE")); }); });
    const agent = new Agent({ keepAlive: false, maxSockets: 1, minVersion: "TLSv1.3", rejectUnauthorized: true }); agent.createConnection = () => socket;
    let used = false;
    return { discard: () => { socket.destroy(); agent.destroy(); }, writeNow: (input: { requestId: string; allocation: StoredEntity; ticket: string }): Promise<IaasObservation> => {
      if (used || socket.destroyed || !socket.authorized || socket.connecting) throw new HostError("NODE_UNAVAILABLE");
      const ticket = parseHostBytes(Buffer.from(input.ticket.split(".")[1]!, "base64url")) as { expires_at: number; payload_digest: string; operation: string; origin: { id: string }; target: { cloud_account: string; resource_incarnation: string; allocation_id: string; region: string; specification_digest: string; service_principal: string } };
      if (this.now() >= ticket.expires_at || ticket.operation !== operation || ticket.origin.id !== input.requestId || ticket.target.cloud_account !== this.account || ticket.target.resource_incarnation !== input.allocation.incarnation) throw new HostError("AUTH_REVOKED");
      const policy = input.allocation.request as { cloud_account: string; region: string; specification_digest: string; service_principal: string }; if (ticket.target.allocation_id !== input.allocation.id || policy.cloud_account !== this.account || policy.region !== ticket.target.region || policy.specification_digest !== ticket.target.specification_digest || policy.service_principal !== ticket.target.service_principal) throw new HostError("TARGET_CHANGED");
      const payload = infrastructurePayload(input.allocation, operation); if (hostDigest(payload) !== ticket.payload_digest) throw new HostError("TARGET_CHANGED");
      used = true; return this.call(operation === "vm_create" ? "create" : operation === "vm_hard_stop" ? "hard-stop" : "delete", { ...input, payload }, agent, socket).then(observation => { if (operation === "vm_create") verifyNativeExpiry(observation.native_expiry, input.allocation); return observation; });
    } };
  }
  async get(requestId: string, incarnation: string): Promise<IaasObservation | null> { try { return await this.call("query", { requestId, incarnation }); } catch (error) { if (error instanceof HostError && error.code === "NODE_UNAVAILABLE") return null; throw error; } }
  private call(operation: string, input: unknown, preparedAgent?: Agent, preparedSocket?: TLSSocket): Promise<IaasObservation> {
    return new Promise((resolve, reject) => {
      const encoded = JSON.stringify(input); const req = request(new URL(`./${operation}`, this.endpoint), { method: "POST", agent: preparedAgent ?? this.agent, timeout: 10000, headers: { "content-type": "application/json", "anyvia-iaas-protocol": "anyvia.iaas/1" } }, response => { const chunks: Buffer[] = []; let total = 0; response.on("data", (chunk: Buffer) => { total += chunk.length; if (total > 1048576) { req.destroy(new HostError("CAPACITY_EXHAUSTED")); return; } chunks.push(chunk); }); response.once("end", () => {
        if (response.statusCode !== 200) { reject(new HostError(response.statusCode === 404 ? "NODE_UNAVAILABLE" : "DELIVERY_UNKNOWN")); return; }
        try { const raw = parseHostBytes(Buffer.concat(chunks)); const value = closedObject(raw, ["resource_id", "incarnation", "state", "billing_stopped", "volumes_processed", "credentials_erased", "evidence_digest", ...(Object.hasOwn(raw as object, "native_expiry") ? ["native_expiry"] : []), ...(Object.hasOwn(raw as object, "enrollment_thumbprint") ? ["enrollment_thumbprint"] : []), ...(Object.hasOwn(raw as object, "cost") ? ["cost"] : []), ...(Object.hasOwn(raw as object, "cleanup_cost") ? ["cleanup_cost"] : [])]); for (const kind of ["cost", "cleanup_cost"]) if (value[kind] !== undefined) { const cost = closedObject(value[kind], ["state", "unit", "amount", "charge_id", "final"]); identifier(cost.charge_id); if (!["confirmed", "unknown"].includes(String(cost.state)) || cost.unit !== "microusd" || typeof cost.final !== "boolean" || cost.state === "unknown" && cost.amount !== null) throw new HostError("DELIVERY_UNKNOWN"); if (cost.state === "confirmed") decimal(cost.amount); }
        if (value.enrollment_thumbprint !== undefined) identifier(value.enrollment_thumbprint); if (["resource_id", "incarnation", "evidence_digest"].some(key => typeof value[key] !== "string" || !value[key] || String(value[key]).length > 256) || !["running", "stopped", "deleted", "unknown"].includes(String(value.state)) || ["billing_stopped", "volumes_processed", "credentials_erased"].some(key => typeof value[key] !== "boolean")) throw new HostError("DELIVERY_UNKNOWN"); resolve(value as unknown as IaasObservation); } catch { reject(new HostError("DELIVERY_UNKNOWN")); }
      }); }); req.once("error", () => reject(new HostError("DELIVERY_UNKNOWN"))); req.once("timeout", () => req.destroy(new HostError("DELIVERY_UNKNOWN"))); if (preparedSocket) req.once("socket", socket => { const ticket = parseHostBytes(Buffer.from((input as { ticket: string }).ticket.split(".")[1]!, "base64url")) as { expires_at: number }; if (socket !== preparedSocket || preparedSocket.destroyed || !preparedSocket.authorized || preparedSocket.writableLength !== 0 || this.now() >= ticket.expires_at) { req.destroy(new HostError("AUTH_REVOKED")); return; } req.end(encoded); }); else req.end(encoded);
    });
  }
  close(): void { this.agent.destroy(); }
}
