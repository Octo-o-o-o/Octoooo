import { sqliteBinding } from "./native-runtime.js";
import { relative } from "node:path";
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
  assert(listing.includes("package/" + relative(join(artifact.directory, "npm"), sqliteBinding(join(artifact.directory, "npm/node_modules/better-sqlite3")))));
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
  assert(initial.includes("OCTO_QUOTA_OFFICIAL=0"), "fresh installation must not inspect host accounts before opt-in");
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
  for (const path of ["/", "/owner", "/anyvia-device-sw.js", "/pcm-capture.js"]) assert.equal((await fetch(first.url + path)).status, 200, path);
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
  await page.getByRole("button", { name: "解锁", exact: true }).click();
  try { await page.getByRole("heading", { name: "开始使用 Anyvia", exact: true }).waitFor(); assert.equal((await fetch(`${first.url}/v1/devices`, { headers: { authorization: "Bearer " + owner } })).status, 200); }
  catch (error) {
    await page.screenshot({ path: join(artifact.directory, "installation-ui-failure.png"), fullPage: true });
    const diagnostic = await page.evaluate(() => ({ title: document.title, alerts: Array.from(document.querySelectorAll("[role=alert]")).map(node => node.textContent), headings: Array.from(document.querySelectorAll("h1,h2,h3")).map(node => node.textContent), buttons: Array.from(document.querySelectorAll("button")).map(node => node.textContent), scripts: Array.from(document.scripts).map(script => new URL(script.src, location.href).pathname) }));
    writeFileSync(join(artifact.directory, "installation-ui-failure.json"), JSON.stringify({ ...diagnostic, errors: errors.map(message => message.replaceAll(owner, "[synthetic-owner-token]")) }, null, 2)); throw error;
  }
  await page.getByText("其他功能与当前空间", { exact: true }).click();
  const advanced = page.locator("details.owner-other-pages"); if (!await advanced.evaluate(node => (node as HTMLDetailsElement).open)) await advanced.locator("summary").click();
  await page.getByRole("button", { name: "配对与设备", exact: true }).click();
  await page.getByRole("heading", { name: "设备", exact: true }).waitFor();
  const deviceOnly = await browser.newPage();
  await deviceOnly.goto(`${first.url}/`);
  await deviceOnly.getByRole("heading", { name: "配对此设备", exact: true }).waitFor();
  await page.getByRole("button", { name: "刷新设备", exact: true }).click();
  await page.getByRole("button", { name: "同意配对", exact: true }).click();
  await deviceOnly.getByRole("heading", { name: "配对成功", exact: true }).waitFor();
  await deviceOnly.getByRole("button", { name: "完成", exact: true }).click();
  await deviceOnly.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
  const sent = execFileSync(cli, ["cli", "--home", home, "send", "Fresh install walkthrough"], { cwd: temporary, env, timeout: 15000, stdio: "pipe", encoding: "utf8" });
  const activity = (JSON.parse(sent) as { activity: { title: string; id: string } }).activity;
  assert.equal(activity.title, "Fresh install walkthrough");
  await deviceOnly.getByRole("heading", { name: "有敏感事项", exact: true }).waitFor();
  assert.equal(await deviceOnly.getByText("Fresh install walkthrough", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "设备历史", exact: true }).click();
  await page.getByRole("heading", { name: "Fresh install walkthrough", exact: true }).waitFor();
  await deviceOnly.getByRole("button", { name: "设置", exact: true }).click();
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
