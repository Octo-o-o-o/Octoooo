import { randomUUID } from "node:crypto";
import { HOST_LIMITS, HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import type { ExecutionDatabase, TxScope, StoredEntity } from "../../modules/execution/ports/database.js";
import { preparationResult } from "./prepare-result.js";

/** Cross-hub rendezvous for side-effect-free preparation only. It cannot create
 * an execution effect, consume a grant, carry prompt text, or publish a ticket. */
export class HostPrepareQueue {
  constructor(private readonly database: ExecutionDatabase, private readonly now: () => number = Date.now) {}
  private scope(tenant: string): TxScope { return { tenant, actor: "host-prepare-relay", device: null, service: true, requestId: randomUUID(), observedAt: this.now() }; }
  async enqueue(tenant: string, nodeId: string, draft: ExecutionTicket): Promise<string> {
    if (draft.tenant_id !== tenant || draft.target.target_kind === "infrastructure" || draft.target.node_id !== nodeId || draft.effect_id !== "prepare-only" || draft.authorization_refs.length || draft.target.authority_id.length > 128) throw new HostError("INVALID_REQUEST");
    const id = randomUUID();
    return this.database.transact(this.scope(tenant), { reads: [{ name: "node", table: "nodes", where: { id: nodeId } }, { name: "pending", table: "host_prepares", where: { node_id: nodeId, state: "pending" }, after: { created_at: this.now() - 5000 }, limit: 32, truncate: true }], apply: (rows, time) => {
      const node = rows.get("node")![0]; if (!node || node.revoked_at !== null || node.generation !== (draft.target as { node_generation: string }).node_generation || Number(node.last_seen_at) + HOST_LIMITS.staleMs <= time || rows.get("pending")!.filter(row => Number(row.expires_at) > time).length >= 16) throw new HostError("NODE_UNAVAILABLE");
      return { result: id, writes: [{ table: "host_prepares", expectedRevision: null, value: { id, revision: "1", node_id: nodeId, epoch: node.connection_epoch, state: "pending", draft, created_at: time, expires_at: time + 5000 } }] };
    } });
  }
  pending(tenant: string, nodes: string[]): Promise<StoredEntity[]> {
    if (nodes.length > 512) throw new HostError("CAPACITY_EXHAUSTED");
    return this.database.transact(this.scope(tenant), { readOnly: true, metadataOnly: true, reads: [{ name: "pending", table: "host_prepares", ids: nodes, idsFrom: { read: [], field: "id", column: "node_id" }, where: { state: "pending" }, after: { created_at: this.now() - 5000 }, limit: 128, truncate: true }], apply: (rows, time) => ({ result: rows.get("pending")!.filter(row => Number(row.expires_at) > time), writes: [] }) });
  }
  result(tenant: string, id: string): Promise<{ attempt_id: string; binding_digest: string; prepared_at: number } | null> {
    return this.database.transact(this.scope(tenant), { readOnly: true, metadataOnly: true, reads: [{ name: "request", table: "host_prepares", where: { id } }], apply: (rows, time) => { const request = rows.get("request")![0]; if (!request || Number(request.expires_at) <= time) throw new HostError("NODE_UNAVAILABLE"); return { result: request.state === "ready" ? request.result as { attempt_id: string; binding_digest: string; prepared_at: number } : null, writes: [] }; } });
  }
  respond(tenant: string, nodeId: string, epoch: string, id: string, result: { attempt_id: string; binding_digest: string; prepared_at: number }): Promise<boolean> {
    if (Object.keys(result).sort().join(",") !== "attempt_id,binding_digest,prepared_at") throw new HostError("INVALID_REQUEST");
    return this.database.transact(this.scope(tenant), { reads: [{ name: "request", table: "host_prepares", where: { id } }, { name: "node", table: "nodes", where: { id: nodeId } }], apply: (rows, time) => {
      const request = rows.get("request")![0], node = rows.get("node")![0], draft = request?.draft as ExecutionTicket | undefined;
      if (!request || !node || !draft || request.node_id !== nodeId || request.epoch !== epoch || node.connection_epoch !== epoch || node.revoked_at !== null || draft.issued_at > time) throw new HostError("FENCE_STALE");
      const observed = preparationResult(draft, result);
      // A correctly correlated but late response cannot establish preparation.
      // Ignore it without replacing the healthy Host connection/epoch. The
      // scheduler still observes the original expiry and must prepare anew.
      if (Number(request.expires_at) <= time || draft.issued_at + 5000 <= time) return { result: false, writes: [] };
      if (request.state === "ready") { const original = request.result as typeof result; if (original.attempt_id !== result.attempt_id || original.binding_digest !== result.binding_digest) throw new HostError("RECEIPT_CONFLICT"); return { result: true, writes: [] }; }
      return { result: true, writes: [{ table: "host_prepares", expectedRevision: request.revision, value: { ...request, revision: (BigInt(request.revision) + 1n).toString(), state: "ready", result: observed } }] };
    } });
  }
}
