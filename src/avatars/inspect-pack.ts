import { createHash } from "node:crypto";
import { inflateRawSync, inflateSync } from "node:zlib";
import { ClientError } from "../client-error.js";

export const PACK_LIMITS = {
  files: 32,
  compressed: 16 * 1024 * 1024,
  expanded: 64 * 1024 * 1024,
  decodeMs: 1500,
};

export const TIERS = {
  rich: { edge: 2048, pixels: 2048 * 2048 },
  phone: { edge: 1024, pixels: 1024 * 1024 * 4 },
  linuxfb: { edge: 512, pixels: 512 * 512 * 2 },
  mcu: { edge: 256, pixels: 256 * 256 },
} as const;

export type AvatarTier = keyof typeof TIERS;
const STATES = ["idle", "breathe", "blink", "mouth_closed", "mouth_half", "mouth_open"] as const;
const IMAGE = new Set(["png", "webp"]);

export interface SpriteManifest {
  schema: "sprite-v1";
  id: string;
  version: number;
  tier: AvatarTier;
  poster: string;
  canvas: { w: number; h: number };
  assets: Array<{ path: string; sha256: string; w: number; h: number }>;
  states: Record<string, { asset: string; fallback: "image" | "static" }>;
  anchors: { eyes: [number, number]; mouth: [number, number] };
  license: string;
}

interface ZipEntry { name: string; data: Buffer }

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function storeZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const checksum = crc32(file.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, file.data);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + file.data.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

function inflateLimited(input: Buffer, max: number, raw: boolean): Buffer {
  try {
    const codec = raw ? inflateRawSync : inflateSync;
    return codec(input, { maxOutputLength: max });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "ERR_BUFFER_TOO_LARGE") throw new ClientError("解压超出预算");
    throw new ClientError("压缩数据无效");
  }
}

export function readZip(bytes: Buffer): ZipEntry[] {
  if (bytes.length > PACK_LIMITS.compressed) throw new ClientError("包超过压缩上限");
  let eocd = -1;
  const scan = Math.min(bytes.length, 22 + 65535);
  for (let index = bytes.length - 22; index >= bytes.length - scan; index -= 1) {
    if (bytes.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new ClientError("包目录无效");
  if (bytes.readUInt16LE(eocd + 4) !== 0 || bytes.readUInt16LE(eocd + 6) !== 0) throw new ClientError("不支持分卷包");
  const count = bytes.readUInt16LE(eocd + 10);
  const directorySize = bytes.readUInt32LE(eocd + 12);
  const directoryOffset = bytes.readUInt32LE(eocd + 16);
  if (count === 0xffff || directorySize === 0xffffffff) throw new ClientError("不支持 zip64");
  if (count > PACK_LIMITS.files) throw new ClientError("包内文件过多");
  if (directoryOffset + directorySize > bytes.length) throw new ClientError("包目录越界");
  const entries: ZipEntry[] = [];
  let cursor = directoryOffset;
  const names = new Set<string>();
  let expanded = 0;
  const started = Date.now();
  for (let index = 0; index < count; index += 1) {
    if (Date.now() - started > PACK_LIMITS.decodeMs) throw new ClientError("解码超时");
    if (cursor + 46 > directoryOffset + directorySize) throw new ClientError("包目录截断");
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new ClientError("包目录无效");
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const checksum = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20);
    const uncompressed = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extra = bytes.readUInt16LE(cursor + 30);
    const comment = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const external = bytes.readUInt32LE(cursor + 38);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    cursor += 46 + nameLength + extra + comment;
    if ((flags & 0x1) !== 0 || (flags & 0x8) !== 0) throw new ClientError("不支持加密或尾部描述");
    if (method !== 0 && method !== 8) throw new ClientError("压缩方法不支持");
    if (((external >>> 16) & 0o170000) === 0o120000) throw new ClientError("包内不能有链接");
    if (!safeName(name)) throw new ClientError("包内路径无效");
    if (names.has(name)) throw new ClientError("包内路径重复");
    names.add(name);
    if (name.endsWith("/")) continue;
    expanded += uncompressed;
    if (expanded > PACK_LIMITS.expanded || uncompressed > PACK_LIMITS.expanded) throw new ClientError("解压超出预算");
    if (localOffset + 30 > bytes.length) throw new ClientError("本地文件头越界");
    if (bytes.readUInt32LE(localOffset) !== 0x04034b50) throw new ClientError("本地文件头无效");
    const localName = bytes.readUInt16LE(localOffset + 26);
    const localExtra = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    if (dataStart + compressed > bytes.length) throw new ClientError("文件数据越界");
    const payload = bytes.subarray(dataStart, dataStart + compressed);
    const data = method === 0 ? Buffer.from(payload) : inflateLimited(payload, uncompressed, true);
    if (data.length !== uncompressed || crc32(data) !== checksum) throw new ClientError("文件校验失败");
    const extension = name.split(".").pop()?.toLowerCase() ?? "";
    if (name !== "avatar.json" && !IMAGE.has(extension)) throw new ClientError("包内有不允许的文件类型");
    entries.push({ name, data });
  }
  return entries;
}

function safeName(name: string): boolean {
  if (name.length === 0 || name.length > 64) return false;
  if (name.includes("\\") || name.includes("\0") || name.startsWith("/") || name.includes("..")) return false;
  if (name.endsWith("/")) return !name.slice(0, -1).includes("/");
  return /^[A-Za-z0-9._-]+$/.test(name);
}

function pngSize(bytes: Buffer, tier: AvatarTier): { w: number; h: number } {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature)) throw new ClientError("PNG 无效");
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  let sawEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const start = offset + 8;
    if (start + length + 4 > bytes.length) throw new ClientError("PNG 块越界");
    const data = bytes.subarray(start, start + length);
    if (type === "IHDR") {
      if (length < 13) throw new ClientError("PNG 头无效");
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const color = data[9];
      const interlace = data[12];
      const table: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };
      channels = table[color ?? -1] ?? 0;
      if (depth !== 8 || channels === 0 || interlace !== 0) throw new ClientError("PNG 格式不支持");
    } else if (type === "IDAT") idat.push(Buffer.from(data));
    else     if (type === "IEND") sawEnd = true;
    else if (!/^[A-Za-z]{4}$/.test(type)) throw new ClientError("PNG 块无效");
    offset = start + length + 4;
  }
  const limit = TIERS[tier];
  if (!sawEnd || width < 1 || height < 1 || width > limit.edge || height > limit.edge || width * height > limit.pixels) {
    throw new ClientError("图片尺寸超出档位");
  }
  const expected = height * (1 + width * channels);
  const raw = inflateLimited(Buffer.concat(idat), expected, false);
  if (raw.length !== expected) throw new ClientError("PNG 像素数据无效");
  return { w: width, h: height };
}

function webpSize(bytes: Buffer, tier: AvatarTier): { w: number; h: number } {
  if (bytes.length < 16 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    throw new ClientError("WebP 无效");
  }
  let offset = 12;
  let size: { w: number; h: number } | null = null;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + length > bytes.length) throw new ClientError("WebP 块越界");
    if (type === "ANIM" || type === "ANMF") throw new ClientError("不支持动画 WebP");
    if (type === "VP8 " && length > 10) {
      const chunk = bytes.subarray(start, start + length);
      if (chunk.subarray(3, 6).toString("hex") !== "9d012a") {
        throw new ClientError("WebP 帧头无效");
      }
      const w = chunk.readUInt16LE(6) & 0x3fff;
      const h = chunk.readUInt16LE(8) & 0x3fff;
      size = { w, h };
    } else if (type === "VP8L" && length > 5) {
      const chunk = bytes.subarray(start, start + 5);
      if (chunk[0] !== 0x2f) throw new ClientError("WebP 无损头无效");
      const bits = chunk.readUInt32LE(1);
      size = { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    } else if (type === "VP8X" && length >= 10) {
      const chunk = bytes.subarray(start, start + length);
      size = { w: 1 + chunk.readUIntLE(4, 3), h: 1 + chunk.readUIntLE(7, 3) };
    }
    offset = start + length + (length % 2);
  }
  if (size === null) throw new ClientError("WebP 没有尺寸");
  const limit = TIERS[tier];
  if (size.w > limit.edge || size.h > limit.edge || size.w * size.h > limit.pixels) throw new ClientError("图片尺寸超出档位");
  return size;
}

function imageSize(name: string, bytes: Buffer, tier: AvatarTier): { w: number; h: number } {
  if (name.endsWith(".png")) return pngSize(bytes, tier);
  if (name.endsWith(".webp")) return webpSize(bytes, tier);
  throw new ClientError("图片类型不支持");
}

export function openSpritePack(bytes: Buffer): { manifest: SpriteManifest; files: Array<{ name: string; data: Buffer }> } {
  const manifest = inspectSpritePack(bytes);
  return { manifest, files: readZip(bytes).filter((entry) => entry.name !== "avatar.json") };
}

export function inspectSpritePack(bytes: Buffer): SpriteManifest {
  const entries = readZip(bytes);
  const json = entries.find((entry) => entry.name === "avatar.json");
  if (json === undefined) throw new ClientError("缺少 avatar.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(json.data.toString("utf8"));
  } catch {
    throw new ClientError("avatar.json 无效");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new ClientError("avatar.json 无效");
  const record = parsed as Record<string, unknown>;
  if (record.schema !== "sprite-v1") throw new ClientError("只接受 sprite-v1");
  if (JSON.stringify(record).includes("http://") || JSON.stringify(record).includes("https://") || JSON.stringify(record).includes("<script")) {
    throw new ClientError("清单不能带外链或脚本");
  }
  const tier = record.tier;
  if (tier !== "rich" && tier !== "phone" && tier !== "linuxfb" && tier !== "mcu") throw new ClientError("设备档无效");
  const files = new Map(entries.filter((entry) => entry.name !== "avatar.json").map((entry) => [entry.name, entry.data]));
  const poster = record.poster;
  if (typeof poster !== "string" || !files.has(poster)) throw new ClientError("缺少海报图");
  const posterBytes = files.get(poster);
  if (posterBytes === undefined) throw new ClientError("缺少海报图");
  const posterSize = imageSize(poster, posterBytes, tier);
  const assets = [...files.entries()].map(([path, data]) => ({ path, sha256: createHash("sha256").update(data).digest("hex"), ...imageSize(path, data, tier) }));
  const states: SpriteManifest["states"] = {};
  const declared = record.states;
  if (typeof declared !== "object" || declared === null) throw new ClientError("缺少六态");
  for (const state of STATES) {
    const value = (declared as Record<string, unknown>)[state];
    const asset = typeof value === "string" ? value : "";
    if (asset !== "" && files.has(asset)) states[state] = { asset, fallback: "image" };
    else states[state] = { asset: poster, fallback: "static" };
  }
  const anchors = record.anchors;
  const point = (value: unknown): [number, number] => {
    if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== "number" || typeof value[1] !== "number") return [0.5, 0.5];
    if (value[0] < 0 || value[0] > 1 || value[1] < 0 || value[1] > 1) throw new ClientError("锚点超出画布");
    return [value[0], value[1]];
  };
  const anchorRecord = typeof anchors === "object" && anchors !== null ? anchors as Record<string, unknown> : {};
  return {
    schema: "sprite-v1",
    id: typeof record.id === "string" && /^[0-9a-f]{32}$/.test(record.id) ? record.id : createHash("sha256").update(bytes).digest("hex").slice(0, 32),
    version: typeof record.version === "number" && record.version > 0 ? record.version : 1,
    tier,
    poster,
    canvas: posterSize,
    assets,
    states,
    anchors: { eyes: point(anchorRecord.eyes), mouth: point(anchorRecord.mouth) },
    license: typeof record.license === "string" ? record.license.slice(0, 120) : "user-owned",
  };
}
