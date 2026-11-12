import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { build } from "esbuild";
import { chromium, firefox, webkit, type Page } from "playwright";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { afterEach, expect, it } from "vitest";
import type { OnDemandRecord } from "../packages/client/src/on-demand.js";
import type { IndexedDbOnDemandJournal, onDemandBinding } from "../apps/web/src/device/on-demand-journal.js";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
import { codexRuntime } from "./helpers/codex-runtime.js";

// Shared browser-engine product integration. No actual model, account or device is used.
const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  const failures: unknown[] = [];
  for (const close of cleanup.splice(0).reverse()) { try { await close(); } catch (error) { failures.push(error); } }
  if (failures.length) throw new AggregateError(failures, "on-demand fixture cleanup failed");
});
type JournalModule = { IndexedDbOnDemandJournal: typeof IndexedDbOnDemandJournal; onDemandBinding: typeof onDemandBinding };
declare global { interface Window { __onDemandJournalFixture: JournalModule } }

async function product(journalFixture = false) {
  const root = resolve(process.env.ANYVIA_WEB_CANDIDATE_DIST ?? "apps/web/dist", "device");
  // Bundle the actual production journal; the fixture does not implement its rules a second time.
  const module = journalFixture ? (await build({ stdin: {
    contents: `import { IndexedDbOnDemandJournal, onDemandBinding } from ${JSON.stringify(resolve("apps/web/src/device/on-demand-journal.ts"))}; window.__onDemandJournalFixture = { IndexedDbOnDemandJournal, onDemandBinding };`,
    resolveDir: process.cwd(), sourcefile: "on-demand-journal-fixture.ts",
  }, bundle: true, write: false, platform: "browser", format: "esm", target: "es2022" })).outputFiles[0]!.text : null;
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'");
    if (module !== null && path === "/journal-fixture.js") { response.setHeader("Content-Type", "text/javascript"); response.end(module); return; }
    if (module !== null && path === "/fixture.html") { response.setHeader("Content-Type", "text/html"); response.end('<!doctype html><title>Production journal isolation fixture</title><script type="module" src="/journal-fixture.js"></script>'); return; }
    const file = resolve(root, `.${path === "/" ? "/index.html" : path}`), within = relative(root, file);
    if (!within || isAbsolute(within) || within === ".." || within.replaceAll("\\", "/").startsWith("../")) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Content-Type", /\.m?js$/.test(file) ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html");
      response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  cleanup.push(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
async function fixture(project = false) {
  const site = await product();
  const native = project ? await codexRuntime() : null;
  if (native) cleanup.push(native.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] }); cleanup.push(gateway.close);
  const paired = await gateway.pair(`on-demand-${randomUUID()}`); paired.socket.terminate();
  // Explicit historical object permission, not an assumption about pairing/routing.
  gateway.gateway.authorization.replace(paired.id, { source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true });
  let projectId: string | null = null;
  if (native) {
    const response = await gateway.request("/v2/agent-control/projects", owner, "POST", { name: "中文隔离项目", cwd: tmpdir(), endpoint: native.endpoint, exclusive_runtime: true });
    expect(response.status).toBe(201);
    const registered = await response.json() as { id: string }; projectId = registered.id;
    expect((await gateway.request("/v2/agent-control/grants", owner, "POST", { device_id: paired.id, project_id: projectId, steer: false, expires_at: Date.now() + 600_000 })).status).toBe(200);
  }
  const browser = await ({ chromium, firefox, webkit })[resolveBrowserEngine()].launch({ headless: true }); cleanup.push(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ base, id, token }) => {
    sessionStorage.setItem("anyvia.gateway.v1", base);
    localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
  }, { base: gateway.url, id: paired.id, token: paired.token });
  const page = await context.newPage(), requests: Array<{ method: string; path: string }> = [], sockets: string[] = [], errors: string[] = [];
  page.on("request", request => { if (new URL(request.url()).origin === gateway.url) requests.push({ method: request.method(), path: new URL(request.url()).pathname }); });
  page.on("websocket", socket => sockets.push(socket.url())); page.on("pageerror", error => errors.push(error.message));
  const enter = async () => { await page.goto(`${site.url}/?experience=on-demand`); await page.locator(".on-demand-intents").waitFor(); };
  return { site, gateway, paired, browser, context, page, requests, sockets, errors, native, projectId, enter };
}
async function compose(page: Page, projectId: string, text: string) {
  await page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await page.getByLabel("本次新建会话的项目", { exact: true }).selectOption(projectId);
  await page.getByLabel("核对本次原话", { exact: true }).fill(text);
  const send = page.getByRole("button", { name: "新建会话并发送", exact: true });
  expect(await send.isDisabled()).toBe(true);
  await page.getByRole("checkbox", { name: "我已核对接收方与完整文字，确认发送这一次。", exact: true }).check();
  expect(await send.isEnabled()).toBe(true);
  await send.click();
}
async function rawJournal(page: Page): Promise<OnDemandRecord[]> {
  return page.evaluate(() => new Promise<OnDemandRecord[]>((resolve, reject) => {
    const open = indexedDB.open("anyvia.onDemandJournal.v1", 1);
    open.onerror = () => reject(Error("fixture cannot inspect journal"));
    open.onsuccess = () => {
      const db = open.result, transaction = db.transaction("requests", "readonly"), request = transaction.objectStore("requests").getAll();
      let rows: OnDemandRecord[] = [];
      request.onsuccess = () => { rows = request.result as OnDemandRecord[]; };
      transaction.oncomplete = () => { db.close(); resolve(rows); };
      transaction.onabort = () => { db.close(); reject(Error("fixture journal read aborted")); };
    };
  }));
}

it("built on-demand product is local-only until clicked; finite pages replace old content with a fresh lease, privacy and Chinese reflow", { timeout: 60_000 }, async () => {
  const f = await fixture();
  const event = await f.gateway.request("/v1/events", source, "POST", { title: "按需待处理合成事项", body: "这段合成正文只应在主动查询后出现", sensitivity: "low" });
  expect(event.status).toBe(201);
  await f.page.clock.install(); await f.enter();
  await f.page.clock.fastForward(180_000);
  expect(f.requests).toEqual([]); expect(f.sockets).toEqual([]);
  const card = f.page.locator(".on-demand-card"), box = await card.boundingBox();
  expect(box?.width).toBe(176); expect(box?.height).toBe(264);
  expect(await card.innerText()).toContain("电量未知"); expect(await card.innerText()).toContain("网络读数未知");
  expect(await card.getByRole("button").count()).toBe(0);
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByText(/^缓存最早获取：/).waitFor();
  const firstStamp = await f.page.getByText(/^缓存最早获取：/).textContent();
  await f.page.clock.fastForward(20_000);
  await f.page.getByRole("button", { name: "待处理", exact: true }).click();
  await f.page.getByRole("button", { name: "主动读取首页（最多 16 项）", exact: true }).click();
  await f.page.getByRole("heading", { name: "按需待处理合成事项", exact: true }).waitFor();
  expect(await f.page.getByText(/^缓存最早获取：/).textContent()).not.toBe(firstStamp);
  await f.page.getByRole("button", { name: "发起", exact: true }).click();
  expect(await f.page.getByLabel("本次新建会话的项目", { exact: true }).isDisabled()).toBe(true);
  await f.page.getByRole("button", { name: "待处理", exact: true }).click();
  expect(await card.innerText()).toContain("非实时");
  expect(f.requests.filter(row => row.path === "/v2/sync/snapshot" && row.method === "GET")).toHaveLength(1);
  expect(f.requests.some(row => row.path === "/v2/sync/delta" || row.path === "/v2/sync/received")).toBe(false);
  for (const width of [320, 390]) {
    await f.page.setViewportSize({ width, height: 844 });
    expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px Chinese layout`).toBe(true);
  }
  mkdirSync("artifacts/on-demand-20261112-tools", { recursive: true });
  await f.page.screenshot({ path: `artifacts/on-demand-20261112-tools/preview-${resolveBrowserEngine()}.png`, fullPage: true });
  await card.screenshot({ path: `artifacts/on-demand-20261112-tools/card-${resolveBrowserEngine()}.png` });
  await f.page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "200% zoom").toBe(true);
  await f.page.evaluate(() => { document.documentElement.style.zoom = ""; });
  const count = f.requests.length;
  await f.page.clock.fastForward(40_001);
  // The earlier catalog lease would expire now; an explicit page load replaced it with a new lease.
  expect(await f.page.getByRole("heading", { name: "按需待处理合成事项", exact: true }).isVisible()).toBe(true);
  expect(f.requests).toHaveLength(count);
  await f.page.clock.fastForward(20_001);
  await f.page.getByText("没有仍在显示租约内的缓存；请主动查询。", { exact: true }).waitFor();
  expect(await f.page.getByRole("heading", { name: "按需待处理合成事项", exact: true }).count()).toBe(0);
  expect(f.requests).toHaveLength(count); expect(f.sockets).toEqual([]);
  await f.page.getByRole("button", { name: "主动读取首页（最多 16 项）", exact: true }).click();
  await f.page.getByRole("heading", { name: "按需待处理合成事项", exact: true }).waitFor();
  await f.page.getByRole("button", { name: "隐私清屏", exact: true }).click();
  await f.page.getByRole("button", { name: "打开控制区（只读本地记录）", exact: true }).waitFor();
  expect(await f.page.locator(".on-demand-results").count()).toBe(0);
  const beforeWake = f.requests.length;
  await f.page.getByRole("button", { name: "打开控制区（只读本地记录）", exact: true }).click();
  await f.page.locator(".on-demand-intents").waitFor(); expect(f.requests).toHaveLength(beforeWake);
  // Controlled DOM visibility signal exercises the production lifecycle handler, not OS power behaviour.
  await f.page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  await f.page.getByRole("button", { name: "打开控制区（只读本地记录）", exact: true }).waitFor();
  expect(f.requests).toHaveLength(beforeWake); expect(f.errors).toEqual([]);
});

it("built product confirms a project creation once, queries its receipt and marks only an explicit Activity read", { timeout: 60_000 }, async () => {
  const f = await fixture(true); await f.enter();
  expect(f.requests).toEqual([]);
  await compose(f.page, f.projectId!, "合成原话：只查看项目，不修改文件");
  await f.page.getByRole("heading", { name: "原请求回执", exact: true }).waitFor();
  await f.page.getByText("回执状态：已排队", { exact: true }).waitFor();
  const saved = (await rawJournal(f.page))[0]!;
  expect(saved).toMatchObject({ phase: "accepted", target: { project_id: f.projectId }, storageVersion: 2 });
  expect(saved.resolvedSessionId).toBeTruthy();
  expect(JSON.stringify(saved)).not.toContain("合成原话"); expect(JSON.stringify(saved)).not.toContain(f.paired.token);
  expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(1);
  await expect.poll(() => f.native!.calls.filter(call => call.method === "turn/start").length, { timeout: 10_000 }).toBe(1);
  f.native!.complete();
  await expect.poll(() => (f.gateway.gateway.store.database.prepare("SELECT state FROM agent_messages WHERE id=?").get(saved.requestId) as { state: string } | undefined)?.state, { timeout: 10_000 }).toBe("completed");
  await f.page.getByRole("button", { name: "只查询原请求回执", exact: true }).click();
  await f.page.locator(".on-demand-result").filter({ hasText: "fixture completed" }).waitFor();
  await f.page.getByText("回执状态：原生轮次已结束", { exact: true }).waitFor();
  expect(await f.page.getByText(/^回执状态：/).textContent()).not.toContain("completed");
  expect(await f.page.getByText(/^原 Agent 会话：/).textContent()).toContain(saved.resolvedSessionId);
  expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(1);
  expect((await f.gateway.request("/v1/events", source, "POST", { title: "显式已读测试事项", body: "隔离对象", sensitivity: "low" })).status).toBe(201);
  await f.page.getByRole("button", { name: "待处理", exact: true }).click();
  await f.page.getByRole("button", { name: "主动读取首页（最多 16 项）", exact: true }).click();
  await f.page.getByRole("heading", { name: "显式已读测试事项", exact: true }).waitFor();
  expect(f.requests.some(row => /\/read$/.test(row.path))).toBe(false);
  await f.page.getByRole("button", { name: "明确标为已读", exact: true }).click();
  await expect.poll(() => f.requests.filter(row => row.method === "POST" && /\/read$/.test(row.path)).length).toBe(1);
  await f.page.getByText("没有仍在显示租约内的缓存；请主动查询。", { exact: true }).waitFor();
  expect(f.sockets).toEqual([]); expect(f.native!.violations).toEqual([]); expect(f.errors).toEqual([]);
});

it("lost POST ACK survives product reload; restore sends nothing and reconciliation only queries the original ID", { timeout: 60_000 }, async () => {
  const f = await fixture(true); let lostStatus = 0, lostId = "", routeFailure = "";
  await f.page.route("**/v2/agent-input/requests", async route => {
    try { const response = await route.fetch(); lostStatus = response.status(); lostId = (await response.json() as { id: string }).id; }
    catch (error) { routeFailure = error instanceof Error ? error.message : "fixture fetch failed"; }
    await route.abort("failed");
  });
  await f.enter(); await compose(f.page, f.projectId!, "合成未知提交原文，不应落盘或重发");
  await f.page.locator(".on-demand-warning").waitFor();
  await expect.poll(() => lostId).not.toBe("");
  expect(lostStatus).toBe(202); expect(routeFailure).toBe("");
  const prior = (await rawJournal(f.page))[0]!;
  expect(prior).toMatchObject({ requestId: lostId, phase: "uncertain", storageVersion: 1, receiptRevision: null });
  await f.page.reload(); await f.page.locator(".on-demand-intents").waitFor();
  expect((await rawJournal(f.page))[0]).toEqual(prior);
  expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(1);
  const baseline = f.requests.length;
  expect(await f.page.getByRole("button", { name: "新建会话并发送", exact: true }).isDisabled()).toBe(true);
  await f.page.clock.install(); await f.page.clock.fastForward(120_000);
  expect(f.requests).toHaveLength(baseline);
  await f.page.route("**/v2/agent-input/request?**", route => route.request().method() === "GET" ? route.fulfill({ status: 404, contentType: "application/json", headers: { "Access-Control-Allow-Origin": f.site.url }, body: JSON.stringify({ error: "synthetic not found" }) }) : route.continue());
  await f.page.getByRole("button", { name: "只查询原请求回执", exact: true }).click();
  await f.page.getByRole("alert").filter({ hasText: "未找到可读取的记录；这不代表原请求未执行。" }).waitFor();
  expect(await f.page.locator("body").innerText()).not.toContain("synthetic not found");
  expect((await rawJournal(f.page))[0]).toEqual(prior);
  expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(1);
  await f.page.unroute("**/v2/agent-input/request?**");
  const receiptUrls: string[] = [];
  f.page.on("request", request => { if (new URL(request.url()).pathname === "/v2/agent-input/request" && request.method() === "GET") receiptUrls.push(request.url()); });
  await f.page.getByRole("button", { name: "只查询原请求回执", exact: true }).click();
  await f.page.getByRole("heading", { name: "原请求回执", exact: true }).waitFor();
  expect(receiptUrls).toHaveLength(1); expect(new URL(receiptUrls[0]!).searchParams.get("request_id")).toBe(lostId);
  expect((await rawJournal(f.page))[0]).toMatchObject({ requestId: lostId, phase: "accepted", storageVersion: 2 });
  expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(1);
  expect(f.sockets).toEqual([]); expect(f.errors).toEqual([]);
});

it("on-demand UTF-8 budget preserves oversized Chinese drafts and guards confirmation and submit", { timeout: 60_000 }, async () => {
  const f = await fixture(true); await f.enter();
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByLabel("本次新建会话的项目", { exact: true }).selectOption(f.projectId!);
  const draft = f.page.getByLabel("核对本次原话", { exact: true });
  const confirm = f.page.getByRole("checkbox", { name: "我已核对接收方与完整文字，确认发送这一次。", exact: true });
  const send = f.page.getByRole("button", { name: "新建会话并发送", exact: true });
  expect(await draft.getAttribute("maxlength")).toBeNull();
  const boundary = "中".repeat(5461) + "a"; // Exactly 16384 UTF-8 bytes, not 16384 characters.
  await draft.fill(boundary);
  await f.page.getByText("UTF-8 字节：16384 / 16384（上限）", { exact: true }).waitFor();
  await confirm.check(); expect(await send.isEnabled()).toBe(true);
  for (const text of ["中".repeat(5462), "中".repeat(16385)]) {
    await draft.fill(text);
    await f.page.getByText(`UTF-8 字节：${Buffer.byteLength(text, "utf8")} / 16384（上限）`, { exact: true }).waitFor();
    expect(await draft.inputValue()).toBe(text);
    expect(await confirm.isChecked()).toBe(false); expect(await confirm.isDisabled()).toBe(true); expect(await send.isDisabled()).toBe(true);
    // Exercise onSubmit itself, not just the disabled button's browser behaviour.
    await draft.evaluate(element => element.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await f.page.getByRole("alert").filter({ hasText: "全文已保留，请自行精简" }).waitFor();
    expect(await draft.inputValue()).toBe(text);
    expect(f.requests.filter(row => row.method === "POST" && row.path === "/v2/agent-input/requests")).toHaveLength(0);
    expect(await rawJournal(f.page)).toEqual([]);
  }
  await draft.fill(boundary); await confirm.check(); expect(await send.isEnabled()).toBe(true);
  expect(f.native!.calls.filter(call => call.method === "turn/start")).toHaveLength(0);
  expect(f.errors).toEqual([]);
});

it("on-demand queue localizes every current receipt state and never calls an unknown state successful", { timeout: 60_000 }, async () => {
  const f = await fixture();
  const session = { id: "synthetic-ui-session", project_id: "synthetic-ui-project", native_id: null, source_key: null, title: "合成状态会话", paused: 0 };
  const states = [
    ["queued", "已排队"], ["dispatching", "正在派发"], ["delivered", "原生已接收，尚未完成"], ["completed", "原生轮次已结束"],
    ["delivery_unknown", "送达结果未知，不会自动重发"], ["cancelled", "已撤回"], ["expired", "已过期"], ["failed", "未完成，请核对原请求"],
    ["future_state", "状态未知，请核对原请求；不能据此确认成功"], ["__proto__", "状态未知，请核对原请求；不能据此确认成功"],
  ] as const;
  const headers = { "Access-Control-Allow-Origin": f.site.url };
  await f.page.route("**/v2/agent-input/catalog", route => route.fulfill({ headers, json: { protocol: "anyvia-agent-input/1", projects: [], sessions: [{ ...session, steer: false }] } }));
  await f.page.route("**/v2/agent-input/queue?**", route => route.fulfill({ headers, json: { session, steer: false, messages: states.map(([state], index) => ({
    id: `synthetic-receipt-${index}`, session_id: session.id, text: "", state, position: index + 1, revision: 1, native_turn: null, result: "", reason: "", expires_at: Date.now() + 60_000,
  })) } }));
  await f.enter();
  await f.page.getByRole("button", { name: "查进展", exact: true }).click();
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByLabel("本次继续的原会话", { exact: true }).selectOption(session.id);
  await f.page.getByRole("button", { name: "查询此会话最近回执", exact: true }).click();
  const rows = f.page.locator(".on-demand-results > li");
  await expect.poll(() => rows.count()).toBe(states.length);
  for (let index = 0; index < states.length; index++) {
    expect(await rows.nth(index).getByText(/^回执状态：/).textContent()).toBe(`回执状态：${states[index]![1]}`);
    expect(await rows.nth(index).innerText()).not.toContain(states[index]![0]);
  }
  expect(f.requests.some(row => row.method === "POST")).toBe(false); expect(f.sockets).toEqual([]); expect(f.errors).toEqual([]);
});

it("on-demand errors use stable Chinese guidance instead of upstream diagnostics", { timeout: 60_000 }, async () => {
  const f = await fixture(); await f.enter();
  await f.page.route("**/v2/agent-input/catalog", route => route.abort("failed"), { times: 1 });
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByRole("alert").filter({ hasText: "操作未完成，请核对原请求状态。" }).waitFor();
  const cases = [
    [400, "本次输入不符合要求"], [404, "这不代表原请求未执行"], [409, "当前状态已变化或仍有原请求待核对"],
    [429, "服务暂时繁忙或额度受限"], [503, "操作结果尚未确认"], [403, "设备身份或授权不可用"],
  ] as const;
  for (const [status, expected] of cases) {
    await f.page.route("**/v2/agent-input/catalog", route => route.fulfill({ status, headers: { "Access-Control-Allow-Origin": f.site.url }, json: { error: "synthetic-sensitive-service-diagnostic" } }), { times: 1 });
    await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
    await f.page.getByRole("alert").filter({ hasText: expected }).waitFor();
    expect(await f.page.locator("body").innerText()).not.toContain("synthetic-sensitive-service-diagnostic");
  }
  expect(f.requests.some(row => row.method === "POST")).toBe(false); expect(f.errors).toEqual([]);
});

it("on-demand microphone permission errors are Chinese and never expose browser diagnostics", { timeout: 60_000 }, async () => {
  const f = await fixture(true);
  // No permission grant or real capture: the browser API always rejects with synthetic data.
  await f.page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => { throw new DOMException("synthetic-sensitive-microphone-diagnostic", "NotAllowedError"); } } });
    if (!globalThis.AudioWorkletNode) Object.defineProperty(globalThis, "AudioWorkletNode", { configurable: true, value: class {} });
  });
  await f.enter();
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByLabel("本次新建会话的项目", { exact: true }).selectOption(f.projectId!);
  await f.page.getByRole("button", { name: "开始录音", exact: true }).click();
  await f.page.getByText("无法取得麦克风许可，请核对浏览器权限，或改用文字输入；未发送任务。", { exact: true }).waitFor();
  expect(await f.page.locator("body").innerText()).not.toContain("synthetic-sensitive-microphone-diagnostic");
  expect(await f.page.getByLabel("核对本次原话", { exact: true }).inputValue()).toBe("");
  expect(f.requests.some(row => row.method === "POST")).toBe(false); expect(f.sockets).toEqual([]); expect(f.errors).toEqual([]);
});

it("on-demand synthetic capture reports unavailable STT in Chinese without submitting a task", { timeout: 60_000 }, async () => {
  const f = await fixture(true);
  // In-memory capture APIs supply one synthetic second of PCM. This is not a real
  // microphone/STT acceptance test; the actual isolated gateway has no STT configured.
  await f.page.addInitScript(() => {
    class FixtureNode {
      connect(target: FixtureNode): FixtureNode {
        if (target instanceof FixtureWorklet) target.port.onmessage?.({ data: new Float32Array(16000).fill(.2) });
        return target;
      }
      disconnect() {}
    }
    class FixtureWorklet extends FixtureNode {
      port = { onmessage: null as ((event: { data: Float32Array }) => void) | null, close() {} };
    }
    class FixtureContext {
      sampleRate = 16000; state = "running"; destination = new FixtureNode();
      audioWorklet = { async addModule() {} };
      createMediaStreamSource() { return new FixtureNode(); }
      createGain() { return Object.assign(new FixtureNode(), { gain: { value: 0 } }); }
      async resume() {}
      async close() { this.state = "closed"; }
    }
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: FixtureContext });
    Object.defineProperty(globalThis, "AudioWorkletNode", { configurable: true, value: FixtureWorklet });
  });
  await f.enter();
  await f.page.getByRole("button", { name: "读取已授权目录", exact: true }).click();
  await f.page.getByLabel("本次新建会话的项目", { exact: true }).selectOption(f.projectId!);
  await f.page.getByRole("button", { name: "开始录音", exact: true }).click();
  await f.page.getByRole("button", { name: "停止并识别", exact: true }).click();
  await f.page.getByText("本次语音未形成可确认的草稿，未发送任务，也未自动重试。请检查语音服务与连接，或改用文字输入。", { exact: true }).waitFor();
  expect(await f.page.locator("body").innerText()).not.toContain("STT is not configured");
  expect(await f.page.getByText("已形成文字草稿，请核对后发送。", { exact: true }).count()).toBe(0);
  expect(await f.page.getByLabel("核对本次原话", { exact: true }).inputValue()).toBe("");
  expect(f.sockets).toHaveLength(1);
  expect(f.requests.some(row => row.method === "POST")).toBe(false);
  expect((f.gateway.gateway.store.database.prepare("SELECT count(*) AS n FROM agent_messages").get() as { n: number }).n).toBe(0);
  expect(f.errors).toEqual([]);
});

it("production journal corruption keeps its Chinese warning and original bytes without contacting the gateway", { timeout: 60_000 }, async () => {
  const f = await fixture(); await f.enter();
  await f.page.evaluate(async ({ base, id, token }) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([new URL(base).origin, id, token])));
    const binding = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("anyvia.onDemandJournal.v1", 1);
      open.onerror = () => reject(Error("fixture journal open failed"));
      open.onsuccess = () => {
        const db = open.result, transaction = db.transaction("requests", "readwrite");
        transaction.objectStore("requests").put({ version: 999, diagnostic: "synthetic-corrupt-journal-private-data" }, binding);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => { db.close(); reject(Error("fixture journal write failed")); };
      };
    });
  }, { base: f.gateway.url, id: f.paired.id, token: f.paired.token });
  const before = await rawJournal(f.page);
  await f.page.reload();
  await f.page.getByRole("alert").filter({ hasText: "本地请求记录格式或身份不符；已保留，禁止覆盖或重发。" }).waitFor();
  expect(await rawJournal(f.page)).toEqual(before);
  expect(await f.page.locator("body").innerText()).not.toContain("synthetic-corrupt-journal-private-data");
  expect(f.requests).toEqual([]); expect(f.sockets).toEqual([]); expect(f.errors).toEqual([]);
});

it("production IndexedDB journal has cross-tab atomic CAS, monotonic revisions and metadata-only retention", { timeout: 60_000 }, async () => {
  const site = await product(true), browser = await ({ chromium, firefox, webkit })[resolveBrowserEngine()].launch({ headless: true }); cleanup.push(() => browser.close());
  const context = await browser.newContext(), a = await context.newPage(), b = await context.newPage();
  await Promise.all([a.goto(`${site.url}/fixture.html`), b.goto(`${site.url}/fixture.html`)]);
  const binding = await a.evaluate(async base => { const module = window.__onDemandJournalFixture; return module.onDemandBinding(base, { id: "synthetic-device", token: "synthetic-token-never-store" }); }, site.url);
  const first: OnDemandRecord = { version: 1, binding, requestId: randomUUID(), target: { session_id: "synthetic-session" }, phase: "uncertain", createdAt: 1, storageVersion: 1, receiptRevision: null, resolvedSessionId: null };
  const race = await Promise.all([a, b].map((page, index) => page.evaluate(async input => {
    const module = window.__onDemandJournalFixture, journal = new module.IndexedDbOnDemandJournal(input.binding);
    try { await journal.replace(null, input); return "committed"; } catch { return "conflict"; }
  }, { ...first, requestId: index === 0 ? first.requestId : randomUUID() })));
  expect(race.sort()).toEqual(["committed", "conflict"]);
  const result = await a.evaluate(async binding => {
    const module = window.__onDemandJournalFixture, journal = new module.IndexedDbOnDemandJournal(binding);
    const first = (await journal.read())!;
    const queued: OnDemandRecord = { ...first, phase: "accepted", storageVersion: 2, receiptRevision: 2, resolvedSessionId: "synthetic-session" };
    await journal.replace(first, queued);
    const unknown: OnDemandRecord = { ...queued, phase: "uncertain", storageVersion: 3, receiptRevision: 3 };
    await journal.replace(queued, unknown);
    return { queued, unknown };
  }, binding);
  const rejected = await b.evaluate(async ({ queued, unknown }) => {
    const module = window.__onDemandJournalFixture, journal = new module.IndexedDbOnDemandJournal(queued.binding);
    const attempted: boolean[] = [];
    const refuses = async (expected: OnDemandRecord | null, next: OnDemandRecord) => { try { await journal.replace(expected, next); attempted.push(false); } catch { attempted.push(true); } };
    await refuses(queued, { ...queued, storageVersion: 3 }); // An old queued ACK cannot replace native unknown.
    await refuses(unknown, { ...queued, storageVersion: 4 }); // Even exact CAS cannot regress receipt revision.
    await refuses(unknown, { ...unknown, phase: "accepted", storageVersion: 4 }); // Equal revision is not evidence that uncertainty resolved.
    await refuses(unknown, { ...unknown, phase: Object("accepted"), storageVersion: 4 } as unknown as OnDemandRecord); // No coercion of corrupt metadata.
    await refuses(unknown, { ...unknown, requestId: crypto.randomUUID(), storageVersion: 4 });
    await refuses(unknown, { ...unknown, storageVersion: 4, text: "synthetic-prompt-forbidden" } as OnDemandRecord);
    return { attempted, remaining: await journal.read() };
  }, result);
  expect(rejected.attempted).toEqual([true, true, true, true, true, true]); expect(rejected.remaining).toEqual(result.unknown);
  const terminal = await a.evaluate(async ({ unknown }) => {
    const module = window.__onDemandJournalFixture, journal = new module.IndexedDbOnDemandJournal(unknown.binding);
    const accepted: OnDemandRecord = { ...unknown, phase: "accepted", storageVersion: 4, receiptRevision: 4 };
    await journal.replace(unknown, accepted);
    const next: OnDemandRecord = { ...accepted, requestId: crypto.randomUUID(), phase: "uncertain", storageVersion: 5, receiptRevision: null, resolvedSessionId: null, createdAt: 2 };
    await journal.replace(accepted, next);
    const other = new module.IndexedDbOnDemandJournal("b".repeat(64));
    return { saved: await journal.read(), other: await other.read() };
  }, result);
  expect(terminal.saved?.storageVersion).toBe(5); expect(terminal.other).toBeNull();
  const rows = await rawJournal(b); expect(rows).toHaveLength(1); expect(rows[0]).toEqual(terminal.saved);
  expect(Object.keys(rows[0]!).sort()).toEqual(["version", "binding", "requestId", "target", "phase", "createdAt", "storageVersion", "receiptRevision", "resolvedSessionId"].sort());
  const stored = JSON.stringify(rows); expect(stored).not.toContain("synthetic-token-never-store"); expect(stored).not.toContain("synthetic-prompt-forbidden");
  expect(await a.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});
