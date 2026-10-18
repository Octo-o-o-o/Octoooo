import { closeSync, linkSync, openSync, readSync, unlinkSync, writeSync } from "node:fs";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Offline resource transport, never a product/source chunk format. Each data
// frame contains one complete original record. Only ciphertext reaches disk.
const magic = Buffer.from("AMRF1\n"), maxFrame = 512 * 1024;
const aad = (binding: string, index: number) => Buffer.from(`anyvia-memory-resource-v1:${binding}:${index}`);
function validate(key: Buffer, binding: string): void {
  if (key.length !== 32 || !/^[a-f0-9]{64}$/.test(binding)) throw new Error("invalid_resource_binding");
}
function exact(fd: number, n: number): Buffer {
  const b = Buffer.alloc(n); let at = 0;
  while (at < n) { const got = readSync(fd, b, at, n - at, null); if (!got) throw new Error("truncated_resource_frame"); at += got; }
  return b;
}
function all(fd: number, buffer: Buffer): void {
  let at = 0;
  while (at < buffer.length) { const n = writeSync(fd, buffer, at, buffer.length - at); if (!n) throw new Error("resource_write_failed"); at += n; }
}
export function writeResourceFrames(path: string, key: Buffer, binding: string, values: Iterable<unknown>): void {
  validate(key, binding);
  const temporary = `${path}.${randomBytes(12).toString("hex")}.partial`;
  const fd = openSync(temporary, "wx", 0o600), digest = createHash("sha256"); let count = 0, closed = false;
  function seal(value: unknown, index: number): void {
    const plain = Buffer.from(JSON.stringify(value));
    if (plain.length > maxFrame) throw new Error("resource_frame_too_large");
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad(binding, index));
    const data = Buffer.concat([cipher.update(plain), cipher.final()]), length = Buffer.alloc(4);
    length.writeUInt32BE(data.length); all(fd, length); all(fd, iv); all(fd, cipher.getAuthTag()); all(fd, data);
  }
  try {
    all(fd, magic);
    for (const value of values) {
      const frame = { frame: "data", value }, json = JSON.stringify(frame);
      seal(frame, count); digest.update(json); count++;
    }
    seal({ frame: "end", count, sha256: digest.digest("hex") }, count);
    closeSync(fd); closed = true;
    // Publish complete ciphertext atomically, without replacing an old result.
    linkSync(temporary, path);
  } finally { if (!closed) closeSync(fd); unlinkSync(temporary); }
}
/** Records are provisional until this iterator finishes and checks its footer.
 * Build into private temporary state; never publish/query that state early. */
export function* readResourceFrames<T = unknown>(path: string, key: Buffer, binding: string): Generator<T> {
  validate(key, binding);
  const fd = openSync(path, "r"), digest = createHash("sha256"); let count = 0;
  try {
    if (!exact(fd, magic.length).equals(magic)) throw new Error("invalid_resource_header");
    while (true) {
      const size = exact(fd, 4).readUInt32BE();
      if (!size || size > maxFrame) throw new Error("invalid_resource_frame_size");
      const iv = exact(fd, 12), tag = exact(fd, 16), ciphertext = exact(fd, size);
      let plain: Buffer;
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv); decipher.setAAD(aad(binding, count)); decipher.setAuthTag(tag);
        plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch { throw new Error("resource_frame_authentication_failed"); }
      let frame: { frame: string; value?: T; count?: number; sha256?: string };
      try { frame = JSON.parse(plain.toString("utf8")); } catch { throw new Error("invalid_resource_frame_json"); }
      if (!frame || typeof frame.frame !== "string") throw new Error("invalid_resource_frame_json");
      if (frame.frame === "data") { digest.update(plain); count++; yield frame.value as T; continue; }
      if (frame.frame !== "end" || frame.count !== count || frame.sha256 !== digest.digest("hex")) throw new Error("invalid_resource_footer");
      if (readSync(fd, Buffer.alloc(1), 0, 1, null)) throw new Error("unexpected_resource_suffix");
      return;
    }
  } finally { closeSync(fd); }
}
