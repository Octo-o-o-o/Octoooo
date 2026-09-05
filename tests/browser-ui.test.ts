import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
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
  if (!response.ok) throw new Error(`配对批准失败 HTTP ${String(response.status)}`);
  const approval = (await response.json()) as { token?: string };
  if (typeof approval.token !== "string") throw new Error("批准未返回 token");
  return approval.token;
}

async function postActivity(
  baseUrl: string,
  title: string,
  fields?: { sensitivity?: "low" | "high" },
): Promise<void> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${sourceToken}`,
    "Content-Type": "application/json",
  };
  const body: Record<string, unknown> = { title, body: `${title} 正文` };
  if (fields !== undefined) {
    headers["Octoooo-Protocol-Version"] = "1.1.0";
    Object.assign(body, fields);
  }
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (response.status !== 201) throw new Error("投递失败");
}

async function pairPage(page: Page, baseUrl: string): Promise<void> {
  const code = await waitFor("配对码", async () => {
    const text = await page.locator("#pairing-code").textContent();
    return text !== null && /^[0-9]{6}$/.test(text) ? text : null;
  });
  const token = await approvePairing(baseUrl, code);
  extraSecrets.push(token);
  await waitFor("已连接", async () =>
    (await page.locator("#connection").textContent()) === "已连接" ? true : null,
  );
}

async function pageText(page: Page, extras: string[] = []): Promise<string> {
  return sanitizeBrowserText(await page.locator("body").innerText(), allSecrets(extras));
}

async function openPage(browser: Browser, baseUrl: string): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(baseUrl, { waitUntil: "load" });
  return page;
}

describe(`Web Surface UI 扩展（${engineLabel}）`, () => {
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

  async function startGateway() {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ui-"));
    directories.push(directory);
    const gateway = new Gateway(isolatedConfig(directory));
    gateways.push(gateway);
    const address = await gateway.start();
    return { gateway, baseUrl: address.url };
  }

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

  it("关闭 dismiss 后卡片消失且历史可见", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-dismiss-a");
      await postActivity(baseUrl, "ui-dismiss-b");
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
      await postActivity(baseUrl, "ui-reply-card");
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

  it("详情浮层展示全文并可直接标已读", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
    try {
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-detail", { sensitivity: "low" });
      await waitFor("卡片可见", async () =>
        (await page.locator(".activity h3").textContent()) === "ui-detail" ? true : null,
      );
      await page.locator(".activity h3").click();
      expect(await page.locator("#detail").isVisible()).toBe(true);
      expect(await page.locator("#detail-body").innerText()).toContain("ui-detail 正文");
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

  it("owner 解锁后切换 context、查看设备并批准新配对", async () => {
    const { baseUrl } = await startGateway();
    const page = await openPage(browser, baseUrl);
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
      for (const skin of ["paper", "phosphor", "console"] as const) {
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

  it("移动形态：底部导航、触摸目标与触摸已读", async () => {
    const { baseUrl } = await startGateway();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    contexts.push(context);
    const page = await context.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: "load" });
      await pairPage(page, baseUrl);
      await postActivity(baseUrl, "ui-mobile");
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
      await pairPage(page, baseUrl);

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

      // Playwright WebKit 在 setOffline(true) 下执行导航/reload 会抛
      // "WebKit encountered an internal error"（自动化层限制，非产品行为）；
      // 离线外壳断言在 Chromium/Firefox 执行，WebKit 只验证 manifest/SW/激活。
      if (engine !== "webkit") {
        await page.context().setOffline(true);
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
});
