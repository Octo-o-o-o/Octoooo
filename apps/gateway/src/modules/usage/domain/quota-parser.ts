import type { QuotaWindowRow } from "./quota.js";
const MAX_TEXT_LENGTH = 512;
export interface QuotaParseResult { rows: QuotaWindowRow[]; skippedProviders: number }
export function quotaProviderLabel(provider: string): string {
  if (provider === "antigravity") return "Antigravity";
  if (provider === "devin") return "Devin";
  if (provider === "grok") return "Grok Build";
  if (provider === "zai" || provider === "glm") return "GLM";
  return provider;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > MAX_TEXT_LENGTH ? trimmed.slice(0, MAX_TEXT_LENGTH) : trimmed;
}

function numberOrNull(value: unknown): number | null {
  // usedPercent 等数值原样保留（可能 >100）；非有限数按未知处理，绝不补 0
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function timestampOrNull(value: unknown): string | null {
  const text = textOrNull(value);
  if (text === null || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/u.test(text)) return null;
  const millis = Date.parse(text);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

function identityOrNull(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength ? text : null;
}

function windowRow(
  base: {
    provider: string;
    account: string;
    label: string;
    confidence: string | null;
    sampledAt: string;
    receivedAt: string;
  },
  windowKey: string,
  title: string | null,
  window: Record<string, unknown>,
): QuotaWindowRow {
  return {
    provider: base.provider,
    account: base.account,
    window_key: windowKey,
    label: base.label,
    title,
    window_minutes: Number.isSafeInteger(window.windowMinutes)
      ? window.windowMinutes as number : null,
    used_percent: numberOrNull(window.usedPercent),
    resets_at: timestampOrNull(window.resetsAt),
    reset_description: textOrNull(window.resetDescription),
    confidence: base.confidence,
    sampled_at: base.sampledAt,
    received_at: base.receivedAt,
  };
}

export function parseQuotaCliOutput(stdout: string, receivedAt: string): QuotaParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout) as unknown;
  } catch {
    throw new Error("配额采样输出不是合法 JSON");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("配额采样输出必须是 JSON 数组");
  }
  const drafts: Array<{
    provider: string;
    account: string;
    loginMethod: string | null;
    label: string;
    confidence: string | null;
    sampledAt: string;
    usage: Record<string, unknown>;
  }> = [];
  let skippedProviders = 0;
  for (const entry of parsed) {
    const record = asRecord(entry);
    const provider = record === null ? null : identityOrNull(record.provider, 64);
    const usage = record === null ? null : asRecord(record.usage);
    // 失败或无 usage 的 provider 条目跳过（计数），不写任何窗口行
    if (provider === null || usage === null) {
      skippedProviders += 1;
      continue;
    }
    const identity = asRecord(usage.identity);
    const accountValue = identity?.accountEmail ?? identity?.accountID ?? identity?.accountOrganization ?? identity?.providerID ?? "default";
    const account = identityOrNull(accountValue, MAX_TEXT_LENGTH);
    const loginMethod = textOrNull(identity?.loginMethod);
    const display = quotaProviderLabel(provider);
    const label = (loginMethod === null ? display : `${display} · ${loginMethod}`).slice(0, MAX_TEXT_LENGTH);
    const confidence = textOrNull(usage.dataConfidence)?.slice(0, 64) ?? null;
    const sampledAt = timestampOrNull(usage.updatedAt);
    // 没有来源时间就不能把一次读取伪装成新采样。
    if (account === null || sampledAt === null) {
      skippedProviders += 1;
      continue;
    }
    drafts.push({ provider, account, loginMethod, label, confidence, sampledAt, usage });
  }
  const collisions = new Map<string, number>();
  for (const draft of drafts) {
    const key = `${draft.provider}\0${draft.account}`;
    collisions.set(key, (collisions.get(key) ?? 0) + 1);
  }
  const used = new Set<string>();
  const rows: QuotaWindowRow[] = [];
  for (const draft of drafts) {
    let account = draft.account;
    if ((collisions.get(`${draft.provider}\0${draft.account}`) ?? 0) > 1 && draft.loginMethod) {
      account = identityOrNull(`${draft.account}/${draft.loginMethod}`, MAX_TEXT_LENGTH) ?? draft.account;
    }
    let unique = account;
    let serial = 2;
    while (used.has(`${draft.provider}\0${unique}`)) {
      unique = identityOrNull(`${account}#${serial}`, MAX_TEXT_LENGTH) ?? `${account}#${serial}`;
      serial += 1;
    }
    used.add(`${draft.provider}\0${unique}`);
    const base = {
      provider: draft.provider,
      account: unique,
      label: draft.label,
      confidence: draft.confidence,
      sampledAt: draft.sampledAt,
      receivedAt,
    };
    const initialRows = rows.length;
    for (const key of ["primary", "secondary", "tertiary"] as const) {
      const window = asRecord(draft.usage[key]);
      if (window === null) continue;
      rows.push(windowRow(base, key, null, window));
    }
    const extras = draft.usage.extraRateWindows;
    if (Array.isArray(extras)) {
      for (const extra of extras) {
        const extraRecord = asRecord(extra);
        if (extraRecord === null) continue;
        const id = identityOrNull(extraRecord.id, MAX_TEXT_LENGTH - "extra:".length);
        const window = asRecord(extraRecord.window);
        if (id === null || window === null) continue;
        rows.push(
          windowRow(base, `extra:${id}`, textOrNull(extraRecord.title), window),
        );
      }
    }
    if (rows.length === initialRows) skippedProviders += 1;
  }
  return { rows, skippedProviders };
}
