import { ClientError } from "../client-error.js";
import { buildVariants, inspectSpritePack as inspectRaw, openSpritePack as openRaw, storeZip as storeRaw } from "./inspect-pack.mjs";

export const PACK_LIMITS = {
  files: 32,
  compressed: 16 * 1024 * 1024,
  expanded: 64 * 1024 * 1024,
  decodeMs: 1500,
} as const;

export const TIERS = {
  rich: { edge: 2048, pixels: 2048 * 2048 },
  phone: { edge: 1024, pixels: 1024 * 1024 * 4 },
  linuxfb: { edge: 512, pixels: 512 * 512 * 2 },
  mcu: { edge: 256, pixels: 256 * 256 },
} as const;

export type AvatarTier = keyof typeof TIERS;

export interface SpriteManifest {
  schema: "sprite-v1";
  id: string;
  version: number;
  tier: AvatarTier;
  poster: string;
  poster_rgb565?: string;
  canvas: { w: number; h: number };
  assets: Array<{ path: string; sha256: string; w: number; h: number }>;
  states: Record<string, { asset: string; fallback: "image" | "static" }>;
  anchors: { eyes: [number, number]; mouth: [number, number] };
  license: string;
}

export interface SpriteVariant {
  tier: AvatarTier;
  manifest: SpriteManifest;
  files: Array<{ name: string; data: Buffer }>;
}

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
