import type { SpriteManifest, SpriteVariant } from "../domain/pack.js";
export interface AvatarVersion { version: number }
export interface AvatarGrant extends AvatarVersion { variant: string }
export interface AvatarStage extends AvatarVersion { tier: string; manifest_json: string }
export interface AvatarRepository {
  transaction<T>(operation: () => T): T;
  reclaim(id: string): void;
  storedBytes(): number;
  latestVersion(id: string): number;
  stage(id: string): AvatarStage | undefined;
  stagePack(id: string, version: number, manifest: SpriteManifest, variants: SpriteVariant[], now: number): void;
  releaseExists(id: string, version: number): boolean;
  publish(id: string, stage: AvatarStage, now: number): void;
  published(id: string): AvatarVersion | undefined;
  variants(id: string, version: number): Array<{ variant: string; tier: string }>;
  grant(id: string, deviceId: string, bindingId: string, version: number, variant: string): void;
  grantFor(id: string, deviceId: string, bindingId: string): AvatarGrant | undefined;
  manifest(id: string, version: number, variant: string): { manifest_json: string; tier: string } | undefined;
  publishedManifest(id: string): string | undefined;
  file(id: string, version: number, variant: string, name: string): Buffer | undefined;
}
export interface AvatarDependencies {
  now(): number;
  inspect(bytes: Buffer): Promise<{ variants: SpriteVariant[] }>;
  device(id: string): { active: boolean; parentActive: boolean; presentation: string; bindingId: string; formFactor: string };
  preferences(id: string): { avatar_id: string | null; desired_avatar: number };
  select(id: string, avatarId: string): void;
}
