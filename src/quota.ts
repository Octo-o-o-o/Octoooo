import { latestByProviderStamp, UsageFacts } from "./usage-facts.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { QuotaConfig } from "./config.js";
import type { QuotaWindowRow, Store } from "./store.js";

const execFileAsync = promisify(execFile);

const MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_LENGTH = 512;
const QUOTA_FAILURE = "配额采样失败：命令执行或来源数据不可用，保留历史窗口";

export function quotaProviderLabel(provider: string): string {
  if (provider === "devin") return "Devin";
  if (provider === "grok") return "Grok Build";
  if (provider === "zai" || provider === "glm") return "GLM";
  return provider;
}

export interface QuotaWindowView {
  key: string;
  title: string | null;
  window_minutes: number | null;
  used_percent: number | null;
  resets_at: string | null;
  reset_description: string | null;
  confidence: string | null;
  sampled_at: string;
  received_at: string;
  stale: boolean;
}

export interface QuotaAccountView {
  provider: string;
  account: string;
  label: string;
  windows: QuotaWindowView[];
}

export interface QuotaSamplerStatus {
  configured: boolean;
  interval_ms: number;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export interface QuotaProjection {
  schema_version: "1.1.0";
  generated_at: string;
  sampler: QuotaSamplerStatus;
  accounts: QuotaAccountView[];
}

export interface QuotaParseResult {
  rows: QuotaWindowRow[];
  skippedProviders: number;
}

export function splitCommandLine(line: string): string[] {
  const argv: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let hasToken = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? "";
    if (quote === "'") {
      if (char === "'") {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else if (char === "\\" && index + 1 < line.length && '\\"'.includes(line[index + 1] ?? "")) {
        current += line[index + 1];
        index += 1;
      } else {
        current += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      hasToken = true;
      continue;
    }
    if (char === "\\" && index + 1 < line.length && (process.platform !== "win32" || /[\s\\'"]/.test(line[index + 1]!))) {
      const escaped = line[index + 1];
      if (escaped !== undefined) {
        current += escaped;
        index += 1;
      }
      continue;
    }
    if (/\s/u.test(char)) {
      if (hasToken || current.length > 0) {
        argv.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += char;
  }
  if (quote !== null) {
    throw new Error("OCTO_QUOTA_COMMAND 引号未闭合");
  }
  if (hasToken || current.length > 0) {
    argv.push(current);
  }
  return argv;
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

function windowSortRank(key: string): number {
  if (key === "primary") return 0;
  if (key === "secondary") return 1;
  if (key === "tertiary") return 2;
  return 3;
}

export function buildProjection(
  store: Store,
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
          ? state.last_error : QUOTA_FAILURE,
    },
    accounts,
  };
}

export interface QuotaSamplerDeps {
  config: QuotaConfig;
  store: Store;
  onUpdate?: () => void;
}

export class QuotaSampler {
  private readonly facts: UsageFacts;
  private readonly config: QuotaConfig;
  private readonly store: Store;
  private readonly onUpdate: () => void;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<boolean> | null = null;
  private controller: AbortController | null = null;

  constructor(deps: QuotaSamplerDeps) {
    this.config = deps.config;
    this.store = deps.store;
    this.facts = new UsageFacts(deps.store);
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
      const argv = splitCommandLine(command);
      if (argv.length === 0 || argv[0] === undefined) {
        throw new Error("OCTO_QUOTA_COMMAND 为空");
      }
      let stdout: string;
      try {
        stdout = (await execFileAsync(argv[0], argv.slice(1), {
          timeout: this.config.timeoutMs,
          maxBuffer: MAX_BUFFER_BYTES,
          windowsHide: true,
          signal: controller.signal,
        })).stdout;
      } catch (error) {
        // CodexBar 在个别 provider 失败时仍可能 exit 1，但 stdout 已是可解析数组
        if (controller.signal.aborted) return false;
        const recovered = error !== null && typeof error === "object" && "stdout" in error
          && typeof error.stdout === "string" ? error.stdout : "";
        if (recovered.trim().length === 0) throw error;
        stdout = recovered;
      }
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
      this.facts.health("codexbar-cli", "unreachable");
      if (controller.signal.aborted) return false;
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
