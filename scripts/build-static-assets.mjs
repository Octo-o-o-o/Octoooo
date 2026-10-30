import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export function buildStaticAssets(root) {
  const assets = {};
  function walk(directory, prefix = "") {
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      const name = prefix + file.name, path = join(directory, file.name);
      if (file.isDirectory()) { if (["assets", "icons"].includes(name)) walk(path, name + "/"); continue; }
      if (!file.isFile() || !/^(?:assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:m?js|css|svg)|icons\/icon(?:-192|-512|-maskable-512)?\.(?:png|svg)|(?:sw|pcm-capture|anyvia-device-sw)\.js|manifest\.webmanifest|offline\.html|favicon\.svg)$/.test(name)) continue;
      const bytes = readFileSync(path), entry = { bytes: bytes.length, sha256: hash(bytes) };
      if (/\.(?:m?js|css|svg|html|webmanifest)$/.test(name)) {
        for (const [encoding, suffix, compressed] of [["gzip", "gz", gzipSync(bytes, { level: 6 })], ["br", "br", brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })]]) {
          writeFileSync(path + "." + suffix, compressed);
          entry[encoding] = { file: name + "." + suffix, sha256: hash(compressed) };
        }
      }
      assets[name] = entry;
    }
  }
  walk(root);
  writeFileSync(join(root, "public-assets.json"), JSON.stringify({ version: 1, assets }) + "\n");
}
