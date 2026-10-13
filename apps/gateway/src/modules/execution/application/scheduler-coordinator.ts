import { createHash } from "node:crypto";
import { HostError, identifier } from "@anyvia/contracts/host";
import type { ExecutionDatabase, StoredEntity, TxScope } from "../ports/database.js";

/** Avoid duplicate scans across live replicas. This lease grants no execution,
 * budget, placement or native authority; original transactions still arbitrate. */
export class SchedulerCoordinator {
  private readonly cached = new Map<string, { until: number; owned: boolean }>();
  constructor(private readonly database: ExecutionDatabase, private readonly worker: string, private readonly now: () => number = Date.now) { identifier(worker); }
  async owns(tenant: string): Promise<boolean> {
    const at = this.now(), cached = this.cached.get(tenant); if (cached && cached.until > at) return cached.owned;
    if (this.database.schedulerLease) {
      const lease = await this.database.schedulerLease.touch(tenant, this.worker, at);
      const score = (worker: string) => createHash("sha256").update(tenant + ":" + worker).digest("hex");
      const owned = lease.peers.sort((a, b) => score(b).localeCompare(score(a)) || a.localeCompare(b))[0] === this.worker;
      this.cached.set(tenant, { until: this.now() + 2000, owned }); return owned;
    }
    const scope: TxScope = { tenant, actor: "scheduler-coordinator", device: null, requestId: this.worker, observedAt: at, service: true };
    const owned = await this.database.transact(scope, { reads: [{ name: "self", table: "scheduler_workers", where: { id: this.worker } }, { name: "live", table: "scheduler_workers", after: { expires_at: at }, limit: 65 }], apply: (rows, time) => {
      const previous = rows.get("self")![0], live = rows.get("live")!.filter(row => Number(row.expires_at) > time && row.id !== this.worker);
      if (live.length >= 64) throw new HostError("CAPACITY_EXHAUSTED");
      const next: StoredEntity = { id: this.worker, revision: previous ? (BigInt(previous.revision) + 1n).toString() : "1", expires_at: time + 8000 };
      const score = (worker: string) => createHash("sha256").update(tenant + ":" + worker).digest("hex");
      const winner = [...live.map(row => row.id), this.worker].sort((a, b) => score(b).localeCompare(score(a)) || a.localeCompare(b))[0];
      return { result: winner === this.worker, writes: [{ table: "scheduler_workers", value: next, expectedRevision: previous?.revision ?? null }] };
    } });
    this.cached.set(tenant, { until: this.now() + 2000, owned }); return owned;
  }
  async stop(): Promise<void> {
    if (this.database.schedulerLease) { await Promise.allSettled([...this.cached.keys()].map(tenant => this.database.schedulerLease!.release(tenant, this.worker))); this.cached.clear(); return; }
    await Promise.allSettled([...this.cached.keys()].map(tenant => this.database.transact({ tenant, actor: "scheduler-coordinator", device: null, requestId: this.worker, observedAt: this.now(), service: true }, { reads: [{ name: "self", table: "scheduler_workers", where: { id: this.worker } }], apply: rows => { const row = rows.get("self")![0]; return { result: undefined, writes: row ? [{ table: "scheduler_workers", value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), expires_at: 0 }, expectedRevision: row.revision }] : [] }; } })));
    this.cached.clear();
  }
}
