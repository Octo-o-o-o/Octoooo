export const PACK_LIMITS = {
  files: 32,
  compressed: 16 * 1024 * 1024,
  expanded: 64 * 1024 * 1024,
  decodeMs: 1500,
} as const;

export { AVATAR_TIER_LIMITS as TIERS } from "@anyvia/contracts/resources";

import type { AvatarTier, SpriteManifest } from "@anyvia/contracts/resources";
export type { AvatarTier, SpriteManifest } from "@anyvia/contracts/resources";

export interface SpriteVariant {
  tier: AvatarTier;
  manifest: SpriteManifest;
  files: Array<{ name: string; data: Buffer }>;
}


export const AVATAR_STORAGE_CAP = 32 * 1024 * 1024;
export function tierRank(tier: string): number { return ({ mcu: 0, linuxfb: 1, phone: 2, rich: 3 } as Record<string, number>)[tier] ?? 2; }
export function deviceTier(form: string): string { return form === "iot" || form === "wearable" ? "mcu" : form === "ambient" ? "linuxfb" : form === "computer" ? "rich" : "phone"; }
