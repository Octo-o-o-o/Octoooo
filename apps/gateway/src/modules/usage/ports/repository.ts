import type { PublicDevice } from "@anyvia/contracts/types";
import type { SourceHealth, UsageFact } from "@anyvia/contracts/resources";
import type { QuotaWindowRow } from "../domain/quota.js";
export interface UsageRepository {
  transaction<T>(operation: () => T): T;
  setHealth(observer: string, status: SourceHealth, updatedAt: string): void;
  health(): Array<{ observer: string; status: SourceHealth; updated_at: string }>;
  sameObservation(key: string, observer: string, observedAt: string): UsageFact | undefined;
  ingest(key: string, fact: UsageFact): void;
  rows(): Array<{ key: string; fact: UsageFact }>;
  delete(key: string): void;
  quotaWindows(): QuotaWindowRow[];
  deleteQuotaWindow(provider: string, account: string, window: string): void;
  device(id: string): PublicDevice | null;
}
export interface UsageAuthorization {
  active(deviceId: string): boolean;
  description(deviceId: string): { parent_id: string | null };
  quotaAllowed(deviceId: string, key: string): boolean;
}
