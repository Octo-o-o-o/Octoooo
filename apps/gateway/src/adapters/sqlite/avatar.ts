import type Database from "better-sqlite3";
import { sqliteUnitOfWork } from "./unit-of-work.js";
import type { AvatarRepository, AvatarStage, AvatarGrant } from "../../modules/avatar/ports/repository.js";
import type { SpriteManifest, SpriteVariant } from "../../modules/avatar/domain/pack.js";
export class SqliteAvatarRepository implements AvatarRepository {
  constructor(private readonly db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS presentation_avatars (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, tier TEXT NOT NULL, manifest_json TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_files (
        avatar_id TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(avatar_id, name)
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_grants (
        avatar_id TEXT NOT NULL, device_id TEXT NOT NULL, PRIMARY KEY(avatar_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_stage (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, tier TEXT NOT NULL, manifest_json TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_stage_files (
        avatar_id TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(avatar_id, name)
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_releases (
        avatar_id TEXT NOT NULL, version INTEGER NOT NULL, variant TEXT NOT NULL, tier TEXT NOT NULL,
        manifest_json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(avatar_id, version, variant)
      );
      CREATE TABLE IF NOT EXISTS presentation_avatar_release_files (
        avatar_id TEXT NOT NULL, version INTEGER NOT NULL, variant TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL,
        PRIMARY KEY(avatar_id, version, variant, name)
      );
    `);
    for (const [table, column, definition] of [
      ["presentation_avatar_grants", "binding_id", "TEXT NOT NULL DEFAULT ''"],
      ["presentation_avatars", "published", "INTEGER NOT NULL DEFAULT 1"],
      ["presentation_avatar_grants", "version", "INTEGER NOT NULL DEFAULT 0"],
      ["presentation_avatar_grants", "variant", "TEXT NOT NULL DEFAULT ''"],
    ]) {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (!columns.some(row => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  transaction<T>(operation: () => T): T { return sqliteUnitOfWork(this.db).run(operation); }
  storedBytes(): number {
    return ["presentation_avatar_release_files", "presentation_avatar_stage_files", "presentation_avatar_files"].reduce((sum, table) => sum + (this.db.prepare(`SELECT coalesce(sum(length(bytes)),0) AS n FROM ${table}`).get() as { n: number }).n, 0);
  }
  latestVersion(id: string): number { return (this.db.prepare("SELECT MAX(version) AS version FROM presentation_avatar_releases WHERE avatar_id=?").get(id) as { version: number | null }).version ?? 0; }
  stage(id: string): AvatarStage | undefined { return this.db.prepare("SELECT * FROM presentation_avatar_stage WHERE id=?").get(id) as AvatarStage | undefined; }
  stagePack(id: string, version: number, manifest: SpriteManifest, variants: SpriteVariant[], now: number): void {
    this.db.prepare(`INSERT INTO presentation_avatar_stage(id, version, tier, manifest_json, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, tier=excluded.tier, manifest_json=excluded.manifest_json, created_at=excluded.created_at`).run(id, version, manifest.tier, JSON.stringify(manifest), now);
    this.db.prepare("DELETE FROM presentation_avatar_stage_files WHERE avatar_id=?").run(id);
    const release = this.db.prepare("INSERT INTO presentation_avatar_releases(avatar_id, version, variant, tier, manifest_json, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    const file = this.db.prepare("INSERT INTO presentation_avatar_release_files(avatar_id, version, variant, name, bytes) VALUES (?, ?, ?, ?, ?)");
    for (const variant of variants) {
      release.run(id, version, variant.tier, variant.tier, JSON.stringify({ ...variant.manifest, version }), now);
      for (const entry of variant.files) file.run(id, version, variant.tier, entry.name, entry.data);
    }
  }
  releaseExists(id: string, version: number): boolean { return this.db.prepare("SELECT 1 FROM presentation_avatar_releases WHERE avatar_id=? AND version=?").get(id, version) !== undefined; }
  publish(id: string, stage: AvatarStage, now: number): void {
    this.db.prepare(`INSERT INTO presentation_avatars(id, version, tier, manifest_json, created_at, published) VALUES (?, ?, ?, ?, ?, 1)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, tier=excluded.tier, manifest_json=excluded.manifest_json, created_at=excluded.created_at, published=1`).run(id, stage.version, stage.tier, stage.manifest_json, now);
  }
  published(id: string): { version: number } | undefined { return this.db.prepare("SELECT version FROM presentation_avatars WHERE id=? AND published=1").get(id) as { version: number } | undefined; }
  variants(id: string, version: number): Array<{ variant: string; tier: string }> { return this.db.prepare("SELECT variant, tier FROM presentation_avatar_releases WHERE avatar_id=? AND version=?").all(id, version) as Array<{ variant: string; tier: string }>; }
  grant(id: string, device: string, binding: string, version: number, variant: string): void {
    this.db.prepare("INSERT INTO presentation_avatar_grants(avatar_id, device_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(id, device);
    this.db.prepare("UPDATE presentation_avatar_grants SET binding_id=?, version=?, variant=? WHERE avatar_id=? AND device_id=?").run(binding, version, variant, id, device);
  }
  grantFor(id: string, device: string, binding: string): AvatarGrant | undefined { return this.db.prepare("SELECT version, variant FROM presentation_avatar_grants WHERE avatar_id=? AND device_id=? AND binding_id=?").get(id, device, binding) as AvatarGrant | undefined; }
  manifest(id: string, version: number, variant: string): { manifest_json: string; tier: string } | undefined { return this.db.prepare("SELECT manifest_json, tier FROM presentation_avatar_releases WHERE avatar_id=? AND version=? AND variant=?").get(id, version, variant) as { manifest_json: string; tier: string } | undefined; }
  publishedManifest(id: string): string | undefined { return (this.db.prepare("SELECT manifest_json FROM presentation_avatars WHERE id=?").get(id) as { manifest_json: string } | undefined)?.manifest_json; }
  file(id: string, version: number, variant: string, name: string): Buffer | undefined { return (this.db.prepare("SELECT bytes FROM presentation_avatar_release_files WHERE avatar_id=? AND version=? AND variant=? AND name=?").get(id, version, variant, name) as { bytes: Buffer } | undefined)?.bytes; }
  reclaim(id: string): void {
    this.db.prepare("DELETE FROM presentation_avatar_stage_files WHERE avatar_id=?").run(id);
    const keep = new Set<number>(), published = this.published(id);
    if (published) keep.add(published.version);
    for (const row of this.db.prepare("SELECT version FROM presentation_avatar_grants WHERE avatar_id=? AND version>0").all(id) as Array<{ version: number }>) keep.add(row.version);
    for (const row of this.db.prepare("SELECT DISTINCT version FROM presentation_avatar_releases WHERE avatar_id=?").all(id) as Array<{ version: number }>) {
      if (keep.has(row.version)) continue;
      this.db.prepare("DELETE FROM presentation_avatar_release_files WHERE avatar_id=? AND version=?").run(id, row.version);
      this.db.prepare("DELETE FROM presentation_avatar_releases WHERE avatar_id=? AND version=?").run(id, row.version);
    }
  }
}
