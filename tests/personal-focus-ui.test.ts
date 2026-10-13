import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { expect, it } from "vitest";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";

it("personal focus persists before dispatch and restores unknown original requests without resending", async () => {
  const id = () => crypto.randomUUID();
  const permission = { id: id(), revision: 1, label: "核对发布方案", spaceId: "unified", expected: { nodeId: id(), authorityEpoch: 1, vaultGeneration: 1, restrictionSequence: 0 },
    target: { hostId: "local", connectionId: id(), connectionRevision: 1, connectionEpoch: 1, provider: "claude" },
    caseScope: { caseId: id(), caseRevision: 1, controlGeneration: 1, hardConstraintsRevision: 1 }, expiresAt: Date.now() + 3600000,
    maxSubmissions: 2, perSubmission: { maxRequests: 1, maxCostMicros: 1000000, costUnit: "prompt-request" } };
  const artifactId = id();
  const artifacts = await Promise.all(["固定版本甲：风险待核对", "固定版本乙：已补充回退步骤"].map(async (content, index) => {
    const bytes = new TextEncoder().encode(content);
    return { content, ref: { grantId: id(), grantRevision: 1, artifactId, versionId: id(), spaceId: "unified", caseId: permission.caseScope.caseId,
      title: "发布方案", fileName: `plan-${index}.txt`, mimeType: "text/plain", byteLength: bytes.length, expiresAt: Date.now() + 3600000,
      sha256: [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join(""), sourceKind: "agent_output", sourceControl: "verified" } };
  }));
  const bundle = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {PersonalFocus} from './src/device/personal-focus.tsx';
    import {DeviceClient} from '../../packages/client/src/client.ts';
    import './src/shared/shell.css';
    const client=new DeviceClient({baseUrl:location.origin});client.bind({id:'synthetic-device',token:'synthetic-token'});
    createRoot(document.getElementById('root')).render(<PersonalFocus target={location.search ? {nodeId:"${permission.expected.nodeId}",spaceId:"${permission.spaceId}",caseId:"${permission.caseScope.caseId}",caseRevision:${permission.caseScope.caseRevision+1}}:undefined} client={client} binding="synthetic-node:synthetic-token" session={null} voiceAllowed={false} legacy={()=>{}}/>);
  `, resolveDir: `${process.cwd()}/apps/web`, loader: "tsx" }, bundle: true, write: false, outdir: "fixture", format: "esm", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
  const script = bundle.outputFiles.find(f => f.path.endsWith(".js"))!.text, css = bundle.outputFiles.find(f => f.path.endsWith(".css"))!.text;
  const calls: Record<string, unknown>[] = []; let original: Record<string, string> | undefined; let available = true, holdStatus = false;
  const server = createServer(async (req, res) => {
    if (req.url?.startsWith("/v3/device/personal/artifacts")) {
      const query = new URL(req.url, "http://fixture").searchParams, selected = artifacts.find(a => a.ref.grantId === query.get("grantId"));
      if (query.get("content") === "1" && selected) { res.setHeader("Content-Type", "application/octet-stream"); res.end(selected.content); }
      else { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(selected ? selected.ref : { version: 1, artifacts: artifacts.map(a => a.ref) })); } return;
    }
    if (req.url === "/v3/device/personal/input") {
      let text = ""; for await (const chunk of req) text += String(chunk);
      const body = JSON.parse(text); calls.push(body); res.setHeader("Content-Type", "application/json");
      if (body.action === "catalog") res.end(JSON.stringify({ version: 1, permissions: available ? [permission] : [] }));
      else if (body.action === "submit") { original = body.input; available = false; res.statusCode = 503; res.end(JSON.stringify({ error: "synthetic lost receipt" })); }
      else if (body.action === "status") { if (holdStatus) return; res.end(JSON.stringify({ version: 1, requestId: original!.requestId, submissionId: original!.id, permissionId: permission.id, state: "acknowledged", dispatchId: original!.id, execution: "not_attested" })); }
      else { res.statusCode = 400; res.end("{}"); } return;
    }
    res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html");
    res.end(req.url === "/app.js" ? script : req.url === "/app.css" ? css : '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--bg:#f7f5f0;--text:#202320;--accent:#d99576;--muted:#666;--border-strong:#ccc;--font-ui:system-ui;--font-display:system-ui;--font-mono:monospace}</style><link rel="stylesheet" href="/app.css"><div class="product-shell"><main id="root"></main></div><script type="module" src="/app.js"></script>');
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = resolveBrowserEngine(), browser = await ({ chromium, firefox, webkit })[engine].launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    await page.getByRole("button", { name: /核对发布方案/ }).click();
    await page.getByLabel("本机草稿口令").fill("synthetic-independent-passphrase");
    await page.getByRole("button", { name: "同意本机加密保存并启用" }).click();
    await page.getByLabel("下一句话").fill("请核对这份真实待发布方案的风险，暂不发布。");
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await page.getByText("已加密保存在这台设备。", { exact: true }).waitFor();
    expect(calls.filter(c => c.action === "submit")).toHaveLength(0);
    await page.getByRole("button", { name: "确认发送", exact: true }).dblclick();
    await page.getByRole("button", { name: "核对原回执", exact: true }).waitFor();
    expect(calls.filter(c => c.action === "submit")).toHaveLength(1);
    const requestId = original!.requestId;
    await page.reload();
    await page.getByRole("button", { name: "恢复本机草稿或原请求", exact: true }).click();
    await page.getByRole("button", { name: /恢复节点/ }).click();
    await page.getByLabel("本机草稿口令").fill("synthetic-independent-passphrase");
    await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByText(/本机草稿与原请求（1）/).click();
    await page.getByRole("button", { name: /草稿 \/ 原请求/ }).click();
    await page.getByRole("button", { name: "核对原回执", exact: true }).click();
    await page.getByText(/已确认接收 · 尚无执行完成证明/).waitFor();
    expect(calls.filter(c => c.action === "submit")).toHaveLength(1);
    expect(calls.find(c => c.action === "status")?.requestId).toBe(requestId);
    await page.getByRole("button", { name: "展开这件事的成果", exact: true }).click();
    await page.getByRole("button", { name: "查看这个版本", exact: true }).first().click();
    await page.getByText("固定版本甲：风险待核对", { exact: true }).waitFor();
    await page.getByRole("button", { name: "与已打开版本比较", exact: true }).click();
    await page.getByText("固定版本乙：已补充回退步骤", { exact: true }).waitFor();
    expect(await page.locator(".focus-artifact-versions article").count()).toBe(2);
    const dir = `test-results/ai-native-delivery/personal-focus-${engine}`; mkdirSync(dir, { recursive: true });
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => scrollTo(0, 0));
      const next = await page.getByRole("button", { name: "写下一句", exact: true }).boundingBox();
      if (width < 900) expect(next!.y + next!.height).toBeLessThan(844);
      await page.screenshot({ path: `${dir}/${width}.png`, fullPage: true });
    }
    holdStatus = true;
    await page.getByRole("button", { name: "核对原回执", exact: true }).click();
    await expect.poll(() => calls.filter(c => c.action === "status").length).toBe(2);
    await page.getByRole("button", { name: "锁定", exact: true }).click();
    await page.getByRole("heading", { name: "解锁这台设备的草稿" }).waitFor();
    expect(await page.getByLabel("下一句话").count()).toBe(0);
    await page.getByLabel("本机草稿口令").fill("synthetic-independent-passphrase");
    await page.getByRole("button", { name: "解锁", exact: true }).click();
    await page.getByText(/本机草稿与原请求（1）/).waitFor();
    holdStatus = false;
    expect(calls.filter(c => c.action === "submit")).toHaveLength(1);
    available = true;
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/?old-case-version`);
    await page.getByText("所选事项的这个版本没有匹配许可。请回本人端核对原事项和许可，不会改选其他事项。", {exact:true}).waitFor();
    expect(await page.getByRole("button", {name:/核对发布方案/}).count()).toBe(0);
    expect(calls.filter(c => c.action === "submit")).toHaveLength(1);
  } finally { await browser.close(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
}, 60000);
