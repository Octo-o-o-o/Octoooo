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

it("UPGRADE.T01.821 locked status polling preserves current recovery input but clears it on a new vault generation", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const secret = "locked-poll-recovery-fixture-phrase";
  expect((await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "initialize", passphrase: secret })).status).toBe(200);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage(); page.setDefaultTimeout(12000);
  let release: (() => void) | undefined;
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await page.getByText("当前没有匹配资料。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    const passphrase = page.getByLabel("恢复口令（至少 12 个字符）", { exact: true });
    const states: Array<{ state: string; vaultGeneration: number }> = [];
    const generations: number[] = [];
    for (const changed of [false, false, true]) {
      const batchStart = states.length;
      if (changed) expect((await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "lock" })).status).toBe(200);
      let observed!: () => void, delivered!: () => void;
      const reached = new Promise<void>(done => { observed = done; });
      const gate = new Promise<void>(done => { release = done; });
      const finished = new Promise<void>(done => { delivered = done; });
      await page.route("**/v3/owner/personal/vault", async route => {
        if (route.request().method() !== "GET") { await route.continue(); return; }
        const response = await route.fetch(); expect(response.status()).toBe(200);
        states.push(await response.json()); observed(); await gate;
        await route.fulfill({ response }); delivered();
      });
      // The workspace and page both poll real status every 8 seconds; hold all responses in this observation batch.
      await reached;
      await expect.poll(() => states.length - batchStart, { timeout: 12000 }).toBeGreaterThanOrEqual(2);
      if (generations.length === 0) {
        // Keep both real status responses pending across the next 8s poll tick.
        // There must still be only the provider's request and the page's request.
        await page.waitForTimeout(8500);
        expect(states.length - batchStart).toBe(2);
      }
      await passphrase.fill(secret);
      expect(await page.getByRole("button", { name: "解锁资料库", exact: true }).isEnabled()).toBe(true);
      release!(); await finished;
      await page.unrouteAll({ behavior: "wait" });
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      if (changed) await expect.poll(() => passphrase.inputValue()).toBe("");
      else {
        expect(await passphrase.inputValue()).toBe(secret);
        expect(await page.getByRole("button", { name: "解锁资料库", exact: true }).isEnabled()).toBe(true);
      }
      const batch = states.slice(batchStart);
      expect(batch.length).toBeGreaterThan(0);
      expect(batch.every(status => status.state === "locked" && status.vaultGeneration === batch[0]!.vaultGeneration)).toBe(true);
      generations.push(batch[0]!.vaultGeneration);
    }
    expect(generations[0]).toBe(generations[1]);
    expect(generations[2]).toBeGreaterThan(generations[1]!);
    await passphrase.fill(secret); await page.getByRole("button", { name: "解锁资料库", exact: true }).click();
    await page.getByRole("heading", { name: "记下一条资料", exact: true }).waitFor();
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(secret);
  } catch (error) {
    mkdirSync(`test-results/personal-locked-poll-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-locked-poll-ui/${engine}/failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  } finally { release?.(); }
});
