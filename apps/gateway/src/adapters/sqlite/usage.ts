import type { Store } from "../../store.js";
import type { UsageRepository } from "../../modules/usage/ports/repository.js";
import type { SourceHealth, UsageFact } from "@anyvia/contracts/resources";
export class SqliteUsageRepository implements UsageRepository {
  private readonly db;
  constructor(private readonly store: Store) {
    this.db = store.database;
    this.db.exec(`CREATE TABLE IF NOT EXISTS usage_observations (
      key TEXT NOT NULL, observer TEXT NOT NULL, observed_at TEXT NOT NULL, data_json TEXT NOT NULL,
      PRIMARY KEY(key,observer));
      CREATE TABLE IF NOT EXISTS usage_health (observer TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at TEXT NOT NULL);`);
  }
  transaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  setHealth(observer: string, status: SourceHealth, updatedAt: string): void {
    this.db.prepare("INSERT INTO usage_health VALUES (?,?,?) ON CONFLICT(observer) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at").run(observer, status, updatedAt);
  }
  health(): Array<{ observer: string; status: SourceHealth; updated_at: string }> {
    return this.db.prepare("SELECT * FROM usage_health ORDER BY observer").all() as Array<{ observer: string; status: SourceHealth; updated_at: string }>;
  }
  sameObservation(key: string, observer: string, observedAt: string): UsageFact | undefined {
    const row = this.db.prepare("SELECT data_json FROM usage_observations WHERE key=? AND observer=? AND observed_at=?").get(key, observer, observedAt) as { data_json: string } | undefined;
    return row === undefined ? undefined : JSON.parse(row.data_json) as UsageFact;
  }
  ingest(key: string, fact: UsageFact): void {
    this.db.prepare(`INSERT INTO usage_observations VALUES (?,?,?,?)
      ON CONFLICT(key,observer) DO UPDATE SET observed_at=excluded.observed_at,data_json=excluded.data_json
      WHERE excluded.observed_at > usage_observations.observed_at`).run(key, fact.observer, fact.observed_at, JSON.stringify(fact));
  }
  rows(): Array<{ key: string; fact: UsageFact }> {
    return (this.db.prepare("SELECT key,data_json FROM usage_observations ORDER BY key,observer").all() as Array<{ key: string; data_json: string }>).map(row => ({ key: row.key, fact: JSON.parse(row.data_json) as UsageFact }));
  }
  delete(key: string): void { this.db.prepare("DELETE FROM usage_observations WHERE key=?").run(key); }
  quotaWindows() { return this.store.listQuotaWindows(); }
  deleteQuotaWindow(provider: string, account: string, window: string): void { this.db.prepare("DELETE FROM quota_windows WHERE provider=? AND account=? AND window_key=?").run(provider, account, window); }
  device(id: string) { return this.store.getDevice(id); }
}
