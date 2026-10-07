import { captureScreenshot } from "./helpers/screenshots.js";
import { pathToFileURL } from "node:url";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserType,
  type Page,
} from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import type { GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { ProviderRegistry } from "../src/providers.js";
import { RoutingService } from "../src/routing.js";
import { Store } from "../src/store.js";
import {
  browserEngineLabel,
  browserLaunchFailure,
  browserSmokeFailure,
  resolveBrowserEngine,
  runBrowserCleanup,
  sanitizeBrowserText,
  type BrowserEngine,
} from "../src/test-support/browser-diagnostics.js";

const sourceToken = "browser-source-token-0123456789ab";
const ownerToken = "browser-owner-token-0123456789abc";
const extraSecrets: string[] = [];
const engine = resolveBrowserEngine();
const engineLabel = browserEngineLabel(engine);
const launchers: Record<BrowserEngine, BrowserType> = {
  chromium,
  firefox,
  webkit,
};

/**
 * playwright-core@1.62.1 types.d.ts：page.route / context.route 不拦截已被
 * Service Worker 接管的请求。仅对 hold / HTTP 故障注入的 context 设
 * serviceWorkers: "block"。PWA/SW 缓存测试保持默认 allow。
 */
const networkInjectionContext = { serviceWorkers: "block" as const };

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

function writeNoTargetInventory(directory: string): string {
  const original = readFileSync(join(process.cwd(), "devices.yaml"), "utf8");
  let next = original;
  for (const id of ["web-surface", "mac-notification", "ntfy-mobile", "activity-inbox"]) {
    const pattern = new RegExp(`(- id: ${id}\\n(?:.*\\n)*?    allowlisted: )true`);
    if (!pattern.test(next)) {
      throw new Error(`devices.yaml 缺少 ${id} allowlisted`);
    }
    next = next.replace(new RegExp(`(- id: ${id}\\n(?:.*\\n)*?    allowlisted: )true`), "$1false");
  }
  const path = join(directory, "no-target-devices.yaml");
  writeFileSync(path, next);
  return path;
}

async function waitFor<T>(
  label: string,
  poll: () => Promise<T | null | undefined | false>,
  timeoutMs = 8_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | null | undefined | false;
  while (Date.now() < deadline) {
    last = await poll();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`等待 ${label} 超时`);
}

async function pageText(page: Page, extras: string[] = []): Promise<string> {
  return sanitizeBrowserText(await page.locator("body").innerText(), allSecrets(extras));
}

async function approvePairing(
  baseUrl: string,
  code: string,
  approval: {
    role?: "surface" | "observer";
    scopes?: string[];
  } = {},
): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/pairings/${code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: approval.role ?? "surface",
      scopes: approval.scopes ?? ["activity:view", "activity:read", "reply:create"],
      target: "web-surface",
    }),
  });
  if (!response.ok) {
    throw new Error(`配对批准失败 HTTP ${String(response.status)}`);
  }
  const granted = (await response.json()) as { token?: string };
  if (typeof granted.token !== "string" || granted.token.length === 0) {
    throw new Error("配对批准未返回 token");
  }
  return granted.token;
}

async function postActivity(
  baseUrl: string,
  title: string,
  fields: Record<string, unknown> = { sensitivity: "low" },
): Promise<{
  activity: { id: string; title: string; status: string; body: string };
  routing: { targets: string[] };
}> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${sourceToken}`,
    "Content-Type": "application/json",
  };
  if (Object.keys(fields).length > 0) {
    headers["Octoooo-Protocol-Version"] = "1.1.0";
  }
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers,
    body: JSON.stringify({ title, body: title, sensitivity: "low", ...fields }),
  });
  if (response.status !== 201) {
    throw new Error(`投递失败 HTTP ${String(response.status)}`);
  }
  return (await response.json()) as {
    activity: { id: string; title: string; status: string; body: string };
    routing: { targets: string[] };
  };
}

async function fetchOwnerActivity(
  baseUrl: string,
  id: string,
): Promise<{ id: string; title: string; status: string; body: string; routing?: { targets: string[] } }> {
  const response = await fetch(`${baseUrl}/v1/owner/activities/${id}`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  if (!response.ok) {
    throw new Error(`owner 详情 HTTP ${String(response.status)}`);
  }
  const body = (await response.json()) as {
    activity: { id: string; title: string; status: string; body: string };
  };
  return body.activity;
}

async function waitForPairingCode(page: Page): Promise<string> {
  return waitFor("配对码", async () => {
    const text = await page.locator("#pairing-code").textContent();
    return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
  });
}

async function waitForConnected(page: Page, label = "已连接"): Promise<void> {
  await waitFor(label, async () =>
    (await page.locator("#connection").textContent()) === "已连接" ? true : null,
  );
}

async function waitForTitle(page: Page, title: string, label = "Activity 可见"): Promise<void> {
  await waitFor(label, async () =>
    (await page.locator(".activity h3").allTextContents()).includes(title) ? true : null,
  );
}

async function waitForEmpty(page: Page, label = "已读消失"): Promise<void> {
  await waitFor(label, async () =>
    (await page.locator("#empty").isVisible()) &&
    (await page.locator("#count").textContent()) === "0"
      ? true
      : null,
  );
}

async function closeDetailOverlay(page: Page): Promise<void> {
  const detail = page.locator("#detail");
  if (await detail.isHidden()) return;
  await page.locator("#detail-close").click();
  await waitFor("关闭详情", async () => ((await detail.isHidden()) ? true : null));
}

async function waitInboxScopeOn(page: Page, scope: "device" | "owner"): Promise<void> {
  const id = scope === "owner" ? "#inbox-scope-owner" : "#inbox-scope-device";
  await waitFor(`收件箱范围 ${scope}`, async () =>
    (await page.locator(id).getAttribute("class"))?.includes("on") ? true : null,
  );
}

async function waitDetailStatusEquals(page: Page, status: string, label = `详情状态 ${status}`): Promise<void> {
  await waitFor(label, async () => {
    if (!(await page.locator("#detail").isVisible())) return null;
    if ((await page.locator("#detail").getAttribute("data-activity-status")) !== status) return null;
    const node = page.locator("#detail-status");
    if ((await node.count()) === 0) return null;
    return (await node.innerText()) === status ? true : null;
  });
}

const ownerActivityDetailPath =
  /^\/v1\/owner\/activities\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isOwnerActivityDetailUrl(url: URL): boolean {
  return ownerActivityDetailPath.test(url.pathname);
}

async function holdOwnerActivityGets(page: Page): Promise<{
  held: Array<{ url: string; method: string; status: number; release: () => void }>;
  waitHeld: (count: number) => Promise<void>;
  release: (index: number) => void;
  releaseAll: () => void;
  unroute: () => Promise<void>;
}> {
  const held: Array<{ url: string; method: string; status: number; release: () => void }> = [];
  await page.route(isOwnerActivityDetailUrl, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    await new Promise<void>((resolve) => {
      held.push({
        url: route.request().url(),
        method: route.request().method(),
        status: response.status(),
        release: resolve,
      });
    });
    await route.fulfill({ response });
  });
  const releaseAll = () => {
    for (const item of held) item.release();
  };
  return {
    held,
    waitHeld: async (count) => {
      await waitFor(`owner 详情 GET 已捕获 ${String(count)}`, async () =>
        held.length >= count &&
        held.every(
          (item) =>
            item.method === "GET" &&
            ownerActivityDetailPath.test(new URL(item.url).pathname),
        )
          ? true
          : null,
      );
    },
    release: (index) => {
      held[index]?.release();
    },
    releaseAll,
    unroute: async () => {
      releaseAll();
      await page.unroute(isOwnerActivityDetailUrl);
    },
  };
}

async function assertUnapprovedHidesActivity(page: Page, baseUrl: string): Promise<void> {
  await postActivity(baseUrl, "unapproved-hidden");
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    const titles = await page.locator(".activity h3").allTextContents();
    if (titles.includes("unapproved-hidden")) {
      throw new Error("未批准连接不应收到 Activity");
    }
    expect(await page.locator("#pairing").isHidden()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe(`真实 ${engineLabel} Web Surface`, () => {
  let browser: Browser;
  const gateways: Gateway[] = [];
  const directories: string[] = [];
  const contexts: BrowserContext[] = [];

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
          ...contexts.splice(0).map((context) => () => context.close()),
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

  it(`${engineLabel} 加载产品页面完成配对、收显、reply、read、reload 与 reconnect`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    let issuedToken = "";

    try {
      await page.goto(address.url, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      const deviceId = await page.locator("#device-id").textContent();
      expect(deviceId).toMatch(/^web-/);
      expect(await page.locator("#secure-context").textContent()).toBe("是");

      issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitForConnected(page);

      await postActivity(address.url, "browser-visible");
      await waitFor("Activity 可见", async () =>
        (await page.locator(".activity h3").textContent()) === "browser-visible"
          ? true
          : null,
      );

      await page.locator('input[aria-label="测试回发文本"]').fill("browser-reply");
      await page.locator("form.reply button[type=submit]").click();
      const inbox = await waitFor("test-inbox", async () => {
        const response = await fetch(`${address.url}/v1/test-inbox`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        });
        if (!response.ok) return null;
        const body = (await response.json()) as { replies?: Array<{ text?: string }> };
        return body.replies?.[0]?.text === "browser-reply" ? body : null;
      });
      expect(inbox.replies?.[0]?.text).toBe("browser-reply");

      await page.getByRole("button", { name: "标为已读" }).click();
      await waitFor("已读消失", async () =>
        (await page.locator("#empty").isVisible()) &&
        (await page.locator("#count").textContent()) === "0"
          ? true
          : null,
      );

      await postActivity(address.url, "browser-reload");
      await waitFor("reload 前可见", async () =>
        (await page.locator(".activity h3").textContent()) === "browser-reload"
          ? true
          : null,
      );

      await page.reload({ waitUntil: "load" });
      await waitFor("reload 后复用身份", async () =>
        (await page.locator("#connection").textContent()) === "已连接"
          ? true
          : null,
      );
      expect(await page.locator("#device-id").textContent()).toBe(deviceId);
      expect(await page.locator("#pairing").isHidden()).toBe(true);
      await waitFor("reload 后仍可见", async () =>
        (await page.locator(".activity h3").textContent()) === "browser-reload"
          ? true
          : null,
      );

      const port = address.port;
      const titlesBefore = await page.locator(".activity h3").allTextContents();
      expect(titlesBefore).toEqual(["browser-reload"]);
      const previous = gateway.activities
        .list()
        .find((activity) => activity.title === "browser-reload");
      expect(previous).toBeDefined();
      if (previous === undefined) {
        throw new Error("离线前缺少 browser-reload");
      }

      await gateway.stop();
      const gatewayIndex = gateways.indexOf(gateway);
      if (gatewayIndex >= 0) gateways.splice(gatewayIndex, 1);
      await waitFor(
        "断开",
        async () =>
          (await page.locator("#connection").textContent())?.includes("断开")
            ? true
            : null,
      );

      let changedId = "";
      const offlineStore = new Store(config.databasePath);
      try {
        const journal = new EventJournal(offlineStore, config.eventLogPath);
        const activities = new ActivityService(
          offlineStore,
          journal,
          ProviderRegistry.fromFile(config.providerInventoryPath),
        );
        const routing = new RoutingService(
          offlineStore,
          journal,
          ProviderRegistry.fromFile(config.providerInventoryPath),
        );
        activities.markRead(previous.id, "offline-test");
        const created = activities.create({
          title: "browser-offline-changed",
          body: "offline-authoritative-change",
          sourceId: "webhook",
          // 显式 low：缺省 high 会在弱认证设备遮蔽标题，本用例断言 DOM 标题可见
          sensitivity: "low",
        });
        changedId = created.activity.id;
        const decision = routing.decide(created.activity);
        expect(decision.targets).toContain(`device:${deviceId ?? ""}`);
        expect(routing.why(created.activity)?.targets).toContain(`device:${deviceId ?? ""}`);
      } finally {
        offlineStore.close();
      }

      const restarted = new Gateway({ ...config, port });
      gateways.push(restarted);
      await restarted.start();
      await waitFor(
        "重连",
        async () =>
          (await page.locator("#connection").textContent()) === "已连接"
            ? true
            : null,
        20_000,
      );
      const titlesAfter = await waitFor(
        "reconnect sync changed DOM",
        async () => {
          const titles = await page.locator(".activity h3").allTextContents();
          return titles.includes("browser-offline-changed") &&
            !titles.includes("browser-reload")
            ? titles
            : null;
        },
        20_000,
      );
      expect(titlesAfter).not.toEqual(titlesBefore);
      expect(titlesAfter).toContain("browser-offline-changed");
      expect(titlesAfter).not.toContain("browser-reload");
      expect(titlesAfter).not.toContain("有更新");
      expect(changedId.length).toBeGreaterThan(0);
      expect(
        await page.locator(`article.activity[data-activity-id="${changedId}"]`).count(),
      ).toBe(1);
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "browser smoke 失败");
    }
  });

  it(`${engineLabel} 未批准前不收显 Activity`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-unapproved-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(address.url, { waitUntil: "load" });
      await waitForPairingCode(page);
      await assertUnapprovedHidesActivity(page, address.url);
      expect(await page.locator("#connection").textContent()).toBe("等待 owner 批准");
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "未批准可见性失败");
    }
  });

  it("强制覆盖 randomUUID 不可用时仍能生成 ID 并进入配对", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-fallback-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    await context.addInitScript(`
      try {
        Object.defineProperty(crypto, "randomUUID", {
          value: undefined,
          configurable: true,
          writable: true,
        });
      } catch (error) {}
      try {
        Object.defineProperty(Crypto.prototype, "randomUUID", {
          value: undefined,
          configurable: true,
        });
      } catch (error) {}
    `);
    const page = await context.newPage();
    try {
      await page.goto(address.url, { waitUntil: "load" });
      const deviceId = await waitFor("fallback device id", async () => {
        const text = await page.locator("#device-id").textContent();
        return text !== null && text.startsWith("web-") ? text : null;
      });
      expect(deviceId).toMatch(/^web-[0-9a-f]{24}$/);
      const code = await waitFor("fallback 配对码", async () => {
        const text = await page.locator("#pairing-code").textContent();
        return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
      });
      const issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitFor("fallback 已连接", async () =>
        (await page.locator("#connection").textContent()) === "已连接"
          ? true
          : null,
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "fallback 失败");
    }
  });

  it(`revoke 后 ${engineLabel} 删除旧 token、重新配对并恢复收显`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-revoke-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    let issuedToken = "";
    try {
      await page.goto(address.url, { waitUntil: "load" });
      const firstCode = await waitFor("首次配对码", async () => {
        const text = await page.locator("#pairing-code").textContent();
        return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
      });
      const deviceId = await page.locator("#device-id").textContent();
      expect(deviceId).toMatch(/^web-/);
      issuedToken = await approvePairing(address.url, firstCode);
      extraSecrets.push(issuedToken);
      await waitFor("revoke 前已连接", async () =>
        (await page.locator("#connection").textContent()) === "已连接" ? true : null,
      );
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBe(
        issuedToken,
      );

      const revoked = await fetch(`${address.url}/v1/devices/${deviceId ?? ""}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(revoked.status).toBe(200);

      const nextCode = await waitFor(
        "revoke 后新配对码",
        async () => {
          const pairingHidden = await page.locator("#pairing").isHidden();
          const connection = await page.locator("#connection").textContent();
          const text = await page.locator("#pairing-code").textContent();
          if (pairingHidden) return null;
          if (connection !== "等待 owner 批准") return null;
          return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
        },
        20_000,
      );
      expect(nextCode).toMatch(/^[0-9]{6}$/);
      expect(await page.locator("#device-id").textContent()).toBe(deviceId);
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBeNull();
      expect(await page.locator("#last-error").textContent()).toContain("设备认证已失效");
      const rawBody = await page.locator("body").innerText();
      if (rawBody.includes(issuedToken)) {
        throw new Error("页面文本含有设备 token");
      }
      const visible = sanitizeBrowserText(rawBody, allSecrets([issuedToken]));
      expect(visible).toContain("等待 owner 批准");
      expect(visible).toContain("[redacted]");

      const reissued = await approvePairing(address.url, nextCode);
      extraSecrets.push(reissued);
      await waitForConnected(page, "revoke 后重新配对");
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBe(
        reissued,
      );
      expect(await page.locator("#device-id").textContent()).toBe(deviceId);
      await postActivity(address.url, "browser-repaired");
      await waitForTitle(page, "browser-repaired", "重新配对后可见");
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "revoke 配对失败");
    }
  });

  it(`${engineLabel} 双独立 context 在线已读 ≤2000ms，离线恢复后旧卡片消失`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-dual-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    contexts.push(contextA, contextB);
    const pageA = await contextA.newPage();
    let pageB = await contextB.newPage();
    const issued: string[] = [];
    try {
      await pageA.goto(address.url, { waitUntil: "load" });
      await pageB.goto(address.url, { waitUntil: "load" });
      const codeA = await waitForPairingCode(pageA);
      const codeB = await waitForPairingCode(pageB);
      issued.push(await approvePairing(address.url, codeA));
      issued.push(await approvePairing(address.url, codeB));
      extraSecrets.push(...issued);
      await waitForConnected(pageA, "context A 已连接");
      await waitForConnected(pageB, "context B 已连接");

      await postActivity(address.url, "dual-online");
      await waitForTitle(pageA, "dual-online", "context A 收显");
      await waitForTitle(pageB, "dual-online", "context B 收显");

      const startedAt = performance.now();
      await pageA.getByRole("button", { name: "标为已读" }).click();
      await waitForEmpty(pageA, "context A 在线已读");
      await waitForEmpty(pageB, "context B 在线已读");
      expect(performance.now() - startedAt).toBeLessThanOrEqual(2_000);

      await postActivity(address.url, "dual-offline");
      await waitForTitle(pageA, "dual-offline", "离线前 A 可见");
      await waitForTitle(pageB, "dual-offline", "离线前 B 可见");

      const storageB = await contextB.storageState();
      await contextB.close();
      const contextIndex = contexts.indexOf(contextB);
      if (contextIndex >= 0) contexts.splice(contextIndex, 1);

      await pageA.getByRole("button", { name: "标为已读" }).click();
      await waitForEmpty(pageA, "离线期间 A 已读");

      const restored = await browser.newContext({ storageState: storageB });
      contexts.push(restored);
      pageB = await restored.newPage();
      await pageB.goto(address.url, { waitUntil: "load" });
      await waitForConnected(pageB, "离线恢复已连接");
      await waitForEmpty(pageB, "恢复后旧卡片消失");
      expect(await pageB.locator(".activity h3").allTextContents()).not.toContain("dual-offline");
    } catch (error) {
      const diagnostic = [
        await pageText(pageA, issued).catch(() => "无法读取页面 A"),
        await pageText(pageB, issued).catch(() => "无法读取页面 B"),
      ].join("\n");
      throw browserSmokeFailure(error, diagnostic, allSecrets(issued), "双 context 收敛失败");
    }
  });

  it(`${engineLabel} 断线时三入口动作不静默：反馈可见、卡片不变、输入保留、详情不关`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-unsent-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    let issuedToken = "";
    const unsentText = "连接断开，操作未提交";
    const listReplyInput = page.locator('input[aria-label="测试回发文本"]');
    const hideToast = async (): Promise<void> => {
      await page.evaluate(() => {
        const node = document.querySelector("#toast");
        if (node instanceof HTMLElement) node.hidden = true;
      });
    };
    const clickExpectingUnsent = async (
      label: string,
      click: () => Promise<void>,
    ): Promise<void> => {
      await hideToast();
      await click();
      await waitFor(label, async () =>
        (await page.locator("#toast").isVisible()) &&
        (await page.locator("#toast").innerText()).includes(unsentText)
          ? true
          : null,
      );
      expect(await page.locator("#last-error").textContent()).toContain(unsentText);
    };
    const expectCardUnchanged = async (): Promise<void> => {
      expect(await page.locator(".activity h3").allTextContents()).toEqual(["unsent-card"]);
      expect(await page.locator("#count").textContent()).toBe("1");
    };

    try {
      await page.goto(address.url, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitForConnected(page);
      await postActivity(address.url, "unsent-card");
      await waitForTitle(page, "unsent-card", "断线前可见");

      const port = address.port;
      await gateway.stop();
      const gatewayIndex = gateways.indexOf(gateway);
      if (gatewayIndex >= 0) gateways.splice(gatewayIndex, 1);
      await waitFor("断开", async () =>
        (await page.locator("#connection").textContent())?.includes("断开") ? true : null,
      );

      // 入口 1：列表卡片按钮（标为已读 / 关闭 / 行内回发）
      expect(await listReplyInput.isEnabled()).toBe(true);
      await listReplyInput.fill("unsent-list-reply");
      await clickExpectingUnsent("列表标已读失败反馈", () =>
        page.getByRole("button", { name: "标为已读" }).click(),
      );
      await expectCardUnchanged();
      expect(await listReplyInput.inputValue()).toBe("unsent-list-reply");
      await clickExpectingUnsent("列表回发失败反馈", () =>
        page.locator("form.reply button[type=submit]").click(),
      );
      expect(await listReplyInput.inputValue()).toBe("unsent-list-reply");
      await clickExpectingUnsent("列表关闭失败反馈", () =>
        page.locator(".activity").getByRole("button", { name: "关闭", exact: true }).click(),
      );
      await expectCardUnchanged();

      // 入口 2：详情浮层（回发 / 标为已读 / 关闭），失败后浮层保持打开
      await page.locator(".activity h3").click();
      expect(await page.locator("#detail").isVisible()).toBe(true);
      expect(await page.locator("#detail-reply-input").isEnabled()).toBe(true);
      expect(await page.locator("#detail-read").isEnabled()).toBe(true);
      expect(await page.locator("#detail-dismiss").isEnabled()).toBe(true);
      await page.locator("#detail-reply-input").fill("unsent-detail-reply");
      await clickExpectingUnsent("详情回发失败反馈", () =>
        page.locator("#detail-reply-form button[type=submit]").click(),
      );
      expect(await page.locator("#detail-reply-input").inputValue()).toBe("unsent-detail-reply");
      expect(await page.locator("#detail").isVisible()).toBe(true);
      await clickExpectingUnsent("详情标已读失败反馈", () =>
        page.locator("#detail-read").click(),
      );
      expect(await page.locator("#detail").isVisible()).toBe(true);
      await clickExpectingUnsent("详情关闭失败反馈", () =>
        page.locator("#detail-dismiss").click(),
      );
      expect(await page.locator("#detail").isVisible()).toBe(true);
      await expectCardUnchanged();
      await page.locator("#detail-close").click();
      await waitFor("详情手动关闭", async () =>
        (await page.locator("#detail").isHidden()) ? true : null,
      );

      // 入口 3：独立回发 composer
      expect(await page.locator("#composer-input").isEnabled()).toBe(true);
      await page.locator("#composer-input").fill("unsent-composer");
      await clickExpectingUnsent("独立回发失败反馈", () =>
        page.locator("#composer-form button[type=submit]").click(),
      );
      expect(await page.locator("#composer-input").inputValue()).toBe("unsent-composer");

      // 重启网关：重连后保留的输入可直接重试，已读重试后卡片按权威状态消失
      const restarted = new Gateway({ ...config, port });
      gateways.push(restarted);
      await restarted.start();
      await waitFor(
        "重连",
        async () =>
          (await page.locator("#connection").textContent()) === "已连接" ? true : null,
        20_000,
      );
      await waitForTitle(page, "unsent-card", "重连后卡片仍在");
      await page.locator("#composer-form button[type=submit]").click();
      await waitFor("独立回发重试入 test-inbox", async () => {
        const response = await fetch(`${address.url}/v1/test-inbox`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        });
        if (!response.ok) return null;
        const body = (await response.json()) as { replies?: Array<{ text?: string }> };
        return body.replies?.some((reply) => reply.text === "unsent-composer") ? true : null;
      });
      // 输入在收到 reply.accepted 后才清空（request_id 对账），需等待 WS 回执
      await waitFor("reply.accepted 清空 composer 输入", async () =>
        (await page.locator("#composer-input").inputValue()) === "" ? true : null,
      );
      await page.getByRole("button", { name: "标为已读" }).click();
      await waitForEmpty(page, "重连后重试已读");
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "断线反馈失败");
    }
  });

  it(`${engineLabel} 稳定 error.code 清 token 并展示 close reason，即使文案已变`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-auth-code-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    await context.addInitScript(`(() => {
      const Original = window.WebSocket;
      window.WebSocket = new Proxy(Original, {
        construct(target, args) {
          const socket = Reflect.construct(target, args);
          const current = window.__octoTestSockets;
          window.__octoTestSockets = Array.isArray(current) ? current.concat(socket) : [socket];
          return socket;
        },
      });
    })()`);
    const page = await context.newPage();
    let issuedToken = "";
    try {
      await page.goto(address.url, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitForConnected(page);
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBe(
        issuedToken,
      );

      await page.evaluate(`(() => {
        const sockets = window.__octoTestSockets;
        const socket = sockets[sockets.length - 1];
        socket.dispatchEvent(new MessageEvent("message", {
          data: JSON.stringify({
            type: "error",
            error: "未来文案不应再被精确匹配",
            code: "auth_failed",
          }),
        }));
      })()`);
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBeNull();

      await page.evaluate(`(() => {
        const sockets = window.__octoTestSockets;
        const socket = sockets[sockets.length - 1];
        socket.dispatchEvent(new CloseEvent("close", {
          code: 4401,
          reason: "可见关闭原因-auth",
          wasClean: true,
        }));
      })()`);
      expect(await page.locator("#last-error").textContent()).toContain("可见关闭原因-auth");
      expect(await page.locator("#connection").textContent()).toContain("可见关闭原因-auth");

      await page.evaluate(() => {
        localStorage.setItem("octoooo.deviceToken", "stale-for-revoked-code");
      });
      extraSecrets.push("stale-for-revoked-code");
      await page.evaluate(`(() => {
        const sockets = window.__octoTestSockets;
        const socket = sockets[sockets.length - 1];
        socket.dispatchEvent(new MessageEvent("message", {
          data: JSON.stringify({
            type: "error",
            error: "另一套未来文案",
            code: "device_revoked",
          }),
        }));
      })()`);
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBeNull();
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "稳定 code 清 token 失败");
    }
  });

  it(`${engineLabel} renderInbox 重绘保留行内回发草稿，移除卡片后不复活，成功回发进 test-inbox`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-draft-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    let issuedToken = "";
    try {
      await page.goto(address.url, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitForConnected(page);

      await postActivity(address.url, "draft-keep");
      await waitForTitle(page, "draft-keep");
      const keepCard = page.locator("article.activity").filter({ hasText: "draft-keep" });
      const keepInput = keepCard.locator('input[aria-label="测试回发文本"]');
      await keepInput.fill("inline-draft-keep");

      await postActivity(address.url, "draft-other");
      await waitForTitle(page, "draft-other", "另一 Activity 触发 activity.created 重绘");
      expect(await keepInput.inputValue()).toBe("inline-draft-keep");

      await postActivity(address.url, "draft-updated");
      await waitForTitle(page, "draft-updated", "第三 Activity 可见");
      const updatedCard = page.locator("article.activity").filter({ hasText: "draft-updated" });
      await updatedCard.getByRole("button", { name: "关闭", exact: true }).click();
      await waitFor("另一 Activity 的 activity.updated 重绘", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("draft-updated")
          ? null
          : true,
      );
      expect(await keepInput.inputValue()).toBe("inline-draft-keep");

      await keepCard.getByRole("button", { name: "标为已读" }).click();
      await waitFor("draft-keep 已移除", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("draft-keep")
          ? null
          : true,
      );
      const remainingValues = await page
        .locator('input[aria-label="测试回发文本"]')
        .evaluateAll((nodes) => nodes.map((node) => ("value" in node ? String(node.value) : "")));
      expect(remainingValues).not.toContain("inline-draft-keep");

      const otherCard = page.locator("article.activity").filter({ hasText: "draft-other" });
      const otherInput = otherCard.locator('input[aria-label="测试回发文本"]');
      await otherInput.fill("draft-reply-ok");
      await otherCard.locator("form.reply button[type=submit]").click();
      await waitFor("草稿回发入 test-inbox", async () => {
        const response = await fetch(`${address.url}/v1/test-inbox`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        });
        if (!response.ok) return null;
        const body = (await response.json()) as { replies?: Array<{ text?: string }> };
        return body.replies?.some((reply) => reply.text === "draft-reply-ok") ? true : null;
      });
      // 输入在收到 reply.accepted 后才清空（request_id 对账），需等待 WS 回执
      await waitFor("reply.accepted 清空行内输入", async () =>
        (await otherInput.inputValue()) === "" ? true : null,
      );
      const replyEvent = gateway.store.listEvents().find((event) => event.type === "reply.received");
      expect(replyEvent?.security.side_effect_allowed).toBe(false);
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "行内草稿保留失败");
    }
  });

  it(`${engineLabel} 1.0 帧仍工作，未知键不崩，source.id 可展示，acknowledged 不等于已读`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-browser-s5-fields-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    await context.addInitScript(`(() => {
      const Original = window.WebSocket;
      window.WebSocket = new Proxy(Original, {
        construct(target, args) {
          const socket = Reflect.construct(target, args);
          const current = window.__octoTestSockets;
          window.__octoTestSockets = Array.isArray(current) ? current.concat(socket) : [socket];
          return socket;
        },
      });
    })()`);
    const page = await context.newPage();
    let issuedToken = "";
    try {
      await page.goto(address.url, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      issuedToken = await approvePairing(address.url, code);
      extraSecrets.push(issuedToken);
      await waitForConnected(page);

      await postActivity(address.url, "legacy-frame");
      await waitForTitle(page, "legacy-frame", "1.0 帧可见");
      expect(await page.locator("#empty").isHidden()).toBe(true);

      await page.evaluate(`(() => {
        const sockets = window.__octoTestSockets;
        const socket = sockets[sockets.length - 1];
        socket.dispatchEvent(new MessageEvent("message", {
          data: JSON.stringify({
            type: "activity.created",
            activity: {
              schema_version: "1.1.0",
              id: "00000000-0000-4000-8000-0000000000aa",
              title: "new-fields",
              body: "1.1 body",
              status: "unread",
              created_at: new Date().toISOString(),
              correlation_id: "00000000-0000-4000-8000-0000000000bb",
              source: { id: "webhook", kind: "source" },
              urgency: "critical",
              unknown_future_key: { nested: true },
              deliveries: [{
                surface_id: "ntfy-mobile",
                status: "acknowledged",
                updated_at: new Date().toISOString(),
                acknowledged_at: new Date().toISOString(),
              }],
            },
          }),
        }));
      })()`);
      await waitForTitle(page, "new-fields", "新字段不打崩");
      expect(await page.locator(".activity h3").allTextContents()).toContain("new-fields");
      await page.locator(".activity h3", { hasText: "new-fields" }).click();
      expect(await page.locator("#detail").isVisible()).toBe(true);
      expect(await page.locator("#detail-title").textContent()).toBe("new-fields");
      expect(await page.locator("#detail-meta").innerText()).toContain("webhook");
      expect(await page.locator("#detail-meta").innerText()).toContain("unread");
      await page.locator("#detail-close").click();
    } catch (error) {
      const diagnostic = await pageText(page, [issuedToken]).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets([issuedToken]), "S5 最小消费者失败");
    }
  });

  function coreShot(name: string): string {
    const directory = join(process.cwd(), "test-results/core-daily");
    mkdirSync(directory, { recursive: true });
    return join(directory, `${engine}-${name}.png`);
  }

  it(`CORE ${engineLabel} owner 查阅与锁定`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      const code = await waitForPairingCode(page);
      extraSecrets.push(await approvePairing(address.url, code));
      await waitForConnected(page);
      await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: "dnd" }),
      });
      await postActivity(address.url, "core-owner-hidden");
      await waitFor("设备侧空", async () =>
        (await page.locator("#empty").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitForTitle(page, "core-owner-hidden", "owner 全部可见");
      await waitFor("context chip dnd", async () =>
        (await page.locator("#context-chip").textContent())?.includes("dnd") ? true : null,
      );
      expect(
        await page.locator('#context-seg button[data-context="dnd"]').getAttribute("class"),
      ).toContain("on");
      await page.locator(".activity h3", { hasText: "core-owner-hidden" }).click();
      await waitFor("owner 详情 HTTP 渲染", async () => {
        const visible = await page.locator("#detail").isVisible();
        const body = await page.locator("#detail-body").textContent();
        return visible && body !== null && body.includes("core-owner-hidden") ? true : null;
      });
      expect(await page.locator("#detail").isVisible()).toBe(true);
      expect(await page.locator("#detail-body").textContent()).toContain("core-owner-hidden");
      expect(await page.locator("article.activity button.primary").isDisabled()).toBe(false);
      await captureScreenshot(page, { path: coreShot("owner-detail"), fullPage: true });
      await page.locator("#detail-close").click();
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-lock").click();
      await waitFor("已锁定", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      expect(await page.locator("#detail-body").textContent()).not.toContain("core-owner-hidden");
      expect(await page.locator("#context-chip").textContent()).toBe("");
      expect(await page.locator("#context-chip").getAttribute("data-context")).toBeNull();
      expect(await page.locator("#context-seg button.on").count()).toBe(0);
      const lockedSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              activityCount: number;
              hasToken: boolean;
              detailBody: string;
              unlocked: boolean;
              context: string;
              contextChipText: string;
              contextSegOn: string[];
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(lockedSnap).not.toBeNull();
      expect(lockedSnap?.unlocked).toBe(false);
      expect(lockedSnap?.hasToken).toBe(false);
      expect(lockedSnap?.activityCount).toBe(0);
      expect(lockedSnap?.detailBody).not.toContain("core-owner-hidden");
      expect(lockedSnap?.context).toBe("");
      expect(lockedSnap?.contextChipText).toBe("");
      expect(lockedSnap?.contextSegOn ?? []).toEqual([]);
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      expect(await page.locator("#inbox-scope-device").getAttribute("class")).toContain("on");
      await waitFor("锁定后回到本设备", async () =>
        (await page.locator("#empty").isVisible()) ? true : null,
      );
      expect(await page.locator(".activity h3").allTextContents()).not.toContain(
        "core-owner-hidden",
      );
      await captureScreenshot(page, { path: coreShot("owner-lock"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 查阅失败");
    }
  });

  it(`CORE ${engineLabel} owner 锁定清空隐藏 Desk 且草稿不跨域`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-desk-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      await postActivity(address.url, "core-shared-draft", { sensitivity: "low" });
      await waitForTitle(page, "core-shared-draft", "设备可见共享事项");
      await page
        .locator("#activities article.activity", { hasText: "core-shared-draft" })
        .locator("form.reply input")
        .fill("DEVICE-DRAFT-KEEP");
      await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: "dnd" }),
      });
      await postActivity(address.url, "core-owner-desk-hidden");
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitForTitle(page, "core-shared-draft", "owner 可见共享");
      await waitForTitle(page, "core-owner-desk-hidden", "owner 可见隐藏");
      await page
        .locator("#activities article.activity", { hasText: "core-shared-draft" })
        .locator("form.reply input")
        .fill("OWNER-DRAFT-SECRET");
      await page
        .locator("#activities article.activity", { hasText: "core-owner-desk-hidden" })
        .locator("form.reply input")
        .fill("OWNER-HIDDEN-DRAFT");
      await page.locator('.nav-btn[data-nav="devices"]').click();
      await waitFor("devices 列表", async () =>
        (await page.locator("#devices-list .dev-card").count()) > 0 ? true : null,
      );
      expect(await page.locator("#devices-list").textContent()).not.toBe("");
      await page.locator('.nav-btn[data-nav="desk"]').click();
      await waitFor("Desk 显示 owner context", async () =>
        (await page.locator("#desk-grid").textContent())?.includes("dnd") ? true : null,
      );
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-lock").click();
      await waitFor("已锁定", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      expect(await page.locator("#view-desk").isHidden()).toBe(true);
      expect(await page.locator("#desk-grid").textContent()).not.toContain("dnd");
      expect(await page.locator("#context-chip").textContent()).toBe("");
      expect(await page.locator("#context-chip").getAttribute("data-context")).toBeNull();
      expect(await page.locator("#devices-list").textContent()).toBe("");
      expect(await page.locator("#detail-body").textContent()).not.toContain("core-owner-desk-hidden");
      const lockedSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              unlocked: boolean;
              hasToken: boolean;
              activityCount: number;
              ownerDraftCount: number;
              context: string;
              deskText: string;
              devicesText: string;
              contextChipText: string;
              contextChipAttr: string;
              contextSegOn: string[];
              inboxScope: string;
              activityDrafts: Array<{ scope: string; status: string; draft: string }>;
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(lockedSnap?.unlocked).toBe(false);
      expect(lockedSnap?.hasToken).toBe(false);
      expect(lockedSnap?.activityCount).toBe(0);
      expect(lockedSnap?.ownerDraftCount).toBe(0);
      expect(lockedSnap?.context).toBe("");
      expect(lockedSnap?.deskText).not.toContain("dnd");
      expect(lockedSnap?.devicesText).toBe("");
      expect(lockedSnap?.contextChipText).toBe("");
      expect(lockedSnap?.contextChipAttr).toBe("");
      expect(lockedSnap?.contextSegOn ?? []).toEqual([]);
      expect(lockedSnap?.inboxScope).toBe("device");
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await waitForTitle(page, "core-shared-draft", "锁定后设备共享仍在");
      expect(await page.locator(".activity h3").allTextContents()).not.toContain(
        "core-owner-desk-hidden",
      );
      const deviceCard = page.locator("#activities article.activity", {
        hasText: "core-shared-draft",
      });
      expect(await deviceCard.getAttribute("data-inbox-scope")).toBe("device");
      expect(await deviceCard.getAttribute("data-activity-status")).toBeNull();
      expect(await deviceCard.locator("form.reply input").inputValue()).toBe("DEVICE-DRAFT-KEEP");
      expect(await deviceCard.locator("form.reply input").inputValue()).not.toContain("OWNER-");
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner Desk/草稿锁定失败");
    }
  });

  it(`CORE ${engineLabel} owner 锁定丢弃在途特权响应`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-inflight-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext(networkInjectionContext);
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: "dnd" }),
      });
      await postActivity(address.url, "core-inflight-secret");
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitForTitle(page, "core-inflight-secret", "owner 列表可见");
      await waitFor("context chip dnd", async () =>
        (await page.locator("#context-chip").textContent())?.includes("dnd") ? true : null,
      );
      let releaseHeld: (() => void) | undefined;
      const held = new Promise<void>((resolve) => {
        releaseHeld = resolve;
      });
      let failContext = false;
      const heldHits: Array<{ url: string; method: string }> = [];
      await page.route("**/v1/owner/activities/**", async (route) => {
        heldHits.push({ url: route.request().url(), method: route.request().method() });
        await held;
        await route.continue();
      });
      await page.route("**/v1/test-inbox**", async (route) => {
        heldHits.push({ url: route.request().url(), method: route.request().method() });
        await held;
        await route.continue();
      });
      await page.route("**/v1/devices**", async (route) => {
        heldHits.push({ url: route.request().url(), method: route.request().method() });
        await held;
        await route.continue();
      });
      await page.route("**/v1/context**", async (route) => {
        heldHits.push({ url: route.request().url(), method: route.request().method() });
        await held;
        if (failContext) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "synthetic-context" }),
          });
          return;
        }
        await route.continue();
      });
      await page.locator(".activity h3", { hasText: "core-inflight-secret" }).click();
      await waitFor("在途详情 GET 已拦截且 overlay 未打开", async () =>
        heldHits.some((item) => /\/v1\/owner\/activities\/[0-9a-f-]{36}/i.test(item.url)) &&
        (await page.locator("#detail").isHidden())
          ? true
          : null,
      );
      await page.locator('.nav-btn[data-nav="replies"]').click();
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator('#context-seg button[data-context="away"]').click();
      await page.locator("#owner-lock").click();
      await waitFor("已锁定", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      releaseHeld?.();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const snap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              activityCount: number;
              replyCount: number;
              deviceCount: number;
              hasToken: boolean;
              unlocked: boolean;
              detailBody: string;
              repliesText: string;
              devicesText: string;
              context: string;
              contextChipText: string;
              contextSegOn: string[];
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(snap).not.toBeNull();
      expect(snap?.unlocked).toBe(false);
      expect(snap?.hasToken).toBe(false);
      expect(snap?.activityCount).toBe(0);
      expect(snap?.replyCount).toBe(0);
      expect(snap?.deviceCount).toBe(0);
      expect(snap?.detailBody).not.toContain("core-inflight-secret");
      expect(snap?.repliesText).not.toContain("core-inflight-secret");
      expect(snap?.context).toBe("");
      expect(snap?.contextChipText).toBe("");
      expect(snap?.contextSegOn ?? []).toEqual([]);
      expect(await page.locator("#detail-body").textContent()).not.toContain("core-inflight-secret");
      expect(await page.locator("#context-chip").textContent()).toBe("");
      expect(await page.locator("#context-seg button.on").count()).toBe(0);

      await page.unroute("**/v1/context**");
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("再次解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      let releaseFail: (() => void) | undefined;
      const heldFail = new Promise<void>((resolve) => {
        releaseFail = resolve;
      });
      failContext = true;
      await page.route("**/v1/context**", async (route) => {
        await heldFail;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "synthetic-context" }),
        });
      });
      await page.locator('#context-seg button[data-context="home"]').click();
      await page.locator("#owner-lock").click();
      await waitFor("失败在途后锁定", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      releaseFail?.();
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(await page.locator("#context-chip").textContent()).toBe("");
      expect(await page.locator("#context-seg button.on").count()).toBe(0);
      const failSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              unlocked: boolean;
              context: string;
              contextChipText: string;
              contextSegOn: string[];
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(failSnap?.unlocked).toBe(false);
      expect(failSnap?.context).toBe("");
      expect(failSnap?.contextChipText).toBe("");
      expect(failSnap?.contextSegOn ?? []).toEqual([]);

      await page.unroute("**/v1/context**");
      await page.unroute("**/v1/owner/activities/**");
      await page.unroute("**/v1/test-inbox**");
      await page.unroute("**/v1/devices**");
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("401 前再次解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      const unauthorizedHits: Array<{ url: string; status: number }> = [];
      await page.route("**/v1/owner/activities**", async (route) => {
        unauthorizedHits.push({ url: route.request().url(), status: 401 });
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthorized" }),
        });
      });
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitFor("401 后锁定", async () => {
        if (!unauthorizedHits.some((item) => item.status === 401)) return null;
        const snapshot = await page.evaluate(() => {
          const snap = (
            window as unknown as {
              __octoOwnerSnapshot?: () => {
                unlocked: boolean;
                hasToken: boolean;
                activityCount: number;
              };
            }
          ).__octoOwnerSnapshot?.();
          return snap ?? null;
        });
        if (!snapshot || snapshot.unlocked !== false || snapshot.hasToken !== false) return null;
        return true;
      });
      expect(unauthorizedHits.some((item) => item.status === 401 && item.url.includes("/v1/owner/activities"))).toBe(
        true,
      );
      expect(await page.locator("#view-inbox").isHidden()).toBe(false);
      expect(await page.locator("#view-settings").isHidden()).toBe(true);
      expect(await page.locator("#context-chip").textContent()).toBe("");
      expect(await page.locator("#desk-grid").textContent()).not.toContain("dnd");
      const unauthorizedSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              unlocked: boolean;
              hasToken: boolean;
              activityCount: number;
              context: string;
              deskText: string;
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(unauthorizedSnap?.unlocked).toBe(false);
      expect(unauthorizedSnap?.hasToken).toBe(false);
      expect(unauthorizedSnap?.activityCount).toBe(0);
      expect(unauthorizedSnap?.context).toBe("");
      expect(unauthorizedSnap?.deskText ?? "").not.toContain("dnd");
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await waitFor("settings 锁定行", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      expect(await page.locator("#owner-panel").isHidden()).toBe(true);
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 在途锁定失败");
    }
  });

  it(`CORE ${engineLabel} hello 协商拒绝未知协议且保留凭证`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-hello-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    await context.addInitScript(`(() => {
      window.__octoHelloMode = sessionStorage.getItem("octoHelloMode") || "legacy";
      window.__octoOutbound = [];
      const Original = window.WebSocket;
      window.WebSocket = new Proxy(Original, {
        construct(target, args) {
          const socket = Reflect.construct(target, args);
          const send = socket.send.bind(socket);
          socket.send = function (data) {
            try { window.__octoOutbound.push(String(data)); } catch {}
            return send(data);
          };
          socket.addEventListener("message", (event) => {
            try {
              const parsed = JSON.parse(String(event.data));
              if (!parsed || parsed.type !== "hello" || window.__octoHelloMode === "live") return;
              const rewritten =
                window.__octoHelloMode === "legacy"
                  ? { type: "hello", protocol_version: "1.0.0", authentication: ["pair.request", "auth"] }
                  : window.__octoHelloMode === "unknown"
                    ? {
                        type: "hello",
                        protocol_version: "9.9.9",
                        authentication: ["pair.request", "auth"],
                        capabilities: ["device_profile"],
                        activity_schema: "9.9.9",
                        event_schema: "9.9.9",
                      }
                    : {
                        type: "hello",
                        protocol_version: "1.1.0",
                        authentication: ["pair.request", "auth"],
                        capabilities: ["device_profile"],
                      };
              if (JSON.stringify(parsed) === JSON.stringify(rewritten)) return;
              event.stopImmediatePropagation();
              socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(rewritten) }));
            } catch {}
          }, true);
          return socket;
        },
      });
    })()`);
    const page = await context.newPage();
    try {
      await page.goto(address.url, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      const tokenAfterLegacy = await page.evaluate(() =>
        localStorage.getItem("octoooo.deviceToken"),
      );
      expect(typeof tokenAfterLegacy).toBe("string");
      expect(tokenAfterLegacy && tokenAfterLegacy.length > 0).toBe(true);
      const outboundLegacy = await page.evaluate(
        () => (window as unknown as { __octoOutbound: string[] }).__octoOutbound,
      );
      expect(outboundLegacy.some((item) => item.includes('"type":"pair.request"'))).toBe(true);
      expect(outboundLegacy.some((item) => item.includes('"protocol_version":"1.1.0"'))).toBe(
        false,
      );

      await page.evaluate(() => {
        sessionStorage.setItem("octoHelloMode", "unknown");
        (window as unknown as { __octoHelloMode: string }).__octoHelloMode = "unknown";
        (window as unknown as { __octoOutbound: string[] }).__octoOutbound = [];
      });
      await page.reload({ waitUntil: "load" });
      await waitFor("未知协议提示", async () =>
        (await page.locator("#connection").textContent())?.includes("协议不受支持") ? true : null,
      );
      const tokenAfterUnknown = await page.evaluate(() =>
        localStorage.getItem("octoooo.deviceToken"),
      );
      expect(tokenAfterUnknown).toBe(tokenAfterLegacy);
      const outboundUnknown = await page.evaluate(
        () => (window as unknown as { __octoOutbound: string[] }).__octoOutbound,
      );
      expect(outboundUnknown.some((item) => item.includes('"type":"auth"'))).toBe(false);
      expect(outboundUnknown.some((item) => item.includes('"type":"pair.request"'))).toBe(false);

      await page.evaluate(() => {
        sessionStorage.setItem("octoHelloMode", "incomplete");
        (window as unknown as { __octoHelloMode: string }).__octoHelloMode = "incomplete";
        (window as unknown as { __octoOutbound: string[] }).__octoOutbound = [];
      });
      await page.reload({ waitUntil: "load" });
      await waitFor("不完整 hello 提示", async () =>
        (await page.locator("#connection").textContent())?.includes("协议不受支持") ? true : null,
      );
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBe(
        tokenAfterLegacy,
      );

      await page.evaluate(() => {
        sessionStorage.setItem("octoHelloMode", "live");
        (window as unknown as { __octoHelloMode: string }).__octoHelloMode = "live";
        (window as unknown as { __octoOutbound: string[] }).__octoOutbound = [];
      });
      await page.reload({ waitUntil: "load" });
      await waitForConnected(page, "1.1 重连升级");
      const outboundUpgrade = await page.evaluate(
        () => (window as unknown as { __octoOutbound: string[] }).__octoOutbound,
      );
      expect(outboundUpgrade.some((item) => item.includes('"type":"auth"'))).toBe(true);
      expect(outboundUpgrade.some((item) => item.includes('"protocol_version":"1.1.0"'))).toBe(
        true,
      );
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBe(
        tokenAfterLegacy,
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE hello 协商失败");
    }
  });

  it(`CORE ${engineLabel} 两端读态收敛`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-dual-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    contexts.push(contextA, contextB);
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    try {
      await pageA.goto(address.url, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(pageA)));
      await waitForConnected(pageA);
      await pageB.goto(address.url, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(pageB)));
      await waitForConnected(pageB);
      await postActivity(address.url, "core-dual-read");
      await waitForTitle(pageA, "core-dual-read");
      await waitForTitle(pageB, "core-dual-read");
      await pageA.locator("article.activity button.primary", { hasText: "标为已读" }).click();
      await waitForEmpty(pageA, "A 已读消失");
      await waitForEmpty(pageB, "B 读态收敛");
      await captureScreenshot(pageA, { path: coreShot("dual-read-a"), fullPage: true });
      await captureScreenshot(pageB, { path: coreShot("dual-read-b"), fullPage: true });
    } catch (error) {
      const diagnostic = `${await pageText(pageA).catch(() => "")}\n${await pageText(pageB).catch(() => "")}`;
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE 两端读态失败");
    }
  });

  it(`CORE ${engineLabel} high 弱端公开文案`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-high-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(address.url, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      await postActivity(address.url, "core-high-secret", { sensitivity: "high" });
      await waitForTitle(page, "有敏感事项", "high 公开标题");
      expect(await page.locator(".activity").innerText()).not.toContain("core-high-secret");
      await captureScreenshot(page, { path: coreShot("high-privacy"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE high 隐私失败");
    }
  });

  it(`CORE ${engineLabel} 重连与离线提示`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-offline-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(address.url, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      await postActivity(address.url, "core-offline-keep");
      await waitForTitle(page, "core-offline-keep");
      await gateway.stop();
      const index = gateways.indexOf(gateway);
      if (index >= 0) gateways.splice(index, 1);
      await waitFor("离线", async () =>
        (await page.locator("#connection").textContent())?.includes("断开") ? true : null,
      );
      await page.locator("article.activity button.primary", { hasText: "标为已读" }).click();
      await waitFor("离线提示", async () =>
        (await page.locator("#toast").isVisible()) &&
        (await page.locator("#toast").innerText()).includes("连接断开")
          ? true
          : null,
      );
      expect(await page.locator("#toast").innerText()).toContain("操作未提交");
      expect(await page.locator("#last-error").textContent()).toContain("连接断开");
      expect(await page.locator(".activity h3").allTextContents()).toContain("core-offline-keep");
      await captureScreenshot(page, { path: coreShot("offline"), fullPage: true });
      const restarted = new Gateway({ ...isolatedConfig(directory), port: address.port });
      gateways.push(restarted);
      await restarted.start();
      await waitForConnected(page, "重连");
      await waitForTitle(page, "core-offline-keep", "重连后仍可见");
      await captureScreenshot(page, { path: coreShot("reconnect"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE 离线/重连失败");
    }
  });

  it(`CORE ${engineLabel} owner 全部列表显示 status 与 failed delivery`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-status-"));
    directories.push(directory);
    const callbackSecret = "browser-callback-secret-012345";
    const config = isolatedConfig(directory);
    config.callback = {
      baseUrl: "http://127.0.0.1:0",
      secret: callbackSecret,
    };
    config.ntfy = {
      serverUrl: "https://ntfy.sh",
      topic: "core-fail-topic",
      callbackBaseUrl: "http://127.0.0.1:0",
      callbackSecret,
    };
    const gateway = new Gateway(config, {
      fetch: async () => new Response("synthetic-ntfy-fail", { status: 503 }),
    });
    gateways.push(gateway);
    const address = await gateway.start();
    if (config.callback !== null) config.callback.baseUrl = address.url;
    if (config.ntfy !== null) config.ntfy.callbackBaseUrl = address.url;
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);

      async function setContext(mode: "home" | "away" | "dnd") {
        const response = await fetch(`${address.url}/v1/context`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ context: mode }),
        });
        if (!response.ok) throw new Error(`context ${mode} HTTP ${String(response.status)}`);
      }

      await setContext("dnd");
      await postActivity(address.url, "core-owner-dnd");
      await setContext("away");
      await postActivity(address.url, "core-owner-failed");
      await setContext("home");
      await postActivity(address.url, "core-owner-read");
      await postActivity(address.url, "core-owner-dismissed");
      await waitForTitle(page, "core-owner-read", "本设备可见 home 项");
      await waitForTitle(page, "core-owner-dismissed", "本设备可见关闭项");
      expect(await page.locator("article.activity .unread-dot").count()).toBeGreaterThan(0);
      expect(await page.locator("article.activity[data-activity-status]").count()).toBe(0);

      await page.locator("article.activity", { hasText: "core-owner-read" }).locator("button.primary").click();
      await waitFor("已读从本设备消失", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("core-owner-read")
          ? null
          : true,
      );
      await page.locator("article.activity", { hasText: "core-owner-dismissed" }).locator("button.danger").click();
      await waitFor("关闭从本设备消失", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("core-owner-dismissed")
          ? null
          : true,
      );

      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitForTitle(page, "core-owner-dnd", "owner 可见 dnd/无目标");
      await waitForTitle(page, "core-owner-failed", "owner 可见失败项");
      await waitForTitle(page, "core-owner-read", "owner 可见已读");
      await waitForTitle(page, "core-owner-dismissed", "owner 可见已关闭");

      const dndCard = page.locator("article.activity", { hasText: "core-owner-dnd" });
      expect(await dndCard.getAttribute("data-activity-status")).toBe("unread");
      expect(await dndCard.locator(".unread-dot").count()).toBe(0);
      expect(await dndCard.locator(".badge", { hasText: "unread" }).count()).toBeGreaterThan(0);
      expect(await dndCard.locator(".badge.bad").count()).toBe(0);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
          writeText: async (value: string) => { document.documentElement.dataset.copiedCorrelation = value; },
        } });
      });
      await dndCard.locator("h3").click();
      await page.locator("#detail").waitFor({ state: "visible" });
      const correlation = await page.locator("#detail-meta dd").first().innerText();
      await page.locator("#detail-copy-id").click();
      expect(await page.evaluate(() => document.documentElement.dataset.copiedCorrelation)).toBe(correlation);
      await page.keyboard.press("Escape");


      const failedCard = page.locator("article.activity", { hasText: "core-owner-failed" });
      expect(await failedCard.getAttribute("data-activity-status")).toBe("unread");
      expect(await failedCard.locator(".badge.bad").innerText()).toContain("ntfy-mobile: failed");

      const readCard = page.locator("article.activity", { hasText: "core-owner-read" });
      expect(await readCard.getAttribute("data-activity-status")).toBe("read");
      expect(await readCard.locator(".badge", { hasText: "read" }).count()).toBeGreaterThan(0);

      const dismissedCard = page.locator("article.activity", { hasText: "core-owner-dismissed" });
      expect(await dismissedCard.getAttribute("data-activity-status")).toBe("dismissed");
      expect(await dismissedCard.locator(".badge", { hasText: "dismissed" }).count()).toBeGreaterThan(0);

      await page.locator("#inbox-scope-device").click();
      await waitFor("回到本设备", async () =>
        (await page.locator("#inbox-scope-device").getAttribute("class"))?.includes("on")
          ? true
          : null,
      );
      expect(await page.locator(".activity h3").allTextContents()).not.toContain("core-owner-dnd");
      expect(await page.locator(".activity h3").allTextContents()).not.toContain("core-owner-failed");
      expect(await page.locator("article.activity[data-activity-status]").count()).toBe(0);
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 列表状态失败");
    }
  });

  it(`CORE ${engineLabel} owner 无路由 read/dismiss 后列表与详情回读权威状态`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-action-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();

    async function setContext(mode: "home" | "away" | "dnd") {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: mode }),
      });
      if (!response.ok) throw new Error(`context ${mode} HTTP ${String(response.status)}`);
    }

    async function showOwnerInbox() {
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-device").click();
      await waitInboxScopeOn(page, "device");
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
    }

    async function waitOwnerStatus(title: string, status: string, body: string) {
      const card = page.locator("#activities article.activity", { hasText: title });
      await waitFor(`${title} ${status}`, async () =>
        (await card.getAttribute("data-activity-status")) === status ? true : null,
      );
      expect(await card.locator(".badge", { hasText: status }).count()).toBeGreaterThan(0);
      expect(await card.locator("h3").innerText()).toContain(title);
      expect(await card.locator(".activity-body").innerText()).toContain(body);
      expect(await card.innerText()).not.toContain("有更新");
    }

    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      const queryDeviceId = await page.locator("#device-id").textContent();
      const queryGrant = await fetch(`${address.url}/v1/owner/devices/${queryDeviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true }),
      });
      expect(queryGrant.status).toBe(200);
      await page.reload();
      await waitForConnected(page);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");

      await setContext("dnd");
      const dndRead = await postActivity(address.url, "core-dnd-list-read", {
        sensitivity: "low",
        body: "core-dnd-list-read-body",
      });
      expect(dndRead.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-list-read", "owner 可见 dnd 已读项");
      const dndReadCard = page.locator("#activities article.activity", { hasText: "core-dnd-list-read" });
      expect(await dndReadCard.getAttribute("data-activity-status")).toBe("unread");
      await dndReadCard.getByRole("button", { name: "标为已读", exact: true }).click();
      await waitOwnerStatus("core-dnd-list-read", "read", "core-dnd-list-read-body");
      expect((await fetchOwnerActivity(address.url, dndRead.activity.id)).status).toBe("read");
      expect((await fetchOwnerActivity(address.url, dndRead.activity.id)).body).toBe("core-dnd-list-read-body");

      const dndDetailRead = await postActivity(address.url, "core-dnd-detail-read", {
        sensitivity: "low",
        body: "core-dnd-detail-read-body",
      });
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-detail-read", "owner 可见 dnd 详情已读项");
      await page.locator(".activity h3", { hasText: "core-dnd-detail-read" }).click();
      await waitFor("dnd 详情已读 HTTP 渲染", async () =>
        (await page.locator("#detail").isVisible()) &&
        (await page.locator("#detail-body").textContent())?.includes("core-dnd-detail-read-body")
          ? true
          : null,
      );
      await page.locator("#detail-read").click();
      await waitDetailStatusEquals(page, "read", "详情权威 read");
      expect(await page.locator("#detail-body").textContent()).toContain("core-dnd-detail-read-body");
      expect(await page.locator("#detail-body").textContent()).not.toContain("有更新");
      await waitOwnerStatus("core-dnd-detail-read", "read", "core-dnd-detail-read-body");
      expect((await fetchOwnerActivity(address.url, dndDetailRead.activity.id)).status).toBe("read");
      await closeDetailOverlay(page);

      const dndDetail = await postActivity(address.url, "core-dnd-detail-dismiss", {
        sensitivity: "low",
        body: "core-dnd-detail-dismiss-body",
      });
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-detail-dismiss", "owner 可见 dnd 详情项");
      await page.locator(".activity h3", { hasText: "core-dnd-detail-dismiss" }).click();
      await waitFor("dnd 详情 HTTP 渲染", async () =>
        (await page.locator("#detail").isVisible()) &&
        (await page.locator("#detail-body").textContent())?.includes("core-dnd-detail-dismiss-body")
          ? true
          : null,
      );
      await page.locator("#detail-dismiss").click();
      await waitDetailStatusEquals(page, "dismissed", "详情权威 dismissed");
      expect(await page.locator("#detail-body").textContent()).toContain("core-dnd-detail-dismiss-body");
      expect(await page.locator("#detail-body").textContent()).not.toContain("有更新");
      await waitOwnerStatus("core-dnd-detail-dismiss", "dismissed", "core-dnd-detail-dismiss-body");
      expect((await fetchOwnerActivity(address.url, dndDetail.activity.id)).status).toBe("dismissed");
      await closeDetailOverlay(page);

      const silent = await postActivity(address.url, "core-silent-list-dismiss", {
        sensitivity: "low",
        body: "core-silent-list-dismiss-body",
        presentation_request: "silent",
      });
      expect(silent.routing.targets).toEqual(["channel:activity-inbox"]);
      await showOwnerInbox();
      await waitForTitle(page, "core-silent-list-dismiss", "owner 可见无设备目标项");
      await page
        .locator("#activities article.activity", { hasText: "core-silent-list-dismiss" })
        .getByRole("button", { name: "关闭", exact: true })
        .click();
      await waitOwnerStatus("core-silent-list-dismiss", "dismissed", "core-silent-list-dismiss-body");
      expect((await fetchOwnerActivity(address.url, silent.activity.id)).status).toBe("dismissed");

      await setContext("home");
      const historyItem = await postActivity(address.url, "core-history-list-dismiss", {
        sensitivity: "low",
        body: "core-history-list-dismiss-body",
      });
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-device").click();
      await waitInboxScopeOn(page, "device");
      await waitForTitle(page, "core-history-list-dismiss", "本设备可见历史原项");
      await page
        .locator("#activities article.activity", { hasText: "core-history-list-dismiss" })
        .getByRole("button", { name: "标为已读", exact: true })
        .click();
      await waitFor("历史项离开本设备", async () =>
        (await page.locator(".activity h3").allTextContents()).includes("core-history-list-dismiss")
          ? null
          : true,
      );
      expect((await fetchOwnerActivity(address.url, historyItem.activity.id)).status).toBe("read");
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
      await waitForTitle(page, "core-history-list-dismiss", "owner 找回已读历史");
      await waitOwnerStatus("core-history-list-dismiss", "read", "core-history-list-dismiss-body");
      await page
        .locator("#activities article.activity", { hasText: "core-history-list-dismiss" })
        .getByRole("button", { name: "关闭", exact: true })
        .click();
      await waitOwnerStatus("core-history-list-dismiss", "dismissed", "core-history-list-dismiss-body");
      expect((await fetchOwnerActivity(address.url, historyItem.activity.id)).status).toBe("dismissed");
      await captureScreenshot(page, { path: coreShot("owner-action-readback"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 动作回读失败");
    }
  });

  it(`CORE ${engineLabel} owner 动作回读不被 WS 列表刷新作废`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-ws-race-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext(networkInjectionContext);
    contexts.push(context);
    const page = await context.newPage();

    async function setContext(mode: "home" | "away" | "dnd") {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: mode }),
      });
      if (!response.ok) throw new Error(`context ${mode} HTTP ${String(response.status)}`);
    }

    async function waitOwnerCard(title: string, status: string): Promise<void> {
      const card = page.locator("#activities article.activity", { hasText: title });
      await waitFor(`${title} 列表 ${status}`, async () =>
        (await card.getAttribute("data-activity-status")) === status ? true : null,
      );
    }

    async function showOwnerInbox() {
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-device").click();
      await waitInboxScopeOn(page, "device");
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
    }

    async function openOwnerDetail(title: string, body: string): Promise<void> {
      await page.locator(".activity h3", { hasText: title }).click();
      await waitFor(`${title} 详情渲染`, async () =>
        (await page.locator("#detail").isVisible()) &&
        (await page.locator("#detail-body").textContent())?.includes(body)
          ? true
          : null,
      );
      await waitDetailStatusEquals(page, "unread", `${title} 详情初始 unread`);
    }

    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      const queryDeviceId = await page.locator("#device-id").textContent();
      const queryGrant = await fetch(`${address.url}/v1/owner/devices/${queryDeviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true }),
      });
      expect(queryGrant.status).toBe(200);
      await page.reload();
      await waitForConnected(page);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");

      await setContext("dnd");
      const readA = await postActivity(address.url, "core-ws-read-a", {
        sensitivity: "low",
        body: "core-ws-read-a-body",
      });
      expect(readA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-read-a", "owner 可见 dnd 竞态已读项");
      await setContext("home");
      await openOwnerDetail("core-ws-read-a", "core-ws-read-a-body");
      const readHold = await holdOwnerActivityGets(page);
      try {
        await page.locator("#detail-read").click();
        await readHold.waitHeld(1);
        expect(readHold.held[0]?.method).toBe("GET");
        expect(readHold.held[0]?.status).toBe(200);
        const readB = await postActivity(address.url, "core-ws-read-b", {
          sensitivity: "low",
          body: "core-ws-read-b-body",
        });
        expect(readB.routing.targets.some((target) => target.startsWith("device:"))).toBe(true);
        await waitForTitle(page, "core-ws-read-b", "WS 列表刷新已纳入 B");
        await waitOwnerCard("core-ws-read-a", "read");
        expect(await page.locator("#detail-status").innerText()).toBe("unread");
        expect(await page.locator("#detail").getAttribute("data-activity-status")).toBe("unread");
        expect((await fetchOwnerActivity(address.url, readA.activity.id)).status).toBe("read");
        readHold.release(0);
        await waitDetailStatusEquals(page, "read", "WS 刷新后详情回读 read");
        expect(await page.locator("#detail-body").textContent()).toContain("core-ws-read-a-body");
        await waitOwnerCard("core-ws-read-a", "read");
        expect((await fetchOwnerActivity(address.url, readA.activity.id)).status).toBe("read");
      } finally {
        await readHold.unroute();
      }
      await closeDetailOverlay(page);

      await setContext("dnd");
      const dismissA = await postActivity(address.url, "core-ws-dismiss-a", {
        sensitivity: "low",
        body: "core-ws-dismiss-a-body",
      });
      expect(dismissA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-dismiss-a", "owner 可见 dnd 竞态关闭项");
      await setContext("home");
      await openOwnerDetail("core-ws-dismiss-a", "core-ws-dismiss-a-body");
      const dismissHold = await holdOwnerActivityGets(page);
      try {
        await page.locator("#detail-dismiss").click();
        await dismissHold.waitHeld(1);
        const dismissB = await postActivity(address.url, "core-ws-dismiss-b", {
          sensitivity: "low",
          body: "core-ws-dismiss-b-body",
        });
        expect(dismissB.routing.targets.some((target) => target.startsWith("device:"))).toBe(true);
        await waitForTitle(page, "core-ws-dismiss-b", "WS 列表刷新已纳入 dismiss B");
        await waitOwnerCard("core-ws-dismiss-a", "dismissed");
        expect(await page.locator("#detail-status").innerText()).toBe("unread");
        expect(await page.locator("#detail").getAttribute("data-activity-status")).toBe("unread");
        expect((await fetchOwnerActivity(address.url, dismissA.activity.id)).status).toBe("dismissed");
        dismissHold.release(0);
        await waitDetailStatusEquals(page, "dismissed", "WS 刷新后详情回读 dismissed");
        expect(await page.locator("#detail-body").textContent()).toContain("core-ws-dismiss-a-body");
        await waitOwnerCard("core-ws-dismiss-a", "dismissed");
        expect((await fetchOwnerActivity(address.url, dismissA.activity.id)).status).toBe("dismissed");
      } finally {
        await dismissHold.unroute();
      }
      await closeDetailOverlay(page);

      await setContext("dnd");
      const late = await postActivity(address.url, "core-ws-late-action", {
        sensitivity: "low",
        body: "core-ws-late-action-body",
      });
      expect(late.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-late-action", "连续动作项可见");
      await openOwnerDetail("core-ws-late-action", "core-ws-late-action-body");
      const lateHold = await holdOwnerActivityGets(page);
      try {
        await page.locator("#detail-read").click();
        await lateHold.waitHeld(1);
        await page.locator("#detail-dismiss").click();
        await lateHold.waitHeld(2);
        expect((await fetchOwnerActivity(address.url, late.activity.id)).status).toBe("dismissed");
        expect(await page.locator("#detail-status").innerText()).toBe("unread");
        expect(await page.locator("#detail").getAttribute("data-activity-status")).toBe("unread");
        await waitOwnerCard("core-ws-late-action", "dismissed");
        lateHold.release(0);
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(await page.locator("#detail-status").innerText()).toBe("unread");
        expect(await page.locator("#detail").getAttribute("data-activity-status")).toBe("unread");
        await waitOwnerCard("core-ws-late-action", "dismissed");
        lateHold.release(1);
        await waitDetailStatusEquals(page, "dismissed", "新动作回读覆盖旧 read");
        await waitOwnerCard("core-ws-late-action", "dismissed");
        expect((await fetchOwnerActivity(address.url, late.activity.id)).status).toBe("dismissed");
      } finally {
        await lateHold.unroute();
      }
      await closeDetailOverlay(page);

      await setContext("dnd");
      const switchA = await postActivity(address.url, "core-ws-switch-a", {
        sensitivity: "low",
        body: "core-ws-switch-a-body",
      });
      const switchC = await postActivity(address.url, "core-ws-switch-c", {
        sensitivity: "low",
        body: "core-ws-switch-c-body",
      });
      expect(switchA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      expect(switchC.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-switch-a", "切换详情 A 可见");
      await waitForTitle(page, "core-ws-switch-c", "切换详情 C 可见");
      await waitOwnerCard("core-ws-switch-a", "unread");
      await waitOwnerCard("core-ws-switch-c", "unread");
      await openOwnerDetail("core-ws-switch-a", "core-ws-switch-a-body");
      const switchHold = await holdOwnerActivityGets(page);
      try {
        await page.locator("#detail-read").click();
        await switchHold.waitHeld(1);
        await closeDetailOverlay(page);
        await page.locator(".activity h3", { hasText: "core-ws-switch-c" }).click();
        await switchHold.waitHeld(2);
        switchHold.release(0);
        await waitOwnerCard("core-ws-switch-a", "read");
        await waitOwnerCard("core-ws-switch-c", "unread");
        expect(await page.locator("#detail-body").textContent()).not.toContain("core-ws-switch-a-body");
        expect(await page.locator("#detail").getAttribute("data-activity-status")).not.toBe("read");
        switchHold.release(1);
        await waitFor("详情切换为 C", async () =>
          (await page.locator("#detail").isVisible()) &&
          (await page.locator("#detail-body").textContent())?.includes("core-ws-switch-c-body")
            ? true
            : null,
        );
        await waitDetailStatusEquals(page, "unread", "新详情保持 unread");
        expect(await page.locator("#detail-body").textContent()).not.toContain("core-ws-switch-a-body");
        await waitOwnerCard("core-ws-switch-a", "read");
        await waitOwnerCard("core-ws-switch-c", "unread");
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-switch-a" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("read");
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-switch-c" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("unread");
        expect((await fetchOwnerActivity(address.url, switchA.activity.id)).status).toBe("read");
        expect((await fetchOwnerActivity(address.url, switchC.activity.id)).status).toBe("unread");
      } finally {
        await switchHold.unroute();
      }
      await closeDetailOverlay(page);

      await setContext("dnd");
      const concA = await postActivity(address.url, "core-ws-conc-a", {
        sensitivity: "low",
        body: "core-ws-conc-a-body",
      });
      const concC = await postActivity(address.url, "core-ws-conc-c", {
        sensitivity: "low",
        body: "core-ws-conc-c-body",
      });
      expect(concA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      expect(concC.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-conc-a", "并发 A 可见");
      await waitForTitle(page, "core-ws-conc-c", "并发 C 可见");
      await waitOwnerCard("core-ws-conc-a", "unread");
      await waitOwnerCard("core-ws-conc-c", "unread");
      const concHold = await holdOwnerActivityGets(page);
      try {
        await page
          .locator("#activities article.activity", { hasText: "core-ws-conc-a" })
          .getByRole("button", { name: "标为已读", exact: true })
          .click();
        await concHold.waitHeld(1);
        await page
          .locator("#activities article.activity", { hasText: "core-ws-conc-c" })
          .getByRole("button", { name: "关闭", exact: true })
          .click();
        await concHold.waitHeld(2);
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-conc-a" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("read");
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-conc-c" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("dismissed");
        expect((await fetchOwnerActivity(address.url, concA.activity.id)).status).toBe("read");
        expect((await fetchOwnerActivity(address.url, concC.activity.id)).status).toBe("dismissed");
        concHold.release(0);
        await waitOwnerCard("core-ws-conc-a", "read");
        await waitOwnerCard("core-ws-conc-c", "dismissed");
        concHold.release(1);
        await waitOwnerCard("core-ws-conc-c", "dismissed");
        await waitOwnerCard("core-ws-conc-a", "read");
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-conc-a" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("read");
        expect(
          await page.locator("#activities article.activity", { hasText: "core-ws-conc-c" }).getAttribute(
            "data-activity-status",
          ),
        ).toBe("dismissed");
        expect((await fetchOwnerActivity(address.url, concA.activity.id)).status).toBe("read");
        expect((await fetchOwnerActivity(address.url, concC.activity.id)).status).toBe("dismissed");
      } finally {
        await concHold.unroute();
      }

      await setContext("dnd");
      const lockA = await postActivity(address.url, "core-ws-lock-a", {
        sensitivity: "low",
        body: "core-ws-lock-a-body",
      });
      expect(lockA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-ws-lock-a", "锁定竞态项可见");
      await setContext("home");
      const lockHold = await holdOwnerActivityGets(page);
      try {
        await page
          .locator("#activities article.activity", { hasText: "core-ws-lock-a" })
          .getByRole("button", { name: "标为已读", exact: true })
          .click();
        await lockHold.waitHeld(1);
        await postActivity(address.url, "core-ws-lock-b", {
          sensitivity: "low",
          body: "core-ws-lock-b-body",
        });
        await waitForTitle(page, "core-ws-lock-b", "锁定前列表刷新完成");
        await page.locator('.nav-btn[data-nav="settings"]').click();
        await page.locator("#owner-lock").click();
        await waitFor("途中锁定", async () =>
          (await page.locator("#owner-lock-row").isVisible()) ? true : null,
        );
        await page.locator("#owner-token").fill(ownerToken);
        await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
        await waitFor("换会话后解锁", async () =>
          (await page.locator("#owner-panel").isVisible()) ? true : null,
        );
        lockHold.release(0);
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(await page.locator("#detail-body").textContent()).not.toContain("core-ws-lock-a-body");
        expect(await page.locator("#detail").isHidden()).toBe(true);
        const relockedSnap = await page.evaluate(() => {
          const snapshot = (
            window as unknown as {
              __octoOwnerSnapshot?: () => {
                unlocked: boolean;
                hasToken: boolean;
                detailBody: string;
              };
            }
          ).__octoOwnerSnapshot?.();
          return snapshot ?? null;
        });
        expect(relockedSnap?.unlocked).toBe(true);
        expect(relockedSnap?.hasToken).toBe(true);
        expect(relockedSnap?.detailBody ?? "").not.toContain("core-ws-lock-a-body");
        expect((await fetchOwnerActivity(address.url, lockA.activity.id)).status).toBe("read");
      } finally {
        await lockHold.unroute();
      }

      await captureScreenshot(page, { path: coreShot("owner-action-readback-race"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner WS 回读竞态失败");
    }
  });

  it(`CORE ${engineLabel} owner 初始详情 GET 不覆盖已完成动作回读`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-init-race-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext(networkInjectionContext);
    contexts.push(context);
    const page = await context.newPage();

    async function setContext(mode: "home" | "away" | "dnd") {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: mode }),
      });
      if (!response.ok) throw new Error(`context ${mode} HTTP ${String(response.status)}`);
    }

    async function showOwnerInbox() {
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-device").click();
      await waitInboxScopeOn(page, "device");
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
    }

    async function waitOwnerStatus(title: string, status: string, body: string) {
      const card = page.locator("#activities article.activity", { hasText: title });
      await waitFor(`${title} ${status}`, async () =>
        (await card.getAttribute("data-activity-status")) === status ? true : null,
      );
      expect(await card.locator(".badge", { hasText: status }).count()).toBeGreaterThan(0);
      expect(await card.locator("h3").innerText()).toContain(title);
      expect(await card.locator(".activity-body").innerText()).toContain(body);
      expect(await card.innerText()).not.toContain("有更新");
    }

    async function expectCurrentDetail(title: string, status: string, body: string) {
      await waitDetailStatusEquals(page, status, `${title} 详情 ${status}`);
      expect(await page.locator("#detail-title").innerText()).toContain(title);
      expect(await page.locator("#detail-body").textContent()).toContain(body);
      expect(await page.locator("#detail-body").textContent()).not.toContain("有更新");
      expect(await page.locator("#detail").getAttribute("data-activity-status")).toBe(status);
      expect(await page.locator("#detail-status").innerText()).toBe(status);
    }

    async function runCardActionAfterHeldInitial(
      title: string,
      body: string,
      action: "read" | "dismiss",
      activityId: string,
    ): Promise<void> {
      const status = action === "dismiss" ? "dismissed" : "read";
      const buttonName = action === "dismiss" ? "关闭" : "标为已读";
      const card = page.locator("#activities article.activity", { hasText: title });
      expect(await card.getAttribute("data-activity-status")).toBe("unread");
      const hold = await holdOwnerActivityGets(page);
      try {
        await page.locator(".activity h3", { hasText: title }).click();
        await hold.waitHeld(1);
        expect(ownerActivityDetailPath.test(new URL(hold.held[0]?.url ?? "").pathname)).toBe(true);
        expect(hold.held[0]?.method).toBe("GET");
        expect(await page.locator("#detail").isHidden()).toBe(true);
        await card.getByRole("button", { name: buttonName, exact: true }).click();
        await hold.waitHeld(2);
        expect(await page.locator("#detail").isHidden()).toBe(true);
        hold.release(1);
        await waitOwnerStatus(title, status, body);
        await expectCurrentDetail(title, status, body);
        expect((await fetchOwnerActivity(address.url, activityId)).status).toBe(status);
        hold.release(0);
        await new Promise((resolve) => setTimeout(resolve, 400));
        await waitOwnerStatus(title, status, body);
        await expectCurrentDetail(title, status, body);
        expect((await fetchOwnerActivity(address.url, activityId)).status).toBe(status);
        expect((await fetchOwnerActivity(address.url, activityId)).body).toBe(body);
      } finally {
        await hold.unroute();
      }
    }

    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      const queryDeviceId = await page.locator("#device-id").textContent();
      const queryGrant = await fetch(`${address.url}/v1/owner/devices/${queryDeviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true }),
      });
      expect(queryGrant.status).toBe(200);
      await page.reload();
      await waitForConnected(page);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");

      await setContext("dnd");
      const readA = await postActivity(address.url, "core-init-read-a", {
        sensitivity: "low",
        body: "core-init-read-a-body",
      });
      expect(readA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-init-read-a", "owner 可见初始 GET 竞态已读项");
      await runCardActionAfterHeldInitial(
        "core-init-read-a",
        "core-init-read-a-body",
        "read",
        readA.activity.id,
      );
      await closeDetailOverlay(page);

      const dismissA = await postActivity(address.url, "core-init-dismiss-a", {
        sensitivity: "low",
        body: "core-init-dismiss-a-body",
      });
      expect(dismissA.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-init-dismiss-a", "owner 可见初始 GET 竞态关闭项");
      await runCardActionAfterHeldInitial(
        "core-init-dismiss-a",
        "core-init-dismiss-a-body",
        "dismiss",
        dismissA.activity.id,
      );
      await closeDetailOverlay(page);

      const postFail = await postActivity(address.url, "core-init-post-fail-a", {
        sensitivity: "low",
        body: "core-init-post-fail-a-body",
      });
      expect(postFail.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-init-post-fail-a", "owner 可见 POST 失败项");
      const postFailCard = page.locator("#activities article.activity", {
        hasText: "core-init-post-fail-a",
      });
      const postFailHold = await holdOwnerActivityGets(page);
      try {
        const blockedReads: Array<{ method: string; status: number; url: string }> = [];
        await page.route("**/v1/activities/**/read", async (route) => {
          if (route.request().method() === "POST") {
            blockedReads.push({
              method: route.request().method(),
              status: 500,
              url: route.request().url(),
            });
            await route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({ error: "synthetic-init-read-fail" }),
            });
            return;
          }
          await route.continue();
        });
        await page.locator(".activity h3", { hasText: "core-init-post-fail-a" }).click();
        await postFailHold.waitHeld(1);
        expect(postFailHold.held[0]?.method).toBe("GET");
        expect(await page.locator("#detail").isHidden()).toBe(true);
        await postFailCard.getByRole("button", { name: "标为已读", exact: true }).click();
        await waitFor("初始详情动作 POST 失败提示", async () =>
          (await page.locator("#toast").isVisible()) &&
          (await page.locator("#toast").innerText()).includes("synthetic-init-read-fail")
            ? true
            : null,
        );
        expect(blockedReads).toHaveLength(1);
        expect(blockedReads[0]?.status).toBe(500);
        expect(blockedReads[0]?.method).toBe("POST");
        expect(await postFailCard.getAttribute("data-activity-status")).toBe("unread");
        expect(await page.locator("#detail").isHidden()).toBe(true);
        expect((await fetchOwnerActivity(address.url, postFail.activity.id)).status).toBe("unread");
        postFailHold.release(0);
        await expectCurrentDetail("core-init-post-fail-a", "unread", "core-init-post-fail-a-body");
        await waitOwnerStatus("core-init-post-fail-a", "unread", "core-init-post-fail-a-body");
        expect((await fetchOwnerActivity(address.url, postFail.activity.id)).status).toBe("unread");
      } finally {
        await page.unroute("**/v1/activities/**/read");
        await postFailHold.unroute();
      }
      await closeDetailOverlay(page);

      const getFail = await postActivity(address.url, "core-init-get-fail-a", {
        sensitivity: "low",
        body: "core-init-get-fail-a-body",
      });
      expect(getFail.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);
      await showOwnerInbox();
      await waitForTitle(page, "core-init-get-fail-a", "owner 可见回读失败项");
      const getFailCard = page.locator("#activities article.activity", {
        hasText: "core-init-get-fail-a",
      });
      // Freeze the independent list refresh so this case tests only a failed detail readback.
      const cachedOwnerList = await (await fetch(`${address.url}/v1/owner/activities?status=all&limit=50`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })).json();
      await page.route((url) => url.pathname === "/v1/owner/activities", async (route) => {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(cachedOwnerList) });
      });
      const heldInitial: Array<{ url: string; release: () => void }> = [];
      let ownerDetailGets = 0;
      await page.route(isOwnerActivityDetailUrl, async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        ownerDetailGets += 1;
        if (ownerDetailGets === 1) {
          const response = await route.fetch();
          await new Promise<void>((resolve) => {
            heldInitial.push({ url: route.request().url(), release: resolve });
          });
          await route.fulfill({ response });
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "synthetic-owner-readback-fail" }),
        });
      });
      try {
        await page.locator(".activity h3", { hasText: "core-init-get-fail-a" }).click();
        await waitFor("初始详情 GET 已捕获", async () => (heldInitial.length >= 1 ? true : null));
        expect(await page.locator("#detail").isHidden()).toBe(true);
        await getFailCard.getByRole("button", { name: "标为已读", exact: true }).click();
        await waitFor("动作回读失败提示", async () =>
          (await page.locator("#toast").isVisible()) &&
          (await page.locator("#toast").innerText()).includes("synthetic-owner-readback-fail")
            ? true
            : null,
        );
        await waitFor("回读失败后仍呈现当前详情", async () =>
          (await page.locator("#detail").isVisible()) &&
          (await page.locator("#detail-body").textContent()) === "core-init-get-fail-a-body"
            ? true
            : null,
        );
        await expectCurrentDetail("core-init-get-fail-a", "unread", "core-init-get-fail-a-body");
        await waitOwnerStatus("core-init-get-fail-a", "unread", "core-init-get-fail-a-body");
        expect((await fetchOwnerActivity(address.url, getFail.activity.id)).status).toBe("read");
        heldInitial[0]?.release();
        await new Promise((resolve) => setTimeout(resolve, 400));
        await expectCurrentDetail("core-init-get-fail-a", "unread", "core-init-get-fail-a-body");
        await waitOwnerStatus("core-init-get-fail-a", "unread", "core-init-get-fail-a-body");
        expect(await page.locator("#detail-title").innerText()).toContain("core-init-get-fail-a");
        expect((await fetchOwnerActivity(address.url, getFail.activity.id)).status).toBe("read");
      } finally {
        for (const item of heldInitial) item.release();
        await page.unrouteAll({ behavior: "wait" });
      }

      await captureScreenshot(page, { path: coreShot("owner-initial-detail-race"), fullPage: true });
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 初始详情 GET 竞态失败");
    }
  });

  it(`CORE ${engineLabel} owner 动作回读负例与无目标/无 scope`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-owner-neg-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    const context = await browser.newContext(networkInjectionContext);
    contexts.push(context);
    const page = await context.newPage();

    async function setContext(mode: "home" | "away" | "dnd") {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: mode }),
      });
      if (!response.ok) throw new Error(`context ${mode} HTTP ${String(response.status)}`);
    }

    async function showOwnerInbox() {
      await closeDetailOverlay(page);
      await page.locator("#inbox-scope-device").click();
      await waitInboxScopeOn(page, "device");
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
    }

    try {
      await page.goto(`${address.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(address.url, await waitForPairingCode(page)));
      await waitForConnected(page);
      const queryDeviceId = await page.locator("#device-id").textContent();
      const queryGrant = await fetch(`${address.url}/v1/owner/devices/${queryDeviceId}/query-grant`, {
        method: "PUT", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true }),
      });
      expect(queryGrant.status).toBe(200);
      await page.reload();
      await waitForConnected(page);
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("owner 解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
      await setContext("dnd");

      const netFail = await postActivity(address.url, "core-dnd-net-fail", {
        sensitivity: "low",
        body: "core-dnd-net-fail-body",
      });
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-net-fail", "负例网络项可见");
      const blockedReads: Array<{ method: string; status: number; url: string }> = [];
      await page.route("**/v1/activities/**/read", async (route) => {
        if (route.request().method() === "POST") {
          blockedReads.push({
            method: route.request().method(),
            status: 500,
            url: route.request().url(),
          });
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "synthetic-read-fail" }),
          });
          return;
        }
        await route.continue();
      });
      await page
        .locator("#activities article.activity", { hasText: "core-dnd-net-fail" })
        .getByRole("button", { name: "标为已读", exact: true })
        .click();
      await waitFor("网络失败提示", async () =>
        (await page.locator("#toast").isVisible()) &&
        (await page.locator("#toast").innerText()).includes("synthetic-read-fail")
          ? true
          : null,
      );
      expect(blockedReads).toHaveLength(1);
      expect(blockedReads[0]?.status).toBe(500);
      expect(blockedReads[0]?.method).toBe("POST");
      expect(blockedReads[0]?.url ?? "").toContain("/v1/activities/");
      expect(
        await page.locator("#activities article.activity", { hasText: "core-dnd-net-fail" }).getAttribute(
          "data-activity-status",
        ),
      ).toBe("unread");
      expect((await fetchOwnerActivity(address.url, netFail.activity.id)).status).toBe("unread");
      await page.unroute("**/v1/activities/**/read");

      const inflight = await postActivity(address.url, "core-dnd-lock-inflight", {
        sensitivity: "low",
        body: "core-dnd-lock-inflight-body",
      });
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-lock-inflight", "锁定途中项可见");
      let releaseReadback: (() => void) | undefined;
      const heldReadback = new Promise<void>((resolve) => {
        releaseReadback = resolve;
      });
      await page.route(/\/v1\/owner\/activities\/[0-9a-f-]{36}/i, async (route) => {
        if (route.request().method() === "GET") await heldReadback;
        await route.continue();
      });
      await page
        .locator("#activities article.activity", { hasText: "core-dnd-lock-inflight" })
        .locator("form.reply input")
        .fill("OWNER-ACTION-DRAFT");
      await page
        .locator("#activities article.activity", { hasText: "core-dnd-lock-inflight" })
        .getByRole("button", { name: "标为已读", exact: true })
        .click();
      await page.locator('.nav-btn[data-nav="settings"]').click();
      await page.locator("#owner-lock").click();
      await waitFor("途中锁定", async () =>
        (await page.locator("#owner-lock-row").isVisible()) ? true : null,
      );
      releaseReadback?.();
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(await page.locator("#detail-body").textContent()).not.toContain("core-dnd-lock-inflight-body");
      expect(await page.locator("#activities").innerText()).not.toContain("OWNER-ACTION-DRAFT");
      const lockedSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              unlocked: boolean;
              hasToken: boolean;
              activityCount: number;
              ownerDraftCount: number;
              detailBody: string;
              inboxScope: string;
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(lockedSnap?.unlocked).toBe(false);
      expect(lockedSnap?.hasToken).toBe(false);
      expect(lockedSnap?.activityCount).toBe(0);
      expect(lockedSnap?.ownerDraftCount).toBe(0);
      expect(lockedSnap?.detailBody).not.toContain("core-dnd-lock-inflight-body");
      expect(lockedSnap?.inboxScope).toBe("device");
      expect((await fetchOwnerActivity(address.url, inflight.activity.id)).status).toBe("read");
      await page.unroute(/\/v1\/owner\/activities\/[0-9a-f-]{36}/i);

      await page.locator("#owner-token").fill(ownerToken);
      await page.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("撤销前解锁", async () =>
        (await page.locator("#owner-panel").isVisible()) ? true : null,
      );
      await page.locator('.nav-btn[data-nav="inbox"]').click();
      await page.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(page, "owner");
      const revokeItem = await postActivity(address.url, "core-dnd-revoked", {
        sensitivity: "low",
        body: "core-dnd-revoked-body",
      });
      await showOwnerInbox();
      await waitForTitle(page, "core-dnd-revoked", "撤销前可见");
      expect(
        await page.locator("#activities article.activity", { hasText: "core-dnd-revoked" }).getAttribute(
          "data-activity-status",
        ),
      ).toBe("unread");
      const deviceId = await page.evaluate(() => localStorage.getItem("octoooo.deviceId"));
      expect(deviceId).toBeTruthy();
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBeTruthy();

      let dismissStarted = false;
      let dismissStatus = 0;
      let releaseDismiss: (() => void) | undefined;
      const heldDismiss = new Promise<void>((resolve) => {
        releaseDismiss = resolve;
      });
      await page.route("**/v1/activities/**/dismiss", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        dismissStarted = true;
        await heldDismiss;
        const response = await route.fetch();
        dismissStatus = response.status();
        await route.fulfill({ response });
      });
      await closeDetailOverlay(page);
      await page
        .locator("#activities article.activity", { hasText: "core-dnd-revoked" })
        .getByRole("button", { name: "关闭", exact: true })
        .click();
      await waitFor("撤销前 dismiss 已发出", async () => (dismissStarted ? true : null));
      expect(await page.locator("#view-inbox").isVisible()).toBe(true);
      expect(await page.locator("#view-pairing").isHidden()).toBe(true);
      expect(
        await page.locator("#activities article.activity", { hasText: "core-dnd-revoked" }).getAttribute(
          "data-activity-status",
        ),
      ).toBe("unread");

      const revoked = await fetch(`${address.url}/v1/devices/${deviceId ?? ""}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(revoked.ok).toBe(true);
      releaseDismiss?.();
      await waitFor("在途 HTTP 401", async () => {
        if (dismissStatus !== 401) return null;
        const visible = await page.locator("#toast").isVisible();
        const text = await page.locator("#toast").innerText();
        return visible && text.includes("操作失败") && text.includes("设备认证失败") ? true : null;
      });
      expect(dismissStatus).toBe(401);
      expect((await fetchOwnerActivity(address.url, revokeItem.activity.id)).status).toBe("unread");
      await page.unroute("**/v1/activities/**/dismiss");

      await waitFor(
        "已撤销后重新配对",
        async () => {
          const conn = await page.locator("#connection").textContent();
          const pairingVisible = await page.locator("#view-pairing").isVisible();
          const code = await page.locator("#pairing-code").textContent();
          return pairingVisible &&
            conn?.includes("等待 owner 批准") &&
            code !== null &&
            /^[0-9]{6}$/.test(code)
            ? true
            : null;
        },
        20_000,
      );
      expect(await page.evaluate(() => localStorage.getItem("octoooo.deviceToken"))).toBeNull();
      expect(await page.locator("#view-pairing").innerText()).not.toContain("core-dnd-revoked-body");
      expect(await page.locator("#detail-body").textContent()).not.toContain("core-dnd-revoked-body");
      const pairingSnap = await page.evaluate(() => {
        const snapshot = (
          window as unknown as {
            __octoOwnerSnapshot?: () => {
              detailBody: string;
            };
          }
        ).__octoOwnerSnapshot?.();
        return snapshot ?? null;
      });
      expect(pairingSnap?.detailBody ?? "").not.toContain("core-dnd-revoked-body");
      expect((await fetchOwnerActivity(address.url, revokeItem.activity.id)).status).toBe("unread");
      expect((await fetchOwnerActivity(address.url, revokeItem.activity.id)).body).toBe(
        "core-dnd-revoked-body",
      );
    } catch (error) {
      const diagnostic = await pageText(page).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 动作回读负例失败");
    }

    const noTargetDir = mkdtempSync(join(tmpdir(), "octoooo-core-owner-notarget-"));
    directories.push(noTargetDir);
    const noTargetGateway = new Gateway({
      ...isolatedConfig(noTargetDir),
      providerInventoryPath: writeNoTargetInventory(noTargetDir),
    });
    gateways.push(noTargetGateway);
    const noTargetAddress = await noTargetGateway.start();
    const noTargetContext = await browser.newContext();
    contexts.push(noTargetContext);
    const noTargetPage = await noTargetContext.newPage();
    try {
      await noTargetPage.goto(`${noTargetAddress.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(await approvePairing(noTargetAddress.url, await waitForPairingCode(noTargetPage)));
      await waitForConnected(noTargetPage);
      const created = await postActivity(noTargetAddress.url, "core-empty-target-read", {
        sensitivity: "low",
        body: "core-empty-target-read-body",
      });
      expect(created.routing.targets).toEqual([]);
      await noTargetPage.locator('.nav-btn[data-nav="settings"]').click();
      await noTargetPage.locator("#owner-token").fill(ownerToken);
      await noTargetPage.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("无目标 owner 解锁", async () =>
        (await noTargetPage.locator("#owner-panel").isVisible()) ? true : null,
      );
      await noTargetPage.locator('.nav-btn[data-nav="inbox"]').click();
      await noTargetPage.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(noTargetPage, "owner");
      await waitForTitle(noTargetPage, "core-empty-target-read", "owner 可见无目标项");
      await noTargetPage
        .locator("#activities article.activity", { hasText: "core-empty-target-read" })
        .getByRole("button", { name: "标为已读", exact: true })
        .click();
      await waitFor("无对象授权被拒绝", async () =>
        (await noTargetPage.locator("#toast").innerText()).includes("操作失败") ? true : null,
      );
      expect(
        await noTargetPage
          .locator("#activities article.activity", { hasText: "core-empty-target-read" })
          .locator(".activity-body")
          .innerText(),
      ).toContain("core-empty-target-read-body");
      expect((await fetchOwnerActivity(noTargetAddress.url, created.activity.id)).status).toBe("unread");
    } catch (error) {
      const diagnostic = await pageText(noTargetPage).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 无目标回读失败");
    }

    const noScopeDir = mkdtempSync(join(tmpdir(), "octoooo-core-owner-noscope-"));
    directories.push(noScopeDir);
    const noScopeGateway = new Gateway(isolatedConfig(noScopeDir));
    gateways.push(noScopeGateway);
    const noScopeAddress = await noScopeGateway.start();
    const noScopeContext = await browser.newContext(networkInjectionContext);
    contexts.push(noScopeContext);
    const noScopePage = await noScopeContext.newPage();
    try {
      await noScopePage.goto(`${noScopeAddress.url}/owner`, { waitUntil: "load" });
      extraSecrets.push(
        await approvePairing(noScopeAddress.url, await waitForPairingCode(noScopePage), {
          role: "observer",
          scopes: ["activity:view"],
        }),
      );
      await waitForConnected(noScopePage);
      await fetch(`${noScopeAddress.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: "dnd" }),
      });
      const created = await postActivity(noScopeAddress.url, "core-noscope-unread", {
        sensitivity: "low",
        body: "core-noscope-unread-body",
      });
      let readPosts = 0;
      await noScopePage.route("**/v1/activities/**/read", async (route) => {
        if (route.request().method() === "POST") readPosts += 1;
        await route.continue();
      });
      await noScopePage.locator('.nav-btn[data-nav="settings"]').click();
      await noScopePage.locator("#owner-token").fill(ownerToken);
      await noScopePage.locator("#owner-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitFor("无 scope owner 解锁", async () =>
        (await noScopePage.locator("#owner-panel").isVisible()) ? true : null,
      );
      await noScopePage.locator('.nav-btn[data-nav="inbox"]').click();
      await noScopePage.locator("#inbox-scope-owner").click();
      await waitInboxScopeOn(noScopePage, "owner");
      await waitForTitle(noScopePage, "core-noscope-unread", "无 scope 仍可查阅");
      const card = noScopePage.locator("#activities article.activity", { hasText: "core-noscope-unread" });
      expect(await card.getAttribute("data-activity-status")).toBe("unread");
      expect(await card.getByRole("button", { name: "标为已读", exact: true }).isDisabled()).toBe(true);
      expect(await card.getByRole("button", { name: "关闭", exact: true }).isDisabled()).toBe(true);
      await card.getByRole("button", { name: "标为已读", exact: true }).click({ force: true });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(readPosts).toBe(0);
      expect(await card.getAttribute("data-activity-status")).toBe("unread");
      expect((await fetchOwnerActivity(noScopeAddress.url, created.activity.id)).status).toBe("unread");
      await noScopePage.locator(".activity h3", { hasText: "core-noscope-unread" }).click();
      await waitFor("无 scope 详情", async () =>
        (await noScopePage.locator("#detail").isVisible()) ? true : null,
      );
      expect(await noScopePage.locator("#detail-read").isDisabled()).toBe(true);
      expect(await noScopePage.locator("#detail-dismiss").isDisabled()).toBe(true);
      await closeDetailOverlay(noScopePage);
      expect(await noScopePage.locator("#detail").isHidden()).toBe(true);
      expect(await noScopePage.locator("#inbox-scope-owner").getAttribute("class")).toContain("on");
      expect(
        await noScopePage
          .locator("#activities article.activity", { hasText: "core-noscope-unread" })
          .getAttribute("data-activity-status"),
      ).toBe("unread");
    } catch (error) {
      const diagnostic = await pageText(noScopePage).catch(() => "无法读取页面");
      throw browserSmokeFailure(error, diagnostic, allSecrets(), "CORE owner 无 scope 失败");
    }
  });
});
