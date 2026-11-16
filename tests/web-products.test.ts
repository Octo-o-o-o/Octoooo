import { openOwnerPage } from "./helpers/owner-navigation.js";
import { captureScreenshot } from "./helpers/screenshots.js";
import { auditProductLayout } from "./helpers/product-layout-audit.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import { createServer } from "node:http";
import { readFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { expect, it } from "vitest";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
import { consumptionGateway } from "./helpers/consumption.js";
import { UsageFacts, type UsageFact } from "../src/usage-facts.js";

async function web(product: string, legacy = false) {
  const root = resolve(process.env.ANYVIA_WEB_CANDIDATE_DIST ?? "apps/web/dist", product);
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    if (legacy && path === "/legacy.html") { response.setHeader("Content-Type", "text/html"); response.end("<!doctype html><title>Owned migration test</title>"); return; }
    if (legacy && path !== "/" && path !== "/index.html" && !path.includes("..")) {
      try { const old = readFileSync(resolve("apps/web/legacy", `.${path}`)); response.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "application/octet-stream"); response.end(old); return; } catch { /* Fall through to the new product. */ }
    }
    const file = resolve(root, `.${path === "/" ? "/index.html" : path}`);
    const within = relative(root, file);
    if (!within || isAbsolute(within) || within === ".." || within.replaceAll("\\", "/").startsWith("../")) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'");
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Type", /\.m?js$/.test(file) ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html");
      response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((done) => server.close(() => done())) };
}

it("renders authorized consumption with exact microusd, partial warnings and keyboard daily detail", { timeout: 60_000 }, async () => {
  const device = await web("device"), ownerWeb = await web("owner");
  const gateway = await consumptionGateway([device.url, ownerWeb.url]);
  const browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("consumption-browser");
    const catalog = await (await gateway.request("/v2/owner/management")).json() as { consumption_keys: Array<{ key: string }> };
    gateway.gateway.authorization.replace(paired.id, { source_ids: [], activity_ids: [], source_keys: catalog.consumption_keys.map(item => item.key), include_history: false });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript(({ base, id, token }) => {
      sessionStorage.setItem("anyvia.gateway.v1", base);
      localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
    }, { base: gateway.url, id: paired.id, token: paired.token });
    const page = await context.newPage(); await page.goto(device.url);
    await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByRole("button", { name: "AI 消耗", exact: true }).click();
    await page.getByText(/Token：290 · 参考金额：\$0.240000/).waitFor();
    await page.getByLabel("消耗来源", { exact: true }).selectOption("codex");
    await page.getByText(/Token：110 · 参考金额：\$0.120000/).waitFor();
    await page.getByText("金额仅含已计价部分，缺失保持未知。").waitFor();
    const summary = page.locator("summary"); await summary.focus(); await page.keyboard.press("Enter");
    const day = new Date().toISOString().slice(0, 10);
    const dailyRows = page.locator("tbody tr");
    expect(await dailyRows.count()).toBe(30);
    expect(await dailyRows.first().locator("td").allTextContents()).toEqual(["未知", "未知"]);
    expect(await dailyRows.first().getByRole("button").innerText()).toBe(new Date(Date.parse(day) - 29 * 86400000).toISOString().slice(0, 10));
    expect(await dailyRows.last().getByRole("button").innerText()).toBe(day);
    const date = page.getByRole("button", { name: day, exact: true }); await date.focus(); await page.keyboard.press("Enter");
    expect(await date.getAttribute("aria-pressed")).toBe("true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync("test-results/web-products", { recursive: true });
    await captureScreenshot(page, { path: "test-results/web-products/consumption-mobile.png", fullPage: true });
    gateway.gateway.authorization.replace(paired.id, { source_ids: [], activity_ids: [], source_keys: [], include_history: false });
    await page.getByRole("button", { name: "刷新消耗", exact: true }).click();
    await page.getByText("暂无获授权的活跃消耗数据。").waitFor();
    expect(await page.getByText(/Token：110/).count()).toBe(0);
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await Promise.all([device.close(), ownerWeb.close()]); }
});

it("closing Web pairing ends the live request without granting a device", { timeout: 60_000 }, async () => {
  const site = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(site.url); await page.getByLabel("Gateway 地址").fill(gateway.url);
    await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByRole("heading", { name: "配对此设备" }).waitFor();
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await page.getByRole("heading", { name: "配对此设备" }).waitFor();
    await page.getByRole("button", { name: "取消配对", exact: true }).click();
    await page.getByLabel("Gateway 地址").waitFor();
    await expect.poll(async () => (await (await gateway.request("/v1/pairings", owner)).json() as {pairings:unknown[]}).pairings.length).toBe(0);
    expect(gateway.gateway.store.listDevices()).toEqual([]);
  } finally { await browser.close(); await gateway.close(); await site.close(); }
});

it("independent React origins pair, read, revoke and isolate owner credentials under CSP", { timeout: 60_000 }, async () => {
  const device = await web("device"), consoleWeb = await web("owner");
  const gateway = await r6Gateway(undefined, { allowedOrigins: [device.url, consoleWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext(); const screen = await context.newPage(), consolePage = await context.newPage();
    const frames: Array<{ type: unknown; code: unknown }> = [];
    screen.on("websocket", socket => socket.on("framereceived", frame => { try { const value = JSON.parse(String(frame.payload)); frames.push({ type: value.type, code: value.code }); } catch { /* Diagnostic ignores non-JSON. */ } }));
    const errors: string[] = []; screen.on("pageerror", (error) => errors.push(error.message)); consolePage.on("pageerror", (error) => errors.push(error.message));
    await screen.goto(device.url); await screen.getByLabel("Gateway 地址").fill(gateway.url); await screen.getByRole("button", { name: "连接", exact: true }).click();
    await screen.getByRole("heading", { name: "配对此设备" }).waitFor();
    await consolePage.goto(consoleWeb.url); await consolePage.getByLabel("Gateway 地址").fill(gateway.url); await consolePage.getByRole("button", { name: "连接", exact: true }).click();
    await consolePage.getByLabel("Owner Token").fill(owner); await consolePage.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(consolePage, "配对与设备");
    await consolePage.getByRole("button", { name: "同意配对" }).click();
    await screen.getByRole("heading", { name: "配对成功" }).waitFor();
    await screen.getByRole("button", { name: "完成", exact: true }).click();
    await screen.getByRole("heading", { name: "收件箱" }).waitFor();
    const activity = await gateway.request("/v1/events", source, "POST", { title: "React 跨 Origin 事项", body: "由真实隔离 Gateway 传递", sensitivity: "low" });
    expect(activity.status).toBe(201);
    await screen.getByRole("heading", { name: "React 跨 Origin 事项" }).waitFor();
    await screen.getByRole("button", { name: "设备助手", exact: true }).click();
    await screen.getByLabel("对助手说", { exact: true }).fill("查看未读事项");
    await screen.getByRole("button", { name: "发送给助手", exact: true }).click();
    await screen.getByRole("heading", { name: "助手回复", exact: true }).waitFor();
    await screen.getByLabel("对助手说", { exact: true }).fill("把第一条标为已读");
    await screen.getByRole("button", { name: "发送给助手", exact: true }).click();
    await screen.getByRole("heading", { name: "确认事项操作", exact: true }).waitFor();
    const beforeConfirm = await gateway.request("/v1/owner/activities", owner);
    expect((await beforeConfirm.json() as { activities: Array<{ status: string }> }).activities[0]!.status).toBe("unread");
    await screen.getByRole("button", { name: "确认执行", exact: true }).click();
    await screen.getByRole("heading", { name: "操作结果", exact: true }).waitFor();
    await screen.getByRole("button", { name: "收件箱", exact: true }).click();
    await screen.getByRole("heading", { name: "React 跨 Origin 事项", exact: true }).waitFor({ state: "hidden" });
    await screen.getByRole("button", { name: "事项历史", exact: true }).click();
    await screen.getByText(/^read ·/).waitFor();
    await screen.getByRole("button", { name: "收件箱", exact: true }).click();
    expect(await screen.getByRole("heading", { name: "助手回复", exact: true }).count()).toBe(0);
    expect(await screen.getByRole("heading", { name: "操作结果", exact: true }).count()).toBe(0);
    await screen.getByLabel("回复内容", { exact: true }).fill("React 唯一回复");
    await screen.getByRole("button", { name: "提交回复", exact: true }).click();
    await screen.getByText(/回复已存入测试收件箱/).waitFor();
    const replies = await gateway.request("/v1/test-inbox", owner);
    expect((await replies.json() as { replies: Array<{ text: string }> }).replies.filter(row => row.text === "React 唯一回复")).toHaveLength(1);
    await openOwnerPage(consolePage, "回复收件箱");
    await consolePage.getByText("React 唯一回复", { exact: true }).waitFor();
    await openOwnerPage(consolePage, "设备历史");
    await consolePage.getByRole("heading", { name: "React 跨 Origin 事项", exact: true }).waitFor();
    await consolePage.getByRole("button", { name: "查看事项：React 跨 Origin 事项", exact: true }).click();
    const ownerDetails = consolePage.getByRole("dialog", { name: "事项详情", exact: true });
    await ownerDetails.getByRole("button", { name: "为什么推给我", exact: true }).click();
    await ownerDetails.getByRole("heading", { name: "路由决策说明", exact: true }).waitFor();
    expect(await ownerDetails.locator("li").filter({ hasText: "约束：context=" }).count()).toBeGreaterThan(0);
    await consolePage.keyboard.press("Escape"); await ownerDetails.waitFor({ state: "hidden" });
    await consolePage.getByLabel("事项状态", { exact: true }).selectOption("read");
    await consolePage.getByRole("heading", { name: "React 跨 Origin 事项", exact: true }).waitFor();
    await openOwnerPage(consolePage, "通知场景");
    await consolePage.getByRole("button", { name: "勿扰", exact: true }).click();
    await consolePage.waitForFunction(() => [...document.querySelectorAll("button")].some(button => button.textContent === "勿扰" && button.getAttribute("aria-pressed") === "true"));
    expect((await (await gateway.request("/v1/context", owner)).json() as { context: string }).context).toBe("dnd");
    await openOwnerPage(consolePage, "配对与设备");
    await screen.getByRole("button", { name: "事项历史", exact: true }).click();
    await screen.getByRole("heading", { name: "事项历史", exact: true }).waitFor();
    await screen.getByRole("heading", { name: "React 跨 Origin 事项", exact: true }).waitFor();
    await screen.getByRole("button", { name: "收件箱", exact: true }).click();
    expect(await screen.getByRole("heading", { name: "事项历史", exact: true }).count()).toBe(0);
    await screen.getByRole("button", { name: "原会话续问", exact: true }).click();
    await screen.getByText("暂无已授权会话，请在 Owner Console 添加授权。").waitFor();
    await screen.getByRole("button", { name: "来源任务", exact: true }).click();
    await screen.getByRole("heading", { name: "来源任务", exact: true }).waitFor();
    await screen.getByText("暂无获授权的数据。").waitFor();
    await screen.getByRole("button", { name: "用量", exact: true }).click();
    await screen.getByRole("heading", { name: "用量", exact: true }).waitFor();
    await screen.getByText("未知值不代表零用量，也不代表可用余额。").waitFor();
    await screen.getByRole("button", { name: "AI 消耗", exact: true }).click();
    await screen.getByText("此设备尚未获得 AI 消耗权限，请由 Owner 核对设备属性与来源授权。").waitFor();
    await openOwnerPage(consolePage, "AI 消耗");
    await consolePage.getByText("尚未连接消耗来源。").waitFor();
    await openOwnerPage(consolePage, "配对与设备");
    await screen.getByRole("button", { name: "收件箱", exact: true }).click();
    await screen.setViewportSize({ width: 390, height: 844 });
    expect(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync("test-results/web-products", { recursive: true });
    await captureScreenshot(screen, { path: "test-results/web-products/device-mobile.png", fullPage: true });
    await captureScreenshot(consolePage, { path: "test-results/web-products/owner-desktop.png", fullPage: true });
    expect(await screen.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(owner);
    expect(await consolePage.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(owner);
    expect((await gateway.request("/v1/events", source, "POST", { title: "授权变更后的未读事项", body: "独立待办", sensitivity: "low" })).status).toBe(201);
    await openOwnerPage(consolePage, "管理授权");
    await consolePage.getByRole("heading", { name: "设备与来源授权" }).waitFor();
    await consolePage.locator("main summary").click();
    await consolePage.getByLabel("包含所选来源的历史事项", { exact: true }).check();
    await consolePage.getByLabel("webhook", { exact: true }).check();
    await consolePage.getByLabel("标读与忽略事项", { exact: true }).uncheck();
    const updated = consolePage.waitForResponse(response => response.url().includes("/v2/owner/management/device/") && response.request().method() === "PUT");
    await consolePage.getByRole("button", { name: "保存设备授权" }).click();
    expect((await updated).status()).toBe(200);
    await screen.getByRole("heading", { name: "授权变更后的未读事项" }).waitFor();
    await screen.waitForFunction(() => [...document.querySelectorAll("button")].some(button => button.textContent === "标为已读" && button.disabled));
    await consolePage.locator("main summary").click();
    await captureScreenshot(consolePage, { path: "test-results/web-products/owner-management.png", fullPage: true });
    await openOwnerPage(consolePage, "配对与设备");
    const revokeResponse = consolePage.waitForResponse(response => /\/v1\/devices\/[^/]+\/revoke$/.test(new URL(response.url()).pathname) && response.request().method() === "POST");
    await consolePage.getByRole("button", { name: "撤销此设备" }).click();
    const revoked = await revokeResponse; expect(revoked.status(), await revoked.text()).toBe(200);
    try { await screen.getByRole("heading", { name: "授权变更后的未读事项" }).waitFor({ state: "hidden" }); }
    catch (error) { writeFileSync("test-results/web-products/revocation-diagnostic.json", JSON.stringify({ errors, frames, html: await screen.locator("#root").innerHTML(), screen: await screen.locator("body").innerText(), ownerStatus: await consolePage.locator("[role=status]").allTextContents() }, null, 2)); throw error; }
    await consolePage.route("**/v2/owner/management", route => route.fulfill({ status: 401, body: "revoked", headers: { "Access-Control-Allow-Origin": consoleWeb.url } }));
    await openOwnerPage(consolePage, "管理授权");
    await consolePage.getByRole("heading", { name: "解锁 Owner Console", exact: true }).waitFor();
    expect(await consolePage.getByRole("heading", { name: "设备与来源授权" }).count()).toBe(0);
    expect(errors).toEqual([]);
    const deviceAssets = join(process.env.ANYVIA_WEB_CANDIDATE_DIST ?? "apps/web/dist", "device/assets");
    const js = readdirSync(deviceAssets).filter((name) => name.endsWith(".js")).map((name) => readFileSync(join(deviceAssets, name), "utf8")).join("\n");
    expect(js).not.toContain("Owner Token"); expect(js).not.toContain("Not an owner API");
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await Promise.all([device.close(), consoleWeb.close()]); }
});


it("retires the real legacy root worker, clears only owned caches and keeps the new device shell offline", { timeout: 60_000 }, async () => {
  const device = await web("device", true), ownerWeb = await web("owner", true);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [product, site] of [["device", device], ["owner", ownerWeb]] as const) {
      const context = await browser.newContext(), page = await context.newPage();
      await page.goto(`${site.url}/legacy.html`);
      await page.evaluate(async () => {
        sessionStorage.setItem("octoooo.ownerToken", "synthetic-old-owner");
        localStorage.setItem("octoooo.ownerToken", "synthetic-old-owner");
        await caches.open("unrelated-cache");
        await navigator.serviceWorker.register("/sw.js");
      });
      await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js"), undefined, { timeout: 15000 });
      await page.goto(site.url);
      await page.getByRole("heading", { name: "连接你的 Gateway" }).waitFor();
      expect(await page.evaluate(() => [localStorage.getItem("octoooo.ownerToken"), sessionStorage.getItem("octoooo.ownerToken")])).toEqual([null, null]);
      expect(await page.evaluate(async () => (await caches.keys()).filter(key => key.startsWith("octoooo-shell-")))).toEqual([]);
      expect(await page.evaluate(async () => (await caches.keys()).includes("unrelated-cache"))).toBe(true);
      if (product === "device") {
        await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/anyvia-device-sw.js"), undefined, { timeout: 15000 }).catch(async error => {
          const state = await page.evaluate(async () => ({ controller: navigator.serviceWorker.controller?.scriptURL,
            registrations: (await navigator.serviceWorker.getRegistrations()).map(registration => ({ scope: registration.scope, active: registration.active?.scriptURL, waiting: registration.waiting?.scriptURL, installing: registration.installing?.scriptURL })),
            caches: await Promise.all((await caches.keys()).map(async key => ({ key, urls: (await (await caches.open(key)).keys()).map(request => request.url) }))) }));
          mkdirSync("test-results/web-products/diagnostics", { recursive: true }); writeFileSync("test-results/web-products/diagnostics/worker-state.json", JSON.stringify(state, null, 2)); throw error;
        });
        const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).filter(key => key.startsWith("anyvia-device-shell-")).map(async key => (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname)))).flat());
        expect(cached.some(path => path.startsWith("/v1/") || path.startsWith("/v2/"))).toBe(false);
        await context.setOffline(true); await page.reload();
        await page.getByRole("heading", { name: "连接你的 Gateway" }).waitFor();
        await context.setOffline(false);
      } else expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
      await context.close();
    }
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await Promise.all([device.close(), ownerWeb.close()]); }
});

it("UPGRADE.T10.101 opening Owner on the gateway origin preserves the device shell without caching Owner", { timeout: 60_000 }, async () => {
  const gateway = await r6Gateway();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const device = await context.newPage();
    await device.goto(gateway.url);
    await device.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/anyvia-device-sw.js"));
    const consolePage = await context.newPage();
    await consolePage.goto(`${gateway.url}/owner`);
    await consolePage.getByRole("heading", { name: "解锁 Owner Console", exact: true }).waitFor();
    const before = await consolePage.evaluate(async () => ({
      registrations: (await navigator.serviceWorker.getRegistrations()).map(r => r.active?.scriptURL),
      cached: (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(r => new URL(r.url).pathname)))).flat(),
    }));
    expect(before.registrations.some(url => url?.endsWith("/anyvia-device-sw.js"))).toBe(true);
    expect(before.cached.some(path => path.includes("owner") || /^\/v[123]\//.test(path))).toBe(false);
    await context.setOffline(true); await device.reload();
    expect(await device.locator("#root").innerText()).not.toBe("");
    expect(await device.evaluate(() => document.querySelectorAll('script[src*="assets/"]').length)).toBeGreaterThan(0);
    await context.close();
  } finally { await browser.close(); await gateway.close(); }
});

it("Owner can choose pairing target/quota and rotate a device credential without persisting the new token", { timeout: 60_000 }, async () => {
  const deviceWeb = await web("device"), ownerWeb = await web("owner");
  const gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url, ownerWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext(), device = await context.newPage(), consolePage = await context.newPage();
    await device.goto(deviceWeb.url); await device.getByLabel("Gateway 地址").fill(gateway.url); await device.getByRole("button", { name: "连接", exact: true }).click();
    await device.getByRole("heading", { name: "配对此设备" }).waitFor();
    await consolePage.goto(ownerWeb.url); await consolePage.getByLabel("Gateway 地址").fill(gateway.url); await consolePage.getByRole("button", { name: "连接", exact: true }).click();
    await consolePage.getByLabel("Owner Token").fill(owner); await consolePage.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(consolePage, "配对与设备");
    const qrAddress = consolePage.getByLabel("设备 HTTPS 网关地址");
    await qrAddress.fill("https://127.0.0.1:8787");
    expect(await consolePage.getByRole("img", { name: "网关地址二维码" }).count()).toBe(0);
    await qrAddress.fill("https://gateway.example.test/?token=secret");
    expect(await consolePage.getByRole("img", { name: "网关地址二维码" }).count()).toBe(0);
    await qrAddress.fill("https://gateway.example.test:8443");
    await consolePage.getByRole("img", { name: "网关地址二维码" }).waitFor();
    await device.getByRole("heading", { name: "配对此设备" }).waitFor();
    await consolePage.getByLabel("设备用途").selectOption("mac-notification");
    await consolePage.getByLabel("允许查看账号用量", { exact: true }).check();
    await consolePage.getByRole("button", { name: "同意配对", exact: true }).click();
    await device.getByRole("heading", { name: "配对成功", exact: true }).waitFor();
    await device.getByRole("button", { name: "完成", exact: true }).click();
    await device.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    const identity = await device.evaluate(base => JSON.parse(localStorage.getItem(`anyvia.device.v1:${base}`)!) as { id: string; token: string }, gateway.url);
    expect(gateway.gateway.store.getDevice(identity.id)).toMatchObject({ target: "mac-notification", scopes: expect.arrayContaining(["quota:view"]) });
    await consolePage.getByRole("button", { name: "轮换设备 token", exact: true }).click();
    expect((await gateway.request("/v1/activities", identity.token, "GET", undefined, identity.id)).status).toBe(200);
    await consolePage.getByRole("button", { name: "确认轮换此设备", exact: true }).click();
    await consolePage.setViewportSize({ width: 390, height: 844 });
    const revealed = consolePage.getByLabel("新设备 token", { exact: true }); await revealed.waitFor(); const token = await revealed.inputValue();
    await captureScreenshot(consolePage, { path: "test-results/web-products/owner-rotation-mobile.png", fullPage: true });
    expect(await consolePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(token).not.toBe(identity.token);
    expect((await gateway.request("/v1/activities", identity.token, "GET", undefined, identity.id)).status).toBe(401);
    expect((await gateway.request("/v1/activities", token, "GET", undefined, identity.id)).status).toBe(200);
    expect(await consolePage.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))).not.toContain(token);
    await consolePage.getByRole("button", { name: "锁定", exact: true }).click();
    expect(await revealed.count()).toBe(0); expect(await consolePage.content()).not.toContain(token);
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await Promise.all([deviceWeb.close(), ownerWeb.close()]); }
});

it("React Feishu management approves an empty query grant and requires explicit unknown-delivery recovery", { timeout: 60_000 }, async () => {
  const ownerWeb = await web("owner");
  let receive: (message: unknown) => void = () => { throw Error("synthetic transport not started"); }, connected = false, sends = 0;
  const gateway = await r6Gateway(undefined, { allowedOrigins: [ownerWeb.url], feishu: { appId: "ui-app", tenant: "ui-tenant", appSecret: "synthetic-not-a-real-secret", audiences: [{ actor: "ui-actor", chat: "ui-chat" }] },
    feishuFactory: async () => ({ async start(callback) { receive = callback; connected = true; }, async send() { sends++; return { state: "unknown", reason: "synthetic_uncertain_response" }; }, close() { connected = false; }, status() { return connected ? "connected" : "disabled"; } }),
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); await page.goto(ownerWeb.url); await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(page, "配对与设备");
    await openOwnerPage(page, "飞书渠道");
    await page.getByRole("button", { name: "启用已配置的测试私聊", exact: true }).click();
    await page.getByRole("button", { name: "停用飞书", exact: true }).waitFor();
    receive({ event_type: "im.message.receive_v1", app_id: "ui-app", tenant_key: "ui-tenant", event_id: crypto.randomUUID(), sender: { tenant_key: "ui-tenant", sender_type: "user", sender_id: { open_id: "ui-actor" } }, message: { message_id: crypto.randomUUID(), create_time: String(Date.now()), chat_id: "ui-chat", chat_type: "p2p", message_type: "text", content: JSON.stringify({ text: "/pair" }) } });
    await expect.poll(() => sends).toBe(1);
    await page.getByRole("button", { name: "刷新飞书状态", exact: true }).click();
    await page.getByRole("button", { name: "核对并批准查询绑定", exact: true }).waitFor();
    expect(await page.getByLabel("事项：webhook", { exact: true }).isChecked()).toBe(false);
    await page.getByRole("button", { name: "核对并批准查询绑定", exact: true }).click();
    await page.getByRole("button", { name: "撤销此绑定", exact: true }).waitFor();
    const binding = gateway.gateway.store.database.prepare("SELECT device FROM feishu_bindings").get() as { device: string };
    expect(gateway.gateway.authorization.description(binding.device).grant).toMatchObject({ source_ids: [], source_keys: [], include_history: false });
    await page.getByRole("button", { name: "停用飞书", exact: true }).click();
    const recovery = page.getByRole("button", { name: /^放弃投递/ }); await recovery.waitFor(); await recovery.click();
    expect((gateway.gateway.store.database.prepare("SELECT state FROM feishu_outbox").get() as { state: string }).state).toBe("unknown");
    await captureScreenshot(page, { path: "test-results/web-products/owner-feishu-mobile.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "已核对，执行恢复操作", exact: true }).click();
    await recovery.waitFor({ state: "detached" }); expect(sends).toBe(1);
    await page.getByRole("button", { name: "撤销此绑定", exact: true }).click();
    await page.getByText(/状态 revoked/).waitFor();
    expect(gateway.gateway.store.getDevice(binding.device)?.revoked_at).not.toBeNull();
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await ownerWeb.close(); }
});


it("React microphone produces a draft via bounded SDK audio; cancellation never submits a reply", { timeout: 60000 }, async () => {
  const deviceWeb = await web("device");
  const gateway = await r6Gateway({ command: `${JSON.stringify(process.execPath)} -e ${JSON.stringify('console.log("有哪些未读事项")')} {wav}`, timeoutMs: 5000 }, { allowedOrigins: [deviceWeb.url] });
  mkdirSync("test-results/web-products", { recursive: true });
  const pcm = Buffer.alloc(16000 * 2 * 3), wav = Buffer.alloc(44 + pcm.length);
  for (let index = 0; index < pcm.length / 2; index++) pcm.writeInt16LE(Math.round(8000 * Math.sin(index / 16000 * 2 * Math.PI * 440)), index * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44);
  const audio = resolve("test-results/web-products/synthetic-microphone.wav"); writeFileSync(audio, wav);
  const browser = await chromium.launch({ headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${audio}`] });
  try {
    const paired = await gateway.pair("microphone-browser");
    const context = await browser.newContext({ permissions: ["microphone"], viewport: { width: 390, height: 844 } });
    await context.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: paired.id, token: paired.token });
    const page = await context.newPage(); await page.goto(deviceWeb.url);
    await page.getByRole("button", { name: "设备助手", exact: true }).click();
    await page.getByRole("button", { name: "开始录音", exact: true }).click();
    await page.getByRole("button", { name: "停止并识别", exact: true }).waitFor();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "停止并识别", exact: true }).click();
    await expect.poll(() => page.getByLabel("对助手说", { exact: true }).inputValue()).toBe("有哪些未读事项");
    expect(gateway.gateway.store.listReplies()).toHaveLength(0);
    await page.getByRole("button", { name: "开始录音", exact: true }).click();
    await page.getByRole("button", { name: "取消录音", exact: true }).click();
    await page.getByText("录音已取消，未发送回复。", { exact: true }).waitFor();
    expect(await page.getByLabel("对助手说", { exact: true }).inputValue()).toBe("有哪些未读事项");
    await captureScreenshot(page, { path: "test-results/web-products/voice-draft-mobile.png", fullPage: true });
    await page.getByRole("button", { name: "发送给助手", exact: true }).click();
    await page.getByRole("heading", { name: "助手回复", exact: true }).waitFor();
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await deviceWeb.close(); }
});

it("Owner speech configuration, credentials, grants and preferences stay separate and do not synthesize on save", { timeout: 60000 }, async () => {
  let syntheses = 0;
  const provider = createServer((_request, response) => { syntheses++; response.writeHead(500).end(); });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  const ownerWeb = await web("owner"), gateway = await r6Gateway(undefined, { allowedOrigins: [ownerWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("speech-owner-target");
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); await page.goto(ownerWeb.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(page, "配对与设备");
    await openOwnerPage(page, "语音服务");
    await page.getByLabel("服务类型", { exact: true }).selectOption("openai-speech-binary-v1");
    await page.getByLabel("服务地址", { exact: true }).fill(`http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1/audio/speech`);
    await page.getByLabel("允许已登记的本机地址", { exact: true }).check();
    await page.getByLabel("声音", { exact: true }).fill("fixture-voice"); await page.getByLabel("模型或资源", { exact: true }).fill("fixture-model");
    const secret = "synthetic-speech-credential-not-real"; await page.getByLabel("语音服务密钥", { exact: true }).fill(secret);
    await page.getByRole("button", { name: "只保存语音配置", exact: true }).click();
    await page.getByText("配置已保存；没有联网合成，也没有授予外发或打开自动朗读。", { exact: true }).waitFor();
    expect(syntheses).toBe(0); expect(await page.getByLabel("语音服务密钥", { exact: true }).inputValue()).toBe("");
    expect(await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))).not.toContain(secret);
    await page.getByLabel("呈现目标设备", { exact: true }).selectOption(paired.id);
    expect(await page.getByLabel("允许外发：助手回复", { exact: true }).isChecked()).toBe(false);
    await page.getByLabel("允许外发：助手回复", { exact: true }).check();
    await page.getByLabel("调用次数上限", { exact: true }).fill("2"); await page.getByLabel("外发字节上限", { exact: true }).fill("4096");
    await page.getByRole("button", { name: "授予有界外发许可", exact: true }).click();
    await page.getByText("外发许可已保存；朗读开关仍由设备偏好决定。", { exact: true }).waitFor();
    expect(syntheses).toBe(0);
    await page.getByRole("button", { name: "保存目标设备偏好", exact: true }).click();
    await page.getByText("目标设备偏好已更新。", { exact: true }).waitFor();
    expect(gateway.gateway.store.database.prepare("SELECT desired_tts,desired_avatar FROM presentation_prefs WHERE device_id=?").get(paired.id)).toEqual({ desired_tts: 0, desired_avatar: 0 });
    await captureScreenshot(page, { path: "test-results/web-products/owner-speech-mobile.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "撤销语音配置", exact: true }).click();
    await page.getByText("配置已撤销。", { exact: true }).waitFor(); expect(syntheses).toBe(0);
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await ownerWeb.close(); await new Promise<void>(resolve => provider.close(() => resolve())); }
});

it("React speech obtains one start permit, renews actual audio and stops media without cancelling Agent work", { timeout: 60000 }, async () => {
  let syntheses = 0;
  const pcm = Buffer.alloc(24000 * 2 * 12);
  for (let offset = 0; offset < pcm.length; offset += 2) pcm.writeInt16LE(Math.round(Math.sin(offset / 2 * 440 * Math.PI * 2 / 24000) * 1800), offset);
  const provider = createServer((_request, response) => { syntheses++; response.writeHead(200, { "content-type": "text/event-stream" });
    for (let offset = 0; offset < pcm.length; offset += 24000) response.write(`data: ${JSON.stringify({ code: 0, data: pcm.subarray(offset, offset + 24000).toString("base64") })}\n\n`);
    response.end('data: {"code":20000000,"message":"ok"}\n\n'); });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  const deviceWeb = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("speech-browser", undefined, { form_factor: "mobile", occasion: "work", auth_class: "strong", presentation_cap: "full" });
    const profile = await (await gateway.request("/v2/owner/presentation/profiles", owner, "POST", { adapter: "doubao-v3-sse", endpoint: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/api/v3/tts/unidirectional/sse`, auth_mode: "api-key", voice: "fixture", model: "fixture", allow_loopback: true })).json() as { id: string };
    expect((await gateway.request(`/v2/owner/presentation/profiles/${profile.id}/secret`, owner, "POST", { secret: "synthetic" })).status).toBe(200);
    expect((await gateway.request("/v2/owner/presentation/grants", owner, "POST", { profile_id: profile.id, device_id: paired.id, generation: gateway.gateway.authorization.description(paired.id).generation, classes: ["assistant_reply"], max_calls: 5, max_bytes: 100000 })).status).toBe(200);
    const prefs = await (await gateway.request(`/v2/owner/presentation/devices/${paired.id}/preferences`, owner)).json() as { revision: number };
    expect((await gateway.request("/v2/owner/presentation/preferences", owner, "POST", { device_id: paired.id, expected_revision: prefs.revision, profile_id: profile.id })).status).toBe(200);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: paired.id, token: paired.token });
    const actions: string[] = [], errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (request.method() === "POST") actions.push(new URL(request.url()).pathname); });
    await page.goto(deviceWeb.url); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await page.getByRole("button", { name: "试听固定句", exact: true }).waitFor();
    await page.getByLabel("启用此设备朗读", { exact: true }).check();
    await expect.poll(() => gateway.gateway.store.database.prepare("SELECT desired_tts FROM presentation_prefs WHERE device_id=?").get(paired.id)).toEqual({ desired_tts: 1 });
    expect(syntheses).toBe(0);
    await page.getByRole("button", { name: "试听固定句", exact: true }).click();
    await page.getByText("正在播放；可随时停止。", { exact: true }).waitFor();
    await expect.poll(() => actions.filter(path => path.endsWith("/renew")).length, { timeout: 7000 }).toBeGreaterThan(0);
    await page.getByRole("button", { name: "停止播放", exact: true }).click();
    await page.getByText("播放已停止；Agent 任务未取消。", { exact: true }).waitFor();
    await expect.poll(() => gateway.gateway.store.database.prepare("SELECT playback FROM presentation_jobs WHERE device_id=?").get(paired.id)).toEqual({ playback: "cancelled" });
    expect(actions.filter(path => path.endsWith("/start"))).toHaveLength(1); expect(actions.some(path => path.includes("agent-input") && path.endsWith("/cancel"))).toBe(false);
    await page.reload(); await page.getByRole("heading", { name: "设置", exact: true }).waitFor();
    await page.getByRole("button", { name: "试听固定句", exact: true }).waitFor();
    expect(syntheses).toBe(1); expect(actions.filter(path => path.endsWith("/start"))).toHaveLength(1);
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await page.route("**/speech-jobs/*/renew", route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "fixture fence expired" }), headers: { "Access-Control-Allow-Origin": deviceWeb.url } }));
    await page.getByRole("button", { name: "试听固定句", exact: true }).click();
    await page.getByText("正在播放；可随时停止。", { exact: true }).waitFor();
    await page.getByText("播放续约失败，已停止且不会重播。", { exact: true }).waitFor();
    expect(syntheses).toBe(2); expect(actions.filter(path => path.endsWith("/start"))).toHaveLength(2);
    expect(errors).toEqual([]); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await captureScreenshot(page, { path: "test-results/web-products/speech-mobile.png", fullPage: true });
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await deviceWeb.close(); await new Promise<void>(resolve => provider.close(() => resolve())); }
});

it("React Avatar Studio restores original crop projects and separately saves, publishes, grants and enables a verified image", { timeout: 60000 }, async () => {
  const ownerWeb = await web("owner"), deviceWeb = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [ownerWeb.url, deviceWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("avatar-browser", undefined, { form_factor: "mobile", occasion: "work", auth_class: "strong", presentation_cap: "full" });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(ownerWeb.url); await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(page, "配对与设备");
    await openOwnerPage(page, "形象制作");
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 480; const context = canvas.getContext("2d")!; context.fillStyle = "#286470"; context.fillRect(0, 0, 640, 480); context.fillStyle = "#fedcba"; context.fillRect(280, 180, 120, 80); return canvas.toDataURL("image/png").split(",")[1]!; });
    await page.getByLabel("角色图片", { exact: true }).setInputFiles({ name: "synthetic-owned.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.waitForFunction(() => ![...document.querySelectorAll("fieldset")].some(fieldset => fieldset.disabled && fieldset.textContent?.includes("本机编辑")));
    const crop = page.getByLabel("裁切横向", { exact: true }); await crop.focus(); await page.keyboard.press("ArrowRight");
    expect(await crop.inputValue()).toBe("1");
    const cropCanvas = page.locator("canvas.studio-canvas"), bounds = await cropCanvas.boundingBox(); expect(bounds).not.toBeNull();
    await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
    await page.mouse.down(); await page.mouse.move(bounds!.x + bounds!.width / 2 + 20, bounds!.y + bounds!.height / 2 + 12, { steps: 4 }); await page.mouse.up();
    expect(Number(await crop.inputValue())).toBeGreaterThan(1);
    const draggedX = await crop.inputValue(), draggedY = await page.getByLabel("裁切纵向", { exact: true }).inputValue();
    const projectEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "导出编辑工程", exact: true }).click();
    const project = await projectEvent, projectPath = await project.path(); expect(projectPath).not.toBeNull();
    await crop.focus(); await page.keyboard.press("ArrowRight"); expect(Number(await crop.inputValue())).toBe(Number(draggedX) + 1);
    await page.getByLabel("导入展示包或编辑工程", { exact: true }).setInputFiles(projectPath!);
    await page.getByText("已恢复未裁切原图和裁切参数，可以继续编辑。", { exact: true }).waitFor(); expect(await crop.inputValue()).toBe(draggedX);
    expect(await page.getByLabel("裁切纵向", { exact: true }).inputValue()).toBe(draggedY);
    await crop.fill("1"); await page.getByLabel("裁切纵向", { exact: true }).fill("0");
    const packEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "导出展示包", exact: true }).click(); const pack = await packEvent;
    await page.getByLabel("导入展示包或编辑工程", { exact: true }).setInputFiles((await pack.path())!);
    await page.getByText("已导入展示包；没有未裁切原图，裁切已锁定。", { exact: true }).waitFor();
    expect(await crop.isDisabled()).toBe(true); expect(await page.getByRole("button", { name: "导出编辑工程", exact: true }).isDisabled()).toBe(true);
    const savedResponse = page.waitForResponse(response => response.url().endsWith("/v2/owner/presentation/avatars") && response.request().method() === "POST");
    await page.getByRole("button", { name: "私有保存", exact: true }).click();
    const savedReply = await savedResponse; expect(savedReply.status(), await savedReply.text()).toBe(201);
    await page.getByText("草稿已私有保存，尚未发布，也没有启用形象。", { exact: true }).waitFor();
    const bootstrap = async () => (await (await gateway.request("/v2/presentation/bootstrap", paired.token, "GET", undefined, paired.id)).json() as { avatar: { effective_enabled: boolean; configured: boolean } }).avatar;
    expect((await bootstrap()).effective_enabled).toBe(false);
    await page.getByRole("button", { name: "发布当前草稿", exact: true }).click();
    await page.getByText("草稿已发布到此 Gateway；尚未分配设备，也没有启用形象。", { exact: true }).waitFor(); expect((await bootstrap()).effective_enabled).toBe(false);
    await page.getByLabel("形象目标设备", { exact: true }).selectOption(paired.id); await page.getByRole("button", { name: "分配到所选设备", exact: true }).click();
    await page.getByText("形象已分配；设备或 Owner 仍需单独打开形象开关。", { exact: true }).waitFor(); expect((await bootstrap()).effective_enabled).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await captureScreenshot(page, { path: "test-results/web-products/avatar-studio-mobile.png", fullPage: true });
    const device = await browser.newPage({ viewport: { width: 390, height: 844 } }); device.on("pageerror", error => errors.push(error.message));
    await device.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: paired.id, token: paired.token });
    await device.goto(deviceWeb.url); await device.getByRole("heading", { name: "收件箱", exact: true }).waitFor(); await device.getByRole("button", { name: "设置", exact: true }).click();
    await device.getByLabel("启用此设备形象", { exact: true }).check();
    await device.getByLabel("已授权设备形象", { exact: true }).waitFor(); expect((await bootstrap()).effective_enabled).toBe(true);
    const color = await device.getByLabel("已授权设备形象", { exact: true }).evaluate(node => Array.from((node as HTMLCanvasElement).getContext("2d")!.getImageData(1, 1, 1, 1).data)); expect(color[3]).toBe(255);
    await captureScreenshot(device, { path: "test-results/web-products/avatar-runtime-mobile.png", fullPage: true });
    expect((await gateway.request(`/v1/devices/${paired.id}/revoke`, owner, "POST", {})).status).toBe(200);
    await device.getByLabel("已授权设备形象", { exact: true }).waitFor({ state: "hidden" }); expect(errors).toEqual([]);
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await Promise.all([ownerWeb.close(), deviceWeb.close()]); }
});

it("React settings preserve legacy preferences, keyboard details, associated replies and 200 percent layout", { timeout: 60000 }, async () => {
  const deviceWeb = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url] }), browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("settings-browser");
    const created = await gateway.request("/v1/events", source, "POST", { title: "键盘可查阅事项", body: "私有详情正文", sensitivity: "low" }); expect(created.status).toBe(201);
    const page = await browser.newPage({ viewport: { width: 780, height: 1000 } });
    await page.addInitScript(({ base, id, token }) => {
      if (sessionStorage.getItem("fixture-initialized")) return;
      sessionStorage.setItem("fixture-initialized", "1"); sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
      localStorage.setItem("octoooo.skin", "paper"); localStorage.setItem("octoooo.fontStep", "2"); localStorage.setItem("octoooo.eink", "1"); localStorage.setItem("octoooo.pages", JSON.stringify({ order: ["desk", "inbox"], hidden: ["sources"] }));
    }, { base: gateway.url, id: paired.id, token: paired.token });
    await page.goto(`${deviceWeb.url}/#desk`); await page.getByRole("heading", { name: "仪表盘", exact: true }).waitFor();
    expect(await page.locator("html").getAttribute("data-skin")).toBe("paper"); expect(await page.locator("html").getAttribute("data-fontstep")).toBe("2"); expect(await page.locator("html").getAttribute("data-eink")).toBe("true");
    expect(await page.getByRole("button", { name: "来源任务", exact: true }).count()).toBe(0);
    await page.getByText("1 条未读", { exact: true }).waitFor();
    await page.keyboard.press("Control+k"); await page.getByRole("dialog", { name: "快速查找" }).waitFor();
    expect(await page.getByLabel("搜索事项与页面", { exact: true }).evaluate(node => node === document.activeElement)).toBe(true);
    await page.getByLabel("搜索事项与页面", { exact: true }).fill("键盘可查阅事项"); await page.getByRole("button", { name: "键盘可查阅事项", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "事项详情" }); await dialog.waitFor(); await dialog.getByText("私有详情正文", { exact: true }).waitFor();
    await dialog.getByLabel("回复内容", { exact: true }).fill("关联回复"); await dialog.getByRole("button", { name: "提交回复", exact: true }).click();
    await dialog.getByText(/回复已存入测试收件箱/).waitFor();
    const reply = gateway.gateway.store.listReplies().find(reply => reply.text === "关联回复"); expect(reply?.activity_id).not.toBeNull(); expect(reply?.device_id).toBe(paired.id);
    await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "收件箱", exact: true }).click(); const detailButton = page.getByRole("button", { name: "查看事项：键盘可查阅事项", exact: true }); await detailButton.focus(); await page.keyboard.press("Enter"); await dialog.waitFor(); await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" }); expect(await detailButton.evaluate(node => node === document.activeElement)).toBe(true);
    await page.getByRole("button", { name: "设置", exact: true }).click(); await page.getByLabel("外观", { exact: true }).selectOption("phosphor"); await page.getByLabel("字号", { exact: true }).selectOption("3");
    await page.getByLabel("显示来源任务", { exact: true }).check(); expect(await page.getByRole("button", { name: "来源任务", exact: true }).count()).toBe(1);
    for (const name of ["时钟", "日期", "未读摘要", "来源任务", "网关状态", "今日动态"]) await page.getByLabel(`显示${name}组件`, { exact: true }).uncheck();
    await page.getByRole("button", { name: "仪表盘", exact: true }).click(); await page.getByText("组件已全部隐藏，可在设置中重新选择。", { exact: true }).waitFor();
    await page.reload(); await page.getByText("组件已全部隐藏，可在设置中重新选择。", { exact: true }).waitFor();
    expect(await page.locator("html").getAttribute("data-skin")).toBe("phosphor"); expect(await page.locator("html").getAttribute("data-fontstep")).toBe("3");
    await page.getByRole("button", { name: "用量", exact: true }).click(); await page.getByText("网关未配置用量采样", { exact: false }).waitFor();
    await page.evaluate(() => { document.documentElement.style.zoom = "2"; }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await captureScreenshot(page, { path: "test-results/web-products/settings-200-percent.png", fullPage: true });
    await page.getByRole("button", { name: "设置", exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await captureScreenshot(page, { path: "test-results/web-products/preferences-200-percent.png", fullPage: true });
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await deviceWeb.close(); }
});

it("React source views preserve authorization, status counts, folded sessions, explicit refresh and revocation", { timeout: 60000 }, async () => {
  const site = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] }), browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("source-browser"), identity = { source_id: "codex", instance_id: "source-ui", host_id: "owned-ui" };
    const row = (id: string, status: "running" | "idle", parent?: string, offset = 0, host = identity.host_id) => ({ schema_version: "1.2.0", ...identity, host_id: host, native_id: id, ...(parent ? { parent_native_id: parent } : {}), title: `source-private-${host}-${id}`, source_observed_at: new Date(Date.now() + offset).toISOString(), observation_id: crypto.randomUUID(), status, capability: "observe", availability: "healthy", reason: null });
    for (const item of [row("parent", "idle"), row("child", "running", "parent"), row("stale", "running", undefined, -600000), row("child", "running", "parent", 0, "other-host")]) expect((await gateway.request("/v2/source-observations", source, "POST", item)).status).toBe(201);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: paired.id, token: paired.token });
    await page.goto(site.url); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByRole("button", { name: "来源任务", exact: true }).click(); await page.getByText("尚未获授权查看来源任务，请由 Owner 设置来源范围。", { exact: true }).waitFor();
    gateway.gateway.authorization.replace(paired.id, { source_ids: [], activity_ids: [], source_keys: [sourceIdentityKey(identity, ""), sourceIdentityKey({ ...identity, host_id: "other-host" }, "")], include_history: false });
    await page.reload(); await page.getByText("进行中 2 · 等待处理 0 · 无法确认 1", { exact: true }).waitFor();
    expect(await page.getByRole("heading", { name: "source-private-owned-ui-child", exact: true }).isVisible()).toBe(false);
    expect(await page.getByRole("heading", { name: "source-private-other-host-child", exact: true }).isVisible()).toBe(true);
    await page.locator("summary").filter({ hasText: "source-private-owned-ui-parent" }).click();
    await page.getByRole("heading", { name: "source-private-owned-ui-child", exact: true }).waitFor();
    await page.getByText(/观测超过 5 分钟未更新/).waitFor();
    expect((await gateway.request("/v2/source-observations", source, "POST", row("parent", "running"))).status).toBe(201);
    await page.getByRole("button", { name: "刷新来源任务", exact: true }).click(); await page.getByText("进行中 3 · 等待处理 0 · 无法确认 1", { exact: true }).waitFor();
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("source-private");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await captureScreenshot(page, { path: "test-results/web-products/source-groups-mobile.png", fullPage: true });
    expect((await gateway.request(`/v1/devices/${paired.id}/revoke`, owner, "POST", {})).status).toBe(200);
    await expect.poll(() => page.locator("body").innerText()).not.toContain("source-private");
  } catch (error) {
    mkdirSync("test-results/web-products/diagnostics", { recursive: true });
    const stamp = Date.now();
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/web-products/diagnostics/${stamp}-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { await browser.close(); await gateway.close(); await site.close(); }
});

it("Owner actions use a separate Device identity and authoritative readback survives a late detail response", { timeout: 60000 }, async () => {
  const site = await web("owner"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] });
  const browser = await chromium.launch({ headless: true }); let release: (() => void) | undefined;
  try {
    const paired = await gateway.pair("owner-action-browser");
    gateway.gateway.authorization.replace(paired.id, { source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true });
    await gateway.request("/v1/context", owner, "POST", { context: "dnd" });
    const created = await (await gateway.request("/v1/events", source, "POST", { title: "Owner 权威全文", body: "敏感正文保留在 Owner 视图", sensitivity: "high" })).json() as { activity: { id: string } };
    const context = await browser.newContext();
    await context.addInitScript(({ base, id, token }) => localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })), { base: gateway.url, id: paired.id, token: paired.token });
    const page = await context.newPage(); const mutations: string[] = [];
    page.on("request", request => { if (/\/v1\/activities\/[^/]+\/(read|dismiss)$/.test(new URL(request.url()).pathname)) mutations.push(request.headers().authorization ?? ""); });
    await page.goto(site.url); await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(page, "配对与设备");
    await openOwnerPage(page, "设备历史");
    await page.getByRole("heading", { name: "Owner 权威全文" }).waitFor();
    expect(await page.getByRole("button", { name: "标为已读", exact: true }).isDisabled()).toBe(true);
    await page.getByRole("button", { name: "操作设备", exact: true }).click();
    await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByRole("button", { name: "打开 Owner Console", exact: true }).click();
    await openOwnerPage(page, "设备历史");
    const detailPath = `${gateway.url}/v1/owner/activities/${created.activity.id}`;
    let held: (() => void) | undefined; const captured = new Promise<void>(resolve => { held = resolve; });
    await page.route(detailPath, async route => {
      const response = await route.fetch(); held!();
      await new Promise<void>(resolve => { release = resolve; }); await route.fulfill({ response });
    }, { times: 1 });
    await page.getByRole("button", { name: "查看事项：Owner 权威全文" }).click(); await captured;
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "标为已读", exact: true }).click();
    await dialog.getByText("read", { exact: true }).waitFor();
    release!(); release = undefined;
    await page.waitForLoadState("networkidle");
    expect(await dialog.getByText("read", { exact: true }).count()).toBe(1);
    expect(await dialog.getByText("敏感正文保留在 Owner 视图", { exact: true }).count()).toBe(1);
    await page.route(detailPath, route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "synthetic unavailable" }) }), { times: 1 });
    await dialog.getByRole("button", { name: "关闭事项", exact: true }).click();
    await dialog.getByText("动作可能已提交，但权威状态回读失败；请刷新核对，不要重复提交。").waitFor();
    expect(await dialog.getByText("read", { exact: true }).count()).toBe(1);
    expect(gateway.gateway.store.getActivity(created.activity.id)?.status).toBe("dismissed");
    expect(mutations).toEqual([`Bearer ${paired.token}`, `Bearer ${paired.token}`]);
    await page.keyboard.press("Escape"); await page.getByRole("button", { name: "锁定", exact: true }).click();
    expect(await page.getByText("敏感正文保留在 Owner 视图", { exact: true }).count()).toBe(0);
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(owner);
  } finally { release?.(); await browser.close(); await gateway.close(); await site.close(); }
});

it("embedded React migration preserves Device identity and queries a pending legacy request without resubmitting", { timeout: 60000 }, async () => {
  const gateway = await r6Gateway(), browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("legacy-migration-browser"), request_id = crypto.randomUUID();
    const context = await browser.newContext();
    await context.addInitScript(({ id, token, request }) => {
      if (sessionStorage.getItem("migration-fixture-seeded")) return;
      sessionStorage.setItem("migration-fixture-seeded", "1"); localStorage.setItem("octoooo.deviceId", id); localStorage.setItem("octoooo.deviceToken", token);
      sessionStorage.setItem("octoooo.pendingAgentRequest", JSON.stringify({ binding: token, input: { request_id: request, session_id: "existing-session", text: "保留未决请求" } }));
    }, { id: paired.id, token: paired.token, request: request_id });
    const page = await context.newPage(); const calls: string[] = [];
    await page.route("**/v2/agent-input/**", async route => {
      const request = route.request(), url = new URL(request.url()); calls.push(`${request.method()} ${url.pathname}`);
      const session = { id: "existing-session", project_id: "project", native_id: null, source_key: null, title: "已授权会话", paused: 0 };
      if (url.pathname.endsWith("/catalog")) await route.fulfill({ json: { protocol: "anyvia-agent-input/1", projects: [], sessions: [{ ...session, steer: false }] } });
      else if (url.pathname.endsWith("/queue")) await route.fulfill({ json: { session, messages: [], steer: false } });
      else await route.fulfill({ status: 404, json: { error: "not found" } });
    });
    await page.goto(gateway.url); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    const identity = await page.evaluate(base => ({ identity: JSON.parse(localStorage.getItem(`anyvia.device.v1:${base}`)!), old: localStorage.getItem("octoooo.deviceToken") }), gateway.url);
    expect(identity).toEqual({ identity: { id: paired.id, token: paired.token }, old: null });
    await page.getByRole("button", { name: "原会话续问", exact: true }).click();
    await page.getByText("尚无回执，可使用原请求重试").waitFor();
    expect(await page.getByRole("button", { name: "使用原请求重试", exact: true }).isVisible()).toBe(true);
    expect(calls.filter(call => call.startsWith("POST"))).toEqual([]);
    expect(calls.filter(call => call.endsWith("/request"))).toHaveLength(1);
    const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem("anyvia.pendingAgentRequest.v1")!));
    expect(pending.input.request_id).toBe(request_id);
    page.once("dialog", dialog => void dialog.accept());
    await page.getByRole("button", { name: "设置", exact: true }).click(); await page.getByRole("button", { name: "重置本机身份", exact: true }).click();
    await page.getByRole("heading", { name: "配对此设备", exact: true }).waitFor();
    expect(await page.evaluate(base => JSON.parse(localStorage.getItem(`anyvia.device.v1:${base}`)!).id, gateway.url)).not.toBe(paired.id);
  } finally { await browser.close(); await gateway.close(); }
});

it("independent React Web never adopts unbound legacy credentials or sends them to another Gateway", { timeout: 60000 }, async () => {
  const site = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext(), oldToken = "synthetic-unbound-legacy-token", requests: string[] = [];
    await context.addInitScript(({ base, token }) => {
      sessionStorage.setItem("anyvia.gateway.v1", base);
      localStorage.setItem("octoooo.deviceId", "old-unbound-device"); localStorage.setItem("octoooo.deviceToken", token);
      sessionStorage.setItem("octoooo.pendingAgentRequest", JSON.stringify({ binding: token, input: { request_id: "old-request", session_id: "old-session", text: "old-private-question" } }));
    }, { base: gateway.url, token: oldToken });
    const page = await context.newPage();
    page.on("request", request => requests.push(request.headers().authorization ?? ""));
    await page.goto(site.url); await page.getByRole("heading", { name: "配对此设备", exact: true }).waitFor();
    const saved = await page.evaluate(base => ({ current: JSON.parse(localStorage.getItem(`anyvia.device.v1:${base}`)!), pending: sessionStorage.getItem("anyvia.pendingAgentRequest.v1"), legacy: localStorage.getItem("octoooo.deviceToken") }), gateway.url);
    expect(saved.current.id).not.toBe("old-unbound-device"); expect(saved.current.token).toBeUndefined();
    expect(saved.pending).toBeNull(); expect(saved.legacy).toBe(oldToken);
    expect(requests.some(value => value.includes(oldToken))).toBe(false);
    expect(gateway.gateway.store.listDevices()).toEqual([]);
    expect(gateway.gateway.store.listPendingPairings(new Date().toISOString()).every(pairing => pairing.device_id !== "old-unbound-device")).toBe(true);
    expect(await page.locator("body").innerText()).not.toContain("old-private-question");
  } finally { await browser.close(); await gateway.close(); await site.close(); }
});

it("React usage formats authorized money and token rows without losing unknown, zero, conflict or stale states", { timeout: 60000 }, async () => {
  const deviceWeb = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url] });
  const browser = await chromium.launch({ headless: true });
  try {
    const now = new Date().toISOString(), old = new Date(Date.now() - 10 * 60000).toISOString();
    const usage = new UsageFacts(gateway.gateway.store);
    const fact = (provider: string, account: string, window: string, value: number | null, observed_at = now): UsageFact => ({
      provider, account, window, value, observed_at, received_at: now, metric: "token_count", observer: "provider-api", resets_at: null, window_minutes: null,
    });
    const usd = fact("fixture-money", "usd-balance", "money:balance:usd", 12.5);
    const rows = [usd, fact("fixture-money", "cny-today", "money:today:cny", 0),
      fact("fixture-money", "unknown-balance", "money:balance:usd", null),
      fact("fixture-tokens", "zero-tokens", "token:24h", 0), fact("fixture-tokens", "many-tokens", "token:24h", 12345),
      fact("fixture-tokens", "unknown-tokens", "token:24h", null), fact("fixture-tokens", "old-tokens", "token:24h", 7, old)];
    for (const row of rows) usage.ingest(row);
    usage.ingest({ ...usd, observer: "codexbar-cli", value: 99 });
    usage.ingest(fact("CoDeX", "subscription-not-shown", "token:24h", 987654));
    const paired = await gateway.pair("usage-format-browser", ["activity:view", "quota:view"],
      { form_factor: "computer", occasion: "work", presentation_cap: "full", auth_class: "strong" });
    const catalog = await (await gateway.request("/v2/owner/management", owner)).json() as { usage_keys: Array<{ key: string }> };
    gateway.gateway.authorization.replace(paired.id, { source_ids: [], activity_ids: [], source_keys: catalog.usage_keys.map(item => item.key), include_history: false });
    const response = await gateway.request("/v2/usage", paired.token, "GET", undefined, paired.id);
    expect(response.status).toBe(200);
    const projected = await response.json() as { facts: Array<{ account: string; value: number | null; conflict: boolean; stale: boolean }> };
    expect(projected.facts).toHaveLength(rows.length);
    expect(projected.facts.find(row => row.account === "usd-balance")).toMatchObject({ value: 12.5, conflict: true, stale: false });
    expect(projected.facts.find(row => row.account === "old-tokens")).toMatchObject({ value: 7, stale: true });
    expect(projected.facts.some(row => row.account === "subscription-not-shown")).toBe(false);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(({ base, id, token }) => {
      sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
    }, { base: gateway.url, id: paired.id, token: paired.token });
    await page.goto(`${deviceWeb.url}/#usage`);
    await page.getByRole("heading", { name: "用量", exact: true }).waitFor();
    await expect.poll(() => page.locator(".activity-list > li").count()).toBe(rows.length);
    const rowFor = (provider: string, account: string) => page.locator(".activity-list > li").filter({ has: page.getByRole("heading", { name: `${provider} · ${account}`, exact: true }) });
    const check = async (provider: string, account: string, title: string, value: string) => {
      const row = rowFor(provider, account);
      expect(await row.getByText(title, { exact: true }).count()).toBe(1);
      expect(await row.getByText(value, { exact: true }).count()).toBe(1);
    };
    const tokenTitle = "本机会话 token · 滚动窗口，不是订阅百分比";
    const localizedTokens = await page.evaluate(() => (12345).toLocaleString());
    await check("fixture-money", "usd-balance", "余额", "money:balance:usd：$12.50");
    await check("fixture-money", "cny-today", "今日费用", "money:today:cny：¥0.00");
    await check("fixture-money", "unknown-balance", "余额", "money:balance:usd：用量未知");
    await check("fixture-tokens", "zero-tokens", tokenTitle, "token:24h：0 token");
    await check("fixture-tokens", "many-tokens", tokenTitle, `token:24h：${localizedTokens} token`);
    await check("fixture-tokens", "unknown-tokens", tokenTitle, "token:24h：用量未知");
    await check("fixture-tokens", "old-tokens", tokenTitle, "token:24h：7 token");
    expect(await rowFor("fixture-money", "usd-balance").getByText("多来源观测有冲突。", { exact: true }).count()).toBe(1);
    expect(await rowFor("fixture-tokens", "old-tokens").getByText("历史采样，不代表当前可用额度。", { exact: true }).count()).toBe(1);
    expect(await page.getByRole("heading", { name: /subscription-not-shown/ }).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await browser.close(); await gateway.close(); await deviceWeb.close(); }
});

it("React quota preserves unknown and over-budget values in DND and clears a delayed response after revoke", { timeout: 60000 }, async () => {
  const deviceWeb = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url] }), browser = await chromium.launch({ headless: true });
  let release: (() => void) | undefined;
  try {
    const paired = await gateway.pair("quota-parity-browser");
    const now = new Date().toISOString();
    gateway.gateway.store.setQuotaSamplerConfigured(true);
    gateway.gateway.store.upsertQuotaWindows([
      { provider: "codex", account: "quota-private-account", window_key: "primary", label: "Codex", title: null,
        window_minutes: 300, used_percent: 132, resets_at: null, reset_description: null, confidence: "exact",
        sampled_at: "2026-01-01T00:00:00.000Z", received_at: now },
      { provider: "claude", account: "quota-unknown-account", window_key: "primary", label: "Claude", title: null,
        window_minutes: null, used_percent: null, resets_at: null, reset_description: null, confidence: null,
        sampled_at: now, received_at: now },
    ]);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(({ base, id, token }) => {
      sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
    }, { base: gateway.url, id: paired.id, token: paired.token });
    await page.goto(`${deviceWeb.url}/#usage`);
    await page.getByText("已用 132%", { exact: true }).waitFor(); await page.getByText("用量未知", { exact: true }).waitFor();
    expect(await page.getByText("历史采样，不代表当前可用额度。", { exact: true }).count()).toBeGreaterThan(0);
    expect(await page.getByText("重置时间未知", { exact: true }).count()).toBe(2);
    expect(await page.locator("body").innerText()).not.toContain("剩余 0%");
    expect((await gateway.request("/v1/context", owner, "POST", { context: "dnd" })).status).toBe(200);
    const dndRefresh = page.waitForResponse(response => new URL(response.url()).pathname === "/v1/quota");
    await page.getByRole("button", { name: "刷新用量", exact: true }).click(); await (await dndRefresh).finished();
    await expect.poll(() => page.getByRole("button", { name: "刷新用量", exact: true }).isEnabled()).toBe(true);
    await page.getByText("已用 132%", { exact: true }).waitFor();
    expect(await page.locator(".usage-card .agent-mark").count()).toBe(2);
    expect(await page.locator(".usage-card").evaluateAll(els => { const b = els.map(e => e.getBoundingClientRect()); return b.length === 2 && Math.abs(b[0]!.left - b[1]!.left) < 2 && b[1]!.top > b[0]!.bottom && Math.abs(b[0]!.height - b[1]!.height) < 1; })).toBe(true);
    await page.setViewportSize({ width: 800, height: 900 });
    expect(await page.locator(".usage-card").evaluateAll(els => { const b = els.map(e => e.getBoundingClientRect()); return b.length === 2 && Math.abs(b[0]!.top - b[1]!.top) < 6 && b[0]!.right < b[1]!.left && Math.abs(b[0]!.height - b[1]!.height) < 1; })).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("quota-private-account");
    let captured!: () => void; const ready = new Promise<void>(resolve => { captured = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    let fulfilled!: () => void; const delivered = new Promise<void>(resolve => { fulfilled = resolve; });
    await page.route("**/v1/quota", async route => { const response = await route.fetch(); captured(); await held; try { await route.fulfill({ response }); } finally { fulfilled(); } });
    await page.getByRole("button", { name: "刷新用量", exact: true }).click(); await ready;
    expect((await gateway.request(`/v1/devices/${paired.id}/revoke`, owner, "POST")).status).toBe(200);
    await page.getByRole("heading", { name: "连接设备", exact: true }).waitFor();
    expect(await page.locator("body").innerText()).not.toContain("已用 132%");
    release?.();
    await delivered;
    expect(await page.locator("body").innerText()).not.toContain("quota-private-account");
    expect(await page.locator("body").innerText()).not.toContain("已用 132%");
  } finally { release?.(); await browser.close(); await gateway.close(); await deviceWeb.close(); }
});

it("React pairs and submits a single reply when randomUUID is unavailable", { timeout: 60000 }, async () => {
  const site = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] }), browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage(), errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(base => {
      Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, value: undefined });
      sessionStorage.setItem("anyvia.gateway.v1", base);
    }, gateway.url);
    await page.goto(site.url);
    await page.getByRole("heading", { name: "配对此设备", exact: true }).waitFor();
    const code = (await page.locator(".pairing-digits").innerText()).trim();
    const response = await gateway.request(`/v1/pairings/${code}/approve`, owner, "POST", { role: "surface", target: "web-surface", scopes: ["activity:view", "activity:read", "reply:create"] });
    expect(response.status).toBe(200);
    await page.getByRole("heading", { name: "配对成功", exact: true }).waitFor();
    await page.getByRole("button", { name: "完成", exact: true }).click();
    await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByLabel("回复内容", { exact: true }).fill("缺少原生 UUID 的单次回复");
    await page.getByRole("button", { name: "提交回复", exact: true }).click();
    await page.getByText(/回复已存入测试收件箱/).waitFor();
    const replies = gateway.gateway.store.listReplies();
    expect(replies).toHaveLength(1);
    expect(replies[0]!.request_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await page.getByRole("button", { name: "设备助手", exact: true }).click();
    await page.getByLabel("对助手说", { exact: true }).fill("查看未读事项");
    await page.getByRole("button", { name: "发送给助手", exact: true }).click();
    await page.getByRole("heading", { name: "助手回复", exact: true }).waitFor();
    expect(errors).toEqual([]);
  } finally { await browser.close(); await gateway.close(); await site.close(); }
});

it("React keeps failed HTTP actions explicit, retries replies with the same identity and converges after offline reconnect", { timeout: 60000 }, async () => {
  const site = await web("device"), gateway = await r6Gateway(undefined, { allowedOrigins: [site.url] }), browser = await chromium.launch({ headless: true });
  try {
    const first = await gateway.pair("react-online-one"), second = await gateway.pair("react-online-two");
    const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
    const screens = [];
    for (const [index, context] of contexts.entries()) {
      const identity = index === 0 ? first : second;
      await context.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: identity.id, token: identity.token });
      const page = await context.newPage(); screens.push(page); await page.goto(site.url); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    }
    const [one, two] = screens;
    const response = await gateway.request("/v1/events", source, "POST", { title: "离线期间读态收敛", body: "授权正文", sensitivity: "low" });
    const created = await response.json() as { activity: { id: string } }; expect(response.status).toBe(201);
    for (const page of screens) await page.getByRole("heading", { name: "离线期间读态收敛", exact: true }).waitFor();
    await one!.route("**/v1/activities/*/read", route => route.abort("failed"));
    await one!.getByRole("button", { name: "标为已读", exact: true }).click();
    await expect.poll(() => one!.getByRole("alert").allTextContents()).not.toEqual([""]);
    expect(gateway.gateway.activities.get(created.activity.id)!.status).toBe("unread");
    expect(await one!.getByRole("heading", { name: "离线期间读态收敛", exact: true }).isVisible()).toBe(true);
    const attempts: string[] = []; let drop = true;
    await one!.route("**/v1/replies", route => {
      attempts.push(String(route.request().postDataJSON().request_id));
      return drop ? route.abort("failed") : route.continue();
    });
    await one!.getByLabel("回复内容", { exact: true }).fill("保留待核对回复");
    await one!.getByRole("button", { name: "提交回复", exact: true }).click();
    const retry = one!.getByRole("button", { name: "用同一编号核对回复", exact: true }); await retry.waitFor();
    expect(await one!.getByLabel("回复内容", { exact: true }).inputValue()).toBe("保留待核对回复");
    expect(gateway.gateway.store.listReplies()).toHaveLength(0);
    drop = false; await retry.click(); await one!.getByText(/回复已存入测试收件箱/).waitFor();
    expect(attempts).toHaveLength(2); expect(new Set(attempts).size).toBe(1); expect(gateway.gateway.store.listReplies()).toHaveLength(1);
    await contexts[1]!.setOffline(true);
    await one!.unroute("**/v1/activities/*/read");
    await one!.getByRole("button", { name: "标为已读", exact: true }).click();
    await one!.getByRole("heading", { name: "离线期间读态收敛", exact: true }).waitFor({ state: "hidden" });
    await contexts[1]!.setOffline(false);
    await expect.poll(async () => (await two!.locator("#connection").innerText()) === "已连接" && await two!.getByRole("heading", { name: "离线期间读态收敛", exact: true }).count() === 0, { timeout: 15000 }).toBe(true);
    await two!.getByRole("button", { name: "事项历史", exact: true }).click();
    await two!.getByRole("heading", { name: "离线期间读态收敛", exact: true }).waitFor();
    expect(gateway.gateway.activities.get(created.activity.id)!.status).toBe("read");
  } finally { await browser.close(); await gateway.close(); await site.close(); }
});

it("React exposes labelled keyboard dialogs, restores focus, and reflows both products at 200 percent", { timeout: 60000 }, async () => {
  const deviceWeb = await web("device"), ownerWeb = await web("owner"), gateway = await r6Gateway(undefined, { allowedOrigins: [deviceWeb.url, ownerWeb.url] }), browser = await chromium.launch({ headless: true });
  try {
    const paired = await gateway.pair("accessibility-device");
    const device = await browser.newPage({ viewport: { width: 780, height: 1000 }, reducedMotion: "reduce" });
    await device.addInitScript(({ base, id, token }) => { sessionStorage.setItem("anyvia.gateway.v1", base); localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token })); }, { base: gateway.url, id: paired.id, token: paired.token });
    const consolePage = await browser.newPage({ viewport: { width: 780, height: 1000 }, reducedMotion: "reduce" });
    await device.goto(deviceWeb.url); await device.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await consolePage.goto(ownerWeb.url); await consolePage.getByLabel("Gateway 地址").fill(gateway.url); await consolePage.getByRole("button", { name: "连接", exact: true }).click();
    await consolePage.getByLabel("Owner Token").fill(owner); await consolePage.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(consolePage, "配对与设备");
    await consolePage.getByRole("button", { name: "锁定", exact: true }).waitFor();
    for (const [index, page] of [device, consolePage].entries()) {
      expect(await page.locator("html").getAttribute("lang")).toBe("zh-CN");
      await page.locator(".skip-link").focus(); await page.keyboard.press("Enter");
      expect(await page.locator("main").evaluate(node => node === document.activeElement)).toBe(true);
      const searchLabel = index === 0 ? "搜索事项与页面" : "搜索页面";
      const dialogLabel = index === 0 ? "快速查找" : "搜索页面";
      const search = page.getByRole("button", { name: searchLabel, exact: true });
      await search.focus(); await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: dialogLabel, exact: true }); await dialog.waitFor();
      for (let i = 0; i < 16; i++) { await page.keyboard.press(i % 2 ? "Shift+Tab" : "Tab"); expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true); }
      const snapshot = await dialog.ariaSnapshot(); expect(snapshot).toContain(`dialog "${dialogLabel}"`); expect(snapshot).toContain(searchLabel);
      await page.keyboard.press("Escape"); expect(await search.evaluate(node => node === document.activeElement)).toBe(true);
      if (index === 1) await openOwnerPage(page, "设置"); else await page.getByRole("button", { name: "设置", exact: true }).click();
      await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      mkdirSync("test-results/web-products", { recursive: true });
      writeFileSync(`test-results/web-products/a11y-${index}.txt`, await page.locator("body").ariaSnapshot());
      await captureScreenshot(page, { path: `test-results/web-products/a11y-${index}-200-percent.png`, fullPage: true });
    }
  } finally { await browser.close(); await gateway.close(); await Promise.all([deviceWeb.close(), ownerWeb.close()]); }
});

it("execution login uses the shared canvas and input surfaces in light and dark mode",async()=>{
  const execution=await web("execution"),browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    await page.route("**/v1/execution/**",route=>route.fulfill({status:401,contentType:"application/json",body:'{"error":"PUBLIC synthetic signed-out session"}'}));
    await page.goto(execution.url);await page.locator(".login input").first().waitFor();
    for(const colorScheme of ["light","dark"] as const){
      await page.emulateMedia({colorScheme});
      const colors=await page.evaluate(()=>({canvas:getComputedStyle(document.documentElement).backgroundColor,input:getComputedStyle(document.querySelector(".login input")!).backgroundColor,text:getComputedStyle(document.querySelector(".login input")!).color,scrollbar:getComputedStyle(document.documentElement).scrollbarWidth}));
      expect(colors).toEqual(colorScheme==="light"?{canvas:"rgb(247, 245, 240)",input:"rgb(255, 253, 250)",text:"rgb(32, 35, 32)",scrollbar:"none"}:{canvas:"rgb(23, 28, 24)",input:"rgb(35, 39, 35)",text:"rgb(237, 238, 230)",scrollbar:"none"});
    }
  } finally {await browser.close();await execution.close();}
});

it("all product pages keep readable geometry across desktop, narrow screens and enlarged text", { timeout: 120_000 }, async () => {
  const device = await web("device"), admin = await web("owner");
  const gateway = await r6Gateway(undefined, { allowedOrigins: [device.url, admin.url] });
  const browser = await chromium.launch();
  const directory = "test-results/web-layout";
  mkdirSync(directory, { recursive: true });
  const records: unknown[] = [];
  const typographyIssues: unknown[] = [];
  try {
    const paired = await gateway.pair("layout-browser");
    await gateway.request("/v1/events", source, "POST", { title: "完整事项正文", body: "第一行\n第二行\n第三行\n第四行：正文不能被旧样式截断。", sensitivity: "low" });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(({ base, id, token }) => {
      sessionStorage.setItem("anyvia.gateway.v1", base);
      localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify({ id, token }));
    }, { base: gateway.url, id: paired.id, token: paired.token });
    const page = await context.newPage(), consolePage = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message)); consolePage.on("pageerror", error => errors.push(error.message));
    await page.goto(device.url); await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await page.getByText("第四行：正文不能被旧样式截断。", { exact: false }).waitFor();
    expect(await page.locator(".activity-body").first().evaluate(element => element.getBoundingClientRect().height >= parseFloat(getComputedStyle(element).lineHeight) * 4 - 1)).toBe(true);
    await consolePage.goto(admin.url); await consolePage.getByLabel("Gateway 地址").fill(gateway.url); await consolePage.getByRole("button", { name: "连接", exact: true }).click();
    await consolePage.getByLabel("Owner Token", { exact: true }).fill(owner); await consolePage.getByRole("button", { name: "解锁", exact: true }).click(); await openOwnerPage(consolePage, "配对与设备");
    await consolePage.locator("[data-nav='devices']").waitFor();
    await expect.poll(() => consolePage.locator(".product-header .anyvia-brand-mark img").evaluateAll((images: HTMLImageElement[]) => images.length===3 && images.every(image=>image.complete && image.naturalWidth>0))).toBe(true);
    for (const [product, screen] of [["device", page], ["owner", consolePage]] as const) {
      const pages = await screen.locator("[data-nav]").evaluateAll(elements => elements.map(element => element.getAttribute("data-nav")!));
      for (const id of pages.filter(id => product !== "owner" || id !== "device")) {
        if (product === "owner") { const label = await screen.locator(`[data-nav='${id}']`).getAttribute("aria-label"); await openOwnerPage(screen, label!); } else await screen.locator(`[data-nav='${id}']`).click();
        await screen.locator("main h1").first().waitFor();
        for (const width of [1440, 768, 390, 320]) {
          await screen.setViewportSize({ width, height: 900 });
          await screen.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          const geometry = await screen.evaluate(() => {
            const visible = (element: Element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
            const buttons = [...document.querySelectorAll<HTMLButtonElement>(".product-shell button")].filter(visible);
            const tooSmall = buttons.filter(element => element.getBoundingClientRect().height < 43).map(element => element.textContent);
            const misaligned = [...document.querySelectorAll<HTMLElement>(".setting-row")].filter(visible).filter(element => {
              const label = element.querySelector("label")!.getBoundingClientRect(), actions = element.querySelector(".action-row")!.getBoundingClientRect();
              return Math.abs(label.y - actions.y) > 2 && label.right + actions.width + 16 <= element.getBoundingClientRect().right;
            }).length;
            const navigation = [...document.querySelectorAll<HTMLElement>(".product-nav > button")].map(element => element.getBoundingClientRect());
            return { viewport: innerWidth, width: document.documentElement.scrollWidth, tooSmall, misaligned, sidebarAligned: innerWidth < 960 || navigation.every(rect => Math.abs(rect.x - navigation[0]!.x) < 1 && Math.abs(rect.width - navigation[0]!.width) < 1) };
          });
          const typography = await auditProductLayout(screen);
          records.push({ product, id, width, geometry, typography });
          if (typography.issues.length) typographyIssues.push({product,id,width,issues:typography.issues});
          expect(geometry.width, `${product}/${id}/${width}: horizontal overflow`).toBeLessThanOrEqual(width);
          expect(geometry.tooSmall, `${product}/${id}/${width}: touch targets`).toEqual([]);
          expect(geometry.misaligned, `${product}/${id}/${width}: setting rows`).toBe(0);
          expect(geometry.sidebarAligned, `${product}/${id}/${width}: sidebar`).toBe(true);
          await captureScreenshot(screen, { path: `${directory}/${product}-${id}-${width}.png`, fullPage: true });
        }
      }
      await screen.locator("[data-nav='settings']").click();
      for (const skin of ["console", "paper", "phosphor", "daylight"]) {
        await screen.getByLabel("外观", { exact: true }).selectOption(skin);
        const selected = screen.locator(".product-nav button[aria-pressed='true']");
        await selected.hover();
        const contrast = await selected.evaluate(element => {
          const style = getComputedStyle(element);
          const luminance = (color: string) => {
            const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(value => { const channel = Number(value) / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; });
            return channels[0]! * .2126 + channels[1]! * .7152 + channels[2]! * .0722;
          };
          const foreground = luminance(style.color), background = luminance(style.backgroundColor);
          return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05);
        });
        expect(contrast, `${product}/${skin}: selected hover contrast`).toBeGreaterThanOrEqual(4.5);
        await captureScreenshot(screen, { path: `${directory}/${product}-${skin}.png`, fullPage: true });
      }
      await screen.getByLabel("墨水屏低刷新模式", { exact: true }).check();
      await captureScreenshot(screen, { path: `${directory}/${product}-eink.png`, fullPage: true });
      await screen.getByLabel("墨水屏低刷新模式", { exact: true }).uncheck();
      await screen.getByRole("button", { name: product === "owner" ? "搜索页面" : "搜索事项与页面", exact: true }).click();
      await screen.getByRole("dialog").waitFor();
      expect(await screen.getByRole("dialog").evaluate(element => element.getBoundingClientRect().right <= innerWidth && element.getBoundingClientRect().left >= 0)).toBe(true);
      await captureScreenshot(screen, { path: `${directory}/${product}-search-mobile.png`, fullPage: true });
      await screen.keyboard.press("Escape"); await screen.getByRole("dialog").waitFor({ state: "hidden" });
      await screen.evaluate(() => { document.documentElement.style.fontSize = "32px"; });
      expect(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${product}: 200% text`).toBe(true);
      const enlarged = await auditProductLayout(screen);
      records.push({product,id:"settings",width:320,phase:"200-percent-text",typography:enlarged});
      if (enlarged.issues.length) typographyIssues.push({product,phase:"200-percent-text",issues:enlarged.issues});
      await captureScreenshot(screen, { path: `${directory}/${product}-200-percent.png`, fullPage: true });
      await screen.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
    }
    await consolePage.setViewportSize({ width: 1440, height: 1000 });
    await consolePage.locator("[data-nav='device']").click();
    await consolePage.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
    await captureScreenshot(consolePage, { path: `${directory}/owner-embedded-device.png`, fullPage: true });
    await consolePage.locator(".header-tools").getByRole("button").first().click();
    await consolePage.locator("[data-nav='devices']").waitFor();
    const offline = await context.newPage();
    await offline.goto(`${admin.url}/offline/index.html`);
    await offline.locator("main h1").waitFor();
    for (const width of [1440,390,320]) {
      await offline.setViewportSize({width,height:900});
      const typography=await auditProductLayout(offline,"main");
      records.push({product:"offline",width,typography});
      if(typography.issues.length)typographyIssues.push({product:"offline",width,issues:typography.issues});
      expect(await offline.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await captureScreenshot(offline,{path:`${directory}/offline-${width}.png`,fullPage:true});
    }
    expect(errors).toEqual([]);
    expect(typographyIssues, "rendered typography and spacing across all pages").toEqual([]);
  } finally {
    writeFileSync(`${directory}/geometry.json`, JSON.stringify(records, null, 2));
    await browser.close(); await gateway.close(); await Promise.all([device.close(), admin.close()]);
  }
});
