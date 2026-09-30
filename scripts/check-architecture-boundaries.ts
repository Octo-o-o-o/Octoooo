import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
for (const file of readdirSync("packages/client/src").filter((name) => name.endsWith(".ts"))) {
  const source = readFileSync(join("packages/client/src", file), "utf8");
  for (const match of source.matchAll(/(?:from|import)\s*["']([^"']+)["']/gu)) assert(match[1]?.startsWith("./") || ["@anyvia/contracts/browser", "@anyvia/contracts/browser/r6", "@anyvia/contracts/sync-types", "@anyvia/contracts/resources", "@anyvia/contracts/types"].includes(match[1] ?? ""), `SDK boundary: ${file} -> ${match[1]}`);
  assert(!/\b(document|localStorage|sessionStorage|ownerToken|process\.env)\b/u.test(source), `SDK host dependency: ${file}`);
}
const app = readFileSync("surfaces/mobile/android/app/build.gradle.kts", "utf8");
assert(!/\bimplementation\([^\n]*(?:firebase|google\.android\.gms)/u.test(app), "GMS must remain product-specific");
console.log("SDK and product dependency boundaries passed");
