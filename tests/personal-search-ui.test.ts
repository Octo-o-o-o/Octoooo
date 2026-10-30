import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { afterEach, expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";


const cleanup: Array<() => Promise<void>> = [];
const engine = resolveBrowserEngine();
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function ownerWeb() {
  const root = resolve(process.env.ANYVIA_SEARCH_CANDIDATE_DIST ?? "apps/web/dist/owner");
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

it("UPGRADE.T02.820 real owner search builds a bounded index, pages 25 records, searches Chinese, rebuilds and isolates spaces", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const request = (path: string, body?: unknown) => gateway.request(`/v3/owner/personal/${path}`, owner, body === undefined ? "GET" : "POST", body);
  expect((await request("vault", { action: "initialize", passphrase: "search-ui-recovery-fixture-phrase" })).status).toBe(200);
  const add = async (index: number, spaceId = "unified") => {
    const response = await request("records", { expected: fixtureBoundary(gateway),  record: { spaceId, kind: "fact", semanticKey: `检索条目-${index}`, text: index === 4 ? "独有检索词 成都茶馆" : `空间${spaceId === "unified" ? "A" : "B"}私密资料-${index}`,
      source: { namespace: "search-ui", eventId: `stable-${index}`, revision: 1, actor: "owner", derivedFrom: [] }, purposes: ["delivery"], validUntil: null, caseId: null } });
    expect(response.status).toBe(201);
  };
  for (let index = 0; index < 25; index++) await add(index);
  const spaceResponse = await request("spaces", { expected: fixtureBoundary(gateway),  name: "隔离检索空间" }); expect(spaceResponse.status).toBe(201);
  const other = await spaceResponse.json() as { id: string }; await add(100, other.id);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(12000);
  const errors: string[] = [], calls: Array<{ url: string; method: string }> = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", r => calls.push({ url: r.url(), method: r.method() }));
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(20);
    await page.getByRole("button", { name: "加载更多资料", exact: true }).click();
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(25);
    expect(calls.filter(c => c.method === "GET" && new URL(c.url).pathname === "/v3/owner/personal/records")).toHaveLength(0);
    const searches = calls.filter(c => new URL(c.url).pathname === "/v3/owner/personal/record-search");
    expect(searches.every(c => new URL(c.url).searchParams.get("limit") === "20")).toBe(true);
    expect(searches.some(c => new URL(c.url).searchParams.has("cursor"))).toBe(true);
    // A warm search keeps its prior result visible while waiting for the real response.
    let releaseSearch!: () => void;
    const searchHeld = new Promise<void>(done => { releaseSearch = done; });
    await page.route("**/record-search?**", async route => {
      if (new URL(route.request().url()).searchParams.get("query") === "独有检索词") await searchHeld;
      await route.continue();
    });
    const searchStart = calls.length;
    await page.getByLabel("搜索正文或主题", { exact: true }).fill("独有检索词");
    await page.getByRole("button", { name: "搜索资料", exact: true }).click();
    try {
      await page.getByText("正在搜索…仍显示上次结果，搜索完成后更新。", { exact: true }).waitFor();
      await expect.poll(() => calls.slice(searchStart).some(c => new URL(c.url).pathname.endsWith("/record-search"))).toBe(true);
      expect(await page.locator(".personal-records article").count()).toBe(25);
      expect(await page.locator(".personal-records button").evaluateAll(buttons => buttons.every(button => (button as HTMLButtonElement).disabled))).toBe(true);
      expect(calls.slice(searchStart).filter(c => new URL(c.url).pathname === "/v3/owner/personal/spaces")).toHaveLength(0);
    } finally { releaseSearch(); }
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(1);
    await page.unroute("**/record-search?**");
    expect(await page.locator(".personal-records").innerText()).toContain("独有检索词 成都茶馆");
    await page.getByRole("button", { name: "重建当前空间搜索索引", exact: true }).click();
    await page.getByTestId("personal-search-progress").waitFor();
    expect(await page.getByTestId("personal-search-progress").innerText()).toContain("已索引");
    expect(await page.locator(".personal-records article").count()).toBe(0);
    await expect.poll(() => page.locator(".personal-records article").count(), { timeout: 20000 }).toBe(1);
    expect(await page.locator(".personal-records").innerText()).toContain("独有检索词 成都茶馆");
    await page.getByLabel("当前个人空间", { exact: true }).selectOption(other.id);
    await expect.poll(async () => page.locator(".personal-records").innerText()).toContain("空间B私密资料-100");
    expect(await page.locator(".personal-records article").count()).toBe(1);
    expect(await page.locator(".personal-page").innerText()).not.toContain("独有检索词 成都茶馆");
    expect(await page.getByLabel("搜索正文或主题", { exact: true }).inputValue()).toBe("");
    await page.getByLabel("当前个人空间", { exact: true }).selectOption("unified");
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(20);
    // A real write between pages invalidates the snapshot; never mix two versions of the result set.
    await add(25);
    await page.getByRole("button", { name: "加载更多资料", exact: true }).click();
    await page.getByText(/分页读取已失效或未完成/).waitFor();
    expect(await page.locator(".personal-records article").count()).toBe(0);
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(20);
    await page.getByRole("button", { name: "加载更多资料", exact: true }).click();
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(26);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync(`test-results/personal-search-ui/${engine}`, { recursive: true });
    await page.getByRole("heading", { name: "空间资料", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/personal-search-ui/${engine}/mobile-search.png` });
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    expect(await page.locator("body").innerText()).not.toContain("私密资料");
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    expect(storage).not.toContain("独有检索词"); expect(storage).not.toContain("私密资料");
    expect(errors).toEqual([]);
  } catch (error) {
    mkdirSync(`test-results/personal-search-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-search-ui/${engine}/failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  }
});
