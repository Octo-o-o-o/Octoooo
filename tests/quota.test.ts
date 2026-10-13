import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { GatewayConfig, QuotaConfig } from "../src/config.js";
import { validateContractAtVersion } from "../src/contracts.js";
import { Gateway } from "../src/gateway.js";
import {
  QuotaSampler,
  buildProjection,
  parseQuotaCliOutput,
  splitCommandLine,
} from "../src/quota.js";
import { Store } from "../src/store.js";

interface Message {
  type: string;
  [key: string]: unknown;
}

class SocketInbox {
  private readonly queued: Message[] = [];
  private readonly waiters = new Map<
    string,
    Array<{ resolve: (message: Message) => void; reject: (error: Error) => void }>
  >();

  constructor(socket: WebSocket) {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Message;
      const waiter = this.waiters.get(message.type)?.shift();
      if (waiter === undefined) {
        this.queued.push(message);
      } else {
        waiter.resolve(message);
      }
    });
  }

  next(type: string): Promise<Message> {
    const taken = this.takeQueued(type);
    if (taken !== undefined) {
      return Promise.resolve(taken);
    }
    return new Promise<Message>((resolve, reject) => {
      const entry = { resolve, reject };
      const entries = this.waiters.get(type) ?? [];
      entries.push(entry);
      this.waiters.set(type, entries);
      setTimeout(() => {
        const waiting = this.waiters.get(type);
        const waiterIndex = waiting?.indexOf(entry) ?? -1;
        if (waiting !== undefined && waiterIndex >= 0) {
          waiting.splice(waiterIndex, 1);
          reject(new Error(`等待 WS 消息超时: ${type}`));
        }
      }, 2_000);
    });
  }

  takeQueued(type: string): Message | undefined {
    const index = this.queued.findIndex((message) => message.type === type);
    if (index < 0) return undefined;
    return this.queued.splice(index, 1)[0];
  }
}

function fakeQuotaCommand(directory: string, payload: unknown, exitCode = 0): string {
  // 采样输出落临时文件，由 node 原样回显，绝不调用真实 CodexBar
  const file = join(directory, `quota-fixture-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(payload));
  return `${JSON.stringify(process.execPath)} -e "process.stdout.write(require('fs').readFileSync(process.argv[1],'utf8'));process.exit(${exitCode})" ${JSON.stringify(file)}`;
}

function failingQuotaCommand(): string {
  return `${JSON.stringify(process.execPath)} -e "process.exit(1)"`;
}

function cliPayload(updatedAt: string): unknown {
  return [
    {
      provider: "codex",
      usage: {
        primary: {
          usedPercent: 132,
          windowMinutes: 300,
          resetsAt: "2026-09-18T00:46:47Z",
          resetDescription: "tomorrow, 1:01 AM",
        },
        secondary: {
          usedPercent: 48,
          windowMinutes: 10080,
          resetsAt: "2026-09-18T00:46:47Z",
          resetDescription: "next week",
        },
        tertiary: null,
        extraRateWindows: [
          {
            title: "gpt-reserve",
            id: "codex-base-model-inference",
            window: {
              windowMinutes: 10080,
              usedPercent: 15,
              resetsAt: "2026-09-18T00:46:47Z",
              resetDescription: "next week",
            },
          },
        ],
        identity: {
          loginMethod: "plus",
          providerID: "codex",
          accountEmail: "x@y.z",
        },
        dataConfidence: "exact",
        updatedAt,
      },
    },
    {
      provider: "claude",
      usage: {
        primary: {
          windowMinutes: 300,
        },
        secondary: null,
        identity: { providerID: "claude", accountID: "acct-1" },
        dataConfidence: "estimate",
        updatedAt,
      },
    },
    { provider: "broken", error: "auth expired" },
  ];
}

function quotaConfig(command: string | null, overrides: Partial<QuotaConfig> = {}): QuotaConfig {
  return {
    command,
    official: false,
    claudeUsageFile: null,
    intervalMs: 300_000,
    timeoutMs: 10_000,
    staleMs: 900_000,
    ...overrides,
  };
}

describe("配额采样", () => {
  const stores: Store[] = [];
  const directories: string[] = [];
  const gateways: Gateway[] = [];
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.terminate();
    }
    for (const gateway of gateways.splice(0)) {
      await gateway.stop();
    }
    for (const store of stores.splice(0)) {
      store.close();
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function memoryStore(): Store {
    const store = new Store(":memory:");
    stores.push(store);
    return store;
  }

  function fixtureDirectory(): string {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-quota-fixture-"));
    directories.push(directory);
    return directory;
  }

  it("splitCommandLine 支持单双引号与转义", () => {
    expect(splitCommandLine("codexbar usage --format json")).toEqual([
      "codexbar",
      "usage",
      "--format",
      "json",
    ]);
    expect(splitCommandLine('"/path with space/cli" usage --name \'a b\'')).toEqual([
      "/path with space/cli",
      "usage",
      "--name",
      "a b",
    ]);
    expect(splitCommandLine('say "a\\"b" c')).toEqual(["say", 'a"b', "c"]);
    expect(() => splitCommandLine("broken 'unterminated")).toThrow();
  });

  it("CLI JSON 映射：原始百分比不钳制、null 透传、无 usage 条目跳过", async () => {
    const store = memoryStore();
    const sampledAt = new Date().toISOString();
    let updates = 0;
    const counting = new QuotaSampler({
      config: quotaConfig(fakeQuotaCommand(fixtureDirectory(), cliPayload(sampledAt))),
      store,
      onUpdate: () => {
        updates += 1;
      },
    });
    expect(await counting.sampleNow()).toBe(true);
    expect(updates).toBe(1);

    const projection = buildProjection(store, new Date(), {
      staleMs: 900_000,
      intervalMs: 300_000,
    });
    expect(projection.sampler.configured).toBe(false);
    expect(projection.sampler.last_success_at).not.toBeNull();
    expect(projection.sampler.last_error).toContain("部分来源不可用（1 项）");
    expect(projection.accounts.map((account) => account.provider)).toEqual([
      "claude",
      "codex",
    ]);

    const codex = projection.accounts[1];
    expect(codex?.account).toBe("x@y.z");
    expect(codex?.label).toBe("codex · plus");
    expect(codex?.windows.map((window) => window.key)).toEqual([
      "primary",
      "secondary",
      "extra:codex-base-model-inference",
    ]);
    const primary = codex?.windows[0];
    expect(primary?.used_percent).toBe(132);
    expect(primary?.window_minutes).toBe(300);
    expect(primary?.resets_at).toBe("2026-09-18T00:46:47.000Z");
    expect(primary?.title).toBeNull();
    expect(primary?.confidence).toBe("exact");
    expect(primary?.sampled_at).toBe(sampledAt);
    expect(primary?.stale).toBe(false);
    const extra = codex?.windows[2];
    expect(extra?.title).toBe("gpt-reserve");

    const claude = projection.accounts[0];
    expect(claude?.account).toBe("acct-1");
    expect(claude?.label).toBe("claude");
    expect(claude?.windows.map((window) => window.key)).toEqual(["primary"]);
    expect(claude?.windows[0]?.resets_at).toBeNull();
    expect(claude?.windows[0]?.used_percent).toBeNull();
    expect(claude?.windows[0]?.confidence).toBe("estimate");

    // 无 usage 的 provider 不写任何窗口行
    expect(
      projection.accounts.some((account) => account.provider === "broken"),
    ).toBe(false);
  });

  it("投影符合 quota.schema.json", async () => {
    const store = memoryStore();
    const sampler = new QuotaSampler({
      config: quotaConfig(
        fakeQuotaCommand(fixtureDirectory(), cliPayload(new Date().toISOString())),
      ),
      store,
    });
    expect(await sampler.sampleNow()).toBe(true);
    const projection = buildProjection(store, new Date(), {
      staleMs: 900_000,
      intervalMs: 300_000,
    });
    const result = validateContractAtVersion("quota", "1.1.0", projection);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("采样失败保留历史行、记录 last_error，超过 staleMs 后窗口标 stale", async () => {
    const store = memoryStore();
    const good = new QuotaSampler({
      config: quotaConfig(
        fakeQuotaCommand(fixtureDirectory(), cliPayload(new Date().toISOString())),
      ),
      store,
    });
    expect(await good.sampleNow()).toBe(true);
    const before = store.listQuotaWindows();

    const failing = new QuotaSampler({
      config: quotaConfig(failingQuotaCommand()),
      store,
    });
    expect(await failing.sampleNow()).toBe(false);
    expect(store.listQuotaWindows()).toEqual(before);
    const state = store.quotaSamplerState();
    expect(state.last_error).not.toBeNull();
    expect(state.last_success_at).not.toBeNull();

    const fresh = buildProjection(store, new Date(), {
      staleMs: 900_000,
      intervalMs: 300_000,
    });
    expect(fresh.accounts.every((a) => a.windows.every((w) => !w.stale))).toBe(true);
    const staleProjection = buildProjection(
      store,
      new Date(Date.now() + 900_001 + 60_000),
      { staleMs: 900_000, intervalMs: 300_000 },
    );
    expect(
      staleProjection.accounts.every((a) => a.windows.every((w) => w.stale)),
    ).toBe(true);
  });

  it("成功采样替换该来源已消失的账号和窗口，其它来源历史保留", async () => {
    const store = memoryStore();
    const firstAt = "2026-09-16T00:00:00.000Z";
    const first = new QuotaSampler({
      config: quotaConfig(fakeQuotaCommand(fixtureDirectory(), [
        {
          provider: "codex",
          usage: {
            identity: { accountID: "old-login" },
            updatedAt: firstAt,
            primary: { usedPercent: 10, windowMinutes: 10080 },
            extraRateWindows: [{ id: "5h", title: "5 小时", window: { usedPercent: 40, windowMinutes: 300 } }],
          },
        },
        {
          provider: "kimi",
          usage: {
            identity: { accountID: "k" },
            updatedAt: firstAt,
            primary: { usedPercent: 5, windowMinutes: 300 },
          },
        },
      ])),
      store,
    });
    expect(await first.sampleNow()).toBe(true);
    expect(store.listQuotaWindows()).toHaveLength(3);

    const later = "2026-09-19T17:34:59.000Z";
    const second = new QuotaSampler({
      config: quotaConfig(fakeQuotaCommand(fixtureDirectory(), [
        {
          provider: "codex",
          usage: {
            identity: { accountID: "current" },
            updatedAt: later,
            secondary: { usedPercent: 18, windowMinutes: 10080 },
          },
        },
      ])),
      store,
    });
    expect(await second.sampleNow()).toBe(true);
    expect(store.listQuotaWindows().map((row) => [row.provider, row.account, row.window_key, row.used_percent]).sort()).toEqual([
      ["codex", "current", "secondary", 18],
      ["kimi", "k", "primary", 5],
    ].sort());
    const projection = buildProjection(store, new Date(later), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts.map((account) => [account.provider, account.account, account.windows.map((window) => window.key)])).toEqual([
      ["codex", "current", ["secondary"]],
      ["kimi", "k", ["primary"]],
    ]);
  });

  it("projection 按账号保留各自最新窗口，同来源多账号同时可见", () => {
    const store = memoryStore();
    store.upsertQuotaWindows([
      {
        provider: "codex", account: "old-login", window_key: "primary", label: "codex", title: null,
        window_minutes: 10080, used_percent: 10, resets_at: null, reset_description: null, confidence: null,
        sampled_at: "2026-09-16T00:00:00.000Z", received_at: "2026-09-16T00:00:00.000Z",
      },
      {
        provider: "codex", account: "current", window_key: "secondary", label: "codex", title: null,
        window_minutes: 10080, used_percent: 18, resets_at: null, reset_description: null, confidence: null,
        sampled_at: "2026-09-19T17:34:59.000Z", received_at: "2026-09-19T17:34:59.000Z",
      },
      {
        provider: "kimi", account: "k", window_key: "primary", label: "kimi", title: null,
        window_minutes: 300, used_percent: 4, resets_at: null, reset_description: null, confidence: null,
        sampled_at: "2026-09-19T17:34:59.000Z", received_at: "2026-09-19T17:34:59.000Z",
      },
    ]);
    const projection = buildProjection(store, new Date("2026-09-19T17:35:00.000Z"), {
      staleMs: 900_000, intervalMs: 300_000,
    });
    expect(projection.accounts.map((account) => [account.provider, account.account])).toEqual([
      ["codex", "current"],
      ["codex", "old-login"],
      ["kimi", "k"],
    ]);
    expect(store.listQuotaWindows()).toHaveLength(3);
  });

  it("未配置命令时 projection 如实报告 configured:false", async () => {
    const store = memoryStore();
    const sampler = new QuotaSampler({ config: quotaConfig(null), store });
    sampler.start();
    expect(await sampler.sampleNow()).toBe(false);
    await sampler.stop();
    const projection = buildProjection(store, new Date(), {
      staleMs: 900_000,
      intervalMs: 300_000,
    });
    expect(projection.sampler.configured).toBe(false);
    expect(projection.sampler.last_attempt_at).toBeNull();
    expect(projection.accounts).toEqual([]);
  });

  it("Grok Build CodexBar JSON：邮箱身份与积分窗口进入投影", () => {
    const store = memoryStore();
    const now = "2026-09-20T10:06:38.000Z";
    const result = parseQuotaCliOutput(JSON.stringify([
      {
        provider: "grok",
        source: "grok-cli-proxy",
        usage: {
          identity: {
            accountEmail: "fixture@example.com",
            accountOrganization: "fixture-team",
            loginMethod: "SuperGrok Heavy",
            providerID: "grok",
          },
          primary: { usedPercent: 37 },
          secondary: null,
          tertiary: null,
          updatedAt: now,
        },
      },
    ]), now);
    expect(result.skippedProviders).toBe(0);
    store.upsertQuotaWindows(result.rows);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts).toEqual([
      expect.objectContaining({
        provider: "grok",
        account: "fixture@example.com",
        label: "Grok Build · SuperGrok Heavy",
      }),
    ]);
    expect(projection.accounts[0]?.windows.map((window) => [
      window.key, window.used_percent, window.window_minutes,
    ])).toEqual([
      ["primary", 37, null],
    ]);
  });

  it("同来源多账号按 loginMethod 拆开，不互相覆盖", () => {
    const now = "2026-09-21T03:20:00.000Z";
    const result = parseQuotaCliOutput(JSON.stringify([
      {
        provider: "claude",
        usage: {
          identity: { providerID: "claude", loginMethod: "Max" },
          primary: { usedPercent: 10, windowMinutes: 300 },
          updatedAt: now,
        },
      },
      {
        provider: "claude",
        usage: {
          identity: { providerID: "claude", loginMethod: "Browser 4" },
          primary: { usedPercent: 40, windowMinutes: 300 },
          updatedAt: "2026-09-21T03:10:00.000Z",
        },
      },
    ]), now);
    expect(result.skippedProviders).toBe(0);
    expect(result.rows.map((row) => [row.account, row.label, row.used_percent]).sort()).toEqual([
      ["claude/Browser 4", "claude · Browser 4", 40],
      ["claude/Max", "claude · Max", 10],
    ].sort());
  });

  it("GLM CodexBar zai JSON：标签投影为 GLM", () => {
    const store = memoryStore();
    const now = "2026-09-20T13:10:00.000Z";
    const result = parseQuotaCliOutput(JSON.stringify([
      {
        provider: "zai",
        usage: {
          identity: { accountEmail: "fixture@example.com", providerID: "zai" },
          primary: { usedPercent: 12, windowMinutes: 10080 },
          updatedAt: now,
        },
      },
    ]), now);
    expect(result.skippedProviders).toBe(0);
    store.upsertQuotaWindows(result.rows);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts).toEqual([
      expect.objectContaining({ provider: "zai", label: "GLM" }),
    ]);
  });

  it("Devin CodexBar JSON：组织身份与日/周窗口进入投影", () => {
    const store = memoryStore();
    const now = "2026-09-20T07:45:03.000Z";
    const result = parseQuotaCliOutput(JSON.stringify([
      {
        provider: "devin",
        source: "web",
        usage: {
          identity: { accountOrganization: "fixture-org", providerID: "devin" },
          primary: {
            usedPercent: 0,
            windowMinutes: 1440,
            resetsAt: "2026-09-20T08:00:00Z",
            resetDescription: "Daily",
          },
          secondary: {
            usedPercent: 50,
            windowMinutes: 10080,
            resetsAt: "2026-09-20T08:00:00Z",
            resetDescription: "Weekly",
          },
          tertiary: null,
          updatedAt: now,
        },
      },
    ]), now);
    expect(result.skippedProviders).toBe(0);
    store.upsertQuotaWindows(result.rows);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts).toEqual([
      expect.objectContaining({
        provider: "devin",
        account: "fixture-org",
        label: "Devin",
      }),
    ]);
    expect(projection.accounts[0]?.windows.map((window) => [
      window.key, window.used_percent, window.window_minutes, window.reset_description,
    ])).toEqual([
      ["primary", 0, 1440, "Daily"],
      ["secondary", 50, 10080, "Weekly"],
    ]);
  });

  it("账号复合键无碰撞，旧采样不会覆盖较新窗口", () => {
    const store = memoryStore();
    const now = "2026-09-12T12:00:00.000Z";
    const entries = [
      { provider: "ab", usage: { identity: { accountID: "c" }, updatedAt: now, primary: { usedPercent: 20 } } },
      { provider: "a", usage: { identity: { accountID: "bc" }, updatedAt: now, primary: { usedPercent: 70 } } },
    ];
    store.upsertQuotaWindows(parseQuotaCliOutput(JSON.stringify(entries), now).rows);
    const old = { ...entries[0], usage: { ...entries[0]?.usage, updatedAt: "2026-09-12T10:00:00Z", primary: { usedPercent: 3 } } };
    store.upsertQuotaWindows(parseQuotaCliOutput(JSON.stringify([old]), now).rows);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts.map((a) => [a.provider, a.account, a.windows[0]?.used_percent])).toEqual([
      ["a", "bc", 70], ["ab", "c", 20],
    ]);
  });

  it("缺少来源采样时间不冒充新值；无效可选字段和超长身份不会破坏合同", () => {
    const store = memoryStore();
    const now = "2026-09-12T12:00:00.000Z";
    const usage = { updatedAt: now, primary: { usedPercent: null, windowMinutes: 1.5, resetsAt: "not-a-time" } };
    const result = parseQuotaCliOutput(JSON.stringify([
      { provider: "valid", usage },
      { provider: "missing-time", usage: { primary: { usedPercent: 30 } } },
      { provider: "x".repeat(65), usage },
      { provider: "invalid-account", usage: { ...usage, identity: { accountID: "x".repeat(513) } } },
      { provider: "future", usage: { ...usage, updatedAt: "2026-09-13T12:00:00Z" } },
    ]), now);
    expect(result.skippedProviders).toBe(3);
    store.upsertQuotaWindows(result.rows);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(validateContractAtVersion("quota", "1.1.0", projection).errors).toEqual([]);
    expect(projection.accounts.find((a) => a.provider === "future")?.windows[0]?.stale).toBe(true);
    expect(projection.accounts.find((a) => a.provider === "valid")?.windows[0]).toMatchObject({
      used_percent: null, window_minutes: null, resets_at: null,
    });
  });

  it("命令非零退出但 stdout 仍有有效窗口时入库，失败项只记部分来源", async () => {
    const store = memoryStore();
    const now = "2026-09-20T07:58:00.000Z";
    const sampler = new QuotaSampler({
      config: quotaConfig(fakeQuotaCommand(fixtureDirectory(), [
        {
          provider: "devin",
          usage: {
            identity: { accountOrganization: "fixture-org", providerID: "devin" },
            updatedAt: now,
            primary: { usedPercent: 0, windowMinutes: 1440, resetDescription: "Daily" },
            secondary: { usedPercent: 50, windowMinutes: 10080, resetDescription: "Weekly" },
          },
        },
        { provider: "kimi", error: "expired" },
      ], 1)),
      store,
    });
    expect(await sampler.sampleNow()).toBe(true);
    const projection = buildProjection(store, new Date(now), { staleMs: 900_000, intervalMs: 300_000 });
    expect(projection.accounts.map((account) => [account.provider, account.label])).toEqual([
      ["devin", "Devin"],
    ]);
    expect(projection.sampler.last_error).toMatch(/^部分来源不可用（1 项）/);
    expect(projection.accounts[0]?.windows.map((window) => [window.key, window.used_percent])).toEqual([
      ["primary", 0],
      ["secondary", 50],
    ]);
  });

  it("全部来源失败不记录成功；命令 stderr 不进入状态，失败也通知订阅者", async () => {
    const store = memoryStore();
    let updates = 0;
    const sampler = new QuotaSampler({
      config: quotaConfig(fakeQuotaCommand(fixtureDirectory(), [{ provider: "codex", error: "secret-marker" }])),
      store, onUpdate: () => { updates += 1; },
    });
    expect(await sampler.sampleNow()).toBe(false);
    expect(store.quotaSamplerState().last_success_at).toBeNull();
    const failing = new QuotaSampler({
      config: quotaConfig(`${JSON.stringify(process.execPath)} -e "process.stderr.write('secret-marker');process.exit(1)"`),
      store, onUpdate: () => { updates += 1; },
    });
    expect(await failing.sampleNow()).toBe(false);
    expect(JSON.stringify(store.quotaSamplerState())).not.toContain("secret-marker");
    expect(updates).toBe(2);
    store.recordQuotaFailure(new Date().toISOString(), "legacy command secret-marker");
    expect(JSON.stringify(buildProjection(store, new Date(), { staleMs: 900_000, intervalMs: 300_000 }))).not.toContain("secret-marker");
  });

  it("停止时取消活采样并等它结束，再关闭数据库", async () => {
    const store = new Store(":memory:");
    const sampler = new QuotaSampler({
      config: quotaConfig(`${JSON.stringify(process.execPath)} -e "setTimeout(()=>{},60000)"`),
      store,
    });
    const sampling = sampler.sampleNow();
    await sampler.stop();
    expect(await sampling).toBe(false);
    expect(store.quotaSamplerState().last_error).toBeNull();
    store.close();
  });

  it("WS 与 REST：quota:view 决定 quota.sync/quota.updated 与 GET /v1/quota 可见性", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-quota-"));
    directories.push(directory);
    const sampledAt = new Date().toISOString();
    const config: GatewayConfig = {
      host: "127.0.0.1",
      port: 0,
      databasePath: join(directory, "state.sqlite"),
      eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"),
      sourceToken: "source-token-0123456789abcdef",
      ownerToken: "owner-token-0123456789abcdefg",
      pairingTtlMs: 60_000,
      maxBodyBytes: 32 * 1024,
      callback: null,
      ntfy: null,
      quota: quotaConfig(fakeQuotaCommand(directory, cliPayload(sampledAt)), {
        intervalMs: 3_600_000,
      }),
    };
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    // 等启动时的即时采样落库，quota.sync 才有确定性内容
    expect(await gateway.quota?.sampleNow()).toBe(true);

    const pairAndAuth = async (
      deviceId: string,
      scopes: string[],
    ): Promise<{ inbox: SocketInbox; token: string }> => {
      const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
      sockets.push(socket);
      const inbox = new SocketInbox(socket);
      await inbox.next("hello");
      socket.send(
        JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }),
      );
      const challenge = await inbox.next("pairing.required");
      const approvalResponse = await fetch(
        `${address.url}/v1/pairings/${String(challenge.code)}/approve`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.ownerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ role: "surface", scopes, target: "web-surface" }),
        },
      );
      expect(approvalResponse.status).toBe(200);
      const approval = (await approvalResponse.json()) as { token: string };
      await inbox.next("pairing.approved");
      socket.send(
        JSON.stringify({ type: "auth", device_id: deviceId, token: approval.token }),
      );
      await inbox.next("auth.ok");
      return { inbox, token: approval.token };
    };

    const scoped = await pairAndAuth("quota-web-scoped", [
      "activity:view",
      "activity:read",
      "reply:create",
      "quota:view",
    ]);
    const plain = await pairAndAuth("quota-web-plain", [
      "activity:view",
      "activity:read",
      "reply:create",
    ]);

    await scoped.inbox.next("sync");
    const quotaSync = await scoped.inbox.next("quota.sync");
    const syncQuota = quotaSync.quota as {
      sampler: { configured: boolean; last_success_at: string | null };
      accounts: Array<{ provider: string }>;
    };
    expect(syncQuota.sampler.configured).toBe(true);
    expect(syncQuota.sampler.last_success_at).not.toBeNull();
    expect(syncQuota.accounts.map((account) => account.provider)).toEqual([
      "claude",
      "codex",
    ]);
    expect(validateContractAtVersion("quota", "1.1.0", syncQuota).valid).toBe(true);

    await plain.inbox.next("sync");
    plain.inbox.takeQueued("quota.sync");
    plain.inbox.takeQueued("quota.updated");

    // 采样成功广播 quota.updated：只到有 scope 的会话
    expect(await gateway.quota?.sampleNow()).toBe(true);
    const updated = await scoped.inbox.next("quota.updated");
    expect((updated.quota as { accounts: unknown[] }).accounts.length).toBe(2);

    // 无 scope 设备在 ping/pong 往返后仍无任何 quota 帧
    const plainSocket = sockets[sockets.length - 1];
    plainSocket?.send(JSON.stringify({ type: "ping" }));
    await plain.inbox.next("pong");
    expect(plain.inbox.takeQueued("quota.sync")).toBeUndefined();
    expect(plain.inbox.takeQueued("quota.updated")).toBeUndefined();

    // REST：设备 token + scope 200；无 scope 403；owner token 200
    const deviceResponse = await fetch(`${address.url}/v1/quota`, {
      headers: {
        Authorization: `Bearer ${scoped.token}`,
        "x-octo-device-id": "quota-web-scoped",
      },
    });
    expect(deviceResponse.status).toBe(200);
    expect(deviceResponse.headers.get("cache-control")).toBe("no-store");
    const body = (await deviceResponse.json()) as {
      quota: { accounts: Array<{ provider: string }> };
    };
    expect(body.quota.accounts.map((account) => account.provider)).toEqual([
      "claude",
      "codex",
    ]);

    const forbidden = await fetch(`${address.url}/v1/quota`, {
      headers: {
        Authorization: `Bearer ${plain.token}`,
        "x-octo-device-id": "quota-web-plain",
      },
    });
    expect(forbidden.status).toBe(403);

    const owner = await fetch(`${address.url}/v1/quota`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(owner.status).toBe(200);

    const anonymous = await fetch(`${address.url}/v1/quota`);
    expect(anonymous.status).toBe(401);
  });
});
