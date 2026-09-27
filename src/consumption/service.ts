import type Database from "better-sqlite3";
import { assertSourceRoots, type ConsumptionConfig } from "./config.js";
import { readCodexBar, readCodexBarAll, readerIdentity, verifyReader } from "./codexbar.js";
import { consumptionToolLabel, type ConsumptionSnapshot, type ConsumptionTool } from "./contract.js";
import { ConsumptionStore } from "./store.js";
import { readYousageCosts } from "./yousage.js";

export interface ConsumptionReader {
  verify(config: ConsumptionConfig, signal: AbortSignal): Promise<string>;
  identity(config: ConsumptionConfig): Promise<string>;
  read(config: ConsumptionConfig, tool: ConsumptionTool, signal: AbortSignal): Promise<ConsumptionSnapshot>;
  readAll?(config: ConsumptionConfig, signal: AbortSignal): Promise<ConsumptionSnapshot[]>;
}
const defaultReader: ConsumptionReader = { verify: verifyReader, identity: readerIdentity, read: readCodexBar, readAll: readCodexBarAll };
export class ConsumptionService {
  readonly store: ConsumptionStore;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: Promise<void> | undefined;
  private controller = new AbortController();
  constructor(db: Database.Database, readonly config: ConsumptionConfig, private reader = defaultReader, private now = Date.now) {
    this.store = new ConsumptionStore(db, config.sourceIdentity);
  }
  catalog() {
    return this.toolOrder().map((tool) => ({ key: this.store.key(tool), label: `${consumptionToolLabel(tool)} / 来源报告` }));
  }
  view(range: { from?: string; to?: string; days: number }, allowed: (key: string) => boolean) {
    return this.toolOrder().filter((tool) => allowed(this.store.key(tool)))
      .map((tool) => this.store.query(tool, range, this.now(), this.config.staleMs));
  }
  private toolOrder(): ConsumptionTool[] {
    const tools = [...this.config.providers];
    for (const tool of this.store.tools()) if (!tools.includes(tool)) tools.push(tool);
    return tools;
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
      if (!signal.aborted) for (const tool of this.toolOrder()) this.store.fail(tool, "reader_verification_failed", this.now());
      return;
    }
    if (this.reader.readAll) {
      try {
        if (await this.reader.identity(this.config) !== identity) throw new Error("reader_changed");
        const snapshots = await this.reader.readAll(this.config, signal);
        if (await this.reader.identity(this.config) !== identity) throw new Error("reader_changed");
        if (signal.aborted) return;
        let ledger: Awaited<ReturnType<typeof readYousageCosts>> | null = null;
        try { ledger = await readYousageCosts(this.config, this.now()); } catch { ledger = null; }
        const merged = [...snapshots];
        for (const extra of ledger ?? []) if (!merged.some((item) => item.tool === extra.tool)) merged.push(extra);
        if (this.config.yousage) assertSourceRoots(this.config);
        if (signal.aborted) return;
        for (const snapshot of merged) this.store.accept(snapshot, this.now());
        const keep = new Set(merged.map((snapshot) => snapshot.tool));
        if (!ledger) for (const tool of this.store.tools()) if (!snapshots.some((item) => item.tool === tool)) keep.add(tool);
        this.store.retain([...keep]);
      } catch {
        if (!signal.aborted) for (const tool of this.toolOrder()) this.store.fail(tool, "read_or_validation_failed", this.now());
      }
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
