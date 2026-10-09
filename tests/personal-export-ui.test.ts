import { createServer, request as httpRequest } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import { afterEach, expect, it } from "vitest";
import type { PersonalRecord, PersonalSpace } from "@anyvia/contracts/types";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
import { fixtureBoundary } from "./helpers/personal-write-fixture.js";

const cleanup: Array<() => Promise<void>> = [], engine = resolveBrowserEngine();
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function webServer() {
  const root = resolve("apps/web/dist/owner");
  const server = createServer((request, response) => {
    const pathname = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`), path = relative(root, file);
    if (path.startsWith("..") || isAbsolute(path)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; object-src 'none'");
      response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  cleanup.push(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function fixture(proxy?: (url: string) => Promise<string>) {
  const url = await webServer(), gateway = await r6Gateway(undefined, { allowedOrigins: [url] }); cleanup.push(gateway.close);
  const call = async (path: string, body?: unknown) => {
    const response = await gateway.request("/v3/owner/personal/" + path, owner, body === undefined ? "GET" : "POST", body);
    expect(response.ok).toBe(true); return response.json();
  };
  await call("vault", { action: "initialize", passphrase: "synthetic-readable-export-ui-phrase" });
  const text = "正文保留\n```json\n{\"value\": \"例子\"}\n```\n``````\n<script>不可执行</script>\n末行。";
  const record = await call("records", { expected: fixtureBoundary(gateway), record: { spaceId: "unified", kind: "fact", semanticKey: "导出测试", text, purposes: ["readable-export"], validUntil: null, caseId: null,
    source: { namespace: "readable-export-ui", eventId: "first", revision: 1, actor: "owner", derivedFrom: [] } } }) as PersonalRecord;
  const other = await call("spaces", { expected: fixtureBoundary(gateway), name: "另一个导出空间" }) as PersonalSpace;
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(15000);
  await page.goto(url); await page.getByLabel("Gateway 地址").fill(proxy ? await proxy(gateway.url) : gateway.url);
  await page.getByRole("button", { name: "连接", exact: true }).click();
  await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
  await page.getByRole("button", { name: "我的资料", exact: true }).click();
  await page.getByRole("heading", { name: "导出当前空间资料", exact: true }).waitFor();
  return { page, record, other, text, call };
}

it("UPGRADE.T02.980 real JSON and Markdown readable downloads preserve exact content, scope and plaintext consent", async () => {
  const { page, record, other, text } = await fixture(), panel = page.locator(".personal-export");
  const downloadButton = panel.getByRole("button", { name: "下载当前空间资料", exact: true });
  expect(await downloadButton.isDisabled()).toBe(true);
  for (const format of ["json", "markdown"]) {
    await panel.getByRole("checkbox").check(); await panel.getByLabel("导出文件格式", { exact: true }).selectOption(format);
    const waiting = page.waitForEvent("download"); await downloadButton.click(); const downloaded = await waiting;
    expect(await downloaded.failure()).toBeNull();
    const actual = readFileSync((await downloaded.path())!, "utf8");
    if (format === "json") {
      expect(downloaded.suggestedFilename()).toBe("anyvia-personal-export.json");
      expect(JSON.parse(actual)).toMatchObject({ schemaVersion: 1, recoveryPackage: false, space: { id: "unified" }, records: [record] });
      expect(JSON.parse(actual).records).toHaveLength(1);
    } else {
      expect(downloaded.suggestedFilename()).toBe("anyvia-personal-export.md");
      expect(actual).toContain(`\n\`\`\`\`\`\`\`\n${text}\n\`\`\`\`\`\`\`\n`);
      expect(actual).toContain(JSON.stringify(record.source, null, 2).split("\n")[1]!.trim());
      expect(actual).toContain('"purposes": ['); expect(actual).toContain('"state": "confirmed"');
      expect(actual.endsWith("\n导出完整结束，共 1 条当前资料。\n")).toBe(true);
    }
    expect(await panel.getByRole("checkbox").isChecked()).toBe(false);
    await panel.getByText("完整明文导出已交给浏览器下载，请核对下载结果并妥善保管。", { exact: true }).waitFor();
  }
  await panel.getByRole("checkbox").check();
  await page.getByLabel("当前个人空间", { exact: true }).selectOption(other.id);
  expect(await panel.getByRole("checkbox").isChecked()).toBe(false);
  await panel.getByRole("checkbox").check();
  const waiting = page.waitForEvent("download"); await downloadButton.click();
  const otherExport = JSON.parse(readFileSync((await (await waiting).path())!, "utf8"));
  expect(otherExport.space.id).toBe(other.id); expect(otherExport.records).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(text);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  mkdirSync(`test-results/personal-export-ui/${engine}`, { recursive: true });
  await panel.screenshot({ path: `test-results/personal-export-ui/${engine}/current-space.png` });
});

/** Fault injection holds genuine Gateway response bytes after the first prefix; no fabricated export. */
async function delayedExport(target: string) {
  const events: string[] = [];
  let observed!: () => void, release!: () => void;
  const reached = new Promise<void>(done => { observed = done; }), gate = new Promise<void>(done => { release = done; });
  const address = new URL(target);
  const server = createServer((incoming, outgoing) => {
    events.push(`${incoming.method} ${incoming.url}`);
    const held = incoming.method === "GET" && incoming.url?.startsWith("/v3/owner/personal/export-content?");
    const upstream = httpRequest({ hostname: address.hostname, port: address.port, path: incoming.url, method: incoming.method, headers: { ...incoming.headers, host: address.host } }, response => {
      events.push(`response ${incoming.method} ${incoming.url} ${response.statusCode}`);
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      if (!held) { response.pipe(outgoing); return; }
      const chunks: Buffer[] = []; let first = true, bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 128 * 1024) { upstream.destroy(); outgoing.destroy(); return; }
        if (first) { first = false; outgoing.write(chunk.subarray(0, 8)); chunks.push(chunk.subarray(8)); observed(); }
        else chunks.push(chunk);
      });
      response.on("end", () => { void gate.then(() => { if (!outgoing.destroyed) { for (const chunk of chunks) outgoing.write(chunk); outgoing.end(); } }); });
      response.on("error", () => outgoing.destroy());
    });
    upstream.on("error", () => outgoing.destroy()); incoming.on("aborted", () => upstream.destroy()); incoming.pipe(upstream);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  cleanup.push(() => new Promise<void>(done => { release(); server.closeAllConnections(); server.close(() => done()); }));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, reached, release, events };
}

for (const action of ["lock", "space", "cancel"] as const) {
  const id = { lock: 981, space: 982, cancel: 983 }[action];
  it(`UPGRADE.T02.${id} ${action} cancels an incomplete genuine export without a download or success claim`, async () => {
    let transport!: Awaited<ReturnType<typeof delayedExport>>;
    const { page, other } = await fixture(async url => { transport = await delayedExport(url); return transport.url; });
    const panel = page.locator(".personal-export"); let downloads = 0; page.on("download", () => downloads++);
    await panel.getByRole("checkbox").check(); await panel.getByRole("button", { name: "下载当前空间资料", exact: true }).click();
    let barrierTimeout: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([transport.reached, new Promise<never>((_, reject) => { barrierTimeout = setTimeout(() => reject(new Error(`Export first-byte barrier not reached: ${JSON.stringify(transport.events)}`)), 5000); })]); }
    finally { clearTimeout(barrierTimeout); }
    if (action === "lock") {
      await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
      await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    } else if (action === "space") {
      await page.getByLabel("当前个人空间", { exact: true }).selectOption(other.id);
      await page.locator(".personal-records").waitFor({ state: "detached" });
      expect(await panel.getByRole("checkbox").isChecked()).toBe(false);
    } else {
      await panel.getByRole("button", { name: "中断资料导出", exact: true }).click();
      await panel.getByText(/导出已中断。未确认保存成功/).waitFor();
    }
    transport.release();
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    expect(downloads).toBe(0);
    expect(await page.getByText("完整明文导出已交给浏览器下载，请核对下载结果并妥善保管。", { exact: true }).count()).toBe(0);
  });
}
