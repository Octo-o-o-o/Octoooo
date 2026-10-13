import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const extensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico", ".icns", ".wav", ".mp3", ".ogg", ".ttf", ".otf", ".woff", ".woff2", ".bin"]);
const files = [...new Set(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" }).split("\0"))]
  .filter(name => name && extensions.has(extname(name).toLowerCase()) && existsSync(join(root, name))).sort();
const assets = files.map(path => {
  const absolute = join(root, path), stat = lstatSync(absolute);
  assert(stat.isFile() && !stat.isSymbolicLink(), `Asset must be a regular repository file: ${path}`);
  const notices: string[] = []; let directory = dirname(absolute);
  for (;;) {
    notices.push(...readdirSync(directory).filter(name => /^(?:licen[cs]e|notice|copyright)(?:\.|$)/iu.test(name) && lstatSync(join(directory, name)).isFile()).map(name => relative(root, join(directory, name))));
    if (directory === root) break; directory = dirname(directory);
  }
  return { path, bytes: stat.size, sha256: createHash("sha256").update(readFileSync(absolute)).digest("hex"), rights: "UNVERIFIED", noticeCandidates: notices };
});
const output = join(root, "docs/asset-rights-inventory.json");
const contents = JSON.stringify({ schemaVersion: 1, scope: "All tracked and nonignored untracked files with the listed asset extensions; not a full source-license or Git-history audit", extensions: [...extensions], redistributionApproved: false, assets }, null, 2) + "\n";
if (process.argv.includes("--check")) assert.equal(readFileSync(output, "utf8"), contents, "Asset inventory drift; regenerate and review rights before release");
else writeFileSync(output, contents);
console.log(JSON.stringify({ assets: assets.length, rightsVerified: 0, redistributionApproved: false, mode: process.argv.includes("--check") ? "check" : "generate" }));
