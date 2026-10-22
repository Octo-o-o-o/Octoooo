import { performance } from "node:perf_hooks";
import { type ExecutionTicket, type TaskProjection, type TaskSubmission, type ResourceVector } from "@anyvia/contracts/host";
import type { ExecutionTransactions } from "./transactions.js";
import type { ExecutionDatabase, StoredEntity, TxScope } from "../ports/database.js";
import { resourceFits, resourceKeys, enforcedRuntimeFits } from "../domain/policy.js";
import { fairSelection, type FairCredit } from "../domain/fairness.js";
import { SchedulerCoordinator } from "./scheduler-coordinator.js";

export interface PreparePort { prepare(tenant: string, node: string, draft: ExecutionTicket): Promise<{ attempt_id: string; binding_digest: string; prepared_at: number }>; isLocal?(tenant: string, node: string): boolean }
export class ExecutionScheduler {
  private timer: NodeJS.Timeout | undefined;
  private readonly live = new Map<string, Promise<void>>();
  private readonly preparing = new Map<string, { tenant: string; work: Promise<void> }>();
  private readonly preparedRevisions = new Map<string, { revision: string; retryAt: number }>();
  private nextTenant = 0;
  private readonly demand = new Set<string>();
  private readonly taskHints = new Map<string, Map<string, StoredEntity>>();
  private readonly waitingTenants = new Set<string>();
  private readonly nextScan = new Map<string, number>();
  wake(tenant: string): void { if (this.tenants.includes(tenant)) this.demand.add(tenant); }
  wakeCompletion(tenant: string): void { if (this.database.engine !== "postgres" || this.waitingTenants.has(tenant)) this.wake(tenant); }
  wakeTask(tenant: string, task: StoredEntity): void {
    if (!this.tenants.includes(tenant)) return;
    const hints = this.taskHints.get(tenant) ?? new Map<string, StoredEntity>();
    if (hints.size >= 256 && !hints.has(task.id)) { this.wake(tenant); return; }
    hints.set(task.id, task); this.taskHints.set(tenant, hints);
  }
  private draining = false;
  private readonly coordinator: SchedulerCoordinator | null;
  constructor(private readonly database: ExecutionDatabase, private readonly transactions: ExecutionTransactions, private readonly preparePort: PreparePort, private readonly tenants: readonly string[], private readonly worker: string, private readonly now: () => number = Date.now) { this.coordinator = database.engine === "postgres" ? new SchedulerCoordinator(database, worker, now) : null; }
  start(): void {
    if (this.timer) return; this.draining = false;
    this.timer = setInterval(() => {
      if (this.draining) return;
      // A slow tenant does not hold the next round for all other tenants. Each
      // tenant still has one local scan, and original SQL reservations arbitrate
      // concurrent schedulers. Bound pool demand independently of tenant count.
      for (let visited = 0; visited < this.tenants.length && this.live.size < 32; visited++) {
        const tenant = this.tenants[this.nextTenant++ % this.tenants.length]!;
        const scan = this.demand.has(tenant) || (this.nextScan.get(tenant) ?? 0) <= performance.now();
        if (this.live.has(tenant) || !scan && !this.taskHints.get(tenant)?.size) continue;
        if (scan) { this.demand.delete(tenant); this.nextScan.set(tenant, performance.now() + 500); }
        const work = this.tickTenant(tenant, scan).finally(() => { this.live.delete(tenant); });
        this.live.set(tenant, work); void work.catch(() => {});
      }
    }, 25); this.timer.unref();
  }
  private scope(tenant: string, actor: string, device: string | null): TxScope { return { tenant, actor, device, requestId: this.worker, observedAt: this.now(), service: true }; }
  private async tickTenant(tenant: string, scanRequired: boolean): Promise<void> {
      if (this.draining) return;
      if (this.coordinator && !await this.coordinator.owns(tenant)) return;
      const hints = this.taskHints.get(tenant);
      for (const [id, task] of hints ?? []) {
        if (this.preparing.has(id)) continue;
        hints!.delete(id); this.queueDelivery(tenant, task);
      }
      if (!hints?.size) this.taskHints.delete(tenant);
      if (!scanRequired) return;
      const pending = await this.database.transact(this.scope(tenant, "scheduler", null), { readOnly: true, metadataOnly: true, reads: [
        { name: "actions", table: "agent_actions", where: { state: "queued", operation: "cancel" }, limit: 16, truncate: true },
        { name: "approvals", table: "approvals", where: { state: "decision_recorded" }, limit: 16, truncate: true },
        ...(["waiting_placement", "waiting_dependency", "reserved", "session_created"] as const).map(state => ({ name: state, table: "tasks" as const, where: { state }, limit: 1000, truncate: true, order: "created_at" as const })),
        { name: "attempts", table: "attempts", idsFrom: { read: ["reserved", "session_created"], field: "attempt_id" } }
      ], apply: (rows, time) => ({ result: {
        control: rows.get("actions")!.length > 0 || rows.get("approvals")!.some(row => row.delivery_state !== "unknown" && row.delivery_state !== "confirmed"),
        waiting: ["waiting_placement", "waiting_dependency"].some(name => rows.get(name)!.some(task => !task.cancel_requested)),
        tasks: ["reserved", "session_created"].flatMap(name => rows.get(name)!).filter(task => !task.cancel_requested && rows.get("attempts")!.some(attempt => attempt.id === task.attempt_id && (attempt.worker_id === this.worker || Number(attempt.claim_until) <= time)))
      }, writes: [] }) });
      if (pending.waiting) this.waitingTenants.add(tenant); else this.waitingTenants.delete(tenant);
      if (!pending.control) for (const task of pending.tasks) this.queueDelivery(tenant, task);
      if (!pending.waiting && !pending.control) return;
      const scan = await this.database.transact(this.scope(tenant, "scheduler", null), { reads: [{ name: "actions", table: "agent_actions", where: { state: "queued", operation: "cancel" }, limit: 16, truncate: true }, { name: "cancelTasks", table: "tasks", idsFrom: { read: "actions", field: "message_id" } }, { name: "approvals", table: "approvals", where: { state: "decision_recorded" }, limit: 16, truncate: true }, { name: "waiting", table: "tasks", where: { state: "waiting_placement" }, limit: 1000, truncate: true, order: "created_at" }, { name: "dependencies", table: "tasks", where: { state: "waiting_dependency" }, limit: 1000, truncate: true, order: "created_at" }, { name: "reserved", table: "tasks", where: { state: "reserved" }, limit: 1000, truncate: true, order: "created_at" }, { name: "created", table: "tasks", where: { state: "session_created" }, limit: 1000, truncate: true, order: "created_at" }, { name: "claimedAttempts", table: "attempts", idsFrom: { read: ["reserved", "created"], field: "attempt_id" } }, { name: "fairness", table: "fairness" }, { name: "nodes", table: "nodes" }, { name: "profiles", table: "profiles" }, { name: "instances", table: "instances" }, { name: "checkouts", table: "checkouts" }, { name: "members", table: "memberships" }, { name: "grants", table: "grants" }, { name: "predecessors", table: "tasks", idsFrom: { read: ["waiting", "dependencies"], field: "predecessor_ids" } }], readOnly: true, metadataOnly: true, apply: (rows, time) => {
        const pending = ["reserved", "created"].flatMap(name => rows.get(name)!).filter(t => !t.cancel_requested && !this.preparing.has(t.id) && rows.get("claimedAttempts")!.some(attempt => attempt.id === t.attempt_id && (attempt.worker_id === this.worker || Number(attempt.claim_until) <= time)));
        const tasks = ["waiting", "dependencies"].flatMap(name => rows.get(name)!).filter(t => !t.cancel_requested);
        const eligibleNodes = (task: StoredEntity, input: TaskSubmission, profile: StoredEntity | undefined, requireFree = true) => rows.get("nodes")!.filter(node => {
          if (![...(profile?.node_pool as string[] ?? []), ...(task.allowed_prerequisite_nodes as string[] ?? [])].includes(node.id) || node.revoked_at !== null || node.draining || Number(node.last_seen_at) + 75000 <= time || input.target.mode === "fixed" && input.target.node_id !== node.id || requireFree && !resourceFits(node.approved_capacity as ResourceVector, node.used as ResourceVector, input.resources)) return false;
          const grants = rows.get("grants")!.filter(grant => grant.actor_id === task.actor_id && grant.space_id === task.space_id && grant.active === true && Number(grant.expires_at) > time);
          const allows = (operation: string, resource: string) => grants.some(grant => (grant.operations as string[]).includes(operation) && ((grant.resources as string[]).includes("*") || (grant.resources as string[]).includes(resource)));
          if (!(profile?.trust_profiles as string[] ?? []).includes(String(node.trust_profile)) || !allows("node.use", node.id)) return false;
          return rows.get("instances")!.some(instance => instance.node_id === node.id && instance.manifest_approved === true && instance.capability_verified === true && enforcedRuntimeFits(instance, input.resources) && (instance.account_owner === task.actor_id || node.trust_profile !== "owned-runtime" && allows("account.delegate", String(instance.account_owner))) && (profile?.providers as string[] ?? []).includes(String(instance.provider)) && (input.target.mode !== "fixed" || input.target.instance_id === instance.id) && rows.get("checkouts")!.some(checkout => checkout.node_id === node.id && (!instance.checkout_id || instance.checkout_id === checkout.id) && (!task.prerequisite_node_id || task.prerequisite_node_id === node.id) && (!task.prerequisite_checkout_id || task.prerequisite_checkout_id === checkout.id) && checkout.space_id === task.space_id && checkout.mode === "isolated" && checkout.provisioned !== false && (!requireFree || checkout.active_attempt === null) && allows("workspace.write", checkout.id) && (input.target.mode !== "fixed" || input.target.checkout_id === checkout.id)));
        });
        const stored = rows.get("fairness")!; const credits: FairCredit[] = stored.map(row => ({ key: String(row.key), deficit: Number(row.deficit), weight: Number(row.weight), lastSelected: Number(row.last_selected), reservedFor: row.reserved_for as string | null }));
        const selection = fairSelection(tasks.map(row => {
          const input = row.input as TaskSubmission, profile = rows.get("profiles")!.find(profile => profile.id === input.profile_id), member = rows.get("members")!.find(member => member.id === row.actor_id);
          const nodes = eligibleNodes(row, input, profile);
          const available = ["reserved", "session_created"].includes(String(row.state)) || nodes.some(node => resourceFits(node.approved_capacity as ResourceVector, node.used as ResourceVector, input.resources));
          const dependencyReady = input.predecessor_ids.every(id => rows.get("predecessors")!.some(predecessor => predecessor.id === id && predecessor.state === "completed" && predecessor.execution === "completed"));
          // Backfill protection asks whether the task fits an idle eligible
          // node. Current reservations must not remove that node before the
          // size check, otherwise small work can keep the large task starving.
          // Current grants/capabilities still apply; only transient occupancy
          // is ignored here. Actual placement retains its full atomic checks.
          const large = time - Number(row.created_at) >= 300000 && member?.status === "active" && Number(row.deadline) > time && dependencyReady && eligibleNodes(row, input, profile, false).some(node => resourceFits(node.approved_capacity as ResourceVector, { cpu_millis: "0", memory_bytes: "0", gpu_slots: "0", processes: "0", disk_bytes: "0", bandwidth_bytes: "0" }, input.resources) && resourceKeys.some(key => BigInt(input.resources[key]) * 2n >= BigInt((node.approved_capacity as ResourceVector)[key]) && BigInt(input.resources[key]) > 0n));
          const duration = Math.max(1, Math.min(3600, Number(profile?.estimated_runtime_seconds ?? 30)));
          return { id: row.id, tenant, space: String(row.space_id), actor: String(row.actor_id), createdAt: Number(row.created_at), priority: (profile?.priority === 1 ? 1 : 0) as 0 | 1, slotSeconds: duration, eligible: available && dependencyReady && member?.status === "active" && Number(row.deadline) > time, large };
        }), credits, time);
        const selected = tasks.find(row => row.id === selection.selected?.id) ?? null;
        const hintInput = selected?.input as TaskSubmission | undefined, hintProfile = hintInput ? rows.get("profiles")!.find(profile => profile.id === hintInput.profile_id) : null;
        const score = (node: StoredEntity) => {
          const instance = rows.get("instances")!.find(row => row.node_id === node.id && row.manifest_approved === true && row.capability_verified === true && (hintProfile?.providers as string[] ?? []).includes(String(row.provider)) && (hintInput?.target.mode !== "fixed" || hintInput.target.instance_id === row.id));
          const checkout = rows.get("checkouts")!.find(row => row.node_id === node.id && (!instance?.checkout_id || instance.checkout_id === row.id) && row.space_id === selected?.space_id && row.mode === "isolated" && row.provisioned !== false && row.active_attempt === null && (hintInput?.target.mode !== "fixed" || hintInput.target.checkout_id === row.id));
          return .4 * Number(node.queue_score ?? 0) + .3 * Number(checkout?.locality_score ?? 0) + .2 * Number(node.health_score ?? 0) + .1 * Number(instance?.cost_score ?? 1);
        };
        const candidateNodes = selected && hintInput ? eligibleNodes(selected, hintInput, hintProfile ?? undefined).sort((a,b) => score(a) - score(b) || Number(this.preparePort.isLocal?.(tenant, b.id) ?? false) - Number(this.preparePort.isLocal?.(tenant, a.id) ?? false) || a.id.localeCompare(b.id)).slice(0, 32).map(node => node.id) : [];
        const writes = selection.credits.map(credit => { const old = stored.find(row => row.key === credit.key); const value = { id: old?.id ?? credit.key.replaceAll(":", "."), revision: old ? (BigInt(old.revision) + 1n).toString() : "1", actor_id: selected?.actor_id ?? tasks[0]?.actor_id, space_id: selected?.space_id ?? tasks[0]?.space_id, key: credit.key, deficit: credit.deficit, weight: credit.weight, last_selected: credit.lastSelected, reserved_for: credit.reservedFor } as StoredEntity; return { table: "fairness" as const, value, expectedRevision: old?.revision ?? null }; });
        return { result: { pending, queue: selected ? { task: selected, fairWrites: writes, candidateNodes } : null, cancellations: rows.get("actions")!.map(action => ({ action, message: rows.get("cancelTasks")!.find(task => task.id === action.message_id) })), approvals: rows.get("approvals")!.filter(row => row.delivery_state !== "unknown" && row.delivery_state !== "confirmed") }, writes: [] };
      } });
      for (const { action, message } of scan.cancellations) { if (!message) continue; const actorScope = this.scope(tenant, String(action.actor_id), null); try { const draft = await this.transactions.cancellationPreparation(actorScope, String(message.id)); if (draft.target.target_kind !== "native") continue; const prepared = await this.preparePort.prepare(tenant, draft.target.node_id, draft); await this.transactions.authorizeAndRecordDelivery({ ...actorScope, observedAt: this.now() }, String(message.id), "cancel", prepared); } catch { /* Keeps the original action and never claims a stop without native evidence. */ } }
      for (const approval of scan.approvals) { const actorScope = this.scope(tenant, String(approval.actor_required), null); try { const draft = await this.transactions.approvalPreparation(actorScope, approval.id); if (draft.target.target_kind !== "native") continue; const prepared = await this.preparePort.prepare(tenant, draft.target.node_id, draft); await this.transactions.deliverApproval({ ...actorScope, observedAt: this.now() }, approval.id, prepared); } catch { /* same pending identity remains; admission does not replay committed effects */ } }
      for (const task of scan.pending) this.queueDelivery(tenant, task);
      const queue = scan.queue; if (!queue) return; const selectedQueue = queue.task; const scope = this.scope(tenant, String(selectedQueue.actor_id), selectedQueue.device_id as string | null);
      let task: TaskProjection = { id: selectedQueue.id, state: String(selectedQueue.state) } as TaskProjection;
      let preparation: ExecutionTicket | undefined;
      if (["waiting_placement", "waiting_dependency"].includes(String(selectedQueue.state))) {
        const placed = await this.transactions.reservePlacement(scope, selectedQueue.id, this.worker, queue.fairWrites, queue.candidateNodes.length ? queue.candidateNodes : undefined, true);
        task = placed; preparation = placed.preparation;
        // Hints may become stale or omit an eligible grant/account. Only the
        // original transaction can decide placement against the whole pool.
        if (task.state === "waiting_placement" && task.reason === "no_eligible_node" && queue.candidateNodes.length) { const placed = await this.transactions.reservePlacement({ ...scope, observedAt: this.now() }, selectedQueue.id, this.worker, queue.fairWrites, undefined, true); task = placed; preparation = placed.preparation; }
      }
      if (!["reserved", "session_created"].includes(task.state)) return;
      this.queueDelivery(tenant, { ...selectedQueue, state: task.state, revision: task.revision }, preparation); this.wake(tenant);
  }
  private queueDelivery(tenant: string, task: StoredEntity, preparation?: ExecutionTicket): void {
    if (this.draining || this.preparing.has(task.id) || this.preparing.size >= 256 || [...this.preparing.values()].filter(value => value.tenant === tenant).length >= 4) return;
    const old = this.preparedRevisions.get(task.id);
    if (old?.revision === task.revision && old.retryAt > performance.now()) return;
    if (!old && this.preparedRevisions.size >= 8192) this.preparedRevisions.delete(this.preparedRevisions.keys().next().value!);
    // This cache suppresses duplicate hints only. The original transaction also
    // compares the durable revision, so a forged/stale hint cannot suppress the
    // following real revision after a successful admission.
    this.preparedRevisions.set(task.id, { revision: task.revision, retryAt: Infinity });
    const work = this.deliver(tenant, task, preparation).then(admitted => { if (!admitted) this.preparedRevisions.set(task.id, { revision: task.revision, retryAt: performance.now() + 500 }); }).finally(() => { this.preparing.delete(task.id); });
    this.preparing.set(task.id, { tenant, work }); void work.catch(() => {});
  }
  private async deliver(tenant: string, task: StoredEntity, preparation?: ExecutionTicket): Promise<boolean> {
    const scope = this.scope(tenant, String(task.actor_id), task.device_id as string | null);
    try { const draft = preparation ?? await this.transactions.taskPreparation(scope, task.id, undefined, this.worker, task.revision), target = draft.target; if (target.target_kind !== "native") return false; const prepared = await this.preparePort.prepare(tenant, target.node_id, draft); await this.transactions.authorizeAndRecordDelivery({ ...scope, observedAt: this.now() }, task.id, draft.operation, prepared); return true; } catch { /* No native write without the committed original-chain envelope. */ return false; }
  }

  async stop(): Promise<void> { this.draining = true; clearInterval(this.timer); this.timer = undefined; await Promise.allSettled(this.live.values()); await Promise.allSettled([...this.preparing.values()].map(value => value.work)); await this.coordinator?.stop(); }
}
