import { mkdtempSync, rmSync } from "node:fs";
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

function allSecrets(extras: string[] = []): string[] {
  return [sourceToken, ownerToken, ...extraSecrets, ...extras];
}

function isolatedConfig(directory: string): GatewayConfig {
  return {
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

async function approvePairing(baseUrl: string, code: string): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/pairings/${code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: "surface",
      scopes: ["activity:view", "activity:read", "reply:create"],
      target: "web-surface",
    }),
  });
  if (!response.ok) {
    throw new Error(`配对批准失败 HTTP ${String(response.status)}`);
  }
  const approval = (await response.json()) as { token?: string };
  if (typeof approval.token !== "string" || approval.token.length === 0) {
    throw new Error("配对批准未返回 token");
  }
  return approval.token;
}

async function postActivity(baseUrl: string, title: string): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sourceToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title, body: title }),
  });
  if (response.status !== 201) {
    throw new Error(`投递失败 HTTP ${String(response.status)}`);
  }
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
        });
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
      expect(await page.locator("#composer-input").inputValue()).toBe("");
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
      expect(await otherInput.inputValue()).toBe("");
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
});
