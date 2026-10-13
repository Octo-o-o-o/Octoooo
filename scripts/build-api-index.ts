import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { apiDocuments } from "./api-index.js";
const root = resolve(import.meta.dirname, "..");
const directory = join(root, "protocol/docs/api");
for (const [name, value] of Object.entries(apiDocuments(root))) {
  const bytes = JSON.stringify(value, null, 2) + "\n";
  if (process.argv.includes("--check")) assert.equal(readFileSync(join(directory, name), "utf8"), bytes, `API index drift: ${name}`);
  else { mkdirSync(directory, { recursive: true }); writeFileSync(join(directory, name), bytes); }
}
console.log("HTTP/WS operation indices match the runtime registry and canonical schema hashes");
