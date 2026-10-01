import type { QuotaWindowRow } from "../domain/quota.js";
export interface QuotaConfig {
  command: string | null;
  intervalMs: number;
  timeoutMs: number;
  staleMs: number;
  /** 默认走官方客户端读数。设为 false 时才执行 command。 */
  official: boolean;
  claudeUsageFile: string | null;
}
export interface QuotaSamplerState { configured: boolean; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null }
export interface QuotaRepository {
  listQuotaWindows(): QuotaWindowRow[];
  quotaSamplerState(): QuotaSamplerState;
  setQuotaSamplerConfigured(value: boolean): void;
  recordQuotaAttempt(at: string): void;
  recordQuotaSuccess(at: string): void;
  recordQuotaFailure(at: string, error: string): void;
  runInTransaction<T>(operation: () => T): T;
  replaceQuotaWindowsFromSample(rows: QuotaWindowRow[]): void;
}
export interface QuotaCommand { run(command: string, timeoutMs: number, signal: AbortSignal): Promise<string> }
