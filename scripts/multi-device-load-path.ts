import { AsyncLocalStorage } from "node:async_hooks";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ExecutionServer } from "../apps/gateway/src/adapters/host-transport/server.js";
import type { HostDeliveryReader } from "../apps/gateway/src/adapters/host-transport/delivery.js";
import type { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import type { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import type { StoredEntity, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";

type Method = (...args: unknown[]) => Promise<unknown>;
type Pump = { id: number };
/** Explicit diagnostic, declared tenants only. Wrappers preserve the original
 * promises, scopes, queue order and errors. No payload/SQL/ticket is retained. */
export class LoadPathEvidence {
  private readonly rows: Array<Record<string, unknown>> = [];
  private readonly pump = new AsyncLocalStorage<Pump>();
  private readonly http = new AsyncLocalStorage<number>();
  private sequence = 0;
  private enabled = false;
  private overflow = false;
  get complete(): boolean { return !this.overflow; }
  constructor(private readonly tenants: readonly string[], private readonly maximum = 180000) {}
  start(): void { this.enabled = true; }
  private selected(tenant: unknown): boolean { return typeof tenant === "string" && this.tenants.includes(tenant); }
  private record(phase: string, fields: Record<string, unknown>): void {
    if (!this.enabled) return;
    if (this.rows.length >= this.maximum) { this.overflow = true; return; }
    this.rows.push({ phase, at: Date.now(), mono: Number(process.hrtime.bigint()) / 1e6, ...fields });
  }
  private async span(name: string, fields: Record<string, unknown>, run: () => Promise<unknown>): Promise<unknown> {
    const id = ++this.sequence; this.record(name + "-start", { id, ...fields });
    try { const result = await run(); this.record(name + "-return", { id, ...fields, outcome: "returned" }); return result; }
    catch (error) { this.record(name + "-return", { id, ...fields, outcome: "rejected", code: String((error as { code?: string }).code ?? "ERROR") }); throw error; }
  }
  watchTransactions(transactions: ExecutionTransactions): void {
    const methods = transactions as unknown as Record<string, Method>;
    for (const name of ["reservePlacement", "taskPreparation", "authorizeAndRecordDelivery", "applyNativeEvidence"]) {
      const original = methods[name]!.bind(transactions);
      methods[name] = (...args) => {
        const scope = args[0] as TxScope;
        if (!this.enabled || !this.selected(scope.tenant)) return original(...args);
        const receipt = Array.isArray(args[1]) ? args[1][0] : args[1];
        const task = typeof args[1] === "string" ? args[1] : (receipt as { task_id?: string })?.task_id;
        return this.span(name, { tenant: scope.tenant, request: scope.requestId, task, ...(name === "applyNativeEvidence" ? { effect: (receipt as { effect_id?: string })?.effect_id } : {}) }, () => original(...args));
      };
    }
  }
  watchScheduler(scheduler: ExecutionScheduler): void {
    const state = scheduler as unknown as { tickTenant(tenant: string, scan: boolean): Promise<void>; queueDelivery(tenant: string, task: StoredEntity, preparation?: unknown): void; live: Map<string, unknown>; preparing: Map<string, unknown>; coordinator: { owns(tenant: string): Promise<boolean>; cached: Map<string, unknown> } | null };
    const tick = state.tickTenant.bind(scheduler), queued = state.queueDelivery.bind(scheduler);
    state.tickTenant = (tenant, scan) => this.selected(tenant) && this.enabled ? this.span("scheduler-tick", { tenant, scan, live: state.live.size, preparing: state.preparing.size }, () => tick(tenant, scan)) as Promise<void> : tick(tenant, scan);
    state.queueDelivery = (tenant, task, preparation) => { if (this.selected(tenant)) this.record("scheduler-delivery-queue", { tenant, task: task.id, already_preparing: state.preparing.has(task.id), preparing: state.preparing.size }); queued(tenant, task, preparation); };
    if (state.coordinator) {
      const coordinator = state.coordinator, owns = coordinator.owns.bind(coordinator);
      coordinator.owns = async tenant => { const start = Date.now(), cached = coordinator.cached.has(tenant); const owned = await owns(tenant); if (this.selected(tenant)) this.record("scheduler-ownership", { tenant, requested_at: start, cached, owned }); return owned; };
    }
  }
  watchHub(server: ExecutionServer, delivery: HostDeliveryReader): void {
    const state = server as unknown as { polling: boolean; pump(): Promise<void>; nodeWakeups: Map<string, Set<string>>; nextConnectionScan: number; http(request: IncomingMessage, response: ServerResponse): Promise<void>; scope(tenant: string, actor: string, device?: string | null, service?: boolean): TxScope };
    const pump = state.pump.bind(server), wake = server.wake.bind(server), scope = state.scope.bind(server), http = state.http.bind(server), prepare = server.requestPrepare.bind(server);
    const tenantState = server as unknown as { pumpTenant(tenant: string, nodes: Set<string>, scan: boolean): Promise<void> };
    const tenantPump = tenantState.pumpTenant.bind(server);
    tenantState.pumpTenant = (tenant, nodes, scan) => this.selected(tenant) && this.enabled ? this.span("hub-tenant", { tenant, nodes: [...nodes], scan }, () => tenantPump(tenant, nodes, scan)) as Promise<void> : tenantPump(tenant, nodes, scan);
    let active: number | undefined;
    state.pump = () => {
      if (state.polling || !this.enabled) return pump();
      const id = ++this.sequence; active = id;
      const awakened = [...state.nodeWakeups].filter(([tenant]) => this.selected(tenant)).map(([tenant, nodes]) => ({ tenant, nodes: [...nodes] }));
      this.record("hub-pump-start", { id, awakened });
      return this.pump.run({ id }, () => pump()).finally(() => { this.record("hub-pump-return", { id }); if (active === id) active = undefined; });
    };
    server.wake = (tenant, node) => { if (node && this.selected(tenant)) this.record("hub-wake", { tenant, node, active_pump: active, already_pending: state.nodeWakeups.get(tenant)?.has(node) ?? false }); wake(tenant, node); };
    state.http = (request, response) => {
      const tenant = request.headers["x-anyvia-tenant"] ?? new URL(request.url ?? "/", "https://localhost").searchParams.get("tenant");
      if (!this.enabled || !this.selected(tenant)) return http(request, response);
      const id = ++this.sequence, path = new URL(request.url ?? "/", "https://localhost").pathname;
      const task = /^\/v1\/execution\/tasks\/([a-zA-Z0-9-]+)$/.exec(path)?.[1];
      this.record("http-start", { id, tenant, method: request.method, route: task ? "task-detail" : path.split("/").slice(0, 5).join("/"), task });
      response.once("finish", () => this.record("http-finish", { id, tenant, status: response.statusCode }));
      return this.http.run(id, () => http(request, response));
    };
    state.scope = (...args) => { const value = scope(...args); if (this.selected(value.tenant) && this.http.getStore() !== undefined) this.record("http-scope", { id: this.http.getStore(), tenant: value.tenant, request: value.requestId }); return value; };
    server.requestPrepare = (tenant, node, draft) => this.enabled && this.selected(tenant) ? this.span("host-prepare", { tenant, node, task: (draft as { task_id?: string }).task_id }, () => prepare(tenant, node, draft)) as ReturnType<typeof prepare> : prepare(tenant, node, draft);
    const windows = delivery.windows.bind(delivery), poll = delivery.poll.bind(delivery);
    delivery.windows = (request, connections, includePrepares) => this.enabled && this.selected(request.tenant) ? this.span("hub-windows", { tenant: request.tenant, request: request.requestId, pump: this.pump.getStore()?.id, nodes: connections.map(connection => connection.node), scan_due: performance.now() >= state.nextConnectionScan }, () => windows(request, connections, includePrepares)) as ReturnType<typeof windows> : windows(request, connections, includePrepares);
    delivery.poll = (...args) => this.enabled && this.selected(args[0].tenant) ? this.span("hub-poll", { tenant: args[0].tenant, request: args[0].requestId, pump: this.pump.getStore()?.id, node: args[1] }, () => poll(...args)) as ReturnType<typeof poll> : poll(...args);
  }
  stop(path: string): void { this.enabled = false; writeFileSync(path, JSON.stringify({ scope: "Declared tenant causal spans only; monotonic clock is same-kernel hrtime; wall times bind PG samples. Original queues/transactions/errors unchanged, no SQL/payloads/tickets retained", tenants: this.tenants, overflow: this.overflow, rows: this.rows }), { mode: 0o600, flag: "wx" }); }
}
