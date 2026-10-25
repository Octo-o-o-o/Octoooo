import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve, dirname, sep } from "node:path";
const root = resolve(import.meta.dirname, "..");
mkdirSync(join(root,"artifacts"), { recursive: true });
const evidence = mkdtempSync(join(root, "artifacts/architecture-package-"));
const consumer = mkdtempSync(join(tmpdir(), "anyvia-consumer-"));
const results: Array<{ name: string; exitCode: number | null; log: string }> = [];
const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: join(consumer,"home"), CI: "true", SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
  npm_config_userconfig: join(consumer,"empty-npmrc"), npm_config_cache: process.env.npm_config_cache ?? join(homedir(), ".npm"), npm_config_fetch_timeout: "30000", npm_config_fetch_retries: "0" };
for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS"]) { if (process.env[key]) env[key] = process.env[key]; }
if(process.platform === "win32") for(const key of ["INCLUDE","LIB","LIBPATH","VCToolsInstallDir","WindowsSdkDir","UniversalCRTSdkDir"]) { if(process.env[key])env[key]=process.env[key]; }
mkdirSync(env.HOME!, { recursive: true }); writeFileSync(env.npm_config_userconfig!, "");
// Browser binaries are toolchain inputs; no gateway/source/config paths are passed to consumers.
if (process.env.PLAYWRIGHT_BROWSERS_PATH) env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
else if (existsSync(join(root,".playwright-browsers"))) env.PLAYWRIGHT_BROWSERS_PATH = join(root,".playwright-browsers");
const live = new Set<number>();
function stopChildren(): void {
  for (const pid of live) { try { process.kill(process.platform === "win32" ? pid : -pid,"SIGKILL"); } catch { /* Already exited. */ } }
}
for (const signal of ["SIGTERM","SIGINT"] as const) process.once(signal, () => {
  stopChildren();
  writeFileSync(join(evidence,"result.json"),JSON.stringify({passed:false,interrupted:signal,results}));
  rmSync(consumer,{recursive:true,force:true}); process.exit(signal === "SIGTERM" ? 143 : 130);
});
async function run(name: string, command: string, args: string[], cwd: string, timeout = 120_000): Promise<string> {
  if (process.platform === "win32" && command === "npm") { args = [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...args]; command = process.execPath; }
  const child = spawn(command, args, { cwd, env, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
  if (child.pid) live.add(child.pid);
  const chunks: Buffer[] = [];
  const stdout: Buffer[] = [];
  child.stdout.on("data", (data: Buffer) => { stdout.push(data); chunks.push(data); }); child.stderr.on("data", (data: Buffer) => chunks.push(data));
  const kill = (): void => { if (child.pid) { try { process.kill(process.platform === "win32" ? child.pid : -child.pid,"SIGKILL"); } catch { /* Already exited. */ } } };
  const timer = setTimeout(kill, timeout);
  let exitCode: number | null = null;
  try {
    exitCode = await new Promise<number | null>((resolve, reject) => { child.on("error",reject); child.on("close",resolve); });
  } finally {
    clearTimeout(timer); kill(); if (child.pid) live.delete(child.pid);
    writeFileSync(join(evidence,`${name}.log`), Buffer.concat(chunks));
    results.push({ name, exitCode, log: `${name}.log` });
    console.log(JSON.stringify({ name, exitCode, cwd }));
  }
  assert.equal(exitCode,0,`${name} failed; see ${join(evidence,`${name}.log`)}`);
  return Buffer.concat(stdout).toString("utf8");
}
let passed = false;
try {
  await run("build", process.execPath, [join(root,"node_modules/tsx/dist/cli.mjs"),join(root,"scripts/build-architecture-package.ts")], root);
  const first = readFileSync(join(root,"protocol/generated/manifest.json"),"utf8");
  await run("deterministic-rebuild", process.execPath, [join(root,"node_modules/tsx/dist/cli.mjs"),join(root,"scripts/build-architecture-package.ts")], root);
  assert.equal(readFileSync(join(root,"protocol/generated/manifest.json"),"utf8"),first);
  const packOutput = await run("pack", "npm", ["pack","--ignore-scripts","--json","--pack-destination",consumer], join(root,"protocol/generated"));
  const packResult = JSON.parse(packOutput) as Array<{ filename: string; files: Array<{ path: string }> }>;
  const archive = join(consumer,packResult[0]!.filename);
  cpSync(archive,join(evidence,packResult[0]!.filename));
  cpSync(join(root,"protocol/generated/manifest.json"),join(evidence,"manifest.json"));
  writeFileSync(join(evidence,"package-files.json"),JSON.stringify(packResult[0]!.files,null,2));
  writeFileSync(join(evidence,"package.sha256"),`${createHash("sha256").update(readFileSync(archive)).digest("hex")}  ${packResult[0]!.filename}\n`);
  const deps = { "@anyvia/contracts": `file:./${packResult[0]!.filename}`, playwright: "1.64.0" };
  writeFileSync(join(consumer,"package.json"),JSON.stringify({ private:true,type:"module",dependencies:deps },null,2));
  const dependencyLock = JSON.parse(readFileSync(join(root,"examples/architecture/dependencies-lock.json"),"utf8")) as {
    packages: Record<string, { version?: string; integrity?: string; resolved?: string; dependencies?: Record<string, string> }>;
  };
  const packageManifest = JSON.parse(readFileSync(join(root,"protocol/generated/package.json"),"utf8")) as { version: string; dependencies: Record<string, string> };
  const contractLock = dependencyLock.packages["node_modules/@anyvia/contracts"]!;
  assert.deepEqual(contractLock.dependencies, packageManifest.dependencies, "Update the consumer dependency lock when contract dependencies change");
  dependencyLock.packages[""]!.dependencies = deps;
  contractLock.version = packageManifest.version;
  contractLock.resolved = `file:${packResult[0]!.filename}`;
  contractLock.integrity = `sha512-${createHash("sha512").update(readFileSync(archive)).digest("base64")}`;
  writeFileSync(join(consumer,"package-lock.json"),JSON.stringify(dependencyLock,null,2));
  await run("install", "npm", ["ci","--prefer-offline","--ignore-scripts","--no-audit","--no-fund","--loglevel=http","--maxsockets=1"], consumer, 240_000);
  cpSync(join(consumer,"package-lock.json"),join(evidence,"consumer-package-lock.json"));
  const packed = join(consumer,"node_modules/@anyvia/contracts");
  assert(realpathSync(packed).startsWith(realpathSync(consumer)+sep));
  for(const name of ["consumer.mjs","node-check.mjs"]) cpSync(join(packed,"examples",name),join(consumer,name));
  await run("node", process.execPath, ["node-check.mjs"], consumer);
  // Removal counterexamples prove loading does not silently fall back to the producer checkout.
  for(const resource of ["docs/contracts/history/activity.1.0.0.schema.json","docs/contracts/1.2.0/snapshot-page.schema.json"]) {
    const target=join(packed,resource); const bytes=readFileSync(target); rmSync(target);
    try {
      const entry=resource.includes("history")?"@anyvia/contracts":"@anyvia/contracts/r6";
      await run(`missing-${resource.includes("history")?"history":"r6"}`,process.execPath,["--input-type=module","-e",
        `import(${JSON.stringify(entry)}).then(()=>{process.exitCode=1},e=>{if(e.code!=="ENOENT") throw e; console.log('Expected ENOENT; no producer fallback')})`],consumer);
    } finally { writeFileSync(target,bytes); }
  }
  const nodeEntry = join(packed,"node/schema-runtime.js");
  const originalEntry = readFileSync(nodeEntry,"utf8");
  const brokenEntry = originalEntry.replaceAll("../docs/contracts", "../missing/contracts");
  assert.notEqual(brokenEntry,originalEntry);
  writeFileSync(nodeEntry,brokenEntry);
  try {
    await run("wrong-resource-root",process.execPath,["--input-type=module","-e",
      "import('@anyvia/contracts').then(()=>{process.exitCode=1},e=>{if(e.code!=='ENOENT') throw e; console.log('Expected ENOENT for wrong package-relative path')})"],consumer);
  } finally { writeFileSync(nodeEntry,originalEntry); }
  if (!env.PLAYWRIGHT_BROWSERS_PATH) {
    env.PLAYWRIGHT_BROWSERS_PATH=join(consumer,"browsers");
    await run("install-chromium", process.execPath, ["node_modules/playwright/cli.js","install","chromium"],consumer,240_000);
  }
  await run("browser",process.execPath,["consumer.mjs"],consumer);
  for(const name of ["browser-results.json","browser-snapshot.png"]) cpSync(join(consumer,name),join(evidence,name));
  const cc = process.env.CC ?? "cc";
  const croot=join(packed,"c");
  await run("cjson-compile",cc,["-std=c11","-O1","-g","-fsanitize=address,undefined","-c",join(croot,"vendor/cJSON.c"),"-o","cJSON.o"],consumer);
  for(const [name,source] of [["c-reference","tab5-page-test.c"],["c-consumer","consumer.c"]]) {
    const binary=name!+(process.platform === "win32" ? ".exe" : "");
    await run(`${name}-compile`,cc,["-std=c11","-Wall","-Wextra","-Werror","-O1","-g","-fsanitize=address,undefined","-I",croot,"-I",join(croot,"vendor"),join(croot,"octo_page.c"),join(croot,source!),"cJSON.o",...(process.platform === "win32" ? [] : ["-lm"]),"-o",binary],consumer);
    await run(name!,join(consumer,binary),source==="consumer.c"?[join(packed,"fixtures/architecture/page-only.json")]:[],consumer);
  }
  passed=true;
} finally {
  let temporaryDirectoryRemoved = false;
  try {
    stopChildren();
    rmSync(consumer,{recursive:true,force:true});
    temporaryDirectoryRemoved = !existsSync(consumer);
  } finally {
    passed = passed && temporaryDirectoryRemoved;
    writeFileSync(join(evidence,"result.json"),JSON.stringify({ passed,consumer,results,temporaryDirectoryRemoved },null,2));
    console.log(JSON.stringify({ passed,evidence,checks:results.length,files:readdirSync(evidence).sort() }));
  }
}
