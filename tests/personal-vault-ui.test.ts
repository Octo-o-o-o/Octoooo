import { openOwnerPage } from "./helpers/owner-navigation.js";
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

it("UPGRADE.T02.204 owner UI uses real encrypted gateway for records, candidates, spaces, export and lock races", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true });
  cleanup.push(() => browser.close());
  let release: (() => void) | undefined;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    page.setDefaultTimeout(8000);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await openOwnerPage(page, "我的资料");
    await page.getByLabel("恢复口令（至少 12 个字符）", { exact: true }).fill("ui-test-recovery-long-passphrase");
    await page.getByLabel("再次输入恢复口令").fill("ui-test-recovery-long-passphrase");
    await page.getByRole("button", { name: "创建个人资料库", exact: true }).click();
    await page.getByRole("heading", { name: "记下一条资料" }).waitFor();
    await expect.poll(() => page.getByLabel("当前个人空间").inputValue()).toBe("unified");
    await page.getByLabel("主题标识（同一主题使用相同名称）").fill("输出语言");
    await page.getByLabel("资料正文").fill("个人秘密：中文优先");
    await page.getByLabel("允许用途（多个用途用逗号分隔）").fill("delivery");
    let droppedSave = false;
    await page.route("**/v3/owner/personal/records", async route => {
      if (route.request().method() === "POST" && !droppedSave) {
        droppedSave = true;
        const accepted = await route.fetch(); expect(accepted.status()).toBe(201);
        await route.abort("failed");
      } else await route.continue();
    });
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    await expect.poll(async () => (await (await gateway.request("/v3/owner/personal/records?spaceId=unified", owner)).json() as {records:unknown[]}).records.length).toBe(1);
    await expect.poll(() => page.getByRole("button", { name: "保存资料", exact: true }).isEnabled()).toBe(true);
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    await page.getByText("个人秘密：中文优先", { exact: true }).waitFor();
    const records = await (await gateway.request("/v3/owner/personal/records?spaceId=unified", owner)).json() as { records: PersonalRecord[] };
    expect(records.records).toHaveLength(1);
    expect(records.records[0]?.source.actor).toBe("owner");
    const input = { spaceId: "unified", kind: "preference", semanticKey: "候选主题", text: "候选私密正文", purposes: ["delivery"], validUntil: null, caseId: null,
      source: { namespace: "test-external-input", eventId: "candidate-1", revision: 1, actor: "model", derivedFrom: [] } };
    expect((await gateway.request("/v3/owner/personal/records", owner, "POST", { expected: fixtureBoundary(gateway),  record: input })).status).toBe(201);
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    const candidate = page.locator("article").filter({ hasText: "候选私密正文" });
    await candidate.getByText("明确偏好 · 候选，尚未用于上下文").waitFor();
    await page.getByLabel("预览用途", { exact: true }).fill("delivery");
    await page.getByRole("button", { name: "预览筛选结果" }).click();
    await page.getByTestId("personal-preview").getByText("输出语言：个人秘密：中文优先").waitFor();
    expect(await page.getByTestId("personal-preview").innerText()).not.toContain("候选私密正文");
    await candidate.getByRole("button", { name: "确认此候选" }).click();
    await candidate.getByText("明确偏好 · 已确认").waitFor();
    const conflictResponse = await gateway.request("/v3/owner/personal/records", owner, "POST", { expected: fixtureBoundary(gateway),
      record: { ...input, text: "冲突的另一份内容", source: { ...input.source, actor: "owner", eventId: "conflicting-owner-input" } },
    });
    expect((await conflictResponse.json() as PersonalRecord).state).toBe("conflicted");
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    const conflict = page.locator("article").filter({ hasText: "冲突的另一份内容" });
    await conflict.getByRole("button", { name: "确认此候选" }).click();
    await page.getByText("请先编辑或删除冲突资料再确认", { exact: true }).waitFor();
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    await conflict.getByRole("button", { name: "删除资料", exact: true }).click();
    await conflict.getByRole("button", { name: "确认删除资料", exact: true }).click();
    await page.getByText("资料及其派生记录已在本节点删除；外部已披露副本未被抹除。").waitFor();
    await candidate.getByRole("button", { name: "编辑资料", exact: true }).click();
    await page.getByLabel("资料正文").fill("本人更正后的资料");
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    await page.getByText("本人更正后的资料", { exact: true }).waitFor();
    const exportPanel = page.locator(".personal-export");
    await exportPanel.getByRole("checkbox", { name: "我确认将当前空间的敏感明文保存到此设备，并自行保护导出文件。", exact: true }).check();
    await exportPanel.getByLabel("导出文件格式", { exact: true }).selectOption("json");
    const download = page.waitForEvent("download");
    await exportPanel.getByRole("button", { name: "下载当前空间资料", exact: true }).click();
    const file = await (await download).path();
    const exported = JSON.parse(readFileSync(file!, "utf8"));
    expect(exported).toMatchObject({ recoveryPackage: false, space: { id: "unified" } });
    expect(exported.records).toHaveLength(2);
    expect(exported.records.map((record: PersonalRecord) => record.text).sort()).toEqual(["个人秘密：中文优先", "本人更正后的资料"].sort());
    expect(await exportPanel.getByRole("checkbox").isChecked()).toBe(false);
    await page.getByText("可选：创建其他空间", { exact: true }).click();
    await page.getByLabel("新空间名称").fill("独立空间");
    await page.getByRole("button", { name: "创建空间", exact: true }).click();
    await page.getByText("当前没有匹配资料。", { exact: true }).waitFor();
    expect(await page.locator(".personal-page").innerText()).not.toContain("个人秘密");
    await page.getByLabel("当前个人空间").selectOption("unified");
    await page.getByText("个人秘密：中文优先", { exact: true }).waitFor();
    const corrected = page.locator("article").filter({ hasText: "本人更正后的资料" });
    await corrected.getByRole("button", { name: "删除资料", exact: true }).click();
    await corrected.getByRole("button", { name: "确认删除资料", exact: true }).click();
    await page.getByText("资料及其派生记录已在本节点删除；外部已披露副本未被抹除。").waitFor();
    expect(await page.getByText("本人更正后的资料", { exact: true }).count()).toBe(0);

    // Delay an actual server response; a lock must clear plaintext before it arrives.
    let observed!: () => void;
    const intercepted = new Promise<void>(done => { observed = done; });
    const delayed = new Promise<void>(done => { release = done; });
    let fulfilled!: () => void;
    const delivered = new Promise<void>(done => { fulfilled = done; });
    await page.route("**/v3/owner/personal/record-search?*", async route => {
      const response = await route.fetch();
      if ((await response.json()).state !== "ready") { await route.fulfill({ response }); return; }
      observed(); await delayed; await route.fulfill({ response }); fulfilled();
    });
    await page.getByRole("button", { name: "刷新资料", exact: true }).click(); await intercepted;
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    if (!release) throw new Error("Delayed-response barrier was not initialized");
    release(); await delivered; await page.unroute("**/v3/owner/personal/record-search?*");
    expect(await page.locator(".personal-page").innerText()).not.toContain("个人秘密");
    const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    expect(stored).not.toContain("ui-test-recovery"); expect(stored).not.toContain("个人秘密");
    await page.getByLabel("恢复口令（至少 12 个字符）", { exact: true }).fill("wrong-long-passphrase");
    await page.getByRole("button", { name: "解锁资料库", exact: true }).click();
    await page.getByText("口令错误或资料库损坏", { exact: true }).waitFor();
    expect(await page.getByRole("heading", { name: "我的资料", exact: true }).count()).toBe(1);
    // Respect the real service's one-second unlock admission cooldown.
    await new Promise(done => setTimeout(done, 1100));
    await page.getByLabel("恢复口令（至少 12 个字符）", { exact: true }).fill("ui-test-recovery-long-passphrase");
    await page.getByRole("button", { name: "解锁资料库", exact: true }).click();
    await page.getByText("个人秘密：中文优先", { exact: true }).waitFor();
    // All real status responses are fetched AFTER unlock. Neither the manual
    // refresh nor polling path can accidentally pass by observing "locked".
    for (const trigger of ["refresh", "poll"] as const) {
      const statusGate = new Promise<void>(done => { release = done; });
      const states: string[] = [];
      await page.route("**/v3/owner/personal/vault", async route => {
        await statusGate;
        const response = await route.fetch();
        states.push((await response.json()).state);
        await route.fulfill({ response });
      });
      await page.getByLabel("资料正文").fill("旧代次未保存的敏感草稿");
      expect((await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "lock" })).status).toBe(200);
      await new Promise(done => setTimeout(done, 1100));
      expect((await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "unlock", passphrase: "ui-test-recovery-long-passphrase" })).status).toBe(200);
      if (trigger === "refresh") await page.getByRole("button", { name: "刷新资料", exact: true }).click();
      release!();
      await expect.poll(() => page.getByLabel("资料正文").inputValue(), { timeout: 12000 }).toBe("");
      await page.getByText("个人秘密：中文优先", { exact: true }).waitFor();
      expect(states.length).toBeGreaterThan(0); expect(states.every(state => state === "unlocked")).toBe(true);
      await page.unroute("**/v3/owner/personal/vault");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync(`test-results/personal-vault-ui/${engine}`, { recursive: true });
    await page.screenshot({ path: `test-results/personal-vault-ui/${engine}/mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `test-results/personal-vault-ui/${engine}/desktop.png`, fullPage: true });
    expect(errors).toEqual([]);
  } catch (error) {
    mkdirSync(`test-results/personal-vault-ui/${engine}`, { recursive: true });
    for (const [index, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      writeFileSync(`test-results/personal-vault-ui/${engine}/failure-${index}.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    }
    throw error;
  } finally { release?.(); }
});
