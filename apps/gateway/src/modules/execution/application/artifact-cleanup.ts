import { randomUUID } from "node:crypto";
import type { ArtifactService } from "./artifacts.js";

/** Scans a bounded page per tenant; only deterministic, domain-owned staging keys are erased. */
export class ArtifactCleanupWorker {
  private timer: NodeJS.Timeout | undefined;
  private live: Promise<void> | null = null;
  private readonly cursors = new Map<string, string | null>();
  constructor(private readonly artifacts: ArtifactService, private readonly tenants: readonly string[], private readonly now: () => number = Date.now) {}
  start(): void { if (this.timer) return; this.timer = setInterval(() => { if (!this.live) { this.live = this.tick().finally(() => { this.live = null; }); void this.live.catch(() => {}); } }, 5000); this.timer.unref(); }
  async tick(): Promise<void> { for (const tenant of this.tenants) { const result = await this.artifacts.cleanExpired({ tenant, actor: "artifact-cleaner", device: null, requestId: randomUUID(), observedAt: this.now(), service: true }, this.cursors.get(tenant) ?? null); this.cursors.set(tenant, result.cursor); } }
  async stop(): Promise<void> { clearInterval(this.timer); this.timer = undefined; await this.live; }
}
