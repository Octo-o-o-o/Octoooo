import { ApplicationError } from "../../shared/error.js";
import { AVATAR_STORAGE_CAP, deviceTier, tierRank } from "../domain/pack.js";
import type { AvatarRepository, AvatarDependencies, AvatarGrant } from "../ports/repository.js";

export class AvatarService {
  private stopped = false;
  private readonly imports = new Set<Promise<{ id: string; version: number; staged: true; variants: string[] }>>();
  constructor(private readonly repository: AvatarRepository, private readonly deps: AvatarDependencies) {}
  import(bytes: Buffer): Promise<{ id: string; version: number; staged: true; variants: string[] }> {
    const job = this.importPack(bytes); this.imports.add(job);
    void job.finally(() => this.imports.delete(job)).catch(() => undefined); return job;
  }
  async stop(): Promise<void> { this.stopped = true; await Promise.allSettled(this.imports); }
  private async importPack(bytes: Buffer): Promise<{ id: string; version: number; staged: true; variants: string[] }> {
    if (this.stopped) throw new ApplicationError("形象服务已停止", "unavailable");
    const opened = await this.deps.inspect(bytes), source = opened.variants[opened.variants.length - 1];
    if (this.stopped) throw new ApplicationError("形象服务已停止", "unavailable");
    if (!source) throw new ApplicationError("形象无效");
    const id = source.manifest.id;
    const incoming = opened.variants.reduce((sum, variant) => sum + variant.files.reduce((size, file) => size + file.data.length, 0), 0);
    const version = this.repository.transaction(() => {
      this.repository.reclaim(id);
      if (this.repository.storedBytes() + incoming > AVATAR_STORAGE_CAP) throw new ApplicationError("形象存储已满", "too_large");
      const next = Math.max(this.repository.latestVersion(id), this.repository.stage(id)?.version ?? 0) + 1;
      this.repository.stagePack(id, next, { ...source.manifest, version: next }, opened.variants, this.deps.now());
      return next;
    });
    return { id, version, staged: true, variants: opened.variants.map(variant => variant.tier) };
  }
  publish(id: string): { id: string; version: number } {
    return this.repository.transaction(() => {
      const stage = this.repository.stage(id);
      if (!stage || !this.repository.releaseExists(id, stage.version)) throw new ApplicationError("没有可发布的草稿", "not_found");
      this.repository.publish(id, stage, this.deps.now()); return { id, version: stage.version };
    });
  }
  grant(avatarId: string, deviceId: string): { granted: true; version: number; variant: string } {
    return this.repository.transaction(() => {
      const published = this.repository.published(avatarId);
      if (!published) throw new ApplicationError("形象不存在", "not_found");
      const device = this.deps.device(deviceId), wanted = deviceTier(device.formFactor);
      const variant = this.repository.variants(avatarId, published.version).filter(row => tierRank(row.tier) <= tierRank(wanted)).sort((a, b) => tierRank(b.tier) - tierRank(a.tier))[0];
      if (!variant) throw new ApplicationError("没有适合此设备的形象变体", "not_found");
      this.deps.preferences(deviceId); this.deps.select(deviceId, avatarId);
      this.repository.grant(avatarId, deviceId, device.bindingId, published.version, variant.variant);
      return { granted: true, version: published.version, variant: variant.variant };
    });
  }
  manifest(deviceId: string, avatarId: string): Record<string, unknown> {
    const grant = this.requireGrant(deviceId, avatarId), row = this.repository.manifest(avatarId, grant.version, grant.variant);
    if (!row) throw new ApplicationError("形象不存在", "not_found");
    if (tierRank(row.tier) > tierRank(deviceTier(this.deps.device(deviceId).formFactor))) throw new ApplicationError("形象超出本机档位", "not_found");
    return JSON.parse(row.manifest_json) as Record<string, unknown>;
  }
  file(deviceId: string, avatarId: string, name: string): Buffer {
    const grant = this.requireGrant(deviceId, avatarId), manifest = this.manifest(deviceId, avatarId);
    if (!Array.isArray(manifest.assets) || !manifest.assets.some(asset => typeof asset === "object" && asset !== null && (asset as { path?: string }).path === name)) throw new ApplicationError("素材不存在", "not_found");
    const bytes = this.repository.file(avatarId, grant.version, grant.variant, name);
    if (!bytes) throw new ApplicationError("素材不存在", "not_found"); return bytes;
  }
  state(avatarId: string, deviceId: string, bindingId: string): AvatarGrant | undefined { return this.repository.grantFor(avatarId, deviceId, bindingId); }
  publishedManifest(id: string): Record<string, unknown> {
    const value = this.repository.publishedManifest(id);
    if (value === undefined) throw new ApplicationError("形象不存在", "not_found"); return JSON.parse(value) as Record<string, unknown>;
  }
  private requireGrant(deviceId: string, avatarId: string): AvatarGrant {
    const device = this.deps.device(deviceId), prefs = this.deps.preferences(deviceId);
    if (!device.active || !device.parentActive || device.presentation === "silent" || prefs.avatar_id !== avatarId || prefs.desired_avatar !== 1) throw new ApplicationError("形象不存在", "not_found");
    const grant = this.repository.grantFor(avatarId, deviceId, device.bindingId);
    if (!grant || grant.version < 1 || grant.variant === "") throw new ApplicationError("形象不存在", "not_found"); return grant;
  }
}
