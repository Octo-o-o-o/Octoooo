import type { UsageFacts } from "./service.js";
import type { QuotaRepository, QuotaConfig, QuotaCommand } from "../ports/quota.js";
import { parseQuotaCliOutput } from "../domain/quota-parser.js";
import { QUOTA_FAILURE } from "./quota-projection.js";
export interface QuotaSamplerDeps {
  config: QuotaConfig;
  store: QuotaRepository;
  onUpdate?: () => void;
  facts: UsageFacts;
  command: QuotaCommand;
}

export class QuotaSampler {
  private readonly facts: UsageFacts;
  private readonly config: QuotaConfig;
  private readonly store: QuotaRepository;
  private readonly command: QuotaCommand;
  private readonly onUpdate: () => void;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<boolean> | null = null;
  private controller: AbortController | null = null;

  constructor(deps: QuotaSamplerDeps) {
    this.config = deps.config;
    this.store = deps.store;
    this.facts = deps.facts;
    this.command = deps.command;
    this.facts.importLegacy(deps.store.listQuotaWindows());
    this.onUpdate = deps.onUpdate ?? ((): void => {});
  }

  start(): void {
    this.store.setQuotaSamplerConfigured(this.config.command !== null);
    if (this.config.command === null) this.facts.health("codexbar-cli", "unconfigured");
    if (this.config.command === null || this.timer !== null) return;
    void this.sampleNow();
    this.timer = setInterval(() => {
      void this.sampleNow();
    }, this.config.intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.controller?.abort();
    await this.inFlight;
  }

  async sampleNow(): Promise<boolean> {
    if (this.config.command === null) return false;
    // 并发调用并入进行中的采样，保证等待者拿到的是完成后的状态
    if (this.inFlight !== null) return this.inFlight;
    const run = this.performSample();
    this.inFlight = run;
    try {
      return await run;
    } finally {
      this.inFlight = null;
    }
  }

  private async performSample(): Promise<boolean> {
    const command = this.config.command;
    if (command === null) return false;
    const controller = new AbortController();
    this.controller = controller;
    this.store.recordQuotaAttempt(new Date().toISOString());
    try {
      const stdout = await this.command.run(command, this.config.timeoutMs, controller.signal);
      if (controller.signal.aborted) return false;
      const { rows, skippedProviders } = parseQuotaCliOutput(stdout, new Date().toISOString());
      if (rows.length === 0) throw new Error("没有有效的配额窗口");
      this.store.runInTransaction(() => {
        this.store.replaceQuotaWindowsFromSample(rows);
        this.facts.importLegacy(rows);
        this.facts.forgetExcept(rows);
      });
      this.facts.health("codexbar-cli", skippedProviders > 0 ? "partial_failure" : "healthy");
      this.store.recordQuotaSuccess(new Date().toISOString());
      if (skippedProviders > 0) {
        this.store.recordQuotaFailure(new Date().toISOString(), `部分来源不可用（${skippedProviders} 项），保留历史窗口`);
      }
      this.onUpdate();
      return true;
    } catch {
      if (controller.signal.aborted) return false;
      this.facts.health("codexbar-cli", "unreachable");
      // 采样失败只更新 sampler_state，保留历史窗口行
      this.store.recordQuotaFailure(
        new Date().toISOString(),
        QUOTA_FAILURE,
      );
      this.onUpdate();
      return false;
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }
}
