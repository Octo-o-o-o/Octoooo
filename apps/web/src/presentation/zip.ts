import { t } from "../shared/i18n.js";
export interface ZipFile { name: string; data: Uint8Array<ArrayBuffer> }
function crc32(buffer: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of buffer) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0)); let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; } return out;
}
export function storeZip(files: ZipFile[]): Uint8Array<ArrayBuffer> {
  if (files.length > 32 || files.reduce((size, file) => size + file.data.length, 0) > 16 * 1024 * 1024) throw Error(t("presentation.zip.message001"));
  const locals: Uint8Array[] = [], centrals: Uint8Array[] = []; let offset = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name), checksum = crc32(file.data), local = new Uint8Array(30 + name.length), view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint32(14, checksum, true); view.setUint32(18, file.data.length, true); view.setUint32(22, file.data.length, true); view.setUint16(26, name.length, true); local.set(name, 30); locals.push(local, file.data);
    const central = new Uint8Array(46 + name.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint32(16, checksum, true); cv.setUint32(20, file.data.length, true); cv.setUint32(24, file.data.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); central.set(name, 46); centrals.push(central); offset += local.length + file.data.length;
  }
  const central = concat(centrals), end = new Uint8Array(22), view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true); view.setUint16(8, files.length, true); view.setUint16(10, files.length, true); view.setUint32(12, central.length, true); view.setUint32(16, offset, true);
  return concat([...locals, central, end]);
}
export function readStoredZip(bytes: Uint8Array<ArrayBuffer>): ZipFile[] {
  if (bytes.length > 16 * 1024 * 1024) throw Error(t("presentation.zip.message002"));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files: ZipFile[] = [], names = new Set<string>(); let cursor = 0;
  while (cursor + 30 <= bytes.length && view.getUint32(cursor, true) === 0x04034b50) {
    const size = view.getUint32(cursor + 22, true), nameLength = view.getUint16(cursor + 26, true), start = cursor + 30 + nameLength + view.getUint16(cursor + 28, true);
    if (view.getUint16(cursor + 6, true) !== 0 || view.getUint16(cursor + 8, true) !== 0 || view.getUint32(cursor + 18, true) !== size || start + size > bytes.length || files.length >= 32) throw Error(t("presentation.zip.message003"));
    const name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(cursor + 30, cursor + 30 + nameLength)), data = bytes.slice(start, start + size);
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(name) || name.includes("..") || names.has(name) || crc32(data) !== view.getUint32(cursor + 14, true)) throw Error(t("presentation.zip.message004"));
    names.add(name); files.push({ name, data }); cursor = start + size;
  }
  if (!files.length || cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw Error(t("presentation.zip.message005"));
  return files;
}
