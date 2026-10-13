import { ClientError } from "../client-error.js";
import { buildVariants, inspectSpritePack as inspectRaw, openSpritePack as openRaw, storeZip as storeRaw } from "./inspect-pack.mjs";

export { PACK_LIMITS, TIERS } from "../modules/avatar/domain/pack.js";
export type { AvatarTier, SpriteManifest, SpriteVariant } from "../modules/avatar/domain/pack.js";
import type { SpriteManifest, SpriteVariant } from "../modules/avatar/domain/pack.js";

function wrap<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof ClientError) throw error;
    throw new ClientError(error instanceof Error ? error.message : "解码失败");
  }
}

export function storeZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  return storeRaw(files);
}

export function inspectSpritePack(bytes: Buffer): SpriteManifest {
  return wrap(() => inspectRaw(bytes) as SpriteManifest);
}

export function openSpritePack(bytes: Buffer): { manifest: SpriteManifest; files: Array<{ name: string; data: Buffer }> } {
  return wrap(() => openRaw(bytes) as { manifest: SpriteManifest; files: Array<{ name: string; data: Buffer }> });
}

export function spriteVariants(bytes: Buffer): SpriteVariant[] {
  return wrap(() => buildVariants(bytes) as SpriteVariant[]);
}
