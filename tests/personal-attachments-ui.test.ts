import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { afterEach, expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
import type { PersonalAttachment, PersonalAttachmentLinks, PersonalRecord } from "@anyvia/contracts/types";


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

type UploadReply = { status: number; contentType: string | undefined; body: Buffer; send(): void; drop(): void };
/** Pipe the browser's actual File body; Playwright WebKit route.fetch omits File postData. */
async function gatewayTransport(target: string, afterUpload: (reply: UploadReply) => Promise<void>) {
  const address = new URL(target), errors: string[] = [];
  const server = createServer((incoming, outgoing) => {
    const upload = incoming.method === "PUT" && incoming.url?.startsWith("/v3/owner/personal/attachment-content?");
    const upstream = httpRequest({ hostname: address.hostname, port: address.port, path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, host: address.host } }, response => {
      if (!upload) { outgoing.writeHead(response.statusCode ?? 502, response.headers); response.pipe(outgoing); return; }
      const chunks: Buffer[] = []; let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 128 * 1024) { response.destroy(new Error("Unexpected oversized attachment metadata response")); return; }
        chunks.push(chunk);
      });
      response.on("error", error => { errors.push(error.message); outgoing.destroy(); });
      response.on("end", () => {
        const body = Buffer.concat(chunks);
        void afterUpload({ status: response.statusCode ?? 502, contentType: incoming.headers["content-type"], body,
          send: () => { if (!outgoing.destroyed) { outgoing.writeHead(response.statusCode ?? 502, response.headers); outgoing.end(body); } }, drop: () => outgoing.destroy() })
          .catch(error => { errors.push(String(error)); outgoing.destroy(); });
      });
    });
    upstream.on("error", error => { if (!outgoing.destroyed) { errors.push(error.message); outgoing.destroy(); } });
    incoming.on("aborted", () => upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, errors,
    close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}

it("UPGRADE.T02.920 real attachment UI pages pending files, recovers lost upload ACK, downloads exact bytes and deletes explicitly", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const request = (path: string, body?: unknown) => gateway.request(`/v3/owner/personal/${path}`, owner, body === undefined ? "GET" : "POST", body);
  expect((await request("vault", { action: "initialize", passphrase: "attachments-ui-recovery-fixture-phrase" })).status).toBe(200);
  for (let index = 0; index < 25; index++) {
    const prepared = await request("attachments", { expected: fixtureBoundary(gateway),  spaceId: "unified", fileName: `pending-${index}.bin`, mimeType: "application/octet-stream", byteLength: 4, uploadId: `browser-pending-${index}` });
    expect(prepared.ok).toBe(true);
  }
  const otherResponse = await request("spaces", { expected: fixtureBoundary(gateway),  name: "附件隔离空间" }); expect(otherResponse.ok).toBe(true);
  const other = await otherResponse.json() as { id: string };
  let puts = 0;
  const transportResults: Array<{ status: number; contentType: string | undefined }> = [];
  const transport = await gatewayTransport(gateway.url, async reply => {
    puts++; transportResults.push({ status: reply.status, contentType: reply.contentType });
    if (puts === 1 && reply.status === 200) reply.drop(); else reply.send();
  }); cleanup.push(transport.close);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true }); page.setDefaultTimeout(12000);
  const fixture = { name: "原始附件-fixture.txt", mimeType: "text/plain", buffer: Buffer.from("附件私密字节\r\n原始文件不应自动解析\0\x01\x02\n") };
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(transport.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await expect.poll(() => page.locator(".personal-attachment-list article").count()).toBe(20);
    await page.getByRole("button", { name: "加载更多附件", exact: true }).click();
    await expect.poll(() => page.locator(".personal-attachment-list article").count()).toBe(25);
    expect(await page.locator(".personal-attachment-list").innerText()).toContain("待上传");
    await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).setInputFiles(fixture);
    expect(await page.getByTestId("personal-attachment-selected").innerText()).toContain(String(fixture.buffer.length));
    await page.getByRole("button", { name: "上传所选附件", exact: true }).click();
    await expect.poll(() => page.getByRole("button", { name: "上传所选附件", exact: true }).isEnabled()).toBe(true);
    expect(transportResults[0]).toEqual({ status: 200, contentType: "application/octet-stream" });
    // Chromium/Firefox may retry an idempotent PUT after the TCP ACK is lost.
    // The real service rejects that replay; the UI retry must only recover its ready prepare result.
    expect(transportResults.slice(1).every(reply => reply.status === 409)).toBe(true);
    const putsBeforeRetry = puts;
    expect(await page.getByTestId("personal-attachment-selected").innerText()).toContain(fixture.name);
    // The real PUT committed; repeat prepare with the same uploadId must recover its ready result.
    await page.getByRole("button", { name: "上传所选附件", exact: true }).click();
    await page.getByText("原始附件已保存。未自动解析，也未发送给 Agent。", { exact: true }).waitFor();
    expect(puts).toBe(putsBeforeRetry);
    expect(await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).inputValue()).toBe("");
    const fileArticle = page.locator(".personal-attachment-list article").filter({ hasText: fixture.name });
    if (await fileArticle.count() === 0) await page.getByRole("button", { name: "加载更多附件", exact: true }).click();
    await fileArticle.getByRole("heading", { name: fixture.name, exact: true }).waitFor();
    expect(await fileArticle.count()).toBe(1);
    expect(await fileArticle.innerText()).toContain("已保存原始文件，未自动解析");
    await fileArticle.getByText("文件校验值", { exact: true }).click();
    expect(await fileArticle.innerText()).toContain(createHash("sha256").update(fixture.buffer).digest("hex"));
    const download = page.waitForEvent("download");
    await fileArticle.getByRole("button", { name: "下载附件", exact: true }).click();
    const downloaded = await download, downloadPath = await downloaded.path();
    expect(downloaded.suggestedFilename()).toBe(fixture.name); expect(readFileSync(downloadPath!)).toEqual(fixture.buffer);
    expect(await page.locator("body").innerText()).not.toContain("附件私密字节");
    await page.getByRole("button", { name: "刷新附件", exact: true }).click();
    await expect.poll(() => page.getByRole("button", { name: "刷新附件", exact: true }).isEnabled()).toBe(true);
    if (await fileArticle.count() === 0) await page.getByRole("button", { name: "加载更多附件", exact: true }).click();
    await fileArticle.getByRole("button", { name: "删除附件", exact: true }).click();
    expect(await fileArticle.getByRole("heading", { name: fixture.name, exact: true }).count()).toBe(1);
    await fileArticle.getByRole("button", { name: "确认删除附件", exact: true }).click();
    await page.getByText(process.platform === "win32" ? "附件已从当前空间删除；外部副本未抹除。" : "附件已从当前空间删除；当前系统尚不能安全回收密文文件，存储块仍保留。外部副本未抹除。", { exact: true }).waitFor();
    expect(await fileArticle.count()).toBe(0);
    await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).setInputFiles(fixture);
    await page.getByLabel("当前个人空间", { exact: true }).selectOption(other.id);
    await page.getByText("当前空间没有附件。", { exact: true }).waitFor();
    expect(await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).inputValue()).toBe("");
    expect(await page.locator(".personal-attachments").innerText()).not.toContain("pending-");
    expect(await page.locator(".personal-attachments").innerText()).not.toContain(fixture.name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    await page.locator(".personal-attachments").screenshot({ path: `test-results/personal-attachments-ui/${engine}/panel.png` });
    await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).setInputFiles(fixture);
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    expect(await page.locator("body").innerText()).not.toContain(fixture.name);
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(fixture.name);
    expect(transport.errors).toEqual([]);
  } catch (error) {
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-attachments-ui/${engine}/failure.txt`, `${String(error)}\n${JSON.stringify(transportResults)}\n${await page.locator("body").innerText()}`);
    throw error;
  }
});

it("UPGRADE.T02.921 user cancellation and lock discard a late real upload acknowledgment without claiming rollback", { timeout: 60_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  expect((await gateway.request("/v3/owner/personal/vault", owner, "POST", { action: "initialize", passphrase: "attachments-cancel-fixture-phrase" })).status).toBe(200);
  let release: (() => void) | undefined, finished!: () => void, observed!: () => void;
  const gate = new Promise<void>(done => { release = done; }), reached = new Promise<void>(done => { observed = done; }), delivered = new Promise<void>(done => { finished = done; });
  let uploadStatus: number | undefined;
  const transport = await gatewayTransport(gateway.url, async reply => {
    uploadStatus = reply.status; observed(); await gate; reply.send(); finished();
  }); cleanup.push(transport.close);
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage(); page.setDefaultTimeout(12000);
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(transport.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await page.getByText("当前空间没有附件。", { exact: true }).waitFor();
    await page.getByLabel("选择原始附件（最多 1 GiB）", { exact: true }).setInputFiles({ name: "cancelled-private-file.txt", mimeType: "text/plain", buffer: Buffer.from("late private attachment content") });
    await page.getByRole("button", { name: "上传所选附件", exact: true }).click(); await reached;
    expect(uploadStatus).toBe(200);
    await page.getByRole("button", { name: "中断附件操作", exact: true }).click();
    await page.getByText("附件操作已中断。节点可能已保存附件或待上传条目，可刷新列表核对。", { exact: true }).waitFor();
    expect(await page.getByText("当前空间没有附件。", { exact: true }).count()).toBe(0);
    expect(await page.getByText("原始附件已保存。未自动解析，也未发送给 Agent。", { exact: true }).count()).toBe(0);
    const stored = await (await gateway.request("/v3/owner/personal/attachments?spaceId=unified&limit=20", owner)).json() as { attachments: Array<{ state: string }> };
    expect(stored.attachments.map(item => item.state)).toEqual(["ready"]);
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    release!(); await delivered;
    expect(transport.errors).toEqual([]);
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    expect(await page.locator("body").innerText()).not.toContain("cancelled-private-file.txt");
    expect(await page.getByText("原始附件已保存。未自动解析，也未发送给 Agent。", { exact: true }).count()).toBe(0);
  } catch (error) {
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-attachments-ui/${engine}/cancel-failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}\n${JSON.stringify({ uploadStatus, errors: transport.errors })}`);
    throw error;
  } finally { release?.(); }
});

it("UPGRADE.T02.922 owners choose named paged records for attachment links, recover stale CAS and retain the file after the last unlink", { timeout: 90_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const request = (path: string, body?: unknown) => gateway.request(`/v3/owner/personal/${path}`, owner, body === undefined ? "GET" : "POST", body);
  const passphrase = "attachment-links-ui-fixture-phrase";
  expect((await request("vault", { action: "initialize", passphrase })).status).toBe(200);
  const recordInput = { spaceId: "unified", kind: "fact", semanticKey: "关联测试目标", text: "可供用户识别的关联资料正文", purposes: ["delivery"], validUntil: null, caseId: null,
    source: { namespace: "attachment-link-ui", eventId: "target", revision: 1, actor: "owner", derivedFrom: [] } };
  let target = await (await request("records", { expected: fixtureBoundary(gateway),  record: recordInput })).json() as PersonalRecord;
  for (let index = 0; index < 25; index++) {
    expect((await request("records", { expected: fixtureBoundary(gateway),  record: { ...recordInput, semanticKey: `其它可选资料-${index}`, text: `其它资料内容-${index}`, source: { ...recordInput.source, eventId: `other-${index}` } } })).status).toBe(201);
  }
  const prepared = await (await request("attachments", { expected: fixtureBoundary(gateway),  spaceId: "unified", fileName: "要关联的附件.bin", mimeType: "application/octet-stream", byteLength: 3, uploadId: "association-ui-file" })).json() as PersonalAttachment;
  const contentPath = "/v3/owner/personal/attachment-content?" + new URLSearchParams({ spaceId: "unified", id: prepared.id, revision: String(prepared.revision) });
  const uploaded = await fetch(gateway.url + contentPath, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(gateway)), "Octoooo-Protocol-Version": "1.1.0" }, body: new Uint8Array([10, 20, 30]) });
  expect(uploaded.status).toBe(200);
  const attachment = await uploaded.json() as PersonalAttachment;
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(12000);
  const readLinks = async () => await (await request("attachment-links?" + new URLSearchParams({ spaceId: "unified", id: attachment.id, revision: String(attachment.revision), limit: "20" }))).json() as PersonalAttachmentLinks;
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    const article = page.locator(".personal-attachment-list article").filter({ has: page.getByRole("heading", { name: attachment.fileName, exact: true }) });
    await expect.poll(() => page.locator(".personal-records article").count()).toBe(20);
    await article.getByRole("button", { name: "关联资料", exact: true }).click();
    const manager = page.getByRole("group", { name: `管理附件关联：${attachment.fileName}`, exact: true });
    await expect.poll(() => manager.locator(".personal-attachment-record-choices button").count()).toBe(20);
    await manager.getByRole("button", { name: "加载更多可选资料", exact: true }).click();
    await expect.poll(() => manager.locator(".personal-attachment-record-choices button").count()).toBe(26);
    expect(await manager.innerText()).not.toContain(target.id);
    await manager.getByLabel("查找要关联的资料", { exact: true }).fill(recordInput.semanticKey);
    await manager.getByRole("button", { name: "查找关联资料", exact: true }).click();
    await manager.getByRole("button", { name: "选择资料：关联测试目标，版本 1", exact: true }).click();
    // Change the actual current record after selection. The UI must not silently upgrade its CAS.
    const edited = await request("records", { expected: fixtureBoundary(gateway),  record: { ...recordInput, text: "已在另一处修改", source: { ...recordInput.source, revision: 2 } }, edit: { id: target.id, revision: target.revision } });
    expect(edited.status).toBe(200); target = await edited.json() as PersonalRecord;
    await manager.getByRole("button", { name: "关联所选资料", exact: true }).click();
    await manager.getByText(/请先刷新资料，再重新打开关联并核对当前版本后操作/).waitFor();
    expect((await readLinks()).links).toEqual([]);
    expect(await manager.getByRole("button", { name: "关联所选资料", exact: true }).isDisabled()).toBe(true);
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    await expect.poll(() => manager.count()).toBe(0);
    await article.getByRole("button", { name: "关联资料", exact: true }).click();
    await manager.getByLabel("查找要关联的资料", { exact: true }).fill(recordInput.semanticKey);
    await manager.getByRole("button", { name: "查找关联资料", exact: true }).click();
    await manager.getByRole("button", { name: "选择资料：关联测试目标，版本 2", exact: true }).click();
    await manager.getByRole("button", { name: "关联所选资料", exact: true }).click();
    await manager.getByText("关联已保存。资料状态和用途没有因此改变，附件未发送给 Agent。", { exact: true }).waitFor();
    expect((await readLinks()).links).toMatchObject([{ recordId: target.id, recordRevision: 2, semanticKey: recordInput.semanticKey }]);
    await manager.getByRole("button", { name: "解除关联：关联测试目标", exact: true }).click();
    expect((await readLinks()).links).toHaveLength(1);
    await manager.getByRole("button", { name: "确认解除关联", exact: true }).click();
    await manager.getByText("关联已解除。即使这是最后一条关联，独立附件仍保留；删除附件需另行确认。", { exact: true }).waitFor();
    expect((await readLinks()).links).toEqual([]);
    const retained = await fetch(gateway.url + contentPath, { headers: { Authorization: `Bearer ${owner}` } });
    expect(retained.status).toBe(200); expect(Buffer.from(await retained.arrayBuffer())).toEqual(Buffer.from([10, 20, 30]));
    expect(await article.getByRole("button", { name: "下载附件", exact: true }).isEnabled()).toBe(true);
    await manager.getByRole("button", { name: "选择资料：关联测试目标，版本 2", exact: true }).click();
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    await manager.screenshot({ path: `test-results/personal-attachments-ui/${engine}/links.png` });
    await page.getByRole("button", { name: "锁定资料库", exact: true }).click();
    await page.getByRole("heading", { name: "解锁资料库", exact: true }).waitFor();
    expect(await manager.count()).toBe(0);
    expect(await page.locator("body").innerText()).not.toContain(recordInput.semanticKey);
    await page.getByLabel("恢复口令（至少 12 个字符）", { exact: true }).fill(passphrase);
    await page.getByRole("button", { name: "解锁资料库", exact: true }).click();
    await article.getByRole("button", { name: "关联资料", exact: true }).waitFor();
    expect(await manager.count()).toBe(0);
  } catch (error) {
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-attachments-ui/${engine}/links-failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  }
});

it("UPGRADE.T02.923 a real search snapshot mismatch clears sensitive drafts and reloads the unlocked personal space", { timeout: 60_000 }, async () => {
  const web = await ownerWeb(); cleanup.push(web.close);
  const gateway = await r6Gateway(undefined, { allowedOrigins: [web.url] }); cleanup.push(gateway.close);
  const request = (path: string, body?: unknown) => gateway.request(`/v3/owner/personal/${path}`, owner, body === undefined ? "GET" : "POST", body);
  expect((await request("vault", { action: "initialize", passphrase: "snapshot-recovery-fixture-phrase" })).status).toBe(200);
  const input = { spaceId: "unified", kind: "fact", semanticKey: "快照恢复资料", text: "原始正文", purposes: ["delivery"], validUntil: null, caseId: null,
    source: { namespace: "snapshot-recovery-ui", eventId: "target", revision: 1, actor: "owner", derivedFrom: [] } };
  const record = await (await request("records", { expected: fixtureBoundary(gateway),  record: input })).json() as PersonalRecord;
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true }); cleanup.push(() => browser.close());
  const page = await browser.newPage(); page.setDefaultTimeout(12000);
  let armed = false, release: (() => void) | undefined, observed!: () => void;
  const reached = new Promise<void>(done => { observed = done; });
  const barrier = new Promise<void>(done => { release = done; });
  await page.route("**/v3/owner/personal/record-search?**", async route => {
    if (!armed) { await route.continue(); return; }
    armed = false; observed(); await barrier;
    await route.continue();
  });
  try {
    await page.goto(web.url);
    await page.getByLabel("Gateway 地址").fill(gateway.url); await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByRole("button", { name: "我的资料", exact: true }).click();
    await page.locator(".personal-records").getByText("原始正文", { exact: true }).waitFor();
    await page.locator("#personal-text").fill("必须清除的未保存正文");
    const before = await (await request("vault")).json() as { restrictionSequence: number };
    armed = true;
    await page.getByRole("button", { name: "刷新资料", exact: true }).click();
    await reached;
    expect((await request("records", { expected: fixtureBoundary(gateway),  record: { ...input, text: "跨处修改后的当前正文", source: { ...input.source, revision: 2 } }, edit: { id: record.id, revision: record.revision } })).status).toBe(200);
    // Build the real new index while the browser request is held after its old vault read.
    let restriction: number | undefined;
    await expect.poll(async () => {
      const result = await (await request("record-search?spaceId=unified&query=&limit=20&includeInactive=true")).json() as { state: string; snapshot?: { restrictionSequence: number } };
      restriction = result.snapshot?.restrictionSequence; return result.state;
    }).toBe("ready");
    expect(restriction).toBeGreaterThan(before.restrictionSequence);
    release!();
    await page.locator(".personal-records").getByText("跨处修改后的当前正文", { exact: true }).waitFor();
    expect(await page.getByLabel("当前个人空间", { exact: true }).inputValue()).toBe("unified");
    expect(await page.locator("#personal-text").inputValue()).toBe("");
    expect(await page.locator(".personal-attachments").count()).toBe(1);
    expect(await page.getByText("正在读取个人空间…", { exact: true }).count()).toBe(0);
  } catch (error) {
    mkdirSync(`test-results/personal-attachments-ui/${engine}`, { recursive: true });
    writeFileSync(`test-results/personal-attachments-ui/${engine}/snapshot-recovery-failure.txt`, `${String(error)}\n${await page.locator("body").innerText()}`);
    throw error;
  } finally { release?.(); }
});
