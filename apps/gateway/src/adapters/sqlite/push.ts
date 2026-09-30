import type { Store } from "../../store.js";
import type { PushRepository } from "../../modules/push/ports/repository.js";
import type { PushProvider, PushRegistration } from "../../modules/push/domain/types.js";
export class SqlitePushRepository implements PushRepository {
  constructor(private readonly store: Store) {
    store.database.exec(`CREATE TABLE IF NOT EXISTS native_push_registrations (device_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, provider TEXT NOT NULL, token TEXT NOT NULL, revision TEXT NOT NULL, UNIQUE(provider,token));
      CREATE TABLE IF NOT EXISTS native_push_attempts (notification_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, provider TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL);
      UPDATE native_push_attempts SET state='unknown' WHERE state='sending';`);
  }
  getDevice(id: string) { return this.store.getDevice(id); }
  getActivity(id: string) { return this.store.getActivity(id); }
  lastAttempt(deviceId: string) { return this.store.database.prepare("SELECT state FROM native_push_attempts WHERE device_id=? ORDER BY updated_at DESC LIMIT 1").get(deviceId) as { state: string } | undefined; }
  register(row: PushRegistration): void {
    this.store.runInTransaction(() => {
      this.store.database.prepare("DELETE FROM native_push_registrations WHERE provider=? AND token=?").run(row.provider, row.token);
      this.store.database.prepare("INSERT INTO native_push_registrations VALUES (?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET fingerprint=excluded.fingerprint,provider=excluded.provider,token=excluded.token,revision=excluded.revision").run(row.device_id, row.fingerprint, row.provider, row.token, row.revision);
    });
  }
  remove(deviceId: string): void { this.store.database.prepare("DELETE FROM native_push_registrations WHERE device_id=?").run(deviceId); }
  registration(deviceId: string) { return this.store.database.prepare("SELECT * FROM native_push_registrations WHERE device_id=?").get(deviceId) as PushRegistration | undefined; }
  devices() { return this.store.database.prepare("SELECT device_id FROM native_push_registrations").all() as Array<{ device_id: string }>; }
  beginAttempt(id: string, deviceId: string, provider: PushProvider, at: string): boolean {
    return this.store.database.prepare("INSERT OR IGNORE INTO native_push_attempts VALUES (?,?,?,'sending',?)").run(id, deviceId, provider, at).changes > 0;
  }
  finishAttempt(id: string, state: string, at: string): void { this.store.database.prepare("UPDATE native_push_attempts SET state=?,updated_at=? WHERE notification_id=?").run(state, at, id); }
}
