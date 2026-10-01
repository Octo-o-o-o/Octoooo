import type { QuotaProjection, QuotaAccountView } from "@anyvia/contracts/resources";
import { latestByProviderStamp } from "../domain/facts.js";
import type { QuotaRepository } from "../ports/quota.js";
export const QUOTA_FAILURE = "配额采样失败：命令执行或来源数据不可用，保留历史窗口";
function windowSortRank(key: string): number {
  if (key === "primary") return 0;
  if (key === "secondary") return 1;
  if (key === "tertiary") return 2;
  return 3;
}

export function buildProjection(
  store: QuotaRepository,
  now: Date,
  options: { staleMs: number; intervalMs: number },
): QuotaProjection {
  const state = store.quotaSamplerState();
  const rows = latestByProviderStamp(
    store.listQuotaWindows(),
    (row) => `${row.provider}\0${row.account}`,
    (row) => row.sampled_at,
  );
  rows.sort((a, b) => {
    const provider = a.provider.localeCompare(b.provider);
    if (provider !== 0) return provider;
    const account = a.account.localeCompare(b.account);
    if (account !== 0) return account;
    const rank = windowSortRank(a.window_key) - windowSortRank(b.window_key);
    if (rank !== 0) return rank;
    return a.window_key.localeCompare(b.window_key);
  });
  const accounts: QuotaAccountView[] = [];
  const byAccount = new Map<string, QuotaAccountView>();
  for (const row of rows) {
    const groupKey = JSON.stringify([row.provider, row.account]);
    let account = byAccount.get(groupKey);
    if (account === undefined) {
      account = {
        provider: row.provider,
        account: row.account,
        label: row.label,
        windows: [],
      };
      byAccount.set(groupKey, account);
      accounts.push(account);
    }
    const sampledMs = Date.parse(row.sampled_at);
    account.windows.push({
      key: row.window_key,
      title: row.title,
      window_minutes: row.window_minutes,
      used_percent: row.used_percent,
      resets_at: row.resets_at,
      reset_description: row.reset_description,
      confidence: row.confidence,
      sampled_at: row.sampled_at,
      received_at: row.received_at,
      stale: Number.isNaN(sampledMs)
        ? true
        : sampledMs > now.getTime() || now.getTime() - sampledMs > options.staleMs,
    });
  }
  return {
    schema_version: "1.1.0",
    generated_at: now.toISOString(),
    sampler: {
      configured: state.configured,
      interval_ms: options.intervalMs,
      last_attempt_at: state.last_attempt_at,
      last_success_at: state.last_success_at,
      last_error: state.last_error === null ? null
        : /^部分来源不可用（\d+ 项），保留历史窗口$/u.test(state.last_error)
          || /^部分来源没有官方读数（[^，]{1,120}），保留历史窗口$/u.test(state.last_error)
          ? state.last_error : QUOTA_FAILURE,
    },
    accounts,
  };
}
