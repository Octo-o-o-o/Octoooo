// Real large-response limit; this does not validate a native OS save picker.
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import { expect, it } from "vitest";
import { Gateway } from "../src/gateway.js";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { owner, source } from "./helpers/r6-gateway.js";
import { fixtureBoundary } from "./helpers/personal-write-fixture.js";

it("UPGRADE.T02.984 genuine JSON export beyond 32 MiB is cancelled without a browser download", { timeout: 300_000 }, async () => {
  const engine = resolveBrowserEngine(), directory = mkdtempSync(join(tmpdir(), "anyvia-large-export-ui-"));
  const root = resolve("apps/web/dist/owner"), evidence = `test-results/personal-export-large-ui/${engine}`;
  const web = createServer((request, response) => {
    const pathname = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`), path = relative(root, file);
    if (path.startsWith("..") || isAbsolute(path)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; object-src 'none'");
      response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  let gateway: Gateway | null = null, browser: Browser | null = null, page: Page | null = null;
  let downloads = 0, exportedJsonBytes = 0; const events: string[] = [];
  try {
    await new Promise<void>(done => web.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
    gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "node.sqlite"), eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner, allowedOrigins: [url],
      pairingTtlMs: 60000, maxBodyBytes: 256 * 1024, callback: null, ntfy: null });
    browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true });
    page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(20_000);
    page.on("download", () => downloads++);
    page.on("requestfailed", request => { if (new URL(request.url()).pathname.endsWith("/export-content")) events.push(`failed:${request.failure()?.errorText}`); });
    page.on("requestfinished", request => { if (new URL(request.url()).pathname.endsWith("/export-content") && request.method() === "GET") events.push("finished"); });
    const address = await gateway.start();
    const post = async (path: string, body: unknown) => {
      const response = await fetch(address.url + "/v3/owner/personal/" + path, { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" }, body: JSON.stringify(body) });
      expect(response.ok).toBe(true); return response.json();
    };
    await post("vault", { action: "initialize", passphrase: "synthetic-large-browser-export-phrase" });
    // Public artificial formatting text, not secrets. Each record respects the actual 64 KiB text policy.
    // JSON escaping gives a >32 MiB export with only 275 real records, reducing fixture preparation cost.
    for (let index = 0; index < 275; index++) {
      const text = `Public synthetic formatting record ${index}:\n` + '"\\'.repeat(32_730);
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(64 * 1024);
      const record = await post("records", { expected: fixtureBoundary({ gateway }), record: { spaceId: "unified", kind: "fact", semanticKey: `public-format-${index}`, text, purposes: ["large-export-test"], validUntil: null, caseId: null,
        source: { namespace: "public-large-export-fixture", eventId: String(index), revision: 1, actor: "owner", derivedFrom: [] } } });
      exportedJsonBytes += Buffer.byteLength(JSON.stringify(record));
    }
    expect(exportedJsonBytes).toBeGreaterThan(32 * 1024 ** 2);
    await page.goto(url); await page.getByLabel("Gateway 地址").fill(address.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    const panel = page.locator(".personal-export"); await panel.getByRole("checkbox").check();
    await panel.getByRole("button", { name: "下载当前空间资料", exact: true }).click();
    await panel.getByRole("alert").getByText(/导出超过普通下载的 32 MiB 上限/).waitFor();
    expect(downloads).toBe(0); expect(await panel.getByRole("checkbox").isChecked()).toBe(false);
    expect(await panel.getByText(/完整明文导出已交给浏览器下载/).count()).toBe(0);
    // Network may have already sent EOF while the UI cancels its buffered reader at the limit.
    // Record failed/finished honestly; neither event alone proves whether the consumer stopped.
    mkdirSync(evidence, { recursive: true }); await panel.screenshot({ path: `${evidence}/oversize.png` });
  } finally {
    try {
      mkdirSync(evidence, { recursive: true });
      writeFileSync(`${evidence}/result.json`, JSON.stringify({ exportedJsonBytes, downloads, events, realNativePickerValidated: false }, null, 2));
      if (page && !page.isClosed()) writeFileSync(`${evidence}/page.txt`, await page.locator("body").innerText());
    } finally {
      try { await browser?.close(); }
      finally {
        try { await gateway?.stop(); }
        finally {
          try { if (web.listening) await new Promise<void>(done => { web.closeAllConnections(); web.close(() => done()); }); }
          finally { rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
        }
      }
    }
  }
});
