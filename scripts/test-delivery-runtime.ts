import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { buildDelivery } from "./build-delivery.js";

// T11.365: exercise the shipped bundles in a fresh process outside the repository.
const parent = mkdtempSync(join(tmpdir(), "anyvia-runtime-delivery-"));
const repo = resolve(".");
assert(!parent.startsWith(repo + sep));
let passed = false;
try {
  const directory = await buildDelivery(parent);
  const gateway = join(directory, "gateway");
  const probe = join(gateway, "runtime-probe.mjs");
  writeFileSync(probe, `import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
const ws=require.resolve('ws/package.json');
assert.equal(realpathSync(ws),realpathSync(fileURLToPath(new URL('./node_modules/ws/package.json',import.meta.url))));
const {Gateway}=await import('./runtime/gateway.mjs');
const {loadConfig}=await import('./runtime/config.mjs');
await import('./runtime/source-connectors.mjs');
assert.equal(typeof Gateway,'function'); assert.equal(typeof loadConfig,'function');
const Database=require('better-sqlite3'); const db=new Database(':memory:');
assert.equal(db.prepare('select 37 as value').get().value,37); db.close();
console.log(JSON.stringify({passed:true,node:process.version,ws:require('ws/package.json').version,sqlite:require('better-sqlite3/package.json').version}));
`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NODE_PATH|NODE_OPTIONS|OCTO_|ANYVIA_|DOTENV_)/iu.test(key)));
  const args = ["--no-global-search-paths", probe];
  const output = execFileSync(process.execPath, args, { cwd: gateway, env, encoding: "utf8", timeout: 60_000 });
  const sbom = JSON.parse(readFileSync(join(directory, "sbom.cdx.json"), "utf8")) as { components: Array<{ name: string }> };
  assert(sbom.components.some(item => item.name === "ws"));
  assert(sbom.components.some(item => item.name === "better-sqlite3"));
  const ws = join(gateway, "node_modules/ws");
  const hidden = join(gateway, "node_modules/ws-hidden");
  renameSync(ws, hidden);
  try {
    const missing = spawnSync(process.execPath, args, { cwd: gateway, env, encoding: "utf8", timeout: 60_000 });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Cannot find module 'ws\/package.json'/u);
  } finally { renameSync(hidden, ws); }
  passed = true;
  console.log(JSON.stringify({ test: "T11.365", isolated: true, missingWsRejected: true, runtime: JSON.parse(output), manifest: JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8")), realProviderTask: false }));
} finally {
  assert(relative(resolve(tmpdir()), parent) && !relative(resolve(tmpdir()), parent).startsWith(".."));
  rmSync(parent, { recursive: true, force: true });
  console.log(JSON.stringify({ test: "T11.365", passed, temporaryDirectoryRemoved: true }));
}
