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

it("UPGRADE.T02.320 real owner file import previews without writes, commits candidates, deduplicates and preserves deletion/lock boundaries", { timeout: 60_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const initialized = await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "initialize", passphrase: "ui-import-fixture-recovery-phrase" });
  expect(initialized.status).toBe(200);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const fixture = { name: "private-notes.md", mimeType: "text/markdown", buffer: Buffer.from("# 私人资料\n只供本人决定是否采用的测试内容") };
  const currentRecords = async () => (await (await gateway.request("/v3/owner/personal/records?spaceId=unified", owner)).json() as { records: PersonalRecord[] }).records;
  let releaseSpaces: (() => void) | undefined;
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    let sawSpaces!: () => void;
    const requestedSpaces = new Promise<void>(done => { sawSpaces = done; });
    const spacesGate = new Promise<void>(done => { releaseSpaces = done; });
    await page.route("**/v3/owner/personal/spaces", async route => {
      sawSpaces(); await spacesGate; await route.continue();
    });
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await requestedSpaces;
    expect(await page.getByLabel("选择资料文件（最多 1 MiB）").count()).toBe(0);
    releaseSpaces!();
    await page.getByLabel("选择资料文件（最多 1 MiB）").setInputFiles(fixture);
    await page.getByLabel("导入允许用途（逗号分隔）").fill("delivery");
    await page.getByRole("button", { name: "预览导入", exact: true }).click();
    await page.getByRole("heading", { name: "导入预览（尚未写入）" }).waitFor();
    expect(await currentRecords()).toEqual([]);
    expect(await page.getByLabel("稳定来源标识").inputValue()).toBe(fixture.name);
    expect(await page.getByTestId("personal-import-report").innerText()).toContain("待本人确认的候选");
    mkdirSync(`test-results/personal-import-ui/${engine}`, { recursive: true });
    await page.getByTestId("personal-import-report").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/personal-import-ui/${engine}/mobile-preview.png`, fullPage: true });
    await page.getByRole("button", { name: "确认导入候选资料", exact: true }).click();
    await page.getByRole("heading", { name: "导入已提交", exact: true }).waitFor();
    const first = (await currentRecords())[0]!;
    expect(first).toMatchObject({ state: "candidate", source: { namespace: "owner-file-import", eventId: fixture.name, actor: "external_agent" }, purposes: ["delivery"] });
    expect(await page.getByLabel("选择资料文件（最多 1 MiB）").inputValue()).toBe("");
    await page.getByLabel("选择资料文件（最多 1 MiB）").setInputFiles(fixture);
    await page.getByRole("button", { name: "预览导入", exact: true }).click();
    await page.getByText("第 1 条：已有相同来源，不重复写入。保留已有记录及其当前确认状态。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "确认导入候选资料", exact: true }).click();
    await page.getByRole("heading", { name: "导入已提交", exact: true }).waitFor();
    expect(await currentRecords()).toHaveLength(1);
    const article = page.locator("article").filter({ hasText: "private-notes.md" });
    await article.getByRole("button", { name: "删除资料", exact: true }).click();
    await article.getByRole("button", { name: "确认删除资料", exact: true }).click();
    await page.getByText("资料及其派生记录已在本节点删除；外部已披露副本未被抹除。", { exact: true }).waitFor();
    await page.getByLabel("选择资料文件（最多 1 MiB）").setInputFiles(fixture);
    await page.getByLabel("导入允许用途（逗号分隔）").fill("delivery");
    await page.getByRole("button", { name: "预览导入", exact: true }).click();
    await page.getByRole("heading", { name: "本批次未提交", exact: true }).waitFor();
    expect(await page.getByRole("button", { name: "确认导入候选资料", exact: true }).count()).toBe(0);
    expect(await currentRecords()).toEqual([]);
    await page.getByText("查看所选文件原文", { exact: true }).click();
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    const visible = await page.locator(".personal-page").innerText();
    expect(visible).not.toContain("private-notes.md"); expect(visible).not.toContain("只供本人决定");
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    expect(storage).not.toContain("private-notes.md"); expect(storage).not.toContain("只供本人决定");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } catch (error) {
    mkdirSync(`test-results/personal-import-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-import-ui/${engine}/failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  } finally { releaseSpaces?.(); }
});
