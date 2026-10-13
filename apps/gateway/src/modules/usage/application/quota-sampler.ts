import type { UsageFacts } from "./service.js";
import type { QuotaRepository, QuotaConfig, QuotaCommand } from "../ports/quota.js";
import type { OfficialSample } from "../domain/official-quota.js";
import { parseQuotaCliOutput } from "../domain/quota-parser.js";
import { QUOTA_FAILURE } from "./quota-projection.js";
export interface OfficialQuotaSource { collect(signal: AbortSignal): Promise<OfficialSample> }
export interface QuotaSamplerDeps {
  config: QuotaConfig;
  store: QuotaRepository;
  onUpdate?: () => void;
  facts: UsageFacts;
  command: QuotaCommand;
  officialSource?: OfficialQuotaSource;
}

export class QuotaSampler {
  private readonly facts: UsageFacts;
  private readonly config: QuotaConfig;
  private readonly store: QuotaRepository;
  private readonly command: QuotaCommand;
  private readonly officialSource: OfficialQuotaSource | null;
  private readonly onUpdate: () => void;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<boolean> | null = null;
  private controller: AbortController | null = null;

  constructor(deps: QuotaSamplerDeps) {
    this.config = deps.config;
    this.store = deps.store;
    this.facts = deps.facts;
    this.command = deps.command;
    this.officialSource = deps.officialSource ?? null;
    this.facts.importLegacy(deps.store.listQuotaWindows());
    this.onUpdate = deps.onUpdate ?? ((): void => {});
  }

  private usesOfficial(): boolean {
    if (this.config.official !== true) return false;
    if (this.officialSource !== null) return true;
    return process.env.VITEST !== "true" || process.env.OCTO_QUOTA_OFFICIAL === "1";
  }

  start(): void {
    const configured = this.usesOfficial() || this.config.command !== null;
    this.store.setQuotaSamplerConfigured(configured);
    if (!configured) this.facts.health("codexbar-cli", "unconfigured");
    if (!configured || this.timer !== null) return;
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
    if (!this.usesOfficial() && this.config.command === null) return false;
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
    if (this.usesOfficial()) return this.performOfficialSample();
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

  private async performOfficialSample(): Promise<boolean> {
    const controller = new AbortController();
    this.controller = controller;
    this.store.recordQuotaAttempt(new Date().toISOString());
    try {
      const source = this.officialSource ?? {
        collect: async (signal: AbortSignal) => {
          const module = await import("../../../adapters/usage/official-quota.js");
          return module.collectOfficialQuota({
            timeoutMs: this.config.timeoutMs,
            signal,
            claudeUsageFile: this.config.claudeUsageFile ?? null,
          });
        },
      };
      const sample = await source.collect(controller.signal);
      if (controller.signal.aborted) return false;
      const amounts = sample.amounts ?? [];
      const refreshed = sample.refreshedProviders ?? [];
      if (sample.rows.length === 0 && amounts.length === 0 && refreshed.length === 0) {
        this.facts.health("provider-api", sample.unavailable.length > 0 ? "partial_failure" : "unconfigured");
        if (sample.unavailable.length === 0) this.store.recordQuotaSuccess(new Date().toISOString());
        else this.store.recordQuotaFailure(new Date().toISOString(), `部分来源没有官方读数（${sample.unavailable.join("、")}），保留历史窗口`);
        this.onUpdate();
        return sample.unavailable.length === 0;
      }
      const sampledAt = new Date().toISOString();
      this.store.runInTransaction(() => {
        if (sample.rows.length > 0) {
          this.store.replaceQuotaWindowsFromSample(sample.rows);
          this.facts.importLegacy(sample.rows, "provider-api");
          this.facts.forgetExcept(sample.rows);
        }
        this.facts.replaceAmounts(refreshed, amounts, sampledAt);
      });
      this.facts.health("provider-api", sample.unavailable.length > 0 ? "partial_failure" : "healthy");
      this.store.recordQuotaSuccess(new Date().toISOString());
      if (sample.unavailable.length > 0) {
        this.store.recordQuotaFailure(new Date().toISOString(), `部分来源没有官方读数（${sample.unavailable.join("、")}），保留历史窗口`);
      }
      this.onUpdate();
      return true;
    } catch {
      if (controller.signal.aborted) return false;
      this.facts.health("provider-api", "unreachable");
      this.store.recordQuotaFailure(new Date().toISOString(), QUOTA_FAILURE);
      this.onUpdate();
      return false;
    } finally {
      if (this.controller === controller) this.controller = null;
    }
    }
}
