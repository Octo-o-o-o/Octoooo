import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectOfficialQuota } from "../apps/gateway/src/adapters/usage/official-quota.js";
import {
  antigravityWindows,
  claudeOAuthWindows,
  claudeStatuslineWindows,
  codexWindows,
  cursorWindows,
  deepseekBalance,
  deepseekTodayCost,
  grokWindows,
  kimiWindows,
  zaiWindows,
} from "../src/quota.js";

const now = "2026-09-30T13:00:00.000Z";

describe("官方用量窗口", () => {
  it("Codex app-server 的 primary/secondary 原样进入窗口", () => {
    const rows = codexWindows({
      rateLimits: {
        primary: { usedPercent: 76, windowDurationMins: 10080, resetsAt: 1_780_000_000 },
        secondary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1_759_000_000 },
      },
    }, "person@example.com", now);
    expect(rows.map((row) => [row.provider, row.window_key, row.used_percent, row.window_minutes])).toEqual([
      ["codex", "primary", 76, 10080],
      ["codex", "secondary", 12, 300],
    ]);
    expect(codexWindows({ rate_limits: { primary: { used_percent: 3, window_duration_mins: 300, resets_at: 1780000000 } } }, "default", now)[0]).toMatchObject({
      window_key: "primary", used_percent: 3, window_minutes: 300,
    });
  });

  it("Claude 状态栏过期后不再写成新采样", () => {
    const fresh = claudeStatuslineWindows({
      schema: "claude-statusline-usage/1",
      observed_at: "2026-09-30T12:50:00.000Z",
      rate_limits: { five_hour: { used_percentage: 10, resets_at: 1_759_200_000 }, seven_day: { used_percentage: 40, resets_at: 1_760_000_000 } },
    }, now, 15 * 60 * 1000);
    expect(fresh.map((row) => row.window_key)).toEqual(["primary", "secondary"]);
    expect(claudeStatuslineWindows({
      schema: "claude-statusline-usage/1",
      observed_at: "2026-09-30T10:00:00.000Z",
      rate_limits: { five_hour: { used_percentage: 10, resets_at: 1 } },
    }, now, 15 * 60 * 1000)).toEqual([]);
  });

  it("Kimi 用额度比例，不用 cookie 字段", () => {
    const rows = kimiWindows({
      usage: { limit: "1000", used: "250", remaining: "750", resetTime: "2026-10-07T00:00:00.000Z" },
      limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "200", used: "50", remaining: "150", resetTime: "2026-09-30T18:00:00.000Z" } }],
    }, now);
    expect(rows.map((row) => [row.window_key, row.used_percent, row.window_minutes])).toEqual([
      ["primary", 25, 300],
      ["secondary", 25, null],
    ]);
  });

  it("Grok Build 读 CLI 账单百分比", () => {
    expect(grokWindows({ config: { creditUsagePercent: 28, currentPeriod: { end: "2026-10-07T00:00:00.000Z" } } }, now)[0]).toMatchObject({
      provider: "grok", used_percent: 28, label: "Grok Build",
    });
  });

  it("Cursor 计划额度与 Grok Bot 分开", () => {
    const rows = cursorWindows({
      billingCycleStart: "2026-09-01T00:00:00.000Z",
      billingCycleEnd: "2026-10-01T00:00:00.000Z",
      individualUsage: { plan: { totalPercentUsed: 91, apiPercentUsed: 90, autoPercentUsed: 100 } },
    }, { hasNonZeroIncludedLimit: true, usagePercent: 4, nextResetTimestampUtc: "2026-10-07T00:00:00.000Z" }, "user_1", now);
    expect(rows.map((row) => [row.window_key, row.title, row.used_percent])).toEqual([
      ["primary", null, 91],
      ["secondary", "Cursor", 90],
      ["tertiary", "Third Party", 100],
      ["extra:cursor-grok-bot", "Grok Bot", 4],
    ]);
  });

  it("GLM / ZCode 编码套餐走额度接口，不靠浏览器会话", () => {
    const rows = zaiWindows({
      data: { limits: [
        { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 1, usage: 100, remaining: 70, currentValue: 30, nextResetTime: Date.parse("2026-09-30T18:00:00.000Z") },
        { type: "TIME_LIMIT", unit: 5, number: 1, percentage: 12, nextResetTime: Date.parse("2026-10-01T00:00:00.000Z") },
      ] },
    }, now);
    expect(rows.map((row) => [row.provider, row.label, row.window_key, row.used_percent])).toEqual([
      ["zai", "GLM", "primary", 30],
      ["zai", "GLM", "extra:mcp", 12],
    ]);
  });

  it("Kimi 把秒级 expires_at 当成未过期", async () => {
    const home = mkdtempSync(join(tmpdir(), "kimi-quota-"));
    mkdirSync(join(home, ".kimi-code", "credentials"), { recursive: true });
    writeFileSync(join(home, ".kimi-code", "credentials", "kimi-code.json"), JSON.stringify({
      access_token: "test-token",
      expires_at: Math.floor(Date.now() / 1000) + 600,
    }));
    let authorization = "";
    const sample = await collectOfficialQuota({
      timeoutMs: 1000,
      signal: AbortSignal.timeout(3000),
      now,
      env: { PATH: "/nonexistent" },
      home,
      claudeUsageFile: null,
      fetch: async (url, init) => {
        authorization = new Headers(init?.headers).get("authorization") ?? "";
        if (String(url).includes("api.kimi.com")) {
          return new Response(JSON.stringify({ usage: { limit: "10", used: "4", remaining: "6", resetTime: "2026-10-07T00:00:00.000Z" } }), { status: 200 });
        }
        return new Response("no", { status: 404 });
      },
    });
    expect(authorization).toBe("Bearer test-token");
    expect(sample.rows.find((row) => row.provider === "kimi")?.used_percent).toBe(40);
  });

  it("没有本机登录态时不调用外部命令", async () => {
    let called = false;
    const sample = await collectOfficialQuota({
      timeoutMs: 1000,
      signal: AbortSignal.timeout(1000),
      now,
      env: {},
      home: "/tmp/octo-official-quota-empty",
      claudeUsageFile: null,
      fetch: () => { called = true; return Promise.reject(new Error("不应发请求")); },
    });
    expect(called).toBe(false);
    expect(sample.rows).toEqual([]);
    expect(sample.unavailable).toEqual([]);
  });

  it("Claude OAuth 映射 5 小时、每周和 Fable", () => {
    const rows = claudeOAuthWindows({
      five_hour: { utilization: 4, resets_at: "2026-09-30T14:00:00.000Z" },
      seven_day: { utilization: 40, resets_at: "2026-10-07T00:00:00.000Z" },
      limits: [{ kind: "weekly_scoped", group: "weekly", percent: 26, scope: { model: { id: "fable", display_name: "Fable" } } }],
    }, now);
    expect(rows.map((row) => [row.window_key, row.used_percent, row.title, row.window_minutes])).toEqual([
      ["primary", 4, null, 300],
      ["secondary", 40, null, 10080],
      ["tertiary", 26, "Fable", 10080],
    ]);
  });

  it("DeepSeek 官方余额与失效的当天消费", () => {
    expect(deepseekBalance({
      is_available: true,
      balance_infos: [{ currency: "CNY", total_balance: "370.72", granted_balance: "0.00", topped_up_balance: "370.72" }],
    })).toEqual({ currency: "CNY", total: 370.72 });
    expect(deepseekTodayCost({ code: 40003, msg: "Authorization Failed" }, "2026-10-01")).toBeNull();
    expect(deepseekTodayCost({
      code: 0,
      data: { biz_code: 0, biz_data: [{ days: [{ date: "2026-10-01", data: [{ model: "deepseek-chat", usage: [{ amount: "1.25" }, { amount: "0.50" }] }] }] }] },
    }, "2026-10-01")).toBe(1.75);
  });

  it("从本机凭证读取 Claude 用量和 DeepSeek 余额", async () => {
    const home = mkdtempSync(join(tmpdir(), "official-money-"));
    mkdirSync(join(home, ".claude"), { recursive: true });
    mkdirSync(join(home, ".dsh"), { recursive: true });
    writeFileSync(join(home, ".claude/.credentials.json"), JSON.stringify({
      claudeAiOauth: { accessToken: "test-claude", expiresAt: Date.now() + 60_000 },
    }));
    writeFileSync(join(home, ".dsh/.credentials.yaml"), [
      "refs:",
      "  DEEPSEEK_API_KEY: test-deepseek",
      "records:",
      "  deepseek-account-platform/default:",
      "    payload:",
      "      token: platform-token",
      "",
    ].join("\n"));
    const urls: string[] = [];
    const sample = await collectOfficialQuota({
      timeoutMs: 1000,
      signal: AbortSignal.timeout(3000),
      now,
      env: { PATH: "/nonexistent" },
      home,
      claudeUsageFile: null,
      fetch: async (url) => {
        const href = String(url);
        urls.push(href);
        if (href.includes("api.anthropic.com")) {
          return new Response(JSON.stringify({ five_hour: { utilization: 4 }, seven_day: { utilization: 40 } }), { status: 200 });
        }
        if (href.includes("api.deepseek.com/user/balance")) {
          return new Response(JSON.stringify({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "370.72" }] }), { status: 200 });
        }
        if (href.includes("platform.deepseek.com")) return new Response(JSON.stringify({ code: 40003 }), { status: 200 });
        return new Response("no", { status: 404 });
      },
    });
    expect(urls).toEqual([
      "https://api.anthropic.com/api/oauth/usage",
      "https://api.deepseek.com/user/balance",
      expect.stringContaining("https://platform.deepseek.com/api/v0/usage/cost"),
    ]);
    expect(sample.rows.filter((row) => row.provider === "claude").map((row) => [row.window_key, row.used_percent])).toEqual([
      ["primary", 4],
      ["secondary", 40],
    ]);
    expect(sample.amounts).toEqual([
      { provider: "dsh", account: "deepseek", label: "DeepSeek", window: "money:balance:cny", title: "余额", value: 370.72, windowMinutes: null },
    ]);
    expect(sample.refreshedProviders).toEqual(["dsh"]);
  });

  it("Antigravity 官方 CLI 用量窗口映射 Gemini 与 Claude/GPT 分组", () => {
    const rows = antigravityWindows({
      status: "SUCCESS",
      command: {
        name: "usage",
        data: {
          groups: [
            {
              group_name: "Gemini Models",
              buckets: [
                { id: "gemini-5h", window: "5h", remaining_fraction: 0.85, reset_time: "2026-09-30T18:00:00Z", description: "5h Gemini quota" },
                { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.6, reset_time: "2026-10-07T00:00:00Z" },
              ],
            },
            {
              group_name: "Claude and GPT models",
              buckets: [
                { id: "3p-5h", window: "5h", remaining_fraction: 0.9, reset_time: "2026-09-30T18:00:00Z" },
                { id: "3p-weekly", window: "weekly", remaining_fraction: 0.25, reset_time: "2026-10-07T00:00:00Z" },
              ],
            },
          ],
        },
      },
    }, now);
    expect(rows.map((row) => [row.provider, row.window_key, row.title, row.used_percent, row.window_minutes])).toEqual([
      ["antigravity", "primary", "Gemini · 5 小时", 15, 300],
      ["antigravity", "secondary", "Gemini · 7 天", 40, 10080],
      ["antigravity", "extra:antigravity-3p-5h", "Claude/GPT · 5 小时", 10, 300],
      ["antigravity", "extra:antigravity-3p-weekly", "Claude/GPT · 7 天", 75, 10080],
    ]);
    expect(antigravityWindows({ status: "ERROR", error: "failed" }, now)).toEqual([]);
  });

  it("从显式指定的 Antigravity CLI 采集用量，未登录时静默返回空行", async () => {
    const home = mkdtempSync(join(tmpdir(), "antigravity-quota-"));
    const script = join(home, "fake-agy.mjs");
    writeFileSync(script, [
      "process.stdout.write(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [",
      "  { group_name: 'Gemini Models', buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: 0.75, reset_time: '2026-09-30T18:00:00Z' }] }",
      "] } } }));",
    ].join("\n"));

    const ok = await collectOfficialQuota({
      timeoutMs: 3000,
      signal: AbortSignal.timeout(3000),
      now,
      env: { PATH: "/nonexistent", OCTO_ANTIGRAVITY_CLI: script },
      home,
      claudeUsageFile: null,
      fetch: () => Promise.reject(new Error("不应发起网络请求")),
    });
    expect(ok.unavailable).toEqual([]);
    expect(ok.rows.filter((row) => row.provider === "antigravity")).toMatchObject([
      { provider: "antigravity", label: "Antigravity", window_key: "primary", used_percent: 25, window_minutes: 300 },
    ]);

    writeFileSync(script, "process.stderr.write('Not signed in to Antigravity\\n'); process.exit(1);\n");
    const signedOut = await collectOfficialQuota({
      timeoutMs: 3000,
      signal: AbortSignal.timeout(3000),
      now,
      env: { PATH: "/nonexistent", OCTO_ANTIGRAVITY_CLI: script },
      home,
      claudeUsageFile: null,
      fetch: () => Promise.reject(new Error("不应发起网络请求")),
    });
    expect(signedOut.rows).toEqual([]);
    expect(signedOut.unavailable).toEqual([]);
  });
});
