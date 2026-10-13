import { HostError, identifier, HOST_PROTOCOL, HOST_ENCODING, type WorkspaceTarget, type ExecutionTicket } from "@anyvia/contracts/host";
import type { ExecutionDatabase, TxScope } from "../../execution/ports/database.js";
import type { ExecutionTransactions } from "../../execution/application/transactions.js";
import type { TicketSigner } from "../../execution/ports/security.js";
import { ExecutionUnit, member } from "../../execution/domain/transaction.js";

/** A planned checkout names Host-local configuration, never a Surface-supplied path. */
export class WorkspacePrerequisites {
  constructor(private readonly database: ExecutionDatabase, private readonly transactions: ExecutionTransactions, private readonly tickets: TicketSigner, private readonly prepare: (tenant: string, node: string, draft: ExecutionTicket) => Promise<{ binding_digest: string; prepared_at: number }>) {}
  async request(scope: TxScope, taskId: string, input: { request_id: string; checkout_id: string; operation: "checkout_create" | "patch_export" }): Promise<{ request_id: string; recorded: true }> {
    identifier(input.request_id); identifier(input.checkout_id); identifier(taskId);
    if (!["checkout_create", "patch_export"].includes(input.operation)) throw new HostError("INVALID_REQUEST");
    const prepared = await this.database.transact(scope, { readOnly: true, reads: [
      { name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "member", table: "memberships", where: { id: scope.actor } },
      ...(scope.device ? [{ name: "device", table: "devices" as const, where: { id: scope.device } }] : []),
      { name: "task", table: "tasks", where: { id: taskId } }, { name: "checkout", table: "checkouts", where: { id: input.checkout_id } },
      { name: "node", table: "nodes", idsFrom: { read: "checkout", field: "node_id" } }, { name: "grants", table: "grants", where: { actor_id: scope.actor } }
    ], apply: (rows, time) => {
      const unit = new ExecutionUnit(rows, scope, time); member(unit, true); const task = unit.one("task"), checkout = unit.one("checkout"), node = unit.one("node"), tenant = unit.one("tenant");
      if (task.actor_id !== scope.actor || checkout.space_id !== task.space_id || checkout.mode !== "isolated" || checkout.active_attempt !== null || node.revoked_at !== null || node.draining || Number(task.deadline) <= time || Number(node.last_seen_at) + 75000 <= time) throw new HostError("WORKSPACE_CHANGED");
      if (input.operation === "checkout_create" && (task.state !== "waiting_prerequisite" || task.attempt_id !== null || checkout.provisioned !== false) || input.operation === "patch_export" && (task.checkout_id !== checkout.id || checkout.provisioned === false || !["completed", "failed", "cancelled"].includes(String(task.state)))) throw new HostError("WORKSPACE_CHANGED");
      const scopeId = `workspace:${checkout.id}`;
      const grants = unit.list("grants").filter(grant => grant.active === true && Number(grant.expires_at) > time && grant.scope === scopeId && (grant.operations as string[]).includes("workspace.write") && (grant.resources as string[]).includes(checkout.id));
      if (!grants.length || grants.length > 4) throw new HostError("AUTH_REVOKED");
      const target: WorkspaceTarget = { target_kind: "workspace", authority_id: String(tenant.authority_id), authority_epoch: String(tenant.authority_epoch), authorization_scope: scopeId, authorization_revision: String(unit.one("member").revision), node_id: node.id, node_generation: String(node.generation), root_id: String(checkout.root_id), repository_id: String(checkout.repository_id), checkout_id: checkout.id, relative_path: String(checkout.relative_path), resource_fence: String(checkout.workspace_fence ?? "1") };
      const payload = { checkout_id: checkout.id, base_commit: checkout.base_commit, return_policy: "patch_only" };
      return { result: { target, payload, time, grants: grants.map(grant => grant.id) }, writes: [] };
    } });
    await this.transactions.enqueuePersonalDispatch(scope, taskId, { id: input.request_id, payload_digest: this.tickets.digest(prepared.payload), approval_id: null, vault_id: `private:${scope.actor}` });
    const readiness = await this.prepare(scope.tenant, prepared.target.node_id, { protocol: HOST_PROTOCOL, encoding: HOST_ENCODING, tenant_id: scope.tenant, task_id: taskId, attempt_id: null, effect_id: "prepare-only", origin: { kind: "personal_dispatch", id: input.request_id, action_id: null }, operation: input.operation, suboperation_index: "0", target: prepared.target, authorization_refs: [], depends_on: [], required_for_completion: true, payload_ref: input.request_id, payload_digest: this.tickets.digest(prepared.payload), binding_digest: "", issued_at: prepared.time, expires_at: prepared.time + 10000 });
    await this.transactions.authorizePersonalDelivery(scope, taskId, input.request_id, prepared.target, input.operation, prepared.payload, prepared.grants, readiness);
    return { request_id: input.request_id, recorded: true };
  }
}
