export function storeZip(files: Array<{ name: string; data: Buffer }>): Buffer;
export function inspectSpritePack(bytes: Buffer): unknown;
export function openSpritePack(bytes: Buffer): unknown;
export function buildVariants(bytes: Buffer): unknown;

export function encodePng(decoded: { w: number; h: number; channels: number; color: number; pixels: Buffer }): Buffer;
export function decodePng(bytes: Buffer): { w: number; h: number; channels: number; color: number; pixels: Buffer };
