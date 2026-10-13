import { randomUUID } from "node:crypto";
import type { ExecutionDatabase, StoredEntity, TxScope } from "../../execution/ports/database.js";

export interface CleanupControllerPort { execute(scope: TxScope, allocation: string, operation: "vm_hard_stop" | "vm_delete", reconcileOnly?: boolean): Promise<unknown> }
/** Lives outside Host/task processes. Execution-vault locks and user logout do not remove its mandate. */
export class HostedCleanupWorker {
  private timer: NodeJS.Timeout | undefined;
  private live: Promise<void> | null = null;
  constructor(private readonly database: ExecutionDatabase, private readonly controller: CleanupControllerPort, private readonly tenantServices: readonly { tenant: string; service: string }[], private readonly now: () => number = Date.now) {}
  start(): void { if (this.timer) return; this.timer = setInterval(() => { if (!this.live) { this.live = this.tick().finally(() => { this.live = null; }); void this.live.catch(() => {}); } }, 5000); this.timer.unref(); }
  async tick(): Promise<void> {
    for (const identity of this.tenantServices) {
      const scope: TxScope = { tenant: identity.tenant, actor: identity.service, device: null, service: true, observedAt: this.now(), requestId: randomUUID() };
      const candidates = await this.database.transact(scope, { readOnly: true, reads: [{ name: "allocations", table: "allocations", where: { service_principal: identity.service } }, { name: "obligations", table: "cleanup_obligations", where: { service_principal: identity.service, state: "active" } }, { name: "tenant", table: "tenants", where: { id: identity.tenant } }], apply: (rows, time) => ({ result: rows.get("allocations")!.filter(row => row.state !== "deleted" && ((row.request as { deadline: number }).deadline <= time || row.desired === "stopped" || rows.get("tenant")![0]?.status !== "active")).map(row => ({ allocation: row, obligation: rows.get("obligations")!.find(obligation => obligation.allocation_id === row.id) })).filter(row => row.obligation), writes: [] }) });
      for (const candidate of candidates as Array<{ allocation: StoredEntity; obligation: StoredEntity }>) {
        const operation = candidate.obligation.billing_stopped ? "vm_delete" : "vm_hard_stop";
        if (!operation) continue; try { await this.controller.execute({ ...scope, observedAt: this.now() }, candidate.allocation.id, operation); } catch { /* Keeps the same operation identity and cost obligation for reconciliation. */ }
      }
    }
  }
  async stop(): Promise<void> { clearInterval(this.timer); this.timer = undefined; await this.live; }
}
