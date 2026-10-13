import { createHash } from "node:crypto";
import { deflateSync, inflateRawSync, inflateSync } from "node:zlib";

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
};

const TIER_ORDER = ["mcu", "linuxfb", "phone", "rich"];
const STATES = ["idle", "breathe", "blink", "mouth_closed", "mouth_half", "mouth_open"];
const IMAGE = new Set(["png"]);

function fail(message) {
  const error = new Error(message);
  error.code = "PACK";
  throw error;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function storeZip(files) {
  const locals = [];
  const centrals = [];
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

function inflateLimited(input, max, raw) {
  try {
    const codec = raw ? inflateRawSync : inflateSync;
    return codec(input, { maxOutputLength: max });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "ERR_BUFFER_TOO_LARGE") fail("解压超出预算");
    fail("压缩数据无效");
  }
}

export function readZip(bytes) {
  if (bytes.length > PACK_LIMITS.compressed) fail("包超过压缩上限");
  let eocd = -1;
  const scan = Math.min(bytes.length, 22 + 65535);
  for (let index = bytes.length - 22; index >= bytes.length - scan; index -= 1) {
    if (bytes.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) fail("包目录无效");
  if (bytes.readUInt16LE(eocd + 4) !== 0 || bytes.readUInt16LE(eocd + 6) !== 0) fail("不支持分卷包");
  const count = bytes.readUInt16LE(eocd + 10);
  const directorySize = bytes.readUInt32LE(eocd + 12);
  const directoryOffset = bytes.readUInt32LE(eocd + 16);
  if (count === 0xffff || directorySize === 0xffffffff) fail("不支持 zip64");
  if (count > PACK_LIMITS.files) fail("包内文件过多");
  if (directoryOffset + directorySize > bytes.length) fail("包目录越界");
  const entries = [];
  let cursor = directoryOffset;
  const names = new Set();
  let expanded = 0;
  const started = Date.now();
  for (let index = 0; index < count; index += 1) {
    if (Date.now() - started > PACK_LIMITS.decodeMs) fail("解码超时");
    if (cursor + 46 > directoryOffset + directorySize) fail("包目录截断");
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) fail("包目录无效");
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
    if ((flags & 0x1) !== 0 || (flags & 0x8) !== 0) fail("不支持加密或尾部描述");
    if (method !== 0 && method !== 8) fail("压缩方法不支持");
    if (((external >>> 16) & 0o170000) === 0o120000) fail("包内不能有链接");
    if (!safeName(name)) fail("包内路径无效");
    if (names.has(name)) fail("包内路径重复");
    names.add(name);
    if (name.endsWith("/")) continue;
    expanded += uncompressed;
    if (expanded > PACK_LIMITS.expanded || uncompressed > PACK_LIMITS.expanded) fail("解压超出预算");
    if (localOffset + 30 > bytes.length) fail("本地文件头越界");
    if (bytes.readUInt32LE(localOffset) !== 0x04034b50) fail("本地文件头无效");
    const localName = bytes.readUInt16LE(localOffset + 26);
    const localExtra = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    if (dataStart + compressed > bytes.length) fail("文件数据越界");
    const payload = bytes.subarray(dataStart, dataStart + compressed);
    const data = method === 0 ? Buffer.from(payload) : inflateLimited(payload, uncompressed, true);
    if (data.length !== uncompressed || crc32(data) !== checksum) fail("文件校验失败");
    const extension = name.split(".").pop()?.toLowerCase() ?? "";
    if (name !== "avatar.json" && !IMAGE.has(extension)) fail("包内有不允许的文件类型");
    entries.push({ name, data });
  }
  return entries;
}

function safeName(name) {
  if (name.length === 0 || name.length > 64) return false;
  if (name.includes("\\") || name.includes("\0") || name.startsWith("/") || name.includes("..")) return false;
  if (name.endsWith("/")) return !name.slice(0, -1).includes("/");
  return /^[A-Za-z0-9._-]+$/.test(name);
}

function paeth(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const dl = Math.abs(estimate - left);
  const du = Math.abs(estimate - up);
  const dul = Math.abs(estimate - upLeft);
  if (dl <= du && dl <= dul) return left;
  return du <= dul ? up : upLeft;
}

function colorChannels(color) {
  if (color === 0) return 1;
  if (color === 2) return 3;
  if (color === 4) return 2;
  if (color === 6) return 4;
  return 0;
}

export function decodePng(bytes) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature)) fail("PNG 无效");
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  let color = 0;
  const idat = [];
  let sawEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const start = offset + 8;
    if (start + length + 4 > bytes.length) fail("PNG 块越界");
    const data = bytes.subarray(start, start + length);
    const declared = bytes.readUInt32BE(start + length);
    const actual = crc32(Buffer.concat([Buffer.from(type), data]));
    if (declared !== actual) fail("PNG 校验失败");
    if (type === "IHDR") {
      if (length !== 13 || width !== 0 || idat.length !== 0) fail("PNG 头无效");
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (width < 1 || height < 1 || width > 2048 || height > 2048) fail("图片尺寸超出档位");
      color = data[9] ?? 0;
      channels = colorChannels(color);
      if (data[8] !== 8 || channels === 0 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) fail("PNG 格式不支持");
    } else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") sawEnd = true;
    else if (!/^[A-Za-z]{4}$/.test(type)) fail("PNG 块无效");
    offset = start + length + 4;
  }
  if (!sawEnd || width < 1 || height < 1) fail("PNG 像素数据无效");
  const expected = height * (1 + width * channels);
  const raw = inflateLimited(Buffer.concat(idat), expected, false);
  if (raw.length !== expected) fail("PNG 像素数据无效");
  const pixels = Buffer.alloc(width * height * channels);
  const stride = width * channels;
  let source = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[source];
    source += 1;
    const row = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[source];
      source += 1;
      const left = x >= channels ? pixels[row + x - channels] : 0;
      const up = y > 0 ? pixels[row - stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[row - stride + x - channels] : 0;
      let sample = value;
      if (filter === 1) sample = (value + left) & 255;
      else if (filter === 2) sample = (value + up) & 255;
      else if (filter === 3) sample = (value + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) sample = (value + paeth(left, up, upLeft)) & 255;
      else if (filter !== 0) fail("PNG 过滤器不支持");
      pixels[row + x] = sample;
    }
  }
  return { w: width, h: height, channels, color, pixels };
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

export function encodePng(decoded) {
  const { w, h, channels, color, pixels } = decoded;
  const stride = w * channels;
  const raw = Buffer.alloc(h * (1 + stride));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + stride);
    raw[row] = 0;
    pixels.copy(raw, row + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = color;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function scalePixels(decoded, edge) {
  if (decoded.w <= edge && decoded.h <= edge) return decoded;
  const ratio = Math.min(edge / decoded.w, edge / decoded.h);
  const tw = Math.max(1, Math.floor(decoded.w * ratio));
  const th = Math.max(1, Math.floor(decoded.h * ratio));
  const pixels = Buffer.alloc(tw * th * decoded.channels);
  for (let y = 0; y < th; y += 1) {
    const sy = Math.min(decoded.h - 1, Math.floor((y * decoded.h) / th));
    for (let x = 0; x < tw; x += 1) {
      const sx = Math.min(decoded.w - 1, Math.floor((x * decoded.w) / tw));
      const from = (sy * decoded.w + sx) * decoded.channels;
      const to = (y * tw + x) * decoded.channels;
      decoded.pixels.copy(pixels, to, from, from + decoded.channels);
    }
  }
  return { w: tw, h: th, channels: decoded.channels, color: decoded.color, pixels };
}

function fitPng(bytes, edge) {
  const decoded = decodePng(bytes);
  if (decoded.w > 8192 || decoded.h > 8192) fail("图片尺寸超出档位");
  if (decoded.w <= edge && decoded.h <= edge) return { bytes, w: decoded.w, h: decoded.h };
  const scaled = scalePixels(decoded, edge);
  return { bytes: encodePng(scaled), w: scaled.w, h: scaled.h };
}

function pngSize(bytes, tier) {
  const decoded = decodePng(bytes);
  const limit = TIERS[tier];
  if (decoded.w > limit.edge || decoded.h > limit.edge || decoded.w * decoded.h > limit.pixels) fail("图片尺寸超出档位");
  return { w: decoded.w, h: decoded.h };
}

function imageSize(name, bytes, tier) {
  if (name.endsWith(".png")) return pngSize(bytes, tier);
  if (name.endsWith(".webp")) fail("WebP 未做真实解码，此格式已关闭");
  fail("图片类型不支持");
}

export function inspectSpritePack(bytes) {
  const entries = readZip(bytes);
  const json = entries.find((entry) => entry.name === "avatar.json");
  if (json === undefined) fail("缺少 avatar.json");
  let parsed;
  try {
    parsed = JSON.parse(json.data.toString("utf8"));
  } catch {
    fail("avatar.json 无效");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) fail("avatar.json 无效");
  const record = parsed;
  if (record.schema !== "sprite-v1") fail("只接受 sprite-v1");
  const dumped = JSON.stringify(record);
  if (dumped.includes("http://") || dumped.includes("https://") || dumped.includes("<script")) fail("清单不能带外链或脚本");
  const tier = record.tier;
  if (tier !== "rich" && tier !== "phone" && tier !== "linuxfb" && tier !== "mcu") fail("设备档无效");
  const files = new Map(entries.filter((entry) => entry.name !== "avatar.json").map((entry) => [entry.name, entry.data]));
  const poster = record.poster;
  if (typeof poster !== "string" || !files.has(poster)) fail("缺少海报图");
  const posterBytes = files.get(poster);
  const posterSize = imageSize(poster, posterBytes, tier);
  const assets = [...files.entries()].map(([path, data]) => ({ path, sha256: createHash("sha256").update(data).digest("hex"), ...imageSize(path, data, tier) }));
  const pixels = assets.reduce((sum, asset) => sum + asset.w * asset.h, 0);
  if (pixels > TIERS[tier].pixels) fail("图片总像素超出档位");
  const states = {};
  const declared = record.states;
  if (typeof declared !== "object" || declared === null) fail("缺少六态");
  for (const state of STATES) {
    const value = declared[state];
    const asset = typeof value === "string" ? value : "";
    if (asset !== "" && files.has(asset)) states[state] = { asset, fallback: "image" };
    else states[state] = { asset: poster, fallback: "static" };
  }
  const anchors = record.anchors;
  const point = (value) => {
    if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== "number" || typeof value[1] !== "number") return [0.5, 0.5];
    if (value[0] < 0 || value[0] > 1 || value[1] < 0 || value[1] > 1) fail("锚点超出画布");
    return [value[0], value[1]];
  };
  const anchorRecord = typeof anchors === "object" && anchors !== null ? anchors : {};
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

export function openSpritePack(bytes) {
  const manifest = inspectSpritePack(bytes);
  return { manifest, files: readZip(bytes).filter((entry) => entry.name !== "avatar.json") };
}

function rawPoster(bytes) {
  const decoded = scalePixels(decodePng(bytes), 96);
  const output = Buffer.alloc(8 + decoded.w * decoded.h * 2);
  output.write("R565", 0); output.writeUInt16LE(decoded.w, 4); output.writeUInt16LE(decoded.h, 6);
  for (let i = 0; i < decoded.w * decoded.h; i++) {
    const offset = i * decoded.channels;
    const gray = decoded.color === 0 || decoded.color === 4;
    const alpha = decoded.color === 4 || decoded.color === 6 ? decoded.pixels[offset + decoded.channels - 1] : 255;
    const blend = (value) => Math.round((value * alpha + 255 * (255 - alpha)) / 255);
    const r = blend(decoded.pixels[offset]);
    const g = blend(decoded.pixels[offset + (gray ? 0 : 1)]);
    const b = blend(decoded.pixels[offset + (gray ? 0 : 2)]);
    output.writeUInt16LE(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3), 8 + i * 2);
  }
  return { name: "poster.rgb565", data: output, w: decoded.w, h: decoded.h };
}

export function buildVariants(bytes) {
  const opened = openSpritePack(bytes);
  const sourceRank = TIER_ORDER.indexOf(opened.manifest.tier);
  if (sourceRank < 0) fail("设备档无效");
  return TIER_ORDER.slice(0, sourceRank + 1).map((tier) => {
    const limit = TIERS[tier];
    const edge = Math.min(limit.edge, Math.floor(Math.sqrt((limit.pixels - (tier === "mcu" ? 96 * 96 : 0)) / opened.files.length)));
    const files = opened.files.map((file) => {
      const fitted = fitPng(file.data, edge);
      if (fitted.w * fitted.h > limit.pixels) fail("图片总像素超出档位");
      return { name: file.name, data: fitted.bytes, w: fitted.w, h: fitted.h };
    });
    const pixels = files.reduce((sum, file) => sum + file.w * file.h, 0);
    if (pixels > limit.pixels) fail("图片总像素超出档位");
    const poster = files.find((file) => file.name === opened.manifest.poster) ?? files[0];
    if (tier === "mcu") files.push(rawPoster(poster.data));
    const assets = files.map((file) => ({
      path: file.name,
      sha256: createHash("sha256").update(file.data).digest("hex"),
      w: file.w,
      h: file.h,
    }));
    return {
      tier,
      manifest: {
        ...opened.manifest,
        tier,
        ...(tier === "mcu" ? { poster_rgb565: "poster.rgb565" } : {}),
        canvas: { w: poster.w, h: poster.h },
        assets,
      },
      files: files.map((file) => ({ name: file.name, data: file.data })),
    };
  });
}
