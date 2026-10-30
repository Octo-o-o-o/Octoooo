import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

export interface StaticAsset { content: Buffer; contentType: string; cacheControl?: string; encoding?: "gzip" | "br"; etag?: string; notAcceptable?: boolean }
interface Cached { revision: string; content: Buffer; etag: string }
const cache = new Map<string, Cached>();
const contentHashes = new WeakMap<Buffer, string>();
function contentHash(content: Buffer): string {
  let hash = contentHashes.get(content);
  if (!hash) { hash = createHash("sha256").update(content).digest("hex"); contentHashes.set(content, hash); }
  return hash;
}
let cachedBytes = 0;
const MAX_BYTES = 32 * 1024 * 1024, MAX_FILES = 256;
function remove(key: string): void { const entry = cache.get(key); if (entry) cachedBytes -= entry.content.length; cache.delete(key); }
export function cachedStaticFile(file: URL): Cached {
  const stat = statSync(file), revision = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
  const key = file.href, entry = cache.get(key);
  if (entry?.revision === revision) { cache.delete(key); cache.set(key, entry); return entry; }
  remove(key);
  const content = readFileSync(file), etag = `"${contentHash(content)}"`;
  const result = { content, etag, revision }, after = statSync(file);
  if (revision === [after.dev, after.ino, after.size, after.mtimeMs, after.ctimeMs].join(":") && content.length <= MAX_BYTES) {
    while (cache.size >= MAX_FILES || cachedBytes + content.length > MAX_BYTES) remove(cache.keys().next().value!);
    cache.set(key, result); cachedBytes += content.length;
  }
  return result;
}
interface ManifestEntry { sha256: string; bytes: number; gzip?: { file: string; sha256: string }; br?: { file: string; sha256: string } }
function manifestEntry(root: URL, asset: string): ManifestEntry | undefined {
  try {
    const value = JSON.parse(cachedStaticFile(new URL("public-assets.json", root)).content.toString()) as { version?: unknown; assets?: Record<string, ManifestEntry> };
    const entry = value.version === 1 ? value.assets?.[asset] : undefined;
    if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.bytes)) return;
    return entry;
  } catch { return; }
}
function qualities(header: string | undefined): (coding: string) => number {
  const weights = new Map<string, number>();
  for (const item of (header ?? "").split(",")) {
    const [token, ...parameters] = item.trim().toLowerCase().split(";"); if (!token) continue;
    let q = 1;
    for (const parameter of parameters) if (parameter.trim().startsWith("q=")) {
      const raw = parameter.trim().slice(2); q = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(raw) ? Number(raw) : 0;
    }
    weights.set(token, Math.min(weights.get(token) ?? 1, q));
  }
  return coding => weights.get(coding) ?? (coding === "identity" ? (weights.get("*") === 0 ? 0 : 1) : weights.get("*") ?? 0);
}
/** Only an already-allowed public path can call this; the manifest never expands routing. */
export function staticRepresentation(base: StaticAsset, root: URL, asset: string, header?: string): StaticAsset {
  const hash = contentHash(base.content), q = qualities(header);
  const entry = manifestEntry(root, asset), verified = entry?.sha256 === hash && entry.bytes === base.content.length;
  const cacheControl = verified && /^assets\/.+-[A-Za-z0-9_-]{8}\.(?:m?js|css|svg)$/.test(asset) ? "public, max-age=31536000, immutable" : base.cacheControl;
  const choices = [...(["br", "gzip", "identity"] as const)].sort((a,b) => q(b) - q(a));
  for (const encoding of choices) {
    if (q(encoding) <= 0) continue;
    if (encoding === "identity") return { ...base, ...(cacheControl ? { cacheControl } : {}), etag: `"${hash}"` };
    const encoded = verified ? entry[encoding] : undefined;
    // No arbitrary manifest paths, traversal, maps, or API content can be exposed.
    if (!encoded || encoded.file !== `${asset}.${encoding === "br" ? "br" : "gz"}` || !/^[a-f0-9]{64}$/.test(encoded.sha256)) continue;
    try {
      const bytes = cachedStaticFile(new URL(encoded.file, root));
      if (bytes.etag !== `"${encoded.sha256}"`) continue;
      return { ...base, content: bytes.content, encoding, etag: bytes.etag, ...(cacheControl ? { cacheControl } : {}) };
    } catch { /* An older bundle can always serve its identity representation when acceptable. */ }
  }
  return { ...base, content: Buffer.alloc(0), notAcceptable: true };
}
export function matchesEtag(value: string | undefined, etag: string | undefined): boolean {
  return Boolean(etag && value?.split(",").some(tag => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag));
}
