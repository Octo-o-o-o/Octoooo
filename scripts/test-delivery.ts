import { npmInvocation } from "../src/test-support/toolchain.js";
import { testReactDelivery } from "./test-delivery-react.js";
import { mkdtempSync } from "../src/test-support/temp-directory.js";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { chromium } from "playwright";
import type * as ClientModule from "../src/client/client.js";
import type { Gateway as GatewayType } from "../src/gateway.js";
import { testLaunchers } from "./test-delivery-launchers.js";
import { storeZip } from "../src/avatars/inspect-pack.js";
import { encodePng } from "../src/avatars/inspect-pack.mjs";
import { buildDelivery } from "./build-delivery.js";

const repo = process.cwd();
if (process.platform === "win32" && !process.env.ANYVIA_TEST_DELIVERY_WORKER) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-delivery-consumer-"));
  const marker = join(repo,"artifacts",`delivery-cleanup-${randomUUID()}.json`);
  const child = spawnSync(process.execPath,[join(repo,"node_modules/tsx/dist/cli.mjs"),join(repo,"scripts/test-delivery.ts")],{
    env:{...process.env,ANYVIA_TEST_DELIVERY_WORKER:directory,ANYVIA_TEST_DELIVERY_MARKER:marker},stdio:"inherit",
  });
  assert(resolve(directory).startsWith(resolve(tmpdir())+sep));
  rmSync(directory,{recursive:true,force:true});
  if(existsSync(marker)) {
    const value=JSON.parse(readFileSync(marker,"utf8")) as {evidence:string};
    assert(resolve(value.evidence).startsWith(resolve(repo,"artifacts")+sep));
    const file=join(value.evidence,"smoke.json");
    if(existsSync(file)) {const report=JSON.parse(readFileSync(file,"utf8")) as Record<string,unknown>;report.temporaryDirectoryRemoved=!existsSync(directory);report.windowsCleanup="after native-library worker exit";writeFileSync(file,JSON.stringify(report,null,2));}
  }
  process.exit(child.status ?? 1);
}
const evidence = await buildDelivery();
// Execution storage rejects aliased paths; use the physical temporary root on macOS too.
const temporary = realpathSync(process.env.ANYVIA_TEST_DELIVERY_WORKER ?? mkdtempSync(join(tmpdir(), "anyvia-delivery-consumer-")));
cpSync(evidence, temporary, { recursive: true });
let gateway: GatewayType | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let gatewayUrl = "";
const owner = `synthetic-owner-${randomUUID()}`;
const source = `synthetic-source-${randomUUID()}`;
const network: Array<{ method: string; path: string; ownerCredential: boolean }> = [];
const failures: string[] = [];
const sent: string[] = [];
const native = new WebSocketServer({ host: "127.0.0.1", port: 0 });
await new Promise<void>((done) => native.once("listening", done));
const thread = { id: "synthetic-native-session", cwd: temporary, status: { type: "idle" }, turns: [] as Array<{ id: string; status: string; items: Array<{ type: string; text: string }> }> };
native.on("connection", (socket) => socket.on("message", (wire) => {
  const request = JSON.parse(wire.toString()) as { id?: number; method: string; params?: { input?: Array<{ text: string }> } };
  if (request.id === undefined) return;
  let result: unknown = {};
  if (["thread/read", "thread/resume"].includes(request.method)) result = { thread };
  if (request.method === "thread/turns/list") result = { data: thread.turns, nextCursor: null };
  if (request.method === "turn/start") {
    sent.push(request.params?.input?.[0]?.text ?? "");
    if (request.params?.input?.[0]?.text === "未知送达不得重发") { socket.close(); return; }
    const turn = { id: randomUUID(), status: "completed", items: [{ type: "agentMessage", text: "合成来源已完成" }] };
    thread.turns.push(turn); result = { turn };
  }
  socket.send(JSON.stringify({ id: request.id, result }));
}));
const staticServer = createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  const file = join(temporary, "web/legacy", pathname === "/" || pathname === "/owner" ? "index.html" : pathname);
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  if (!types[extname(file)] || !existsSync(file)) { response.writeHead(404); response.end(); return; }
  let content = readFileSync(file);
  if (extname(file) === ".html") content = Buffer.from(content.toString().replace("<head>", `<head><meta name="anyvia-gateway" content="${gatewayUrl}">`));
  response.writeHead(200, { "Content-Type": types[extname(file)]!, "Cache-Control": "no-store" }); response.end(content);
});
await new Promise<void>((done) => staticServer.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${(staticServer.address() as { port: number }).port}`;
let passed = false;
try {
  process.chdir(temporary);
  await testLaunchers(temporary, owner, source);
  const connectorLog = execFileSync(process.execPath, [join(temporary, "connector/examples/connector.mjs")], { cwd: temporary, encoding: "utf8" });
  writeFileSync(join(evidence, "connector.log"), connectorLog);
  const { Gateway } = await import(pathToFileURL(join(temporary, "gateway/runtime/gateway.mjs")).href) as { Gateway: typeof GatewayType };
  gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(temporary, "test.sqlite"), eventLogPath: join(temporary, "events.jsonl"),
    providerInventoryPath: join(temporary, "gateway/devices.yaml"), ownerToken: owner, sourceToken: source, pairingTtlMs: 60000, maxBodyBytes: 32768,
    callback: null, ntfy: null, serveWeb: false, allowedOrigins: [origin] });
  gatewayUrl = (await gateway.start()).url;
  const avatarId = "ca".repeat(16);
  const avatarPack = Buffer.from(storeZip([
    { name: "avatar.json", data: Buffer.from(JSON.stringify({ schema: "sprite-v1", id: avatarId, version: 1, tier: "phone", poster: "poster.png", states: { idle: "poster.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" })) },
    { name: "poster.png", data: encodePng({ w: 1, h: 1, channels: 4, color: 6, pixels: Buffer.from([255, 0, 0, 255]) }) },
  ]));
  const uploaded = await fetch(`${gatewayUrl}/v2/owner/presentation/avatars`, {
    method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream" }, body: avatarPack,
  });
  assert.equal(uploaded.status, 201, await uploaded.text());
  const { DeviceClient: BuiltClient } = await import(pathToFileURL(join(temporary, "client/index.js")).href) as typeof ClientModule;
  assert.equal(new BuiltClient({ baseUrl: gatewayUrl }).socketUrl(), gatewayUrl.replace("http", "ws") + "/ws");
  const packedSdk = JSON.parse(execFileSync(...npmInvocation(["pack", "--offline", "--ignore-scripts", "--json"]), { cwd: join(temporary, "client"), encoding: "utf8", timeout: 60_000 })) as Array<{ filename: string }>;
  const sdkConsumer = join(temporary, "sdk-consumer"); mkdirSync(sdkConsumer);
  writeFileSync(join(sdkConsumer, "package.json"), JSON.stringify({ private: true, type: "module" }));
  const installLog = execFileSync(...npmInvocation(["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", join(temporary, "client", packedSdk[0]!.filename)]), { cwd: sdkConsumer, encoding: "utf8", timeout: 60_000 });
  writeFileSync(join(evidence, "sdk-offline-install.log"), installLog);
  execFileSync(process.execPath, ["--input-type=module", "-e", "import {DeviceClient} from '@anyvia/client'; import {DeviceSession} from '@anyvia/client/session'; import {SyncCache} from '@anyvia/client/cache'; if (!DeviceClient || !DeviceSession || !SyncCache) throw Error('SDK exports missing');"], { cwd: sdkConsumer, timeout: 30_000 });
  writeFileSync(join(sdkConsumer, "consumer.ts"), "import {DeviceClient} from '@anyvia/client'; import {DeviceSession} from '@anyvia/client/session'; import type {SnapshotPage} from '@anyvia/client/sync-types'; const client=new DeviceClient({baseUrl:'http://127.0.0.1:1234'}); let page: SnapshotPage | undefined; void [client,DeviceSession,page];\n");
  execFileSync(process.execPath, [join(repo, "node_modules/@typescript/native/bin/tsc"), "--noEmit", "--strict", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2022", "consumer.ts"], { cwd: sdkConsumer, timeout: 60_000 });
  assert.equal((await fetch(gatewayUrl)).status, 404);
  assert.equal((await fetch(`${gatewayUrl}/v1/activities`, { headers: { Origin: "https://wrong.example" } })).status, 403);
  const preflight = await fetch(`${gatewayUrl}/v2/agent-input/requests`, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type,x-octo-device-id,octoooo-protocol-version,octoooo-consumption-version" } });
  assert.equal(preflight.status, 204); assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin); assert.equal(preflight.headers.get("Access-Control-Allow-Credentials"), null);
  await new Promise<void>((done, reject) => {
    const socket = new WebSocket(gatewayUrl.replace("http", "ws") + "/ws", { origin: "https://wrong.example" });
    socket.once("open", () => { socket.terminate(); reject(new Error("Wrong WS origin accepted")); }); socket.once("error", () => done());
  });
  async function admin(path: string, body: object, method = "POST"): Promise<Record<string, unknown>> {
    const response = await fetch(gatewayUrl + path, { method, headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" }, body: JSON.stringify(body) });
    const result = await response.json() as Record<string, unknown>; assert(response.ok, JSON.stringify(result)); return result;
  }
  const project = await admin("/v2/agent-control/projects", { name: "Synthetic project", cwd: temporary, endpoint: `ws://127.0.0.1:${(native.address() as { port: number }).port}`, exclusive_runtime: true });
  const observation = { schema_version: "1.2.0" as const, source_id: "codex", instance_id: "fixture", host_id: "fixture", native_id: thread.id,
    source_observed_at: new Date().toISOString(), observation_id: "fixture-observation", status: "idle" as const, capability: "observe" as const,
    availability: "healthy" as const, reason: null, title: "合成原会话" };
  gateway.observations.ingest(observation);
  const sourceKey = createHash("sha256").update(JSON.stringify(["codex", "fixture", "fixture", thread.id])).digest("hex");
  await admin("/v2/agent-control/adopt", { project_id: project.id, native_id: thread.id, source_key: sourceKey, title: "合成原会话" });
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ serviceWorkers: "block" }); const page = await context.newPage();
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    assert([origin, gatewayUrl].includes(url.origin), `External browser request: ${url.origin}`);
    network.push({ method: request.method(), path: url.pathname, ownerCredential: request.headers().authorization === `Bearer ${owner}` });
  });
  await page.goto(origin); await page.waitForFunction(() => /^\d{6}$/u.test(document.querySelector("#pairing-code")?.textContent ?? ""));
  const code = await page.locator("#pairing-code").textContent();
  await admin(`/v1/pairings/${code}/approve`, { role: "surface", target: "web-surface", scopes: ["activity:view", "activity:read", "quota:view", "reply:create", "consumption:view"], profile: { form_factor: "computer", occasion: "work", presentation_cap: "full", auth_class: "strong" } });
  await page.waitForFunction(() => document.querySelector("#connection")?.textContent === "已连接");
  const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
  await admin(`/v1/owner/devices/${deviceId}/query-grant`, { source_ids: [], activity_ids: [], source_keys: [sourceKey], include_history: true }, "PUT");
  await admin("/v2/agent-control/grants", { device_id: deviceId, project_id: project.id, steer: false, expires_at: Date.now() + 600000 });
  await page.evaluate(() => sessionStorage.setItem("octoooo.ownerToken", "must-not-be-read-on-device-page"));
  await page.reload(); await page.waitForFunction(() => document.querySelector("#connection")?.textContent === "已连接");
  await page.locator('[data-nav="consumption"]').click();
  await page.waitForFunction(() => document.querySelector("#consumption-status")?.textContent?.includes("尚未连接消耗来源"));
  assert(network.some((entry) => entry.path === "/v2/consumption"));
  assert(network.some((entry) => entry.path === "/v2/presentation/bootstrap"));
  await page.locator('[data-nav="sources"]').click();
  await page.waitForFunction(() => (document.querySelector("#task-session") as HTMLSelectElement)?.options.length === 1);
  await page.locator("#task-question").fill("只向原会话提交一次"); await page.locator("#task-submit").click();
  await page.waitForFunction(() => document.querySelector("#task-messages")?.textContent?.includes("只向原会话提交一次"));
  await context.setOffline(true); await context.setOffline(false); await page.reload();
  await page.waitForFunction(() => document.querySelector("#connection")?.textContent === "已连接");
  await page.locator('[data-nav="sources"]').click(); await page.locator("#task-refresh").click();
  await page.waitForFunction(() => document.querySelector("#task-messages")?.textContent?.includes("只向原会话提交一次"));
  assert.deepEqual(sent, ["只向原会话提交一次"]);
  await page.route("**/v2/agent-input/requests", (route) => route.abort(), { times: 1 });
  await page.locator("#task-question").fill("未送达复用原请求"); await page.locator("#task-submit").click();
  await page.waitForFunction(() => document.querySelector("#task-status")?.textContent?.includes("请先查询回执"));
  const pendingId = await page.evaluate(() => JSON.parse(sessionStorage.getItem("octoooo.pendingAgentRequest")!).input.request_id as string);
  await page.locator("#task-refresh").click(); await page.locator("#task-retry").waitFor({ state: "visible" });
  await page.locator("#task-retry").click();
  await page.waitForFunction(() => document.querySelector("#task-messages")?.textContent?.includes("未送达复用原请求"));
  const observedRetry = network.filter((row) => row.method === "POST" && row.path === "/v2/agent-input/requests");
  assert.equal(observedRetry.length, 3); assert(pendingId);
  await page.route("**/v2/agent-input/requests", async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
  await page.locator("#task-question").fill("收到后丢失响应"); await page.locator("#task-submit").click();
  await page.waitForFunction(() => document.querySelector("#task-status")?.textContent?.includes("请先查询回执"));
  await page.reload(); await page.waitForFunction(() => document.querySelector("#connection")?.textContent === "已连接");
  await page.locator('[data-nav="sources"]').click();
  await page.waitForFunction(() => document.querySelector("#task-messages")?.textContent?.includes("收到后丢失响应"));
  await page.waitForFunction(() => !sessionStorage.getItem("octoooo.pendingAgentRequest"));
  assert.deepEqual(sent, ["只向原会话提交一次", "未送达复用原请求", "收到后丢失响应"]);
  await page.locator("#task-question").fill("未知送达不得重发"); await page.locator("#task-submit").click();
  for (const deadline = Date.now() + 45000; Date.now() < deadline;) {
    await page.locator("#task-refresh").click();
    if ((await page.locator("#task-messages").getAttribute("data-states"))?.includes("delivery_unknown")) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  assert((await page.locator("#task-messages").getAttribute("data-states"))?.includes("delivery_unknown"));
  await page.locator("#task-refresh").click(); assert.equal(sent.filter((text) => text === "未知送达不得重发").length, 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(evidence, "web-task.png"), fullPage: true });
  await page.locator('[data-nav="settings"]').click(); assert.equal(await page.locator("#owner-lock-row").isVisible(), false);
  assert.equal(network.some((entry) => entry.ownerCredential || entry.path.includes("/owner/")), false);
  await page.evaluate(async (url) => {
    const clientModule = await import("/" + "client.js");
    const panelModule = await import("/" + "tasks.js");
    const root = document.createElement("section"); root.id = "project-revocation-check"; document.body.append(root);
    const isolated = new clientModule.DeviceClient({ baseUrl: url });
    isolated.bind({ id: localStorage.getItem("octoooo.deviceId"), token: localStorage.getItem("octoooo.deviceToken") });
    await panelModule.taskPanel(isolated, root).load();
  }, gatewayUrl);
  const revocationPanel = page.locator("#project-revocation-check");
  assert((await revocationPanel.locator("#task-messages").textContent())?.includes("未知送达不得重发"));
  await admin("/v2/agent-control/grants", { device_id: deviceId, project_id: project.id, revoke: true });
  await revocationPanel.locator("#task-refresh").click();
  await page.waitForFunction(() => document.querySelector("#project-revocation-check #task-status")?.textContent?.includes("授权"));
  assert.equal(await revocationPanel.locator("#task-messages").textContent(), "");
  assert.equal(await revocationPanel.locator("#task-submit").isDisabled(), true);
  await revocationPanel.evaluate((element) => element.remove());
  await admin(`/v1/devices/${deviceId}/revoke`, {});
  await page.waitForFunction(() => !localStorage.getItem("octoooo.deviceToken"));
  assert.equal(await page.locator("#task-messages").textContent(), "");
  assert.deepEqual(failures, []); await context.close();
  await testReactDelivery(temporary, evidence);
  passed = true;
} finally {
  if (!passed && browser) {
    const page = browser.contexts()[0]?.pages()[0];
    if (page) {
      writeFileSync(join(evidence, "failure-ui.txt"), await page.locator("body").innerText());
      await page.screenshot({ path: join(evidence, "failure-ui.png"), fullPage: true });
    }
  }
  await browser?.close(); await gateway?.stop();
  for (const socket of native.clients) socket.terminate();
  await new Promise<void>((done) => native.close(() => done()));
  await new Promise<void>((done) => staticServer.close(() => done()));
  process.chdir(repo);
  if (!process.env.ANYVIA_TEST_DELIVERY_WORKER) rmSync(temporary, { recursive: true, force: true });
  writeFileSync(join(evidence, "smoke.json"), JSON.stringify({ passed, network, failures, nativeSubmissions: sent.length, temporaryDirectoryRemoved: !existsSync(temporary), realAgent: false }, null, 2));
  if (process.env.ANYVIA_TEST_DELIVERY_MARKER) writeFileSync(process.env.ANYVIA_TEST_DELIVERY_MARKER,JSON.stringify({evidence}));
}
console.log(JSON.stringify({ passed, evidence }));
