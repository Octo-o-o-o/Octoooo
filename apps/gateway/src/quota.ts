import { UsageFacts } from "./usage-facts.js";
import { quotaCommand } from "./adapters/usage/quota-command.js";
import { QuotaSampler as QuotaApplication } from "./modules/usage/application/quota-sampler.js";
import type { Store } from "./store.js";
import type { QuotaConfig } from "./modules/usage/ports/quota.js";
export { splitCommandLine } from "./adapters/usage/quota-command.js";
export { parseQuotaCliOutput, quotaProviderLabel, type QuotaParseResult } from "./modules/usage/domain/quota-parser.js";
export { antigravityWindows, claudeOAuthWindows, claudeStatuslineWindows, codexWindows, cursorWindows, deepseekBalance, deepseekTodayCost, grokWindows, kimiWindows, zaiWindows } from "./modules/usage/domain/official-quota.js";
export { buildProjection } from "./modules/usage/application/quota-projection.js";
export type { QuotaWindowView, QuotaAccountView, QuotaSamplerStatus, QuotaProjection } from "@anyvia/contracts/resources";
export interface QuotaSamplerDeps { config: QuotaConfig; store: Store; onUpdate?: () => void }
export class QuotaSampler extends QuotaApplication {
  constructor(deps: QuotaSamplerDeps) {
    const officialSource = process.env.VITEST !== "true" || process.env.OCTO_QUOTA_OFFICIAL === "1" ? {
      collect: async (signal: AbortSignal) => {
        const { collectOfficialQuota } = await import("./adapters/usage/official-quota.js");
        return collectOfficialQuota({ timeoutMs: deps.config.timeoutMs, signal, claudeUsageFile: deps.config.claudeUsageFile ?? null });
      },
    } : undefined;
    super({ ...deps, command: quotaCommand, facts: new UsageFacts(deps.store), ...(officialSource ? { officialSource } : {}) });
  }
}
