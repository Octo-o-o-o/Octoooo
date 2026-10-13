export interface GatewayWorker {
  name: string;
  phase?: "before-ready" | "ready";
  start?(): void | Promise<void>;
  stopOrder: number;
  stop(): void | Promise<void>;
}
/** Also drains constructed-but-not-started workers after partial bootstrap failure. */
export class GatewayWorkers {
  private closing: Promise<unknown[]> | null = null;
  private closed = false;
  constructor(private readonly workers: readonly GatewayWorker[]) {
    if (new Set(workers.map(worker => worker.name)).size !== workers.length) throw new Error("Duplicate Gateway worker registration");
  }
  begin(): void {
    if (this.closing && !this.closed) throw new Error("Gateway workers are still draining");
    this.closing = null; this.closed = false;
  }
  async start(phase: "before-ready" | "ready"): Promise<void> {
    for (const worker of this.workers) {
      if (this.closing) throw new Error("Gateway workers are stopping");
      if (worker.phase === phase) await worker.start?.();
    }
  }
  stop(): Promise<unknown[]> {
    if (this.closing) return this.closing;
    this.closing = Promise.resolve().then(() => this.drain()); return this.closing;
  }
  private async drain(): Promise<unknown[]> {
    const errors: unknown[] = [];
    for (const worker of [...this.workers].sort((a, b) => a.stopOrder - b.stopOrder)) {
      try { await worker.stop(); } catch (error) { errors.push(error); }
    }
    this.closed = true; return errors;
  }
}
