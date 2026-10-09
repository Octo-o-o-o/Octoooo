import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { afterEach, expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
import type { PersonalRecord } from "@anyvia/contracts/types";

const cleanup: Array<() => Promise<void>> = [];
const engine = resolveBrowserEngine();
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function ownerWeb() {
  const root = resolve("apps/web/dist/owner");
  const server = createServer((request, response) => {
    const pathname = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`), path = relative(root, file);
    if (path.startsWith("..") || isAbsolute(path)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; object-src 'none'");
      response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html");
      response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>(done => server.close(() => done())) };
}

it("UPGRADE.T02.620 real owner history pages immutable versions and discards late private details after leaving and locking", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const request = (path: string, body?: unknown) => gateway.request(`/v3/owner/personal/${path}`, owner, body === undefined ? "GET" : "POST", body);
  expect((await request("vault", { action: "initialize", passphrase: "history-ui-recovery-fixture-phrase" })).status).toBe(200);
  const input = { spaceId: "unified", kind: "preference", semanticKey: "历史测试主题", text: "历史私密正文-v1",
    source: { namespace: "history-ui", eventId: "stable-note", revision: 1, actor: "owner", derivedFrom: [] }, purposes: ["delivery"], validUntil: null, caseId: null };
  const created = await request("records", { expected: fixtureBoundary(gateway),  record: input }); expect(created.status).toBe(201);
  let record = await created.json() as PersonalRecord;
  for (let revision = 2; revision <= 21; revision++) {
    const edited = await request("records", { expected: fixtureBoundary(gateway),  record: { ...input, text: `历史私密正文-v${revision}`, source: { ...input.source, revision } }, edit: { id: record.id, revision: record.revision } });
    expect(edited.status).toBe(200); record = await edited.json() as PersonalRecord;
  }
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const calls: string[] = []; page.on("request", r => { if (r.url().includes("/record-history?") || r.url().includes("/record-version?")) calls.push(r.url()); });
  let release: (() => void) | undefined;
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await page.getByRole("button", { name: "版本历史", exact: true }).click();
    await page.getByRole("button", { name: "查看版本 v21", exact: true }).waitFor();
    expect(await page.getByRole("list", { name: "保存过的资料版本" }).getByRole("button").count()).toBe(20);
    expect(await page.getByRole("button", { name: "查看版本 v1", exact: true }).count()).toBe(0);
    expect(await page.locator(".personal-history").innerText()).not.toContain("历史私密正文");
    expect(calls.some(url => url.includes("/record-version?"))).toBe(false);
    await page.getByRole("button", { name: "加载更早版本", exact: true }).click();
    await page.getByRole("button", { name: "查看版本 v1", exact: true }).waitFor();
    expect(await page.getByRole("list", { name: "保存过的资料版本" }).getByRole("button").count()).toBe(21);
    expect(calls.some(url => new URL(url).searchParams.has("cursor"))).toBe(true);
    await page.getByRole("button", { name: "查看版本 v1", exact: true }).click();
    await page.getByRole("heading", { name: "版本 v1 详情", exact: true }).waitFor();
    expect(await page.getByTestId("personal-history-detail").innerText()).toContain("历史私密正文-v1");
    expect(await page.getByTestId("personal-history-detail").innerText()).toContain("当时已确认");
    expect(await page.getByRole("button", { name: /恢复/ }).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync(`test-results/personal-history-ui/${engine}`, { recursive: true });
    await page.screenshot({ path: `test-results/personal-history-ui/${engine}/mobile-detail.png`, fullPage: true });
    const current = await request("records?spaceId=unified").then(r => r.json()) as { records: PersonalRecord[] };
    expect(current.records[0]).toMatchObject({ revision: 21, text: "历史私密正文-v21" });
    await page.getByRole("button", { name: "返回版本列表", exact: true }).click();
    await page.getByRole("button", { name: "查看版本 v2", exact: true }).waitFor();
    let reached: (() => void) | undefined;
    let settled: (() => void) | undefined, fulfillmentError: string | undefined;
    const intercepted = new Promise<void>(done => { reached = done; });
    const responseSettled = new Promise<void>(done => { settled = done; });
    const hold = new Promise<void>(done => { release = done; });
    await page.route("**/v3/owner/personal/record-version?**", async route => {
      const response = await route.fetch(); expect(response.status()).toBe(200); reached?.();
      await hold;
      try { await route.fulfill({ response }); } catch (error) {
        fulfillmentError = String(error);
        writeFileSync(`test-results/personal-history-ui/${engine}/aborted-response.txt`, fulfillmentError);
      } finally { settled?.(); }
    });
    await page.getByRole("button", { name: "查看版本 v2", exact: true }).click(); await intercepted;
    await page.getByRole("button", { name: "返回资料", exact: true }).click();
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    release!();
    await responseSettled;
    if (fulfillmentError) expect(fulfillmentError).toMatch(/abort|cancel|interception|invalid.*request/i);
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect.poll(async () => page.getByTestId("personal-history-detail").count()).toBe(0);
    expect(await page.locator("body").innerText()).not.toContain("历史私密正文");
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    expect(storage).not.toContain("历史私密正文"); expect(storage).not.toContain("历史测试主题");
    expect(errors).toEqual([]);
  } catch (error) {
    mkdirSync(`test-results/personal-history-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-history-ui/${engine}/failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  } finally { release?.(); }
});
