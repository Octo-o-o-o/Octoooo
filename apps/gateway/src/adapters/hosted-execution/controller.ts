import { HostError } from "@anyvia/contracts/host";
import type { HostedLifecycleTransactions } from "../../modules/personal/application/hosted-lifecycle.js";
import type { StoredEntity, TxScope } from "../../modules/execution/ports/database.js";
import { verifyNativeExpiry, type NativeExpiryEvidence } from "./native-expiry.js";

export interface IaasObservation { resource_id: string; incarnation: string; state: "running" | "stopped" | "deleted" | "unknown"; billing_stopped: boolean; volumes_processed: boolean; credentials_erased: boolean; evidence_digest: string; native_expiry?: NativeExpiryEvidence; enrollment_thumbprint?: string; cost?: { state: "confirmed" | "unknown"; unit: "microusd"; amount: string | null; charge_id: string; final: boolean }; cleanup_cost?: { state: "confirmed" | "unknown"; unit: "microusd"; amount: string | null; charge_id: string; final: boolean } }
export interface IaasAdapter {
  readonly account: string; readonly hardCostBound: boolean;
  readonly nativeExpiry?: true;
  prepare(operation: "vm_create" | "vm_hard_stop" | "vm_delete"): Promise<{ writeNow(request: { requestId: string; allocation: StoredEntity; ticket: string }): Promise<IaasObservation>; discard(): void }>;
  get(requestId: string, incarnation: string): Promise<IaasObservation | null>;
}
/** No automatic paid fallback or replay after a missing/unknown cloud response. */
export class HostedExecutionController {
  constructor(private readonly transactions: HostedLifecycleTransactions, private readonly adapters: ReadonlyMap<string, IaasAdapter>, private readonly now: () => number = Date.now) {}
  async execute(scope: TxScope, allocationId: string, operation: "vm_create" | "vm_hard_stop" | "vm_delete", reconcileOnly = false): Promise<IaasObservation> {
    const allocation = await this.transactions.inspect(scope, allocationId); const account = (allocation.request as { cloud_account: string }).cloud_account;
    const adapter = this.adapters.get(account); if (!adapter) throw new HostError("CAPABILITY_UNVERIFIED");
    if (operation === "vm_create" && adapter.nativeExpiry !== true) throw new HostError("CAPABILITY_UNVERIFIED");
    if (operation === "vm_create" && allocation.requires_hard_cost_bound === true && adapter.hardCostBound !== true) throw new HostError("BUDGET_UNENFORCEABLE");
    const requestId = (allocation.requests as Record<string, string>)[operation]!; const previous = await adapter.get(requestId, String(allocation.incarnation));
    if (previous) { if (operation === "vm_create") verifyNativeExpiry(previous.native_expiry, allocation); await this.record(scope, allocationId, operation, previous); return previous; }
    if (!previous && reconcileOnly) throw new HostError("DELIVERY_UNKNOWN");
    const prepared = !previous && !reconcileOnly ? await adapter.prepare(operation) : null;
    let authorized: Awaited<ReturnType<HostedLifecycleTransactions["authorizeOperation"]>>;
    try { authorized = await this.transactions.authorizeOperation({ ...scope, observedAt: this.now() }, allocationId, operation); } catch (error) { prepared?.discard(); throw error; }
    if (reconcileOnly || !authorized.fresh || !prepared) { prepared?.discard(); throw new HostError("DELIVERY_UNKNOWN"); }
    const ticket = JSON.parse(Buffer.from(authorized.ticket.split(".")[1]!, "base64url").toString("utf8")) as { expires_at: number; target: { cloud_account: string; resource_incarnation: string } };
    if (this.now() >= ticket.expires_at || ticket.target.cloud_account !== adapter.account || ticket.target.resource_incarnation !== allocation.incarnation) { prepared.discard(); throw new HostError("AUTH_REVOKED"); }
    const input = { requestId: authorized.request_id, allocation: authorized.allocation, ticket: authorized.ticket };
    let observation: IaasObservation; try { observation = await prepared.writeNow(input); } catch { throw new HostError("DELIVERY_UNKNOWN"); } finally { prepared.discard(); }
    if (operation === "vm_create") { try { verifyNativeExpiry(observation.native_expiry, allocation); } catch { const { native_expiry: _, ...unknown } = observation; void _; await this.record(scope, allocationId, operation, { ...unknown, state: "unknown", billing_stopped: false }); throw new HostError("DELIVERY_UNKNOWN"); } }
    await this.record(scope, allocationId, operation, observation); return observation;
  }
  private async record(scope: TxScope, allocationId: string, operation: "vm_create" | "vm_hard_stop" | "vm_delete", observation: IaasObservation): Promise<void> {
    const { cleanup_cost: cleanup, ...resource } = observation;
    if (cleanup && operation === "vm_create") throw new HostError("RECEIPT_CONFLICT");
    await this.transactions.applyObservation({ ...scope, observedAt: this.now() }, allocationId, operation, resource);
    if (cleanup && operation !== "vm_create") await this.transactions.recordCleanupFee({ ...scope, observedAt: this.now() }, allocationId, operation, resource, cleanup);
  }
}
