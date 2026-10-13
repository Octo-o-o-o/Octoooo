import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { buildInstaller } from "./build-installer.js";

const artifact = await buildInstaller();
const temporary = mkdtempSync(join(tmpdir(), "anyvia installation "));
const prefix = join(temporary, "prefix");
const home = join(temporary, "private state");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OCTO_") && !key.startsWith("DOTENV_") && key !== "ANYVIA_HOME"));
const children: ChildProcess[] = [];
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let passed = false;
const cli = join(prefix, "bin", "anyvia");
const invoke = (command: string) => execFileSync(cli, [command, "--home", home], { cwd: temporary, env, encoding: "utf8", timeout: 15000, stdio: "pipe" });
async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = once(child, "exit"); child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try { await ended; assert.equal(child.exitCode, 0); } finally { clearTimeout(timer); }
}
async function start(): Promise<{ child: ChildProcess; url: string }> {
  const child = spawn(cli, ["start", "--home", home], { cwd: temporary, env, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  return new Promise((resolve, reject) => {
    let output = ""; let errors = "";
    const timer = setTimeout(() => reject(new Error("Installed launcher timeout")), 15000);
    child.stdout!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      if (!output.includes("\n")) return;
      clearTimeout(timer);
      try { resolve({ child, url: (JSON.parse(output.split("\n")[0]!) as { url: string }).url }); } catch (error) { reject(error); }
    });
    child.stderr!.on("data", (chunk: Buffer) => { errors += chunk.toString(); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Installed launcher exited ${code}: ${errors}`)); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
  });
}
try {
  const listing = execFileSync("tar", ["-tzf", artifact.tarball], { encoding: "utf8" });
  assert(listing.includes("package/node_modules/better-sqlite3/build/Release/better_sqlite3.node"));
  assert(!listing.split("\n").some((name) => /(^|\/)(\.env[^/]*|data|logs|backups|\.git)(\/|$)/u.test(name)));
  execFileSync("npm", ["install", "--global", "--prefix", prefix, "--cache", join(temporary, "empty-cache"), "--offline", "--ignore-scripts", "--no-audit", "--no-fund", artifact.tarball], { cwd: temporary, env, timeout: 60000, stdio: "pipe" });
  invoke("init");
  const configPath = join(home, "gateway.env");
  const initial = readFileSync(configPath, "utf8");
  const description = JSON.parse(invoke("describe")) as Record<string, unknown>;
  assert.equal(description.sessionScan, false);
  assert(!JSON.stringify(description).includes("TOKEN"));
  invoke("init"); assert.equal(readFileSync(configPath, "utf8"), initial);
  assert.equal(statSync(configPath).mode & 0o777, 0o600);
  assert.equal(statSync(home).mode & 0o777, 0o700);
  assert(initial.includes("OCTO_SESSION_SCAN=false"));
  const reservation = createServer();
  await new Promise<void>((done) => reservation.listen(0, "127.0.0.1", done));
  const port = (reservation.address() as { port: number }).port;
  await new Promise<void>((done) => reservation.close(() => done()));
  writeFileSync(configPath, initial.replace("OCTO_PORT=8787", `OCTO_PORT=${port}`));
  const literalSetting = "\n# keep custom quoting\nOCTO_UNUSED_TEST='literal \\\"quoted\\\" value'\n";
  writeFileSync(configPath, readFileSync(configPath, "utf8") + literalSetting);
  execFileSync(cli, ["configure", "--home", home, "--port", String(port), "--session-scan", "false"], { cwd: temporary, env, timeout: 15000, stdio: "pipe" });
  assert(readFileSync(configPath, "utf8").includes(literalSetting.trim()));
  // A foreign cwd's dotenv and inherited runtime variables must not select production state.
  writeFileSync(join(temporary, ".env"), "OCTO_PORT=1\nOCTO_SESSION_SCAN=true\n");
  env.OCTO_PORT = "1"; env.OCTO_SESSION_SCAN = "true";
  const owner = invoke("owner-token").trim();
  const first = await start();
  assert.equal((await fetch(`${first.url}/health`)).status, 200);
  for (const path of ["/", "/owner", "/client.js", "/app.js"]) assert.equal((await fetch(first.url + path)).status, 200, path);
  assert.equal((await fetch(`${first.url}/v1/devices`)).status, 401);
  assert.equal(JSON.parse(invoke("status")).ready, true);
  assert.throws(() => invoke("start")); // occupied port must fail, not silently start elsewhere
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${first.url}/owner`);
  await page.locator("#owner-token").waitFor({ state: "visible" });
  await page.locator("#owner-token").fill(owner);
  await page.locator('#owner-form button[type="submit"]').click();
  await page.locator("#owner-panel").waitFor({ state: "visible" });
  await page.waitForFunction(() => /^\d{6}$/u.test(document.querySelector("#pairing-code")?.textContent ?? ""));
  await page.locator('button[data-nav="devices"]').click();
  await page.locator("#pairings-list button").filter({ hasText: "批准" }).first().click();
  await page.waitForFunction(() => localStorage.getItem("octoooo.deviceToken") !== null);
  await page.waitForFunction(() => document.querySelector("#connection")?.textContent === "已连接");
  const sent = execFileSync(cli, ["cli", "--home", home, "send", "Fresh install walkthrough"], { cwd: temporary, env, timeout: 15000, stdio: "pipe", encoding: "utf8" });
  const activity = (JSON.parse(sent) as { activity: { title: string; id: string } }).activity;
  assert.equal(activity.title, "Fresh install walkthrough");
  await page.locator('button[data-nav="inbox"]').click();
  await page.locator(`article[data-activity-id="${activity.id}"]`).waitFor({ state: "visible" });
  await page.locator("#inbox-scope-owner").click();
  await page.getByText("Fresh install walkthrough", { exact: true }).first().waitFor({ state: "visible" });
  const deviceOnly = await browser.newPage();
  await deviceOnly.goto(`${first.url}/`);
  await deviceOnly.locator('button[data-nav="settings"]').click();
  assert.equal(await deviceOnly.locator("#owner-token").isVisible(), false);
  await deviceOnly.close();
  assert.deepEqual(errors, []);
  await page.screenshot({ path: join(artifact.directory, "installed-owner.png"), fullPage: true });
  const request = await fetch(`${first.url}/v1/context`, { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" }, body: JSON.stringify({ context: "dnd" }) });
  assert.equal(request.status, 200);
  await browser.close(); browser = undefined;
  await stop(first.child);
  assert.throws(() => invoke("status"));
  // Reinstall like an upgrade; state lives outside the package and survives.
  execFileSync("npm", ["install", "--global", "--prefix", prefix, "--offline", "--ignore-scripts", "--no-audit", "--no-fund", artifact.tarball], { cwd: temporary, env, timeout: 60000, stdio: "pipe" });
  assert.equal(invoke("owner-token").trim(), owner);
  const second = await start();
  const context = await fetch(`${second.url}/v1/context`, { headers: { Authorization: `Bearer ${owner}` } });
  assert.equal((await context.json() as { context: string }).context, "dnd");
  await stop(second.child);
  execFileSync("npm", ["uninstall", "--global", "--prefix", prefix, "--ignore-scripts", "@anyvia/gateway-local"], { cwd: temporary, env, timeout: 60000, stdio: "pipe" });
  assert(readFileSync(configPath, "utf8").includes(owner));
  assert(statSync(join(home, "data/gateway.sqlite")).size > 0);
  passed = true;
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  writeFileSync(join(artifact.directory, "installation-result.json"), JSON.stringify({ passed, platform: process.platform, arch: process.arch, node: process.version, ...artifact }, null, 2));
  rmSync(temporary, { recursive: true, force: true });
}
console.log(JSON.stringify({ passed, ...artifact }));
