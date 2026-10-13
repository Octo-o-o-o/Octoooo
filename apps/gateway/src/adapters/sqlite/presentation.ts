import type { JobRow, GrantRow, PrefsRow, ProfileRow, RefRow } from "../../modules/presentation/domain/records.js";
import type Database from "better-sqlite3";
import { sqliteUnitOfWork } from "./unit-of-work.js";
import type { PresentationRepository } from "../../modules/presentation/ports/repository.js";
export class SqlitePresentationRepository implements PresentationRepository {
  constructor(private readonly db: Database.Database) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS presentation_profiles (
        id TEXT PRIMARY KEY, revision INTEGER NOT NULL, adapter TEXT NOT NULL, endpoint TEXT NOT NULL,
        auth_mode TEXT NOT NULL, voice TEXT NOT NULL, model TEXT NOT NULL, allow_lan INTEGER NOT NULL,
        allow_loopback INTEGER NOT NULL, credential_ref TEXT
      );
      CREATE TABLE IF NOT EXISTS presentation_grants (
        profile_id TEXT NOT NULL, device_id TEXT NOT NULL, generation INTEGER NOT NULL, classes TEXT NOT NULL,
        max_calls INTEGER NOT NULL, max_bytes INTEGER NOT NULL, used_calls INTEGER NOT NULL DEFAULT 0,
        reserved_calls INTEGER NOT NULL DEFAULT 0, used_bytes INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(profile_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS presentation_prefs (
        device_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, desired_tts INTEGER NOT NULL DEFAULT 0,
        desired_avatar INTEGER NOT NULL DEFAULT 0, profile_id TEXT, avatar_id TEXT, quiet_json TEXT,
        manual_obeys_quiet INTEGER NOT NULL DEFAULT 1, hitl INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1), hitl_enabled INTEGER NOT NULL DEFAULT 0, hitl_device_id TEXT
      );
      CREATE TABLE IF NOT EXISTS presentation_jobs (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL, nonce TEXT, body_fingerprint TEXT NOT NULL, auto_key TEXT,
        intent TEXT NOT NULL, origin_json TEXT NOT NULL, profile_id TEXT NOT NULL, profile_revision INTEGER NOT NULL,
        prefs_revision INTEGER NOT NULL, content_revision INTEGER NOT NULL, binding_generation INTEGER NOT NULL,
        client_generation INTEGER NOT NULL, projection TEXT NOT NULL, spoken_text TEXT NOT NULL, content_hash TEXT NOT NULL,
        state TEXT NOT NULL, playback TEXT NOT NULL, start_consumed INTEGER NOT NULL DEFAULT 0,
        may_play_issued INTEGER NOT NULL DEFAULT 0, fence_id TEXT, fence_expires_at INTEGER, audio_rel TEXT,
        audio_bytes INTEGER, envelope_json TEXT, sample_rate INTEGER, sample_rate_source TEXT,
        cost_calls INTEGER NOT NULL DEFAULT 0, cost_bytes INTEGER, cost_amount TEXT, error_code TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS presentation_job_nonce ON presentation_jobs(device_id, nonce);
      CREATE UNIQUE INDEX IF NOT EXISTS presentation_job_auto ON presentation_jobs(auto_key) WHERE auto_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS presentation_attention (
        source_key TEXT PRIMARY KEY, status TEXT NOT NULL, availability TEXT NOT NULL, episode_id TEXT, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_refs (
        opaque_ref TEXT PRIMARY KEY, device_id TEXT NOT NULL, origin_json TEXT NOT NULL, projection TEXT NOT NULL,
        spoken_text TEXT NOT NULL, content_hash TEXT NOT NULL, content_revision INTEGER NOT NULL,
        auto_eligible INTEGER NOT NULL, cloud_allowed INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_audio (job_id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
    `);
    // Old candidate rows have no binding evidence and must not acquire new authority.
    for (const [table, column, definition] of [
      ["presentation_jobs", "authorization_key", "TEXT NOT NULL DEFAULT ''"],
      ["presentation_refs", "authorization_key", "TEXT NOT NULL DEFAULT ''"],
      ["presentation_prefs", "binding_id", "TEXT NOT NULL DEFAULT ''"],
      ["presentation_grants", "binding_id", "TEXT NOT NULL DEFAULT ''"],
      ["presentation_grants", "reserved_bytes", "INTEGER NOT NULL DEFAULT 0"],
      ["presentation_profiles", "revoked", "INTEGER NOT NULL DEFAULT 0"],
    ]) {
      const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (!columns.some((item) => item.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    this.db.prepare("INSERT INTO presentation_settings(id, hitl_enabled, hitl_device_id) VALUES (1, 0, NULL) ON CONFLICT(id) DO NOTHING").run();
  }
  transaction<T>(work: () => T): T { return sqliteUnitOfWork(this.db).run(work); }
  afterCommit(effect: () => void): void { sqliteUnitOfWork(this.db).afterCommit(effect); }
  selectAvatar(avatarId: string, deviceId: string): { changes: number } { return this.db.prepare("UPDATE presentation_prefs SET avatar_id=? WHERE device_id=?").run(avatarId, deviceId); }
  recoverSubmitting(now: number): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET state='upstream_unknown', error_code='restarted', cost_amount='unknown', updated_at=? WHERE state='submitting'").run(now); }
  queuedBefore(cutoff: number): JobRow[] { return this.db.prepare("SELECT * FROM presentation_jobs WHERE state='queued' AND created_at < ?").all(cutoff) as JobRow[]; }
  clearReferences(): { changes: number } { return this.db.prepare("DELETE FROM presentation_refs").run(); }
  createProfile(id: string, adapter: "doubao-v3-sse" | "openai-speech-binary-v1", endpoint: string, auth: unknown, voice: string, model: string, allowLan: 0 | 1, allowLoopback: 0 | 1): { changes: number } { return this.db.prepare(`INSERT INTO presentation_profiles
      (id, revision, adapter, endpoint, auth_mode, voice, model, allow_lan, allow_loopback, credential_ref)
      VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, NULL)`).run(id, adapter, endpoint, auth, voice, model, allowLan, allowLoopback); }
  setCredential(name: string, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_profiles SET credential_ref=?, revision=revision+1 WHERE id=?").run(name, id); }
  updateProfile(endpoint: string, auth: "api-key" | "bearer" | "none", voice: string, model: string, allowLan: 0 | 1, allowLoopback: 0 | 1, id: string): { changes: number } { return this.db.prepare(`UPDATE presentation_profiles SET endpoint=?, auth_mode=?, voice=?, model=?, allow_lan=?, allow_loopback=?, revision=revision+1 WHERE id=?`).run(endpoint, auth, voice, model, allowLan, allowLoopback, id); }
  revokeProfile(id: string): { changes: number } { return this.db.prepare("UPDATE presentation_profiles SET revoked=1, revision=revision+1 WHERE id=?").run(id); }
  selectProfile(profile_id: string, device_id: string): { changes: number } { return this.db.prepare("UPDATE presentation_prefs SET profile_id=? WHERE device_id=?").run(profile_id, device_id); }
  upsertGrant(grant: { profile_id: string; device_id: string; generation: number; classes: string; max_calls: number; max_bytes: number; }): { changes: number } { return this.db.prepare(`INSERT INTO presentation_grants
      (profile_id, device_id, generation, classes, max_calls, max_bytes, used_calls, reserved_calls, used_bytes)
      VALUES (@profile_id, @device_id, @generation, @classes, @max_calls, @max_bytes, 0, 0, 0)
      ON CONFLICT(profile_id, device_id) DO UPDATE SET
        generation=excluded.generation, classes=excluded.classes, max_calls=excluded.max_calls, max_bytes=excluded.max_bytes`).run(grant); }
  bindGrant(bindingId: string, profile_id: string, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_grants SET binding_id=? WHERE profile_id=? AND device_id=?").run(bindingId, profile_id, id); }
  clearHitlPreferences(): { changes: number } { return this.db.prepare("UPDATE presentation_prefs SET hitl=0").run(); }
  enableHitlPreference(now: number, deviceId: string): { changes: number } { return this.db.prepare("UPDATE presentation_prefs SET hitl=1, updated_at=? WHERE device_id=?").run(now, deviceId); }
  setHitlSettings(enabled: 0 | 1, deviceId: unknown): { changes: number } { return this.db.prepare("UPDATE presentation_settings SET hitl_enabled=?, hitl_device_id=? WHERE id=1").run(enabled, deviceId); }
  updatePreferences(revision: number, desiredTts: number, desiredAvatar: number, obey: number, quiet: string | null, now: number, id: string): { changes: number } { return this.db.prepare(`UPDATE presentation_prefs SET revision=?, desired_tts=?, desired_avatar=?, manual_obeys_quiet=?, quiet_json=?, updated_at=? WHERE device_id=?`).run(revision, desiredTts, desiredAvatar, obey, quiet, now, id); }
  attention(key: string): { status: string; availability: string; episode_id: string | null } | undefined { return this.db.prepare("SELECT status, availability, episode_id FROM presentation_attention WHERE source_key=?").get(key) as { status: string; availability: string; episode_id: string | null } | undefined; }
  upsertAttention(key: string, status: string, availability: string, episodeId: string | null, now: number): { changes: number } { return this.db.prepare(`INSERT INTO presentation_attention(source_key, status, availability, episode_id, updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(source_key) DO UPDATE SET
      status=excluded.status, availability=excluded.availability, episode_id=excluded.episode_id, updated_at=excluded.updated_at`).run(key, status, availability, episodeId, now); }
  hitlSettings(): { hitl_enabled: number; hitl_device_id: string | null } { return this.db.prepare("SELECT hitl_enabled, hitl_device_id FROM presentation_settings WHERE id=1").get() as { hitl_enabled: number; hitl_device_id: string | null }; }
  nextQueued(): { id: string } | undefined { return this.db.prepare("SELECT id FROM presentation_jobs WHERE state='queued' ORDER BY created_at LIMIT 1").get() as { id: string } | undefined; }
  commitPlaybackStart(fence: string, expires: number, now: number, jobId: string): { changes: number } { return this.db.prepare(`UPDATE presentation_jobs SET start_consumed=1, may_play_issued=1, playback='start_committed', fence_id=?, fence_expires_at=?, updated_at=? WHERE id=? AND start_consumed=0`).run(fence, expires, now, jobId); }
  renewFence(expires: number, now: number, jobId: string, fenceId: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET fence_expires_at=?, updated_at=? WHERE id=? AND fence_id=?").run(expires, now, jobId, fenceId); }
  cancelPlayback(now: number, jobId: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET state=CASE WHEN state='submitting' THEN 'cancelled' ELSE state END, playback='cancelled', updated_at=? WHERE id=?").run(now, jobId); }
  setPlayback(state: string, now: number, jobId: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET playback=?, updated_at=? WHERE id=?").run(state, now, jobId); }
  audio(jobId: string): { bytes: Buffer } | undefined { return this.db.prepare("SELECT bytes FROM presentation_audio WHERE job_id=?").get(jobId) as { bytes: Buffer } | undefined; }
  profiles(): unknown[] { return this.db.prepare("SELECT id, revision, adapter, endpoint, auth_mode, voice, model, allow_lan, allow_loopback, credential_ref IS NOT NULL AS secret FROM presentation_profiles").all(); }
  claimSubmission(now: number, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET state='submitting', cost_calls=1, cost_amount='unknown', updated_at=? WHERE id=? AND state='queued'").run(now, id); }
  consumeBudget(reservedBytes: number, usedBytes: number, profile_id: string, device_id: string): { changes: number } { return this.db.prepare("UPDATE presentation_grants SET reserved_calls=reserved_calls-1, used_calls=used_calls+1, reserved_bytes=MAX(0,reserved_bytes-?), used_bytes=used_bytes+? WHERE profile_id=? AND device_id=?").run(reservedBytes, usedBytes, profile_id, device_id); }
  audioStorageBytes(): { n: number } { return this.db.prepare("SELECT coalesce(sum(length(bytes)),0) AS n FROM presentation_audio").get() as { n: number }; }
  insertAudio(id: string, wav: Buffer): { changes: number } { return this.db.prepare("INSERT INTO presentation_audio(job_id, bytes) VALUES (?, ?)").run(id, wav); }
  readyAudio(path: string, audioBytes: number, envelope: string, sampleRate: number, sampleRateSource: string, costBytes: number, now: number, id: string): { changes: number } { return this.db.prepare(`UPDATE presentation_jobs SET state='ready', audio_rel=?, audio_bytes=?, envelope_json=?, sample_rate=?, sample_rate_source=?, cost_bytes=?, updated_at=? WHERE id=? AND state='submitting'`).run(path, audioBytes, envelope, sampleRate, sampleRateSource, costBytes, now, id); }
  markSubmitting(state: string, code: string, now: number, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET state=?, error_code=?, cost_amount=CASE WHEN cost_calls>0 THEN 'unknown' ELSE cost_amount END, updated_at=? WHERE id=? AND state='submitting'").run(state, code, now, id); }
  jobByNonce(deviceId: string, nonce: string): JobRow | undefined { return this.db.prepare("SELECT * FROM presentation_jobs WHERE device_id=? AND nonce=?").get(deviceId, nonce) as JobRow | undefined; }
  jobByAutoKey(autoKey: string): JobRow | undefined { return this.db.prepare("SELECT * FROM presentation_jobs WHERE auto_key=?").get(autoKey) as JobRow | undefined; }
  grantGeneration(id: string, deviceId: string): { generation: number } | undefined { return this.db.prepare("SELECT generation FROM presentation_grants WHERE profile_id=? AND device_id=?").get(id, deviceId) as { generation: number } | undefined; }
  reserveBudget(bytes: number, id: string, deviceId: string, requestedBytes: number): { changes: number } { return this.db.prepare("UPDATE presentation_grants SET reserved_calls=reserved_calls+1, reserved_bytes=reserved_bytes+? WHERE profile_id=? AND device_id=? AND used_calls + reserved_calls < max_calls AND used_bytes + reserved_bytes + ? <= max_bytes").run(bytes, id, deviceId, requestedBytes); }
  insertJob(id: string, deviceId: string, nonce: string | null, fingerprint: string, autoKey: string | null, intent: string, origin: string, profileId: string, revision: number, prefsRevision: number, contentRevision: number, generation: number, clientGeneration: number, projection: string, spoken: string, contentHash: string, now: number, updatedAt: number): { changes: number } { return this.db.prepare(`INSERT INTO presentation_jobs
      (id, device_id, nonce, body_fingerprint, auto_key, intent, origin_json, profile_id, profile_revision, prefs_revision,
       content_revision, binding_generation, client_generation, projection, spoken_text, content_hash, state, playback,
       cost_calls, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'not_started', 0, ?, ?)`).run(id, deviceId, nonce, fingerprint, autoKey, intent, origin, profileId, revision, prefsRevision, contentRevision, generation, clientGeneration, projection, spoken, contentHash, now, updatedAt); }
  bindJobAuthority(authority: string, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET authorization_key=? WHERE id=?").run(authority, id); }
  releaseBudget(bytes: number, profile_id: string, device_id: string): { changes: number } { return this.db.prepare("UPDATE presentation_grants SET reserved_calls=MAX(reserved_calls-1, 0), reserved_bytes=MAX(reserved_bytes-?, 0) WHERE profile_id=? AND device_id=?").run(bytes, profile_id, device_id); }
  releaseQueued(state: string, code: string, now: number, id: string): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET state=?, error_code=?, updated_at=? WHERE id=? AND state='queued'").run(state, code, now, id); }
  grant(id: string, deviceId: string): GrantRow | undefined { return this.db.prepare("SELECT * FROM presentation_grants WHERE profile_id=? AND device_id=?").get(id, deviceId) as GrantRow | undefined; }
  insertReference(opaque: string, deviceId: string, origin: string, projection: string, spoken: string, contentHash: string, revision: number, autoEligible: 0 | 1, cloudAllowed: 0 | 1, expiresAt: number): { changes: number } { return this.db.prepare(`INSERT INTO presentation_refs
      (opaque_ref, device_id, origin_json, projection, spoken_text, content_hash, content_revision, auto_eligible, cloud_allowed, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(opaque, deviceId, origin, projection, spoken, contentHash, revision, autoEligible, cloudAllowed, expiresAt); }
  bindReferenceAuthority(authority: string, opaque: string): { changes: number } { return this.db.prepare("UPDATE presentation_refs SET authorization_key=? WHERE opaque_ref=?").run(authority, opaque); }
  expireReferences(now: number): { changes: number } { return this.db.prepare("DELETE FROM presentation_refs WHERE expires_at <= ?").run(now); }
  referenceByOrigin(id: string, origin: string): { opaque_ref: string } | undefined { return this.db.prepare("SELECT opaque_ref FROM presentation_refs WHERE device_id=? AND origin_json=?").get(id, origin) as { opaque_ref: string } | undefined; }
  references(id: string): Array<{ opaque_ref: string; origin_json: string; expires_at: number }> { return this.db.prepare("SELECT opaque_ref, origin_json, expires_at FROM presentation_refs WHERE device_id=? ORDER BY expires_at DESC LIMIT 20").all(id) as Array<{ opaque_ref: string; origin_json: string; expires_at: number }>; }
  deletePreferences(deviceId: string): { changes: number } { return this.db.prepare("DELETE FROM presentation_prefs WHERE device_id=?").run(deviceId); }
  createPreferences(deviceId: string, now: number): { changes: number } { return this.db.prepare("INSERT INTO presentation_prefs(device_id, revision, desired_tts, desired_avatar, updated_at) VALUES (?, 1, 0, 0, ?)").run(deviceId, now); }
  bindPreferences(bindingId: string, deviceId: string): { changes: number } { return this.db.prepare("UPDATE presentation_prefs SET binding_id=? WHERE device_id=?").run(bindingId, deviceId); }
  preferences(deviceId: string): PrefsRow | undefined { return this.db.prepare("SELECT * FROM presentation_prefs WHERE device_id=?").get(deviceId) as PrefsRow | undefined; }
  profile(id: string): ProfileRow | undefined { return this.db.prepare("SELECT * FROM presentation_profiles WHERE id=?").get(id) as ProfileRow | undefined; }
  liveReference(opaque: string, deviceId: string, now: number): RefRow | undefined { return this.db.prepare("SELECT * FROM presentation_refs WHERE opaque_ref=? AND device_id=? AND expires_at>?").get(opaque, deviceId, now) as RefRow | undefined; }
  job(id: string): JobRow | undefined { return this.db.prepare("SELECT * FROM presentation_jobs WHERE id=?").get(id) as JobRow | undefined; }
  attentionEpisode(sourceKey: string): { status: string; availability: string; episode_id: string | null } | undefined { return this.db.prepare("SELECT episode_id, status, availability FROM presentation_attention WHERE source_key=?").get(sourceKey) as { status: string; availability: string; episode_id: string | null } | undefined; }
  expirePlayback(now: number, expiresBefore: number): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET playback='playback_unknown', updated_at=? WHERE start_consumed=1 AND playback IN ('start_committed','playing') AND fence_expires_at<=?").run(now, expiresBefore); }
  queuedThrough(cutoff: number): JobRow[] { return this.db.prepare("SELECT * FROM presentation_jobs WHERE state='queued' AND created_at<=?").all(cutoff) as JobRow[]; }
  expireReferencesInclusive(now: number): { changes: number } { return this.db.prepare("DELETE FROM presentation_refs WHERE expires_at<=?").run(now); }
  expireAudio(cutoff: number): { changes: number } { return this.db.prepare("DELETE FROM presentation_audio WHERE job_id IN (SELECT id FROM presentation_jobs WHERE created_at<=?)").run(cutoff); }
  redactJobs(cutoff: number): { changes: number } { return this.db.prepare("UPDATE presentation_jobs SET spoken_text='', envelope_json=NULL, audio_rel=NULL WHERE created_at<=?").run(cutoff); }
  openJobs(id: string): JobRow[] { return this.db.prepare("SELECT * FROM presentation_jobs WHERE device_id=? AND state IN ('queued','submitting','ready') AND playback IN ('not_started','start_committed','playing') ORDER BY created_at DESC LIMIT 20").all(id) as JobRow[]; }
}
