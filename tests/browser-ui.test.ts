import { captureScreenshot } from "./helpers/screenshots.js";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
  type Route,
} from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { pcmToWav } from "../src/speech/wav.js";
import { consumptionGateway } from "./helpers/consumption.js";
// @ts-expect-error web/presentation.js is browser JavaScript without a declaration file
import { storeZip } from "../web/presentation.js";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
import type { FeishuChannel } from "../src/channels/feishu/channel.js";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import {
  browserEngineLabel,
  browserLaunchFailure,
  browserSmokeFailure,
  resolveBrowserEngine,
  runBrowserCleanup,
  sanitizeBrowserText,
  type BrowserEngine,
} from "../src/test-support/browser-diagnostics.js";

const sourceToken = "ui-source-token-0123456789abcdef";
const ownerToken = "ui-owner-token-0123456789abcdefg";
const extraSecrets: string[] = [];
const engine = resolveBrowserEngine();
const engineLabel = browserEngineLabel(engine);
const launchers: Record<BrowserEngine, BrowserType> = { chromium, firefox, webkit };

function allSecrets(extras: string[] = []): string[] {
  return [sourceToken, ownerToken, ...extraSecrets, ...extras];
}

function isolatedConfig(directory: string): GatewayConfig {
  return {
    webRoot: pathToFileURL(join(process.cwd(), "apps/web/legacy/")).href,
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "state.sqlite"),
    eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"),
    sourceToken,
    ownerToken,
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
    callback: null,
    ntfy: null,
  };
}

async function waitFor<T>(
  label: string,
  poll: () => Promise<T | null | undefined | false>,
  timeoutMs = 8_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await poll();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`等待 ${label} 超时`);
}

async function approvePairing(baseUrl: string, code: string, quotaAccess = false): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/pairings/${code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: "surface",
      scopes: ["activity:view", "activity:read", "reply:create", ...(quotaAccess ? ["quota:view"] : [])],
      target: "web-surface",
    }),
  });
  if (!response.ok) throw new Error(`配对批准失败 HTTP ${String(response.status)}`);
  const approval = (await response.json()) as { token?: string };
  if (typeof approval.token !== "string") throw new Error("批准未返回 token");
  return approval.token;
}

async function postActivity(
  baseUrl: string,
  title: string,
  fields: { sensitivity?: "low" | "high" } = { sensitivity: "low" },
): Promise<void> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${sourceToken}`,
    "Content-Type": "application/json",
    "Octoooo-Protocol-Version": "1.1.0",
  };
  const body: Record<string, unknown> = { title, body: `${title} 正文`, ...fields };
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (response.status !== 201) throw new Error("投递失败");
}

async function pairPage(page: Page, baseUrl: string, quotaAccess = false): Promise<void> {
  const code = await waitFor("配对码", async () => {
    const text = await page.locator("#pairing-code").textContent();
    return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
  });
  const token = await approvePairing(baseUrl, code, quotaAccess);
  extraSecrets.push(token);
  await waitFor("已连接", async () =>
    (await page.locator("#connection").textContent()) === "已连接" ? true : null,
  );
}

async function pageText(page: Page, extras: string[] = []): Promise<string> {
  return sanitizeBrowserText(await page.locator("body").innerText(), allSecrets(extras));
}

async function openPage(browser: Browser, baseUrl: string, options: Parameters<Browser["newPage"]>[0] = {}): Promise<Page> {
  const page = await browser.newPage(options);
  await page.goto(baseUrl, { waitUntil: "load" });
  return page;
}

describe(`Web Surface UI 扩展（${engineLabel}）`, () => {
  let browser: Browser;
  const gateways: Gateway[] = [];
  const directories: string[] = [];

  beforeAll(async () => {
    expect(engineLabel).not.toMatch(/Safari|iPad/);
    try {
      const launcher = launchers[engine];
      browser = await launcher.launch(
        engine === "chromium"
          ? { headless: true, args: ["--disable-dev-shm-usage"] }
          : { headless: true },
      );
    } catch (error) {
      throw browserLaunchFailure(error, allSecrets(), engine);
    }
  });

  afterAll(async () => {
    await runBrowserCleanup([() => browser?.close()], allSecrets());
  });

  afterEach(async () => {
    try {
      await runBrowserCleanup(
        [
          ...browser.contexts().map((context) => () => context.close()),
          ...gateways.splice(0).map((gateway) => () => gateway.stop()),
          ...directories.splice(0).map((directory) => () => {
            rmSync(directory, { recursive: true, force: true });
          }),
        ],
        allSecrets(),
      );
    } finally {
      extraSecrets.length = 0;
    }
  });

  async function startGateway() {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ui-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    return { gateway, baseUrl: address.url };
  }

  it.each(["disconnect", "revocation"])("shows separately authorized AI consumption and drops responses after %s", { timeout: 30_000 }, async (end) => {
    const f = await consumptionGateway([], pathToFileURL(join(process.cwd(), "apps/web/legacy/")).href);
    const device = await f.pair("consumption-browser");
    const catalog = await (await f.request("/v2/owner/management")).json();
    f.gateway.authorization.replace(device.id, { source_ids: [], activity_ids: [], source_keys: [catalog.consumption_keys[0].key], include_history: false });
    // Route injection must own these requests, independently of Service Worker control.
    const page = await browser.newPage({ serviceWorkers: "block" });
    try {
      await page.addInitScript(({id,token}) => { localStorage.setItem("octoooo.deviceId",id);localStorage.setItem("octoooo.deviceToken",token); }, {id:device.id,token:device.token});
      await page.goto(f.url); await waitFor("消费端已连接",async()=> (await page.locator("#connection").innerText()).includes("已连接"));
      await page.locator('[data-nav="usage"]').click();
      await page.locator('[data-nav="consumption"]').click();
      await waitFor("已观测消耗",async()=> (await page.locator("#consumption-list").innerText()).includes("110"));
      expect(await page.locator("#consumption-list").innerText()).not.toContain("Claude");
      expect(await page.locator("#consumption-list").innerText()).toContain("$0.12");
      await page.locator("#consumption-sources button", { hasText: "Codex" }).click();
      expect(await page.locator("#consumption-list").innerText()).toContain("110");
      await page.route("**/v2/consumption?*", async route => {
        const response = await route.fetch(); const body = await response.json();
        body.facts = body.facts.map((fact: Record<string, unknown>) => ({ ...fact, stale: true, failure: "read_or_validation_failed", day_boundary: "04:30", source_coverage: { cost: "partial", history: "unknown" } }));
        await route.fulfill({ response, json: body });
      });
      await page.locator("#consumption-refresh").click();
      await waitFor("旧采样披露", async () => (await page.locator("#consumption-status").innerText()).includes("历史采样"));
      expect(await page.locator("#consumption-status").innerText()).toContain("已过期");
      expect(await page.locator("#consumption-status").innerText()).toContain("已计价部分");
      expect(await page.locator("#consumption-status").innerText()).toContain("04:30");
      expect(await page.locator("#consumption-list").innerText()).not.toContain("Today");
      await page.unroute("**/v2/consumption?*");
      mkdirSync("test-results/consumption",{recursive:true});
      await captureScreenshot(page, {path:`test-results/consumption/${engine}-desktop.png`,fullPage:true});
      await page.setViewportSize({width:390,height:844});
      await captureScreenshot(page, {path:`test-results/consumption/${engine}-mobile.png`,fullPage:true});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      let release!:()=>void; const held = new Promise<void>(resolve=>{release=resolve;}); let entered!:()=>void;
      const started = new Promise<void>(resolve=>{entered=resolve;});
      await page.route("**/v2/consumption?*",async(route)=>{const result=await route.fetch();entered();await held;await route.fulfill({response:result}).catch(()=>undefined);});
      await page.locator("#consumption-refresh").click(); await started;
      if (end === "disconnect") await f.gateway.stop();
      else {
        const { binding_id, generation } = f.gateway.authorization.description(device.id);
        const revoked = await f.request(`/v2/owner/management/device/${device.id}`,undefined,undefined,"PUT",{
          binding_id,generation,scopes:["activity:view","quota:view"],
          grant:{source_ids:[],activity_ids:[],source_keys:[],include_history:false},
        });
        expect(revoked.status).toBe(200);
        await waitFor("撤权清屏",async()=> (await page.locator("#consumption-list").innerText()) === "");
      }
      release();
      await waitFor("断线清屏",async()=> (await page.locator("#consumption-list").innerText()) === "");
      expect(await page.locator("#consumption-list").innerText()).not.toContain("110");
      if (end === "revocation") {
        await waitFor("撤权后重新认证",async()=> (await page.locator("#consumption-status").innerText()).includes("尚未获 AI 消耗授权"));
        expect((await f.request("/v2/consumption",device.token,device.id)).status).toBe(403);
      }
    } finally { await page.close(); await f.close(); }
  });

  it("keeps consumption unauthorized for quota-only devices", async () => {
    const { baseUrl } = await startGateway(); const page = await openPage(browser,baseUrl);
    await pairPage(page,baseUrl,true);await page.locator('[data-nav="usage"]').click();
    let requests=0;page.on("request",request=>{if(request.url().includes("/v2/consumption"))requests++;});
    await page.locator('[data-nav="consumption"]').click();
    expect(await page.locator("#consumption-status").innerText()).toContain("尚未获 AI 消耗授权");
    expect(requests).toBe(0);
    await page.locator('[data-nav="usage"]').click(); expect(await page.locator("#quota-panel").isVisible()).toBe(true);
  });

  it("does not revive speech when bootstrap returns after disconnect", async () => {
    const { baseUrl } = await startGateway();
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      const posts = await page.evaluate(`(async () => {
        const speech = await import("/presentation.js");
        const original = window.fetch;
        let posted = 0;
        const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
        let release;
        let entered;
        const waiting = new Promise((resolve) => { entered = resolve; });
        const held = new Promise((resolve) => { release = resolve; });
        window.fetch = async (input, init) => {
          const path = String(input);
          if (path.endsWith("/speech-jobs") && init?.method !== "POST") return json({ jobs: [] });
          if (path.endsWith("/bootstrap")) {
            entered(); await held;
            return json({ tts: { desired_enabled: true } });
          }
          if (path.endsWith("/speech-jobs") && init?.method === "POST") {
            posted += 1;
            return json({ id: "stale" });
          }
          if (path.endsWith("/speech-jobs/stale")) return json({ state: "failed" });
          return original(input, init);
        };
        try {
          await speech.armSpeechBaseline();
          const pending = speech.onSocketSpeech({ type: "presentation.speech", intent: "auto", opaque_ref: "a".repeat(32), origin: { turn: "b".repeat(32), result_kind: "reply" } });
          await waiting;
          speech.disarmSpeech();
          release();
          await pending;
          return posted;
        } finally { release(); window.fetch = original; }
      })()`);
      expect(posts).toBe(0);
    } finally { await page.close(); }
  });

  it("retries a failed speech baseline and keeps a HITL that arrives during the snapshot", async () => {
    const { baseUrl } = await startGateway();
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      const result = await page.evaluate<{ gets: number; seen: string[] }>(`(async () => {
        const speech = await import("/presentation.js");
        const original = window.fetch;
        const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
        let gets = 0;
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        const seen = [];
        window.fetch = async (input, init) => {
          const path = String(input);
          if (path.endsWith("/speech-jobs") && (!init || init.method !== "POST")) {
            gets += 1;
            if (gets === 1) throw new Error("baseline offline");
            await held;
            return json({ jobs: [{ id: "old-hitl" }, { id: "new-hitl" }] });
          }
          if (path.includes("/speech-jobs/new-hitl") && !path.endsWith("/cancel")) {
            seen.push("new");
            return json({ id: "new-hitl", state: "failed" });
          }
          if (path.includes("/speech-jobs/old-hitl")) seen.push("old");
          if (path.endsWith("/bootstrap")) return json({ tts: { desired_enabled: true }, generation: 1 });
          if (path.includes("/cancel")) return json({});
          return original(input, init);
        };
        try {
          await speech.armSpeechBaseline();
          speech.onSocketSpeech({ type: "presentation.speech", intent: "hitl", job_id: "new-hitl", client_generation: 0, generation: 1 });
          await new Promise((resolve) => setTimeout(resolve, 1000));
          release();
          await new Promise((resolve) => setTimeout(resolve, 200));
          return { gets, seen };
        } finally { release(); speech.disarmSpeech(); window.fetch = original; }
      })()`);
      expect(result.gets).toBeGreaterThanOrEqual(2);
      expect(result.seen).toContain("new");
      expect(result.seen).not.toContain("old");
    } finally { await page.close(); }
  });

  it("cancels the captured job when start acknowledgement arrives after disarm", async () => {
    const { baseUrl } = await startGateway();
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      const result = await page.evaluate(`(async () => {
        const speech = await import("/presentation.js");
        const original = window.fetch;
        const originalAudio = window.Audio;
        const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
        let release, entered, players = 0;
        const reports = [];
        const waiting = new Promise((resolve) => { entered = resolve; });
        const held = new Promise((resolve) => { release = resolve; });
        window.Audio = class { constructor() { players++; } };
        window.fetch = async (input, init) => {
          const path = String(input);
          if (path.endsWith("/speech-jobs")) return json({ jobs: [] });
          if (path.endsWith("/bootstrap")) return json({ tts: { desired_enabled: true } });
          if (path.endsWith("/speech-jobs/late")) return json({ state: "ready" });
          if (path.endsWith("/audio/late")) return new Response(new Uint8Array([1]), { headers: { "content-type": "audio/wav" } });
          if (path.endsWith("/start")) { entered(); await held; return json({ may_play: true, expires_at: Date.now() + 5000, fence_id: "f" }); }
          if (path.endsWith("/cancel") || path.endsWith("/playback")) { reports.push({path, body: JSON.parse(init.body)}); return json({}); }
          return original(input, init);
        };
        try {
          await speech.armSpeechBaseline();
          const pending = speech.onSocketSpeech({ type: "presentation.speech", intent: "hitl", job_id: "late", client_generation: 0 });
          await waiting;
          speech.disarmSpeech();
          release(); await pending;
          return { players, reports };
        } finally { release(); speech.disarmSpeech(); window.fetch = original; window.Audio = originalAudio; }
      })()`);
      expect(result).toEqual({ players: 0, reports: [{ path: "/v2/presentation/speech-jobs/late/cancel", body: {} }] });
    } finally { await page.close(); }
  });

  it("sprite draft is not granted until explicit publication", { timeout: 30_000 }, async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, `${baseUrl}/owner`, { serviceWorkers: "block" });
    await pairPage(page, baseUrl);
    const calls: string[] = [];
    const id = "a".repeat(32);
    await page.route("**/v2/owner/presentation/avatars**", async (route) => {
      calls.push(new URL(route.request().url()).pathname);
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id, version: 1 }) });
    });
    await page.locator('[data-nav="settings"]').click();
    await page.locator("#owner-token").fill(ownerToken);
    await page.locator("#owner-form button[type=submit]").click();
    await waitFor("Owner unlocked", async () => await page.locator("#owner-lock").isVisible());
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 16;
      canvas.getContext("2d")!.fillRect(0, 0, 16, 16);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    await page.locator("#avatar-file").setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.waitForFunction(() => {
      const canvas = document.querySelector("#avatar-canvas") as HTMLCanvasElement;
      const pixel = canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data;
      return pixel[0] === 0 && pixel[3] === 255;
    });
    await page.locator("#avatar-save").click();
    await waitFor("draft saved", async () => (await page.locator("#avatar-note").innerText()).includes("草稿已私有保存")).catch(async (error) => { throw new Error(`${String(error)}; calls=${JSON.stringify(calls)}; note=${await page.locator("#presentation-note").innerText()}`); });
    expect(calls).toEqual(["/v2/owner/presentation/avatars"]);
    await page.locator("#avatar-publish").click();
    await waitFor("draft published", async () => calls.some((path) => path.endsWith("/grants")));
    expect(calls).toEqual(["/v2/owner/presentation/avatars", "/v2/owner/presentation/avatars/publish", `/v2/owner/presentation/avatars/${id}/grants`]);
    let release!: () => void, entered!: () => void, completed!: () => void;
    const terminal = new Promise<void>(resolve => { completed = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    await page.route("**/v2/owner/presentation/avatars", async route => {
      entered(); await held;
      try { await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id, version: 1 }) }); }
      catch { /* The locked Owner aborted this upload. */ }
      finally { completed(); }
    });
    try {
      await page.locator("#avatar-save").click(); await started;
      const aborted = page.waitForEvent("requestfailed", request => request.url().endsWith("/v2/owner/presentation/avatars"));
      await page.locator("#owner-lock").click();
      await aborted;
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form button[type=submit]").click();
      await waitFor("same Owner re-unlocked", async () => await page.locator("#owner-lock").isVisible());
      release(); await terminal;
      await page.locator("#avatar-publish").click();
      await waitFor("stale draft discarded", async () => (await page.locator("#presentation-note").innerText()).includes("先私有保存草稿"));
      expect(calls).toHaveLength(3);
    } finally { release(); }
  });

  it("publishes a real image pack, grants it, renders it, and reimports its editable project", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, `${baseUrl}/owner`);
    try {
      await pairPage(page, baseUrl);
      await page.locator('[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form button[type=submit]").click();
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 48;
        const context = canvas.getContext("2d")!; context.fillStyle = "#3377aa"; context.fillRect(0, 0, 32, 48);
        return canvas.toDataURL("image/png").split(",")[1]!;
      });
      await page.locator("#avatar-file").setInputFiles({ name: "owned.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
      await page.waitForFunction(() => {
        const canvas = document.querySelector("#avatar-canvas") as HTMLCanvasElement;
        return canvas.getContext("2d")!.getImageData(256, 256, 1, 1).data[3] === 255;
      });
      const download = page.waitForEvent("download");
      await page.locator("#avatar-project").click();
      const project = await download;
      await page.locator("#avatar-save").click();
      await waitFor("real isolated draft", async () => (await page.locator("#avatar-note").innerText()).includes("草稿已私有保存"), 30000).catch(async (error) => { throw new Error(`${String(error)}; ${await page.locator("#presentation-note").innerText()}`); });
      await page.locator("#avatar-publish").click();
      await waitFor("real publication", async () => (await page.locator("#avatar-note").innerText()).includes("草稿已发布"), 15000);
      await page.locator("#avatar-toggle").click();
      await waitFor("authorized runtime", async () => await page.locator("#avatar-runtime").isVisible()).catch(async (error) => { throw new Error(`${String(error)}; ${await page.locator("#presentation-note").innerText()}; ${await page.locator("#avatar-toggle").getAttribute("aria-checked")}`); });
      expect(await page.locator("#tts-toggle").getAttribute("aria-checked")).toBe("false");
      await page.locator("#avatar-import").setInputFiles(await project.path());
      await waitFor("editable reimport", async () => (await page.locator("#avatar-note").innerText()).includes("可以继续编辑"));
      expect(await page.locator("#avatar-runtime").isVisible()).toBe(true);
      const evidence = join(process.cwd(), "artifacts", "tts-avatar-completion-20260923");
      mkdirSync(evidence, { recursive: true });
      await captureScreenshot(page, { path: join(evidence, `web-avatar-journey-${engineLabel}.png`), fullPage: true });
      await page.locator("#avatar-toggle").click();
      await waitFor("runtime hidden", async () => await page.locator("#avatar-runtime").isHidden());
    } finally { await page.close(); }
  }, 60000);

  it("drags the crop, exports the edit project, and imports it for more editing", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    await pairPage(page, baseUrl);
    await page.locator('[data-nav="settings"]').click();
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 48;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#112233"; context.fillRect(0, 0, 32, 48);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    await page.locator("#avatar-file").setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    const canvas = page.locator("#avatar-canvas");
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const node = document.querySelector("#avatar-canvas") as HTMLCanvasElement | null;
      if (!node) return false;
      const pixel = node.getContext("2d")?.getImageData(8, 8, 1, 1).data;
      return (pixel?.[3] ?? 0) > 0;
    });
    const box = await canvas.boundingBox();
    if (!box) throw new Error("形象画布没有布局");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 36, box.y + box.height / 2 + 18, { steps: 6 });
    await page.mouse.up();
    const panX = Number(await canvas.getAttribute("data-pan-x"));
    expect(Number.isFinite(panX)).toBe(true);
    expect(panX).not.toBe(0);
    const downloadPromise = page.waitForEvent("download");
    await page.locator("#avatar-project").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("avatar-project.zip");
    await page.locator("#avatar-file").setInputFiles([]);
    await page.locator("#avatar-import").setInputFiles(await download.path());
    await waitFor("project restored", async () => (await page.locator("#avatar-note").innerText()).includes("可以继续编辑") ? true : null);
    expect(Number(await canvas.getAttribute("data-pan-x"))).toBe(panX);
  });

  it("keeps the granted runtime canvas separate from an editable project import", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    await pairPage(page, baseUrl);
    await page.locator('[data-nav="settings"]').click();
    expect(await page.locator("#avatar-runtime").isHidden()).toBe(true);
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas"); canvas.width = 8; canvas.height = 8;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#112233";
      context.fillRect(0, 0, 8, 8);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    const project = storeZip([
      { name: "project.json", data: Buffer.from(JSON.stringify({ schema: "sprite-project-v1", tier: "phone", anchors: { eyes: [0.2, 0.3], mouth: [0.4, 0.8] }, pan: { x: 6, y: -4 }, sources: { idle: "source-idle.png" } })) },
      { name: "source-idle.png", data: Buffer.from(png, "base64") },
    ]);
    await page.locator("#avatar-import").setInputFiles({ name: "project.zip", mimeType: "application/zip", buffer: Buffer.from(project) });
    await waitFor("project restored", async () => (await page.locator("#avatar-note").innerText()).includes("未裁切原图"));
    expect(await page.locator("#avatar-runtime").isHidden()).toBe(true);
    const pixel = await page.locator("#avatar-canvas").evaluate((canvas) => {
      const node = canvas as HTMLCanvasElement;
      return Array.from(node.getContext("2d")!.getImageData(256, 256, 1, 1).data);
    });
    expect(pixel[3]).toBe(255);
    expect(pixel[0]).toBe(0x11);
  });

  it("queues a live voice reply during baseline and plays it on the real page", async () => {
    const { gateway, baseUrl } = await startGateway();
    const loud = Buffer.alloc(96000);
    for (let index = 0; index + 1 < loud.length; index += 2) loud.writeInt16LE(32767, index);
    const provider = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: {"code":0,"data":"${loud.toString("base64")}"}\n\ndata: {"code":20000000,"message":"ok"}\n\n`);
    });
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", () => resolve()));
    const port = (provider.address() as AddressInfo).port;
    // Install interception before navigation: WebKit can request the baseline during initial load.
    const page = await browser.newPage({ serviceWorkers: "block" });
    let heldBaseline: Route | null = null;
    let holdBaseline = true;
    await page.route("**/v2/presentation/speech-jobs", async (route) => {
      if (route.request().method() === "GET" && holdBaseline) {
        holdBaseline = false;
        heldBaseline = route;
        return;
      }
      await route.continue();
    });
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      await pairPage(page, baseUrl);
      const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
      const token = await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"));
      if (!deviceId || !token) throw new Error("页面没有设备凭据");
      extraSecrets.push(token);
      const ownerHeaders = { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" };
      const saved = await fetch(`${baseUrl}/v2/owner/presentation/profiles`, {
        method: "POST", headers: ownerHeaders,
        body: JSON.stringify({
          adapter: "doubao-v3-sse",
          endpoint: `http://127.0.0.1:${port}/api/v3/tts/unidirectional/sse`,
          auth_mode: "api-key", voice: "zh_female_vv_uranus_bigtts", model: "seed-tts-2.0", allow_loopback: true,
        }),
      });
      expect(saved.status).toBe(200);
      const profile = (await saved.json()) as { id: string };
      expect((await fetch(`${baseUrl}/v2/owner/presentation/profiles/${profile.id}/secret`, { method: "POST", headers: ownerHeaders, body: JSON.stringify({ secret: "browser-fixture-key" }) })).status).toBe(200);
      const described = await fetch(`${baseUrl}/v1/owner/devices/${deviceId}/query-grant`, { headers: { Authorization: `Bearer ${ownerToken}` } });
      const generation = ((await described.json()) as { authorization: { generation: number } }).authorization.generation;
      expect((await fetch(`${baseUrl}/v2/owner/presentation/grants`, {
        method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ profile_id: profile.id, device_id: deviceId, generation, classes: ["assistant_reply"], max_calls: 2, max_bytes: 100000 }),
      })).status).toBe(200);
      const prefs = await fetch(`${baseUrl}/v2/owner/presentation/devices/${deviceId}/preferences`, { headers: { Authorization: `Bearer ${ownerToken}` } });
      const revision = ((await prefs.json()) as { revision: number }).revision;
      expect((await fetch(`${baseUrl}/v2/owner/presentation/preferences`, {
        method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ device_id: deviceId, expected_revision: revision, desired_tts: true, desired_avatar: true, profile_id: profile.id }),
      })).status).toBe(200);
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
      const avatarId = "ab".repeat(16);
      const pack = Buffer.from(storeZip([
        { name: "avatar.json", data: Buffer.from(JSON.stringify({ schema: "sprite-v1", id: avatarId, version: 1, tier: "phone", poster: "poster.png", states: { idle: "poster.png", mouth_closed: "mouth_closed.png", mouth_half: "mouth_half.png", mouth_open: "mouth_open.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" })) },
        { name: "poster.png", data: png },
        { name: "mouth_closed.png", data: png },
        { name: "mouth_half.png", data: png },
        { name: "mouth_open.png", data: png },
      ]));
      const uploaded = await fetch(`${baseUrl}/v2/owner/presentation/avatars`, {
        method: "POST", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/octet-stream" }, body: pack,
      });
      expect(uploaded.status).toBe(201);
      const staged = (await uploaded.json()) as { id: string };
      expect((await fetch(`${baseUrl}/v2/owner/presentation/avatars/publish`, { method: "POST", headers: ownerHeaders, body: JSON.stringify({ id: staged.id }) })).status).toBe(200);
      expect((await fetch(`${baseUrl}/v2/owner/presentation/avatars/${staged.id}/grants`, { method: "POST", headers: ownerHeaders, body: JSON.stringify({ device_id: deviceId }) })).status).toBe(200);
      await page.locator('[data-nav="settings"]').click();
      await page.evaluate(`(async () => {
        const speech = await import("/presentation.js");
        await speech.reloadPresentation();
      })()`);
      await waitFor("runtime avatar", async () => (await page.locator("#avatar-runtime").getAttribute("data-avatar")) === staged.id ? true : null).catch(async (error) => {
        throw new Error(`${String(error)} status=${await page.locator("#avatar-status").innerText()} note=${await page.locator("#presentation-note").innerText()} hidden=${String(await page.locator("#avatar-runtime").isHidden())}`);
      });
      await page.evaluate(() => {
        const Native = window.Audio;
        (window as unknown as { __speechPlayed: number }).__speechPlayed = 0;
        const diagnostics: Array<{ event: string; code: number | undefined; readyState: number }> = [];
        (window as unknown as { __speechMediaDiagnostics: unknown }).__speechMediaDiagnostics = diagnostics;
        window.Audio = class extends Native {
          constructor(...args: ConstructorParameters<typeof Audio>) {
            super(...args);
            this.muted = true;
            this.addEventListener("playing", () => {
              (window as unknown as { __speechPlayed: number }).__speechPlayed += 1;
            });
            for (const event of ["playing", "error", "loadedmetadata"]) this.addEventListener(event, () => {
              diagnostics.push({ event, code: this.error?.code, readyState: this.readyState });
            });
          }
        };
      });
      const socket = new WebSocket(baseUrl.replace(/^http/, "ws") + "/ws");
      const inbox: Array<Record<string, unknown>> = [];
      socket.on("message", (data) => inbox.push(JSON.parse(data.toString()) as Record<string, unknown>));
      await waitFor("hello", async () => inbox.some((item) => item.type === "hello") || null);
      socket.send(JSON.stringify({ type: "auth", device_id: deviceId, token, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
      await waitFor("第二连接", async () => inbox.some((item) => item.type === "auth.ok") || null);
      socket.send(JSON.stringify({ type: "assistant.turn", conversation_id: randomUUID(), turn_id: randomUUID(), text: "帮助" }));
      const held = await waitFor("intercepted speech baseline", async () => heldBaseline);
      await held.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [{ id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", intent: "hitl", playback: "not_started" }] }) });
      await waitFor("fixture speech played", () => page.evaluate("window.__speechPlayed === 1")).catch(async error => {
        throw new Error(`${String(error)} media=${await page.evaluate("JSON.stringify(window.__speechMediaDiagnostics)")} note=${await page.locator("#presentation-note").innerText()}`);
      });
      await waitFor("mouth follows clock", async () => (await page.locator("#avatar-runtime").getAttribute("data-mouth")) === "mouth_open" ? true : null).catch(async (error) => {
        throw new Error(`${String(error)} mouth=${String(await page.locator("#avatar-runtime").getAttribute("data-mouth"))}`);
      });
      expect((await page.locator("#avatar-canvas").getAttribute("data-pose")) ?? "idle").not.toMatch(/mouth_/);
      await waitFor("natural completion closes the runtime mouth", async () => (await page.locator("#avatar-runtime").getAttribute("data-mouth")) === "mouth_closed" ? true : null);
      expect(gateway).toBeTruthy();
    } finally {
      provider.close();
    }
  });

  it("preview Blob audio reaches the real browser media player under gateway CSP", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl, { serviceWorkers: "block" });
    await pairPage(page, baseUrl);
    await page.evaluate(`window.__realSpeechStarted = false; window.__mediaDiagnostics = [];
      const NativeAudio = window.Audio;
      window.Audio = class extends NativeAudio {
        constructor(...args) {
          super(...args);
          this.addEventListener('playing', () => { window.__realSpeechStarted = true; });
          for (const event of ['loadedmetadata', 'canplay', 'playing', 'ended', 'error']) {
            this.addEventListener(event, () => window.__mediaDiagnostics.push({ event, code: this.error?.code, error: this.error?.message, readyState: this.readyState, currentTime: this.currentTime }));
          }
        }
        play() { return super.play().catch(error => { window.__mediaDiagnostics.push({ event: 'play-rejected', name: error.name, message: error.message }); throw error; }); }
      };`);
    await page.route("**/v2/presentation/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = {};
      if (path.endsWith("/bootstrap")) body = { tts: { desired_enabled: false }, avatar: { desired_enabled: false } };
      else if (path.endsWith("/previews")) body = { id: "audio-test", state: "queued" };
      else if (path.endsWith("/speech-jobs/audio-test")) body = { state: "ready" };
      else if (path.endsWith("/start")) body = { may_play: true, fence_id: "fence-test", expires_at: Date.now() + 5000 };
      else if (path.includes("/audio/")) { await route.fulfill({ contentType: "audio/wav", body: pcmToWav(Buffer.alloc(24000), 24000) }); return; }
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.locator('[data-nav="settings"]').click();
    await page.locator("#tts-preview").click();
    await waitFor("actual media playing event", () => page.evaluate("window.__realSpeechStarted === true")).catch(async error => {
      throw new Error(`${String(error)} media=${await page.evaluate("JSON.stringify(window.__mediaDiagnostics)")} note=${await page.locator("#presentation-note").innerText()}`);
    });
  });

  it("presentation stops at the local lease deadline without another server response", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl, { serviceWorkers: "block" });
    await pairPage(page, baseUrl);
    await page.evaluate(`window.__speechPlayed = 0; window.__speechPaused = 0;
      window.Audio = class { src = ''; async play() { window.__speechPlayed++; } pause() { window.__speechPaused++; } };`);
    await page.route("**/v2/presentation/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = {};
      if (path.endsWith("/bootstrap")) body = { tts: { desired_enabled: false }, avatar: { desired_enabled: false } };
      else if (path.endsWith("/previews")) body = { id: "lease-test", state: "queued" };
      else if (path.endsWith("/speech-jobs/lease-test")) body = { state: "ready" };
      else if (path.endsWith("/start")) body = { may_play: true, fence_id: "fence-test", expires_at: Date.now() + 1000 };
      else if (path.includes("/audio/")) { await route.fulfill({ contentType: "audio/wav", body: Buffer.from("fixture") }); return; }
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.locator('[data-nav="settings"]').click();
    await page.locator("#tts-preview").click();
    await waitFor("fixture playback", () => page.evaluate("window.__speechPlayed === 1"));
    await waitFor("lease expiry pauses playback", () => page.evaluate("window.__speechPaused === 1"), 3000);
    expect(await page.locator("#tts-toggle").getAttribute("aria-checked")).toBe("false");
    expect(await page.locator("#detail-speak").isDisabled()).toBe(true);
  });

  it("飞书 owner 管理完成显式绑定、停用恢复和撤权，秘密不进入页面", async () => {
    const directory=mkdtempSync(join(tmpdir(),"octoooo-feishu-ui-"));directories.push(directory);
    let receive:((value:unknown)=>void)|undefined;
    const gateway=new Gateway({...isolatedConfig(directory),feishu:{appId:"ui-app",tenant:"ui-tenant",appSecret:"synthetic-feishu-secret",audiences:[{actor:"ui-actor",chat:"ui-chat"}]}}, {feishuFactory:async()=>({async start(fn){receive=fn;},async send(){return {state:"unknown",reason:"fixture_receipt_lost"};},close(){},status(){return "fixture_connected";}})});
    gateways.push(gateway);const address=await gateway.start();const page=await openPage(browser,`${address.url}/owner`);await pairPage(page,address.url);
    await page.locator('[data-nav="settings"]').click();await page.locator("#owner-token").fill(ownerToken);await page.locator("#owner-form button[type=submit]").click();
    await waitFor("owner解锁",()=>page.locator("#owner-panel").isVisible());await page.locator('[data-nav="devices"]').click();
    const panel=page.locator("#feishu-management");await waitFor("飞书配置",async()=>(await panel.innerText()).includes("ui-app"));
    await panel.getByRole("button",{name:"启用已配置的测试私聊"}).click();await waitFor("飞书启动",async()=>receive?true:false);
    receive!({event_type:"im.message.receive_v1",event_id:"ui-event",app_id:"ui-app",tenant_key:"ui-tenant",sender:{sender_type:"user",tenant_key:"ui-tenant",sender_id:{open_id:"ui-actor"}},message:{message_id:"ui-message",create_time:String(Date.now()),chat_id:"ui-chat",chat_type:"p2p",message_type:"text",content:JSON.stringify({text:"/pair"})}});
    const channel=(gateway as unknown as {feishu:FeishuChannel}).feishu;await channel.settled();channel.tick();await channel.settled();await page.locator("#devices-refresh").click();
    await waitFor("飞书配对",()=>panel.getByRole("button",{name:"核对并批准查询绑定"}).isVisible()).catch(async(error)=>{throw new Error(`${String(error)}: ${await panel.innerText()}; ${JSON.stringify(channel.health())}`);});
    expect(await panel.locator('input[type="checkbox"]:checked').count()).toBe(0);
    await panel.getByRole("button",{name:"核对并批准查询绑定"}).click();await waitFor("飞书绑定",()=>panel.getByRole("button",{name:"撤销此绑定"}).isVisible());
    await panel.getByRole("button",{name:"停用飞书"}).click();await waitFor("恢复入口",()=>panel.getByRole("button",{name:/放弃投递/}).isVisible());
    page.on("dialog",dialog=>void dialog.accept());await panel.getByRole("button",{name:/放弃投递/}).click();await waitFor("投递放弃",async()=>(await panel.getByRole("button",{name:/放弃投递/}).count())===0);
    const output=await panel.innerText();expect(output).not.toContain("synthetic-feishu-secret");expect(output).not.toContain(ownerToken);
    mkdirSync("test-results/feishu",{recursive:true});await captureScreenshot(page, {path:`test-results/feishu/${engine}-owner.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});await panel.scrollIntoViewIfNeeded();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await captureScreenshot(page, {path:`test-results/feishu/${engine}-owner-mobile.png`,fullPage:true});
    await panel.getByRole("button",{name:"撤销此绑定"}).click();await waitFor("撤权",async()=>(await panel.innerText()).includes("revoked"));
    await page.locator('[data-nav="settings"]').click();await page.locator("#owner-lock").click();expect(await panel.isVisible()).toBe(false);
  });

  it.each([
    ["scope", "loaded"], ["scope", "success"], ["scope", "error"],
    ["rebind", "loaded"], ["rebind", "success"], ["rebind", "error"],
    ["reconnect", "success"], ["reconnect", "error"],
  ])("history %s rejects %s from the previous device epoch", async (change, result) => {
    const { baseUrl } = await startGateway();
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.addInitScript(`(() => {
      const Original = window.WebSocket;
      window.WebSocket = class extends Original {
        constructor(...args) {
          super(...args);
          (window.__r6Sockets ||= []).push(this);
          this.addEventListener("close", () => { window.__r6Disconnects = (window.__r6Disconnects || 0) + 1; });
        }
      };
    })()`);
    const page = await context.newPage();
    let release = () => {};
    try {
      await page.goto(baseUrl); await pairPage(page, baseUrl);
      await postActivity(baseUrl, "HISTORY_PRIVATE_FIXTURE");
      await waitFor("合成事项出现", async () => (await page.locator(".activity h3").allTextContents()).includes("HISTORY_PRIVATE_FIXTURE"));
      await page.locator("article.activity button.primary").click();
      await waitFor("已读移出列表", async () => (await page.locator(".activity h3").count()) === 0);
      await page.locator('[data-nav="history"]').click();
      await waitFor("历史内容加载", async () => (await page.locator("#history-list").innerText()).includes("HISTORY_PRIVATE_FIXTURE"));
      if (result !== "loaded") {
        let captured = false;
        const held = new Promise<void>((resolve) => { release = resolve; });
        await page.route((url) => url.pathname === "/v1/activities" && url.searchParams.get("scope") === "history", async (route) => {
          const response = await route.fetch(); captured = true;
          await held;
          if (result === "error") await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "HISTORY_PRIVATE_FIXTURE" }) });
          else await route.fulfill({ response });
        });
        await page.locator('[data-nav="inbox"]').click();
        await page.locator('[data-nav="history"]').click();
        await waitFor("旧历史请求已挂起", async () => captured);
      }
      const previousEpoch = await page.evaluate("window.__r6Disconnects || 0") as number;
      const id = await page.locator("#device-id").textContent();
      if (change === "scope") {
        const response = await fetch(`${baseUrl}/v1/owner/devices/${id}/query-grant`, {
          method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ source_ids: [], activity_ids: [], source_keys: [], include_history: false }),
        });
        expect(response.status).toBe(200);
      } else if (change === "rebind") {
        const response = await fetch(`${baseUrl}/v1/devices/${id}/revoke`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` } });
        expect(response.status).toBe(200);
      } else {
        await page.evaluate("window.__r6Sockets[window.__r6Sockets.length - 1].close()");
      }
      await waitFor("设备 epoch 失效", async () => (await page.evaluate("window.__r6Disconnects || 0") as number) > previousEpoch);
      expect(await page.locator("#history-list").textContent()).not.toContain("HISTORY_PRIVATE_FIXTURE");
      if (change === "rebind") {
        await waitFor("撤销后新配对", async () => (await page.locator("#connection").textContent()) === "等待 owner 批准");
        await pairPage(page, baseUrl);
      } else {
        await waitFor("新连接认证", async () => (await page.locator("#connection").textContent()) === "已连接");
      }
      if (result !== "loaded") {
        const delivered = page.waitForResponse((response) => new URL(response.url()).searchParams.get("scope") === "history");
        release(); await delivered;
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
      }
      expect(await page.locator("#history-list").textContent()).not.toContain("HISTORY_PRIVATE_FIXTURE");
    } finally {
      release(); await page.unrouteAll({ behavior: "wait" }); await context.close();
    }
  });

  it("真实用量页按账号窗口展示 unknown/过期/>100，DND 仍可查询，撤销清屏", async () => {
    const { gateway, baseUrl } = await startGateway();
    gateway.store.setQuotaSamplerConfigured(true);
    const now = new Date().toISOString();
    gateway.store.upsertQuotaWindows([
      { provider: "codex", account: "demo-account", window_key: "primary", label: "Codex", title: null,
        window_minutes: 300, used_percent: 132, resets_at: null, reset_description: null, confidence: "exact",
        sampled_at: "2026-01-01T00:00:00.000Z", received_at: now },
      { provider: "claude", account: "demo-other", window_key: "primary", label: "Claude", title: null,
        window_minutes: null, used_percent: null, resets_at: null, reset_description: null, confidence: null,
        sampled_at: now, received_at: now },
    ]);
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl, true);
      await page.locator('[data-nav="usage"]').click();
      await waitFor("用量卡片", async () => (await page.locator(".quota-account").count()) === 2);
      const text = await page.locator("#view-usage").innerText();
      expect(text).toContain("已用 132%");
      expect(text).toContain("用量未知");
      expect(text).toContain("历史采样");
      expect(text).toContain("重置时间未知");
      expect(text).not.toContain("剩余 0%");
      const response = await fetch(`${baseUrl}/v1/context`, {
        method: "POST", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ context: "dnd" }),
      });
      expect(response.status).toBe(200);
      await page.locator("#usage-refresh").click();
      await waitFor("DND 用量仍可见", async () => (await page.locator(".quota-account").count()) === 2);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => { document.documentElement.dataset.skin = "daylight"; });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      mkdirSync("test-results", { recursive: true });
      await captureScreenshot(page, { path: `test-results/knowledge-usage-${engine}.png`, fullPage: true });
      const persisted = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
      expect(persisted).not.toContain("demo-account");
      const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
      const devicesResponse = await fetch(`${baseUrl}/v1/devices`, { headers: { Authorization: `Bearer ${ownerToken}` } });
      const devices = await devicesResponse.json() as { devices: Array<{ id: string }> };
      const id = deviceId ?? devices.devices[0]?.id;
      const revoked = await fetch(`${baseUrl}/v1/devices/${id}/revoke`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` } });
      expect(revoked.status).toBe(200);
      await waitFor("撤销后清除用量", async () => (await page.locator(".quota-account").count()) === 0);
      expect(await page.locator("body").textContent()).not.toContain("demo-account");
    } finally { await page.close(); }
  });

  it("旧设备未授权用量时显示权限说明，不静默扩权", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await page.locator('[data-nav="usage"]').click();
      await waitFor("用量权限说明", async () => (await page.locator("#usage-status").textContent())?.includes("未获用量查看权限"));
      expect(await page.locator(".quota-account").count()).toBe(0);
    } finally { await page.close(); }
  });

  it("来源任务页只按来源状态计数：未授权说明、进行中/等待处理/无法确认、撤销清屏", { timeout: 40_000 }, async () => {
    const { gateway, baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await page.locator('[data-nav="sources"]').click();
      await waitFor("未授权说明", async () => (await page.locator("#sources-status").textContent())?.includes("未获来源任务授权"));
      expect(await page.locator(".source-task").count()).toBe(0);

      const identity = { source_id: "codex", instance_id: "ui-install", host_id: "ui-host" };
      const now = Date.now();
      const thread = (id: string, status: Record<string, unknown>, observedAt: number) =>
        codexThreadObservation(identity, { thread: { id, name: `ui-secret-${id}`, status } }, new Date(observedAt).toISOString());
      for (const observation of [
        thread("running-thread", { type: "active", activeFlags: [] }, now),
        thread("waiting-thread", { type: "active", activeFlags: ["waitingOnApproval"] }, now),
        thread("stale-thread", { type: "active", activeFlags: [] }, now - 10 * 60_000),
      ]) {
        const response = await fetch(`${baseUrl}/v2/source-observations`, {
          method: "POST", headers: { Authorization: `Bearer ${sourceToken}`, "Content-Type": "application/json" }, body: JSON.stringify(observation),
        });
        expect(response.status).toBe(201);
      }
      const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
      const granted = await fetch(`${baseUrl}/v1/owner/devices/${deviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        // 显式 grant 会替换配对时的路由授权：保留 webhook 事项来源，再加来源身份 key。
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [sourceIdentityKey(identity, "")], include_history: true }),
      });
      expect(granted.status).toBe(200);
      // 授权变更会让网关关闭旧 socket；先等到旧连接掉线，再等重连，避免在旧连接上误判“已连接”。
      try {
        await waitFor("授权变更断线", async () => (await page.locator("#connection").textContent()) !== "已连接" ? true : null, 5_000);
      } catch { /* 断线瞬间可能已被重连覆盖，直接等重连 */ }
      await waitFor("授权变更后重连", async () => (await page.locator("#connection").textContent()) === "已连接" ? true : null, 20_000);
      await page.locator("#sources-refresh").click();
      await waitFor("来源任务卡片", async () => (await page.locator(".source-task").count()) === 3);
      const text = await page.locator("#view-sources").innerText();
      expect(text).toContain("进行中");
      expect(text).toContain("等待处理");
      expect(text).toContain("无法确认");
      expect(text).toContain("观测超过 5 分钟未更新");
      expect(text).toContain("计数只依据来源状态");
      expect(await page.locator("#sources-stats .widget-stat b").allTextContents()).toEqual(["1", "1", "1"]);
      // 排序：等待处理 → 进行中 → 无法确认；授权后来源任务显示线程名。
      expect(await page.locator(".source-task .badge").allTextContents()).toEqual(["等待处理", "进行中", "无法确认"]);
      expect(await page.locator(".source-task h3").allTextContents()).toEqual([
        "ui-secret-waiting-thread", "ui-secret-running-thread", "ui-secret-stale-thread",
      ]);
      expect(text).toContain("ui-secret");

      // 等待处理的来源任务已由注意力桥接生成一条事项；再加一条 webhook 事项。事项与任务是两种对象，事项数不影响来源计数。
      await postActivity(baseUrl, "ui-source-activity");
      await page.locator('[data-nav="inbox"]').click();
      await waitFor("收件箱事项", async () => {
        const titles = await page.locator(".activity h3").allTextContents();
        return titles.length === 2 && titles.includes("Codex 任务等待你处理") && titles.includes("ui-source-activity") ? true : null;
      }, 20_000);
      await page.locator('[data-nav="sources"]').click();
      await waitFor("来源任务仍为 3", async () => (await page.locator(".source-task").count()) === 3);
      expect(await page.locator("#sources-stats .widget-stat b").allTextContents()).toEqual(["1", "1", "1"]);

      await page.locator('[data-nav="desk"]').click();
      await waitFor("仪表盘来源组件", async () => (await page.locator(".desk-widget-sources").innerText()).includes("等待处理") ? true : null);

      await page.locator('[data-nav="sources"]').click();
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      mkdirSync("test-results", { recursive: true });
      await captureScreenshot(page, { path: `test-results/knowledge-sources-${engine}.png`, fullPage: true });
      const persisted = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
      expect(persisted).not.toContain("ui-secret");

      const revoked = await fetch(`${baseUrl}/v1/devices/${deviceId}/revoke`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` } });
      expect(revoked.status).toBe(200);
      await waitFor("撤销后清除来源任务", async () => (await page.locator(".source-task").count()) === 0);
      expect(await page.locator("body").textContent()).not.toContain("ui-secret");
      expect(gateway.observations.list().length).toBe(3);
    } finally { await page.close(); }
  });

  it("来源任务子会话默认折叠，点击主会话后展开", { timeout: 40_000 }, async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      const identity = { source_id: "codex", instance_id: "ui-child", host_id: "ui-host" };
      const now = new Date().toISOString();
      const row = (native: string, title: string, parent?: string) => ({
        schema_version: "1.2.0" as const,
        ...identity,
        native_id: native,
        ...(parent ? { parent_native_id: parent } : {}),
        source_observed_at: now,
        observation_id: `ui-${native}`,
        status: "running" as const,
        capability: "observe" as const,
        availability: "healthy" as const,
        reason: null,
        title,
      });
      for (const observation of [row("parent-thread", "主会话 · Octoooo"), row("child-thread", "子会话 · Octoooo", "parent-thread")]) {
        const response = await fetch(`${baseUrl}/v2/source-observations`, {
          method: "POST", headers: { Authorization: `Bearer ${sourceToken}`, "Content-Type": "application/json" }, body: JSON.stringify(observation),
        });
        expect(response.status).toBe(201);
      }
      const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
      expect((await fetch(`${baseUrl}/v1/owner/devices/${deviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [sourceIdentityKey(identity, "")], include_history: true }),
      })).status).toBe(200);
      try {
        await waitFor("授权变更断线", async () => (await page.locator("#connection").textContent()) !== "已连接" ? true : null, 5_000);
      } catch { /* 断线瞬间可能已被重连覆盖 */ }
      await waitFor("授权变更后重连", async () => (await page.locator("#connection").textContent()) === "已连接" ? true : null, 20_000);
      await page.locator('[data-nav="sources"]').click();
      await page.locator("#sources-refresh").click();
      await waitFor("主会话卡片", async () => (await page.locator(".source-task-group").count()) === 1 ? true : null);
      expect(await page.locator(".source-task-group .source-task h3").first().textContent()).toBe("主会话 · Octoooo");
      expect(await page.locator(".source-task-group .source-task-children .source-task").count()).toBe(1);
      expect(await page.locator(".source-task-group .source-task-children .source-task").isVisible()).toBe(false);
      await page.locator(".source-task-summary").click();
      await waitFor("展开子会话", async () => (await page.locator(".source-task-group .source-task-children .source-task").isVisible()) ? true : null);
      expect(await page.locator(".source-task-group .source-task-children .source-task h3").textContent()).toBe("子会话 · Octoooo");
    } finally { await page.close(); }
  });

  it("视图导航、仪表盘组件与皮肤默认态", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-desk-one");
      await postActivity(baseUrl, "ui-desk-two");
      await waitFor("收件箱两条", async () =>
        (await page.locator(".activity h3").allTextContents()).length === 2
          ? true
          : null,
      );

      expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe(
        "console",
      );

      await page.locator('.nav-btn[data-nav="desk"]').click();
      await waitFor("仪表盘组件", async () =>
        (await page.locator(".desk-widget").count()) >= 4 ? true : null,
      );
      const clock = await page.locator(".widget-clock-time").textContent();
      expect(clock).toMatch(/^[0-9]{2}:[0-9]{2}$/);
      expect(await page.locator(".desk-widget-inbox").innerText()).toContain("2");
      await waitFor("今日组件收到", async () =>
        (await page.locator(".desk-widget-today").innerText()).includes("收到")
          ? true
          : null,
      );
      expect(await page.locator(".desk-widget-status").innerText()).toContain("ok");

      await page.locator('.nav-btn[data-nav="history"]').click();
      expect(await page.locator("#view-history").isVisible()).toBe(true);
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      expect(await page.locator("#view-inbox").isVisible()).toBe(true);

      // 深链接：已配对浏览器直接打开 #/desk，认证后应停在仪表盘而不是被改写成收件箱。
      await page.goto(`${baseUrl}/#/desk`, { waitUntil: "load" });
      await waitFor("深链接仪表盘", async () =>
        (await page.locator("#view-desk").isVisible()) ? true : null,
      );
      expect(await page.evaluate(() => location.hash)).toBe("#/desk");
      expect(await page.locator("#view-inbox").isVisible()).toBe(false);
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "仪表盘失败");
    }
  });

  it("foreground attention is visible without answering the native request", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    await pairPage(page, baseUrl);
    const observation = codexThreadObservation({ source_id: "codex", instance_id: "attention-ui", host_id: "host" },
      { thread: { id: "waiting", status: { type: "active", activeFlags: ["waitingOnApproval"] } } }, new Date().toISOString());
    const response = await fetch(`${baseUrl}/v2/source-observations`, { method: "POST",
      headers: { Authorization: `Bearer ${sourceToken}`, "Content-Type": "application/json" }, body: JSON.stringify(observation) });
    expect(response.ok).toBe(true);
    await waitFor("attention notice", async () => (await page.locator("#toast").isVisible()) && (await page.locator("#toast").innerText()).includes("原工具"));
    expect(await page.locator(".activity h3").allTextContents()).toContain("Codex 任务等待你处理");
  });

  it("关闭 dismiss 后卡片消失且历史可见", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-dismiss-a", { sensitivity: "low" });
      await postActivity(baseUrl, "ui-dismiss-b", { sensitivity: "low" });
      await waitFor("两条可见", async () =>
        (await page.locator(".activity h3").allTextContents()).length === 2
          ? true
          : null,
      );

      await page
        .locator('.activity:has(h3:text("ui-dismiss-a")) button', { hasText: "关闭" })
        .click();
      await waitFor("A 消失", async () =>
        !(await page.locator(".activity h3").allTextContents()).includes("ui-dismiss-a") &&
        (await page.locator(".activity h3").allTextContents()).includes("ui-dismiss-b")
          ? true
          : null,
      );

      await page.locator('.nav-btn[data-nav="history"]').click();
      await waitFor("历史含 A", async () =>
        (await page.locator("#history-list").innerText()).includes("ui-dismiss-a")
          ? true
          : null,
      );
      expect(await page.locator("#history-list").innerText()).toContain("已关闭");
      // 仍未读的 B 不得出现在「已读与已关闭」历史里。
      expect(await page.locator("#history-list").innerText()).not.toContain("ui-dismiss-b");
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "dismiss 失败");
    }
  });

  it("回发反馈 toast 与独立回发 composer", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-reply-card", { sensitivity: "low" });
      await waitFor("卡片可见", async () =>
        (await page.locator(".activity h3").textContent()) === "ui-reply-card"
          ? true
          : null,
      );

      await page.locator('input[aria-label="测试回发文本"]').fill("ui-reply-text");
      await page.locator("form.reply button[type=submit]").click();
      await waitFor("reply toast", async () =>
        (await page.locator("#toast").isVisible()) &&
        (await page.locator("#toast").innerText()).includes("已回发到无工具测试端")
          ? true
          : null,
      );

      await page.locator("#composer-input").fill("ui-standalone-reply");
      await page.locator("#composer-form button[type=submit]").click();
      await waitFor("独立回发入 inbox", async () => {
        const response = await fetch(`${baseUrl}/v1/test-inbox`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        });
        if (!response.ok) return null;
        const body = (await response.json()) as {
          replies: Array<{ text: string }>;
        };
        return body.replies.some((reply) => reply.text === "ui-standalone-reply")
          ? true
          : null;
      });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "回发失败");
    }
  });

  it("详情浮层按纯文本展示不可信 HTML 全文并可直接标已读", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      const payload = '<img data-untrusted-fixture="true" src="invalid" onerror="document.body.dataset.injected=1">';
      await postActivity(baseUrl, payload, { sensitivity: "low" });
      await waitFor("卡片可见", async () =>
        (await page.locator(".activity h3").textContent()) === payload ? true : null,
      );
      expect(await page.locator("[data-untrusted-fixture]").count()).toBe(0);
      await page.locator(".activity h3").click();
      expect(await page.locator("#detail").isVisible()).toBe(true);
      expect(await page.locator("#detail-title").textContent()).toBe(payload);
      expect(await page.locator("#detail-body").textContent()).toBe(`${payload} 正文`);
      expect(await page.locator("[data-untrusted-fixture]").count()).toBe(0);
      await page.locator("#detail-read").click();
      await waitFor("详情关闭且已读", async () =>
        (await page.locator("#detail").isHidden()) &&
        (await page.locator("#empty").isVisible())
          ? true
          : null,
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "详情失败");
    }
  });

  it("可选管理面支持暂停恢复、来源控制与权限配置，锁定后仍可收消息", async () => {
    const { baseUrl, gateway } = await startGateway();
    const page = await openPage(browser, `${baseUrl}/owner`);
    await pairPage(page, baseUrl);
    const companion = await openPage(browser, baseUrl);
    await pairPage(companion, baseUrl);
    const device = gateway.store.listDevices()[1]!;
    const tokenBefore = await companion.evaluate(() => JSON.stringify(localStorage));
    const observation = codexThreadObservation({ source_id: "codex", instance_id: "console-test", host_id: "test-host" },
      { thread: { id: "console-thread", name: "测试任务", status: { type: "idle" } } }, new Date().toISOString());
    gateway.observations.ingest(observation);
    await page.locator('[data-nav="settings"]').click();
    await page.locator("#owner-token").fill(ownerToken);
    await page.locator("#owner-form button[type=submit]").click();
    await waitFor("管理面解锁", async () => page.locator("#owner-panel").isVisible());
    await page.locator('[data-nav="devices"]').click();
    await waitFor("设备卡片", async () => (await page.locator("#devices-list .dev-card").count()) === 2);
    page.on("dialog", (dialog) => void dialog.accept());
    const card = page.locator("#devices-list .dev-card").nth(1);
    await card.getByRole("button", { name: "暂停接入", exact: true }).click();
    await waitFor("暂停生效", async () => card.getByRole("button", { name: "恢复接入", exact: true }).isVisible());
    await waitFor("客户端断开", async () => (await companion.locator("#connection").textContent()) !== "已连接");
    expect(await companion.evaluate(() => JSON.stringify(localStorage))).toBe(tokenBefore);
    await card.getByRole("button", { name: "恢复接入", exact: true }).click();
    await waitFor("原身份恢复", async () => (await companion.locator("#connection").textContent()) === "已连接");
    await card.locator("summary").click();
    await card.getByRole("button", { name: "使用只读权限模板" }).click();
    await card.getByLabel("自定义可见范围").check();
    await card.getByLabel("事项来源：webhook", { exact: true }).check();
    await card.getByRole("button", { name: "保存权限" }).click();
    await waitFor("权限落盘", async () => gateway.store.getDevice(device.id)?.scopes.join() === "activity:view");
    await waitFor("表单刷新", async () => (await card.locator("summary").count()) === 1 && !(await card.locator("details").getAttribute("open")));
    await card.locator("summary").click();
    const sources = page.locator("#managed-sources");
    await sources.getByRole("button", { name: "暂停该来源" }).click();
    await waitFor("来源暂停", async () => sources.getByRole("button", { name: "恢复该来源" }).isVisible());
    expect(gateway.authorization.enabled("source", "codex")).toBe(false);
    await sources.getByRole("button", { name: "恢复该来源" }).click();
    await waitFor("来源恢复", async () => sources.getByRole("button", { name: "暂停该来源" }).isVisible());
    await card.locator("summary").click();
    const evidence = join(process.cwd(), "artifacts", "management-console"); mkdirSync(evidence, { recursive: true });
    await page.locator("#toast").waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1360, height: 1050 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await captureScreenshot(page, { path: join(evidence, `${engine}-desktop.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await captureScreenshot(page, { path: join(evidence, `${engine}-mobile.png`), fullPage: true });
    await page.locator('[data-nav="settings"]').click(); await page.locator("#owner-lock").click();
    expect(await page.locator("#managed-sources").textContent()).toBe("");
    await page.locator('[data-nav="inbox"]').click();
    await postActivity(baseUrl, "Console 锁定后的消息");
    await waitFor("日常收件箱仍可用", async () => (await page.locator("#activities").textContent())?.includes("Console 锁定后的消息"));
  });

  it("owner 解锁后切换 context、查看设备并批准新配对", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, `${baseUrl}/owner`);
    try {
      await pairPage(page, baseUrl);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form button[type=submit]").click();
      await waitFor("owner 面板", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      expect(await page.locator('.nav-btn[data-nav="devices"]').isVisible()).toBe(true);

      await page.locator('#context-seg button[data-context="away"]').click();
      await waitFor("context chip", async () =>
        (await page.locator("#context-chip").innerText()).includes("away") ? true : null,
      );

      // 先等新页面真的拿到六位配对码（pair.request 已到网关），再打开设备页拉取待批准列表；
      // 设备页只在进入视图 / 点刷新 / 批准后才重新拉取，先点设备页会与新页面的配对请求竞态。
      const contextPage = await openPage(browser, baseUrl);
      await waitFor("新页面配对码", async () => {
        const text = await contextPage.locator("#pairing-code").textContent();
        return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
      });
      await page.locator('.nav-btn[data-nav="devices"]').click();
      await waitFor("待批准行", async () =>
        (await page.locator("#pairings-list .row").count()) >= 1 ? true : null,
      );
      // owner 在固定 allowlist 内显式选择逻辑目标；默认 web-surface，这里选 mac-notification 验证被采纳。
      const targetSelect = page.locator("#pairings-list select.pair-target").first();
      expect(await targetSelect.inputValue()).toBe("web-surface");
      await targetSelect.selectOption("mac-notification");
      const quotaChoice = page.locator("#pairings-list .quota-permission input").first();
      expect(await quotaChoice.isChecked()).toBe(false);
      await quotaChoice.check();
      await page.locator("#pairings-list button", { hasText: "批准" }).first().click();
      await waitFor("新设备已连接", async () =>
        (await contextPage.locator("#connection").textContent()) === "已连接"
          ? true
          : null,
      );
      // 批准成功后设备页会重新拉取；等新设备卡片带上 owner 选择的 target 出现。
      await waitFor("设备列表刷新", async () =>
        (await page.locator("#devices-list").innerText()).includes("mac-notification")
          ? true
          : null,
      );
      expect(await page.locator("#pairings-list .row").count()).toBe(0);
      expect(await page.locator("#devices-list").innerText()).toContain("quota:view");
      await contextPage.locator('[data-nav="usage"]').click();
      await waitFor("owner 明确授予用量权限", async () =>
        (await contextPage.locator("#usage-status").textContent())?.includes("网关未配置用量采样"),
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "owner 流程失败");
    }
  });

  it("Widget 可逐个关闭到空并持久化，再逐个开启", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      const switches = page.locator("#desk-widget-toggles button.switch");
      const total = await switches.count();
      expect(total).toBeGreaterThanOrEqual(4);
      for (let index = 0; index < total; index += 1) {
        const button = switches.nth(index);
        if ((await button.getAttribute("aria-pressed")) === "true") await button.click();
      }
      await waitFor("全部关闭", async () =>
        (await page
          .locator('#desk-widget-toggles button.switch[aria-pressed="true"]')
          .count()) === 0
          ? true
          : null,
      );
      await page.locator('.nav-btn[data-nav="desk"]').click();
      expect(await page.locator(".desk-widget").count()).toBe(0);

      // 刷新后「已保存空数组」必须被尊重，不得回落到默认四个组件。
      await page.goto(`${baseUrl}/#/desk`, { waitUntil: "load" });
      await waitFor("重连", async () =>
        (await page.locator("#connection").textContent()) === "已连接" ? true : null,
      );
      await waitFor("仪表盘视图", async () =>
        (await page.locator("#view-desk").isVisible()) ? true : null,
      );
      expect(await page.locator(".desk-widget").count()).toBe(0);

      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#desk-widget-toggles button.switch").first().click();
      await page.locator('.nav-btn[data-nav="desk"]').click();
      await waitFor("一个组件", async () =>
        (await page.locator(".desk-widget").count()) === 1 ? true : null,
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "Widget 开关失败");
    }
  });

  it("皮肤切换与 e-ink 模式并持久化", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      for (const skin of ["paper", "phosphor", "daylight", "console"] as const) {
        await page.locator(`.skin-card[data-skin="${skin}"]`).click();
        expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe(
          skin,
        );
      }
      await page.locator("#eink-toggle").click();
      expect(await page.evaluate(() => document.documentElement.dataset.eink)).toBe(
        "true",
      );
      await page.reload({ waitUntil: "load" });
      await waitFor("reload 已连接", async () =>
        (await page.locator("#connection").textContent()) === "已连接" ? true : null,
      );
      expect(await page.evaluate(() => document.documentElement.dataset.eink)).toBe(
        "true",
      );
      expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe(
        "console",
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "皮肤切换失败");
    }
  });

  it("⌘K 搜索事项与页面并支持键盘操作", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-palette-target", { sensitivity: "low" });
      await postActivity(baseUrl, "ui-palette-other", { sensitivity: "low" });
      await waitFor("收件箱两条", async () =>
        (await page.locator(".activity h3").allTextContents()).length === 2
          ? true
          : null,
      );

      await page.keyboard.press("Control+k");
      await waitFor("搜索浮层打开", async () =>
        (await page.locator("#palette").isVisible()) ? true : null,
      );
      // 空查询列出可跳转页面
      expect(await page.locator("#palette-results .palette-item .label").allTextContents()).toEqual(["收件箱", "仪表盘", "来源任务", "用量", "历史", "消耗", "设置"]);

      await page.locator("#palette-input").fill("palette-target");
      await waitFor("匹配到目标事项", async () =>
        (
          await page.locator("#palette-results .palette-item .label").allTextContents()
        ).includes("ui-palette-target")
          ? true
          : null,
      );
      const labels = await page
        .locator("#palette-results .palette-item .label")
        .allTextContents();
      expect(labels).not.toContain("ui-palette-other");

      await page.keyboard.press("Enter");
      await waitFor("打开详情", async () =>
        (await page.locator("#detail").isVisible()) ? true : null,
      );
      expect(await page.locator("#detail-title").textContent()).toBe(
        "ui-palette-target",
      );

      await page.keyboard.press("Escape");
      expect(await page.locator("#detail").isVisible()).toBe(false);

      await page.keyboard.press("Control+k");
      await page.locator("#palette-input").fill("历史");
      await page.keyboard.press("Enter");
      await waitFor("跳转历史页", async () =>
        (await page.locator("#view-history").isVisible()) ? true : null,
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "⌘K 搜索失败");
    }
  });

  it("移动形态：底部导航、触摸目标与触摸已读", async () => {
    const { baseUrl } = await startGateway();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-mobile", { sensitivity: "low" });
      await waitFor("移动收显", async () =>
        (await page.locator(".activity h3").textContent()) === "ui-mobile" ? true : null,
      );

      const navBox = await page.locator(".nav-btn").first().boundingBox();
      expect(navBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      const targetBox = await page
        .getByRole("button", { name: "标为已读" })
        .boundingBox();
      expect(targetBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);

      await page.getByRole("button", { name: "标为已读" }).tap();
      await waitFor("触摸已读", async () =>
        (await page.locator("#empty").isVisible()) &&
        (await page.locator("#count").textContent()) === "0"
          ? true
          : null,
      );
      await page.locator('.nav-btn[data-nav="desk"]').tap();
      expect(await page.locator(".desk-widget-inbox").innerText()).toContain("0");
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "移动形态失败");
    }
  });

  it("PWA：manifest/SW 可访问且离线时应用壳仍渲染", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl, true);

      const manifest = await fetch(`${baseUrl}/manifest.webmanifest`);
      expect(manifest.status).toBe(200);
      const manifestBody = (await manifest.json()) as { display: string };
      expect(manifestBody.display).toBe("standalone");
      const swResponse = await fetch(`${baseUrl}/sw.js`);
      expect(swResponse.status).toBe(200);

      await page.evaluate(async () => {
        if (!("serviceWorker" in navigator)) throw new Error("无 SW 支持");
        const registration = await navigator.serviceWorker.ready;
        if (registration.active === null) throw new Error("SW 未激活");
      });
      await page.reload({ waitUntil: "load" });
      await waitFor("reload 已连接", async () =>
        (await page.locator("#connection").textContent()) === "已连接" ? true : null,
      );

      const resources = ["/v1/quota", "/v2/usage", "/v2/source-observations", "/v2/sync/snapshot?limit=1"];
      const statuses = await page.evaluate(async ({ paths, token }) => Promise.all(paths.map(async (path) => {
        const response = await fetch(path, { headers: { Authorization: `Bearer ${token}`, "X-Octo-Device-Id": localStorage.getItem("octoooo.deviceId") ?? "" } });
        await response.text(); return response.status;
      })), { paths: resources, token: extraSecrets.at(-1)! });
      expect(statuses).toEqual([200, 200, 200, 200]);
      await page.waitForTimeout(100);
      const cachePaths = await page.evaluate(async () => {
        const paths: string[] = [];
        for (const key of await caches.keys()) {
          for (const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
        }
        return paths;
      });
      expect(cachePaths.some((path) => /^\/v[12]\//.test(path))).toBe(false);

      // Playwright WebKit 在 setOffline(true) 下执行导航/reload 会抛
      // "WebKit encountered an internal error"（自动化层限制，非产品行为）；
      // 离线外壳断言在 Chromium/Firefox 执行，WebKit 只验证 manifest/SW/激活。
      if (engine !== "webkit") {
        await page.context().setOffline(true);
        const offlineResources = await page.evaluate(async (paths) => Promise.all(paths.map(async (path) => {
          try { return (await fetch(path, { headers: { Authorization: "Bearer changed-device-token" } })).ok; }
          catch { return false; }
        })), resources);
        expect(offlineResources).toEqual([false, false, false, false]);
        await page.reload({ waitUntil: "load" });
        await waitFor("离线壳渲染", async () => {
          const conn = await page.locator("#connection").textContent();
          return (await page.locator(".appnav").isVisible()) &&
            conn !== null &&
            conn !== "已连接"
            ? true
            : null;
        });
        await page.context().setOffline(false);
      }
    } catch (error) {
      await page.context().setOffline(false).catch(() => {});
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "PWA 离线失败");
    }
  });

  it(`CORE ${engineLabel} 1.1 来源字段与旧端隐藏`, async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "core-ui-source", { sensitivity: "low" });
      await waitFor("来源事项", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("core-ui-source")
          ? true
          : null,
      );
      await page.locator(".activity h3", { hasText: "core-ui-source" }).click();
      expect(await page.locator("#detail").isVisible()).toBe(true);
      const meta = await page.locator("#detail-meta").innerText();
      expect(meta).toContain("webhook");
      expect(meta).toContain("紧急度");
      expect(meta).toContain("敏感度");
      const shotDir = join(process.cwd(), "test-results/core-daily");
      mkdirSync(shotDir, { recursive: true });
      await captureScreenshot(page, {
        path: join(shotDir, `${engine}-ui-source.png`),
        fullPage: true,
      });
      await page.locator("#detail-close").click();
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE 1.1 来源展示失败");
    }
  });
});
