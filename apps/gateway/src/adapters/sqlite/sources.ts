import type { Store } from "../../store.js";
import type { SourceRepository, SourceRow } from "../../modules/sources/ports/repository.js";
import type { SourceIdentity } from "../../modules/sources/domain/identity.js";
import type { SourceHealth, SourceObservation, SourceStatus } from "@anyvia/contracts/resources";
const decode = (row: unknown): SourceObservation | undefined => row === undefined ? undefined : JSON.parse((row as { data_json: string }).data_json) as SourceObservation;
export class SqliteSourceRepository implements SourceRepository {
  private readonly db;
  constructor(private readonly store: Store) {
    this.db = store.database;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS source_hook_status (source_key TEXT PRIMARY KEY, observed_at INTEGER NOT NULL, status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS source_health (identity_key TEXT PRIMARY KEY, identity_json TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS source_observations (observation_id TEXT PRIMARY KEY, source_key TEXT NOT NULL, observed_at TEXT NOT NULL, received_at TEXT NOT NULL, data_json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS source_observation_order ON source_observations(source_key,observed_at);
      CREATE TABLE IF NOT EXISTS source_current (source_key TEXT PRIMARY KEY, observation_id TEXT NOT NULL);
    `);
  }
  transaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  healthStatus(key: string): SourceHealth | undefined { return (this.db.prepare("SELECT status FROM source_health WHERE identity_key=?").get(key) as { status: SourceHealth } | undefined)?.status; }
  setHealth(key: string, identity: SourceIdentity, status: SourceHealth, observedAt: string): boolean {
    return this.db.prepare("INSERT INTO source_health VALUES (?,?,?,?) ON CONFLICT(identity_key) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at WHERE excluded.updated_at > source_health.updated_at").run(key, JSON.stringify(identity), status, observedAt).changes > 0;
  }
  health(): Array<{ identity: SourceIdentity; status: SourceHealth; updated_at: string }> {
    return (this.db.prepare("SELECT * FROM source_health ORDER BY identity_key").all() as Array<{ identity_json: string; status: SourceHealth; updated_at: string }>).map(row => ({ identity: JSON.parse(row.identity_json) as SourceIdentity, status: row.status, updated_at: row.updated_at }));
  }
  syncAvailable(): boolean { return !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_changes'").get(); }
  changed(key: string): void { this.db.prepare("INSERT INTO sync_changes(kind,id,operation) VALUES ('source',?,'upsert')").run(key); }
  setHook(key: string, observedAt: number, status: SourceStatus): void { this.db.prepare("INSERT INTO source_hook_status VALUES (?,?,?) ON CONFLICT(source_key) DO UPDATE SET observed_at=excluded.observed_at,status=excluded.status").run(key, observedAt, status); }
  pruneHooks(before: number): void { this.db.prepare("DELETE FROM source_hook_status WHERE observed_at<?").run(before); }
  hook(key: string): { observed_at: number; status: SourceStatus } | undefined { return this.db.prepare("SELECT observed_at,status FROM source_hook_status WHERE source_key=?").get(key) as { observed_at: number; status: SourceStatus } | undefined; }
  observation(id: string): SourceObservation | undefined { return decode(this.db.prepare("SELECT data_json FROM source_observations WHERE observation_id=?").get(id)); }
  current(key: string): SourceObservation | undefined { return decode(this.db.prepare("SELECT o.data_json FROM source_current c JOIN source_observations o ON c.observation_id=o.observation_id WHERE c.source_key=?").get(key)); }
  insert(key: string, observation: SourceObservation): void { this.db.prepare("INSERT INTO source_observations VALUES (?,?,?,?,?)").run(observation.observation_id, key, observation.source_observed_at, observation.received_at, JSON.stringify(observation)); }
  setCurrent(key: string, id: string): void { this.db.prepare("INSERT INTO source_current VALUES (?,?) ON CONFLICT(source_key) DO UPDATE SET observation_id=excluded.observation_id").run(key, id); }
  legacyAttention(transition: string, observation: SourceObservation): void { this.db.prepare("INSERT OR IGNORE INTO attention_intents(transition_key,observation_json) VALUES (?,?)").run(transition, JSON.stringify(observation)); }
  history(key: string): SourceObservation[] { return this.db.prepare("SELECT data_json FROM source_observations WHERE source_key=? ORDER BY observed_at DESC").all(key).map(row => decode(row)!); }
  observedStatus(version: string, key: string): SourceStatus | null { return (this.db.prepare("SELECT json_extract(data_json,'$.status') state FROM source_observations WHERE observation_id=? AND source_key=?").get(version, key) as { state: SourceStatus } | undefined)?.state ?? null; }
  healthRows(): SourceRow[] { return (this.db.prepare("SELECT source_key,data_json FROM source_observations WHERE observation_id IN (SELECT observation_id FROM source_current)").all() as Array<{ source_key: string; data_json: string }>).map(row => ({ key: row.source_key, observation: decode(row)! })); }
  currentRows(): SourceRow[] { return (this.db.prepare("SELECT c.source_key,o.data_json FROM source_current c JOIN source_observations o ON o.observation_id=c.observation_id ORDER BY c.source_key").all() as Array<{ source_key: string; data_json: string }>).map(row => ({ key: row.source_key, observation: decode(row)! })); }
  attentionAvailable(): boolean { return !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_attention_requests'").get(); }
  pendingAttention(key: string, after: string): string | undefined { return (this.db.prepare("SELECT observed_at FROM agent_attention_requests WHERE source_key=? AND state='observed' AND observed_at>? ORDER BY observed_at DESC LIMIT 1").get(key, after) as { observed_at: string } | undefined)?.observed_at; }
  attentionState(id: string): string | undefined { return (this.db.prepare("SELECT state FROM agent_attention_requests WHERE id=?").get(id) as { state: string } | undefined)?.state; }
}
