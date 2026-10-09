import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit, type Page } from "playwright";
import { afterEach, expect, it } from "vitest";
import { Gateway } from "../src/gateway.js";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import type { PersonalLocalUnlockStatus, PersonalVaultStatus } from "@anyvia/contracts/types";
import { owner, source } from "./helpers/r6-gateway.js";

const cleanup: Array<() => Promise<void>> = [], engine = resolveBrowserEngine();
const capture: Array<(name: string) => Promise<void>> = [];
afterEach(async context => {
  for (const save of capture.splice(0)) await save(context.task.name.match(/T02\.\d+/)?.[0] ?? "unknown");
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture(enabled = false) {
  const root = resolve("apps/web/dist/owner");
  const web = createServer((request, response) => {
    const pathname = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`), path = relative(root, file);
    if (path.startsWith("..") || isAbsolute(path)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; object-src 'none'");
      response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html");
      response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => web.listen(0, "127.0.0.1", done));
  cleanup.push(() => new Promise<void>(done => { web.closeAllConnections(); web.close(() => done()); }));
  const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  const directory = mkdtempSync(join(tmpdir(), "anyvia-local-unlock-ui-"));
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "node.sqlite"), eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner, allowedOrigins: [url],
    pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null, personalLocalUnlock: enabled });
  cleanup.push(async () => { await gateway.stop(); rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const address = await gateway.start();
  async function request<T>(path: string, body?: unknown) {
    const result = await fetch(address.url + "/v3/owner/personal/" + path, { method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(result.status).toBe(200); return await result.json() as T;
  }
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(15000);
  const failures: string[] = [];
  page.on("response", response => { if (response.status() >= 400 && new URL(response.url()).pathname.startsWith("/v3/owner/personal/")) void response.text().then(body => failures.push(`${response.status()} ${new URL(response.url()).pathname} ${body}`)).catch(() => undefined); });
  capture.push(async name => {
    const directory = `test-results/personal-local-unlock-ui/${engine}`; mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/${name}.txt`, `${JSON.stringify(failures)}\n${await page.locator("body").innerText()}`);
    await page.screenshot({ path: `${directory}/${name}.png`, fullPage: true });
  });
  const phrase = "synthetic-local-unlock-browser-recovery-phrase";
  await request("vault", { action: "initialize", passphrase: phrase });
  const initializedAt = Date.now();
  // Initialization consumes the real production unlock throttle window. Do not bypass it or retry a mutation.
  const waitForUnlockWindow = () => new Promise<void>(done => setTimeout(done, Math.max(0, initializedAt + 1100 - Date.now())));
  async function connect() {
    await page.goto(url); await page.getByLabel("Gateway 地址").fill(address.url);
    await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await page.getByRole("heading", { name: "本节点便利解锁", exact: true }).waitFor();
  }
  await connect();
  return { page, request, connect, phrase, waitForUnlockWindow };
}
const consent = (page: Page) => page.getByRole("checkbox", { name: "我理解 Owner 凭据持有者可通过 Windows 账户材料解锁这个 Gateway 节点，并已保存独立恢复口令。", exact: true });

it("UPGRADE.T02.960 unavailable local unlock remains honest and recovery phrase stays usable", async () => {
  const { page, request, phrase, waitForUnlockWindow } = await fixture();
  const panel = page.locator(".personal-local-unlock");
  await panel.getByText(/当前节点不可使用便利解锁/).waitFor();
  expect((await request<PersonalLocalUnlockStatus>("local-unlock")).availability).toBe("unavailable");
  expect(await panel.getByRole("button", { name: "启用本节点便利解锁", exact: true }).isDisabled()).toBe(true);
  await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
  await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
  await page.getByLabel("恢复口令（至少 12 个字符）", { exact: true }).fill(phrase);
  await waitForUnlockWindow();
  await page.getByRole("button", { name: "解锁资料库", exact: true }).click();
  await page.getByLabel("当前个人空间", { exact: true }).waitFor();
  expect((await request<PersonalVaultStatus>("vault")).state).toBe("unlocked");
});

// Real Windows native DPAPI is required. This skip is an unverified platform boundary, not a substitute provider.
it.skipIf(process.platform !== "win32")("UPGRADE.T02.961 real Windows DPAPI opt-in, explicit use and locked revoke work from Owner UI", async () => {
  const { page, request, waitForUnlockWindow } = await fixture(true), panel = page.locator(".personal-local-unlock");
  const before = await request<PersonalLocalUnlockStatus>("local-unlock");
  expect(before).toMatchObject({ availability: "available", provider: "windows-dpapi", enabled: false });
  await expect.poll(() => consent(page).isEnabled()).toBe(true);
  const enable = panel.getByRole("button", { name: "启用本节点便利解锁", exact: true });
  expect(await enable.isDisabled()).toBe(true);
  await consent(page).focus(); await page.keyboard.press("Space"); await enable.focus(); await page.keyboard.press("Enter");
  await panel.getByText("本节点便利解锁：已启用", { exact: true }).waitFor();
  await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
  await panel.getByRole("button", { name: "使用本节点便利解锁", exact: true }).waitFor();
  expect((await request<PersonalVaultStatus>("vault")).state).toBe("locked");
  await waitForUnlockWindow();
  await panel.getByRole("button", { name: "使用本节点便利解锁", exact: true }).click();
  await page.getByLabel("当前个人空间", { exact: true }).waitFor();
  expect((await request<PersonalVaultStatus>("vault")).state).toBe("unlocked");
  await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
  await panel.getByRole("button", { name: "撤销本节点便利解锁", exact: true }).click();
  expect((await request<PersonalLocalUnlockStatus>("local-unlock")).enabled).toBe(true);
  await panel.getByRole("button", { name: "确认撤销并锁定", exact: true }).click();
  await panel.getByText("本节点便利解锁：未启用", { exact: true }).waitFor();
  expect((await request<PersonalVaultStatus>("vault")).state).toBe("locked");
  expect((await request<PersonalLocalUnlockStatus>("local-unlock")).enabled).toBe(false);
  expect(await panel.getByRole("button", { name: "使用本节点便利解锁", exact: true }).count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toMatch(/synthetic-local-unlock|windows-dpapi|local-unlock/);
  mkdirSync(`test-results/personal-local-unlock-ui/${engine}`, { recursive: true });
  await panel.screenshot({ path: `test-results/personal-local-unlock-ui/${engine}/locked-revoked.png` });
});

it.skipIf(process.platform !== "win32")("UPGRADE.T02.962 a real registration CAS conflict refreshes state and requires a new explicit action", async () => {
  const { page, request } = await fixture(true), panel = page.locator(".personal-local-unlock");
  await expect.poll(() => consent(page).isEnabled()).toBe(true);
  await consent(page).check();
  const settings = await request<PersonalLocalUnlockStatus>("local-unlock"), vault = await request<PersonalVaultStatus>("vault");
  // Another real Owner action changes registration revision after the browser observed it.
  await request("local-unlock", { action: "enable", expectedNodeId: vault.nodeId, expectedRevision: settings.revision, expectedVaultGeneration: vault.vaultGeneration });
  let writes = 0;
  page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/local-unlock")) writes++; });
  await panel.getByRole("button", { name: "启用本节点便利解锁", exact: true }).click();
  await panel.getByText(/不会自动重试/).waitFor();
  await panel.getByText("本节点便利解锁：已启用", { exact: true }).waitFor();
  expect(writes).toBe(1);
  expect((await request<PersonalLocalUnlockStatus>("local-unlock")).revision).toBe(settings.revision + 1);
  await panel.getByRole("button", { name: "撤销本节点便利解锁", exact: true }).click();
  await panel.getByRole("button", { name: "保留当前设置", exact: true }).click();
  expect(writes).toBe(1);
  expect((await request<PersonalLocalUnlockStatus>("local-unlock")).enabled).toBe(true);
});
