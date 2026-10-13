import type Database from "better-sqlite3";
import type { ConsumptionConfig } from "./config.js";
import { readCodexBar, readerIdentity, verifyReader } from "./codexbar.js";
import type { ConsumptionSnapshot, ConsumptionTool } from "./contract.js";
import { ConsumptionStore } from "./store.js";

export interface ConsumptionReader {
  verify(config: ConsumptionConfig, signal: AbortSignal): Promise<string>;
  identity(config: ConsumptionConfig): Promise<string>;
  read(config: ConsumptionConfig, tool: ConsumptionTool, signal: AbortSignal): Promise<ConsumptionSnapshot>;
}
const defaultReader: ConsumptionReader = { verify: verifyReader, identity: readerIdentity, read: readCodexBar };
export class ConsumptionService {
  readonly store: ConsumptionStore;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: Promise<void> | undefined;
  private controller = new AbortController();
  constructor(db: Database.Database, readonly config: ConsumptionConfig, private reader = defaultReader, private now = Date.now) {
    this.store = new ConsumptionStore(db, config.sourceIdentity);
  }
  catalog() { return this.config.providers.map((tool) => ({ key: this.store.key(tool), label: `${tool} / 本机原生日志` })); }
  view(range: { from?: string; to?: string; days: number }, allowed: (key: string) => boolean) {
    return this.config.providers.filter((tool) => allowed(this.store.key(tool)))
      .map((tool) => this.store.query(tool, range, this.now(), this.config.staleMs));
  }
  start(): void {
    if (this.timer || this.pending || this.controller.signal.aborted) return;
    const cycle = () => {
      void this.poll().finally(() => {
        if (!this.controller.signal.aborted) { this.timer = setTimeout(cycle, this.config.intervalMs); this.timer.unref(); }
      });
    };
    cycle();
  }
  poll(): Promise<void> {
    if (this.pending) return this.pending;
    if (this.controller.signal.aborted) return Promise.resolve();
    this.pending = this.sample().finally(() => { this.pending = undefined; });
    return this.pending;
  }
  private async sample(): Promise<void> {
    const signal = this.controller.signal;
    let identity: string;
    try { identity = await this.reader.verify(this.config, signal); }
    catch {
      if (!signal.aborted) for (const tool of this.config.providers) this.store.fail(tool, "reader_verification_failed", this.now());
      return;
    }
    for (const tool of this.config.providers) {
      if (signal.aborted) return;
      try {
        if (await this.reader.identity(this.config) !== identity) throw new Error("reader_changed");
        const snapshot = await this.reader.read(this.config, tool, signal);
        if (await this.reader.identity(this.config) !== identity) throw new Error("reader_changed");
        if (!signal.aborted) this.store.accept(snapshot, this.now());
      } catch {
        if (!signal.aborted) this.store.fail(tool, "read_or_validation_failed", this.now());
      }
    }
  }
  async stop(): Promise<void> {
    this.controller.abort();
    clearTimeout(this.timer); this.timer = undefined;
    await this.pending;
  }
}
