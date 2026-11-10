import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import type { Gateway as GatewayType } from "../src/gateway.js";

/** Real packaged browser/Gateway boundary; the native Agent below is a loopback protocol fixture. */
export async function testReactDelivery(directory: string, evidence: string, compatibility?: { gatewayEntry: string; inventory: string }): Promise<void> {
  const owner = `synthetic-react-owner-${randomUUID()}`, source = `synthetic-react-source-${randomUUID()}`;
  let gatewayUrl = "", gateway: GatewayType | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const sent: string[] = [], errors: string[] = [], network: Array<{ method: string; path: string; privileged: boolean }> = [];
  const servers = ["device", "owner"].map(product => createServer((request, response) => {
    const root = resolve(directory, "web", product), path = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${path === "/" ? "/index.html" : path}`);
    const within = relative(root, file);
    if (!within || isAbsolute(within) || within === ".." || within.replaceAll("\\", "/").startsWith("../")) { response.writeHead(404).end(); return; }
    const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
    try {
      if (!types[extname(file)]) throw Error("Unknown public asset");
      let bytes = readFileSync(file);
      if (extname(file) === ".html") bytes = Buffer.from(bytes.toString().replace("<head>", `<head><meta name="anyvia-gateway" content="${gatewayUrl}">`));
      response.writeHead(200, { "Content-Type": types[extname(file)]!, "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'" }); response.end(bytes);
    } catch { response.writeHead(404).end(); }
  }));
  const native = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  const thread = { id: "react-synthetic-native", cwd: directory, status: { type: "idle" }, turns: [] as Array<{ id: string; status: string; items: Array<{ type: string; text: string }> }> };
  native.on("connection", socket => socket.on("message", wire => {
    const request = JSON.parse(String(wire)) as { id?: number; method: string; params?: { input?: Array<{ text: string }> } };
    if (request.id === undefined) return;
    let result: unknown = {};
    if (["thread/read", "thread/resume"].includes(request.method)) result = { thread };
    if (request.method === "thread/turns/list") result = { data: thread.turns, nextCursor: null };
    if (request.method === "turn/start") {
      const text = request.params?.input?.[0]?.text ?? ""; sent.push(text);
      if (text === "React unknown") { socket.close(); return; }
      const turn = { id: randomUUID(), status: "completed", items: [{ type: "agentMessage", text: "合成来源已完成" }] }; thread.turns.push(turn); result = { turn };
    }
    socket.send(JSON.stringify({ id: request.id, result }));
  }));
  let passed = false;
  try {
    if (!native.address()) await new Promise<void>(done => native.once("listening", done));
    await Promise.all(servers.map(server => new Promise<void>(done => server.listen(0, "127.0.0.1", done))));
    const [deviceOrigin, ownerOrigin] = servers.map(server => `http://127.0.0.1:${(server.address() as { port: number }).port}`);
    const { Gateway } = await import(pathToFileURL(compatibility?.gatewayEntry ?? join(directory, "gateway/runtime/gateway.mjs")).href) as { Gateway: typeof GatewayType };
    gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "react-test.sqlite"), eventLogPath: join(directory, "react-events.jsonl"), providerInventoryPath: compatibility?.inventory ?? join(directory, "gateway/devices.yaml"), ownerToken: owner, sourceToken: source, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null, serveWeb: false, allowedOrigins: [deviceOrigin!, ownerOrigin!] });
    gatewayUrl = (await gateway.start()).url;
    async function admin(path: string, body: object, method = "POST") {
      const response = await fetch(gatewayUrl + path, { method, headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" }, body: JSON.stringify(body) });
      const result = await response.json() as Record<string, unknown>; assert(response.ok, JSON.stringify(result)); return result;
    }
    const project = await admin("/v2/agent-control/projects", { name: "React synthetic project", cwd: directory, endpoint: `ws://127.0.0.1:${(native.address() as { port: number }).port}`, exclusive_runtime: true });
    gateway.observations.ingest({ schema_version: "1.2.0", source_id: "codex", instance_id: "react-fixture", host_id: "fixture", native_id: thread.id, source_observed_at: new Date().toISOString(), observation_id: "react-fixture", status: "idle", capability: "observe", availability: "healthy", reason: null, title: "React 原会话" });
    const sourceKey = createHash("sha256").update(JSON.stringify(["codex", "react-fixture", "fixture", thread.id])).digest("hex");
    await admin("/v2/agent-control/adopt", { project_id: project.id, native_id: thread.id, source_key: sourceKey, title: "React 原会话" });
    browser = await chromium.launch({ headless: true }); const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage(), consolePage = await context.newPage();
    for (const current of [page, consolePage]) current.on("pageerror", error => errors.push(error.message));
    page.on("request", request => network.push({ method: request.method(), path: new URL(request.url()).pathname, privileged: request.headers().authorization === `Bearer ${owner}` }));
    await page.goto(deviceOrigin!); await page.getByRole("heading", { name: "配对此设备", exact: true }).waitFor();
    await consolePage.goto(ownerOrigin!); await consolePage.getByLabel("Owner Token").fill(owner); await consolePage.getByRole("button", { name: "解锁", exact: true }).click();
    const onboardingMenu = consolePage.getByText("其他功能与当前空间", { exact: true });
    await consolePage.getByLabel("更多功能与设置", { exact: true }).waitFor({ state: "attached" });
    if (await onboardingMenu.isVisible()) await onboardingMenu.click();
    const devicesPage = consolePage.getByRole("button", { name: "配对与设备", exact: true });
    if (!(await devicesPage.isVisible())) await consolePage.getByLabel("更多功能与设置", { exact: true }).click();
    await devicesPage.click();
    await consolePage.getByRole("button", { name: "同意配对", exact: true }).click();
    await page.getByRole("heading", { name: "配对成功", exact: true }).waitFor();
    await page.getByRole("button", { name: "完成", exact: true }).click();
    await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    const identity = await page.evaluate(base => JSON.parse(localStorage.getItem(`anyvia.device.v1:${base}`)!) as { id: string }, gatewayUrl);
    await admin(`/v1/owner/devices/${identity.id}/query-grant`, { source_ids: [], activity_ids: [], source_keys: [sourceKey], include_history: true }, "PUT");
    await admin("/v2/agent-control/grants", { device_id: identity.id, project_id: project.id, steer: false, expires_at: Date.now() + 600000 });
    await page.reload(); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByRole("button", { name: "原会话续问", exact: true }).click();
    await page.getByRole("option", { name: "React 原会话", exact: true }).waitFor({ state: "attached" });
    const question = page.getByLabel("问题", { exact: true }), submit = page.getByRole("button", { name: "提交续问", exact: true }), refresh = page.getByRole("button", { name: "刷新回执", exact: true });
    await question.fill("React lost response");
    await page.route("**/v2/agent-input/requests", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await submit.click(); await page.getByText(/请先查询回执，不要重复提交/).waitFor();
    await page.reload(); await page.getByText("回执已读取", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem("anyvia.pendingAgentRequest.v1")), null);
    assert.equal(sent.filter(text => text === "React lost response").length, 1);
    await question.fill("React retry same ID");
    await page.route("**/v2/agent-input/requests", route => route.abort(), { times: 1 });
    await submit.click(); await page.getByText(/请先查询回执，不要重复提交/).waitFor();
    const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem("anyvia.pendingAgentRequest.v1")!).input.request_id as string);
    await refresh.click(); const retried = page.waitForRequest(request => request.url().endsWith("/v2/agent-input/requests") && request.method() === "POST");
    await page.getByRole("button", { name: "使用原请求重试", exact: true }).click(); assert.equal((await retried).postDataJSON().request_id, pending);
    await page.getByText("请求已保存，请刷新查看最新回执。", { exact: true }).waitFor();
    await question.fill("React unknown"); await submit.click();
    for (const deadline = Date.now() + 45000; Date.now() < deadline;) {
      await refresh.click(); if (await page.getByText("请回到原工具核对，不会自动重发。", { exact: true }).count()) break;
      await new Promise(done => setTimeout(done, 500));
    }
    await page.getByText("请回到原工具核对，不会自动重发。", { exact: true }).waitFor(); await refresh.click();
    assert.equal(sent.filter(text => text === "React unknown").length, 1);
    await page.screenshot({ path: join(evidence, "react-web-task.png"), fullPage: true });
    assert.equal(network.some(request => request.privileged || request.path.includes("/owner/")), false);
    assert.equal(await consolePage.evaluate(token => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(token), owner), false);
    await admin("/v2/agent-control/grants", { device_id: identity.id, project_id: project.id, revoke: true });
    await refresh.click(); await page.getByRole("heading", { name: "连接设备", exact: true }).waitFor();
    assert.equal(await page.getByText("React unknown", { exact: true }).count(), 0);
    assert.deepEqual(errors, []); passed = true;
  } finally {
    if (!passed && browser) {
      const page = browser.contexts()[0]?.pages()[0];
      if (page) { writeFileSync(join(evidence, "react-failure-ui.txt"), await page.locator("body").innerText()); await page.screenshot({ path: join(evidence, "react-failure-ui.png"), fullPage: true }); }
      const ownerPage = browser.contexts()[0]?.pages()[1];
      if (ownerPage) { writeFileSync(join(evidence, "react-failure-owner-ui.txt"), await ownerPage.locator("body").innerText()); await ownerPage.screenshot({ path: join(evidence, "react-failure-owner-ui.png"), fullPage: true }); }
    }
    await browser?.close(); await gateway?.stop();
    for (const socket of native.clients) socket.terminate(); await new Promise<void>(done => native.close(() => done()));
    await Promise.all(servers.map(server => new Promise<void>(done => server.close(() => done()))));
    writeFileSync(join(evidence, "react-smoke.json"), JSON.stringify({ passed, errors, network, nativeSubmissions: sent.length, realAgent: false }, null, 2));
  }
}
