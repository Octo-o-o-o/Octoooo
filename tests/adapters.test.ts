import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  derivedMacDeviceId,
  resolveMacDeviceId,
} from "../src/adapters/mac-surface.js";
import { r6Gateway, owner as r6Owner, source as r6Source } from "./helpers/r6-gateway.js";
import { MacNotificationSession } from "../src/adapters/mac-notification-session.js";
import { NtfyAdapter } from "../src/adapters/ntfy.js";
import {
  MacNotifier,
  type CommandRunner,
} from "../src/adapters/mac-notifier.js";
import { verifyCallback } from "../src/callbacks.js";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
import { SENSITIVE_SUMMARY_TITLE } from "../src/presentation.js";
import type { Activity } from "../src/types.js";

const activity: Activity = {
  schema_version: "1.1.0",
  id: randomUUID(),
  owner: "owner",
  correlation_id: randomUUID(),
  title: "Adapter 测试",
  body: "不可信文本 ' ; $(touch never)",
  source: { id: "webhook", kind: "source" },
  urgency: "normal",
  sensitivity: "low",
  presentation_request: "full",
  actions: [],
  status: "unread",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  read_at: null,
  dismissed_at: null,
  deliveries: [],
};

const sensitiveActivity: Activity = {
  ...activity,
  id: randomUUID(),
  title: "敏感标题-SECRET-TITLE",
  body: "敏感正文-SECRET-BODY",
  sensitivity: "high",
  actions: [{ id: "approve", label: "批准转账-SECRET-LABEL", kind: "choice" }],
};

describe("surface adapters", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];

  afterEach(async () => {
    for (const gateway of gateways.splice(0)) await gateway.stop();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("ntfy 使用 JSON publish，并生成签名 POST action", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "ntfy-message" }), { status: 200 }),
    );
    const secret = "callback-secret-0123456789abcdef";
    const adapter = new NtfyAdapter(
      {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: secret,
      },
      fetchMock,
    );
    await adapter.publish(activity, "full");
    const request = fetchMock.mock.calls[0];
    expect(request?.[0]).toBe("https://ntfy.sh");
    const body = JSON.parse(String(request?.[1]?.body)) as {
      actions: Array<{ method: string; url: string }>;
      topic: string;
    };
    expect(body).toMatchObject({
      topic: "private-test-topic",
      actions: [{ method: "POST" }],
    });
    expect(body).not.toHaveProperty("priority");
    const callback = new URL(body.actions[0]?.url ?? "");
    const parts = callback.pathname.split("/");
    expect(
      verifyCallback(
        secret,
        "ntfy",
        parts.at(-2) ?? "",
        parts.at(-1) ?? "",
      ),
    ).toBe(true);
  });

  it("配置 OCTO_NTFY_PRIORITY=4 时 publish JSON 发出整数 priority: 4", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "ntfy-message" }), { status: 200 }),
    );
    const adapter = new NtfyAdapter(
      {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
        priority: 4,
      },
      fetchMock,
    );
    await adapter.publish(activity, "full");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      priority: unknown;
    };
    expect(body.priority).toBe(4);
    expect(JSON.stringify(body)).toContain('"priority":4');
  });

  it("Mac 默认 device id 由 hostname 哈希派生且可被非空环境变量覆盖", () => {
    const hashed = (hostname: string): string =>
      `mac-${createHash("sha256").update(hostname, "utf8").digest("hex").slice(0, 12)}`;
    expect(derivedMacDeviceId("  HOST.Example  ")).toBe(hashed("host.example"));
    expect(derivedMacDeviceId("HOST.Example")).toBe(derivedMacDeviceId("host.example"));
    expect(derivedMacDeviceId("alpha")).not.toBe(derivedMacDeviceId("beta"));
    expect(derivedMacDeviceId("HOST.Example")).toMatch(/^mac-[a-f0-9]{12}$/);
    expect(resolveMacDeviceId({ OCTO_MAC_DEVICE_ID: "mac-custom-id" }, "ignored")).toBe(
      "mac-custom-id",
    );
    expect(resolveMacDeviceId({ OCTO_MAC_DEVICE_ID: "" }, "HOST.Example")).toBe(
      hashed("host.example"),
    );
    expect(resolveMacDeviceId({}, "HOST.Example")).toBe(hashed("host.example"));
  });

  it("Mac terminal-notifier 命令不插入消息文本，fallback 以 argv 调 osascript", async () => {
    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = {
      run: vi.fn(async (command: string, args: string[]) => {
        calls.push({ command, args });
      }),
    };
    const notifier = new MacNotifier(
      {
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
        terminalNotifierCommand: "terminal-notifier",
      },
      runner,
    );
    expect(await notifier.notify(activity, "full")).toEqual({
      backend: "terminal-notifier",
      interactive: true,
    });
    const execute = calls[0]?.args.at(-1) ?? "";
    expect(execute).not.toContain(activity.title);
    expect(execute).not.toContain(activity.body);
    expect(await notifier.remove(activity.id)).toBe(true);
    expect(calls.at(-1)).toEqual({
      command: "terminal-notifier",
      args: ["-remove", `octoooo-${activity.id}`],
    });

    calls.length = 0;
    let attempt = 0;
    const fallbackRunner: CommandRunner = {
      run: async (command, args) => {
        attempt += 1;
        if (attempt === 1) throw new Error("terminal-notifier unavailable");
        calls.push({ command, args });
      },
    };
    const fallback = new MacNotifier(
      {
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
      },
      fallbackRunner,
    );
    expect(await fallback.notify(activity, "full")).toEqual({
      backend: "osascript",
      interactive: false,
    });
    expect(calls[0]?.command).toBe("/usr/bin/osascript");
    expect(calls[0]?.args.slice(-2)).toEqual([activity.title, activity.body]);
    expect(calls[0]?.args.slice(0, -2).join(" ")).not.toContain(activity.body);
  });

  it("callback URL 用 URL API 保留 base path，不把路径拼进 query/fragment", () => {
    const secret = "callback-secret-0123456789abcdef";
    const ntfy = new NtfyAdapter({
      serverUrl: "https://ntfy.sh",
      topic: "private-test-topic",
      callbackBaseUrl: "https://cb.example/base",
      callbackSecret: secret,
    });
    const ntfyUrl = new URL(ntfy.callbackUrl(activity.id));
    expect(ntfyUrl.origin).toBe("https://cb.example");
    expect(ntfyUrl.pathname.startsWith("/base/v1/callbacks/ntfy/")).toBe(true);
    expect(ntfyUrl.search).toBe("");
    expect(ntfyUrl.hash).toBe("");

    const ntfySlash = new NtfyAdapter({
      serverUrl: "https://ntfy.sh",
      topic: "private-test-topic",
      callbackBaseUrl: "https://cb.example/base/",
      callbackSecret: secret,
    });
    expect(new URL(ntfySlash.callbackUrl(activity.id)).pathname).toBe(ntfyUrl.pathname);

    const mac = new MacNotifier({
      callbackBaseUrl: "https://cb.example/base",
      callbackSecret: secret,
    });
    const macUrl = new URL(mac.callbackUrl(activity.id));
    expect(macUrl.pathname.startsWith("/base/v1/callbacks/mac/")).toBe(true);
    expect(macUrl.search).toBe("");
    expect(macUrl.hash).toBe("");
  });

  it("ntfy/mac 按呈现档：silent 不发、summary 不含 body、full 含 title+body，且只有 ack action", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "ntfy-message" }), { status: 200 }),
    );
    const ntfy = new NtfyAdapter(
      {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
      },
      fetchMock,
    );
    await ntfy.publish(activity, "silent");
    expect(fetchMock).not.toHaveBeenCalled();

    await ntfy.publish(activity, "summary");
    const summary = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      title: string;
      message?: string;
      actions: Array<{ action: string; label: string }>;
    };
    // low 标题允许公开；high 的固定标题在下一场景独立验证。
    expect(summary.title).toBe(activity.title);
    expect(summary.message).toBeUndefined();
    expect(JSON.stringify(summary)).not.toContain(activity.body);
    expect(JSON.stringify(summary)).toContain(activity.title);
    expect(summary.actions).toEqual([
      expect.objectContaining({ action: "http", label: "确认收到" }),
    ]);
    expect(summary.actions).toHaveLength(1);

    await ntfy.publish(activity, "full");
    const full = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      title: string;
      message: string;
      actions: unknown[];
    };
    expect(full.title).toBe(activity.title);
    expect(full.message).toBe(activity.body);
    expect(full.actions).toHaveLength(1);

    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = {
      run: vi.fn(async (command: string, args: string[]) => {
        calls.push({ command, args });
      }),
    };
    const notifier = new MacNotifier(
      {
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
        terminalNotifierCommand: "terminal-notifier",
      },
      runner,
    );
    expect(await notifier.notify(activity, "silent")).toEqual({
      backend: "skipped",
      interactive: false,
    });
    expect(runner.run).not.toHaveBeenCalled();

    await notifier.notify(activity, "summary");
    expect(calls[0]?.args).toEqual(
      expect.arrayContaining(["-title", activity.title, "-message", activity.title]),
    );
    expect(calls[0]?.args.includes(activity.body)).toBe(false);
    expect(calls[0]?.args.includes(activity.title)).toBe(true);

    await notifier.notify(activity, "full");
    expect(calls[1]?.args).toEqual(
      expect.arrayContaining(["-title", activity.title, "-message", activity.body]),
    );
  });

  it("summary 档遇 high 敏感性：ntfy/mac 不泄漏 title/body/action 标签，full 档不变", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "ntfy-message" }), { status: 200 }),
    );
    const ntfy = new NtfyAdapter(
      {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
      },
      fetchMock,
    );
    await ntfy.publish(sensitiveActivity, "summary");
    const summary = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      title: string;
      message?: string;
    };
    expect(summary.title).toBe(SENSITIVE_SUMMARY_TITLE);
    expect(summary.message).toBeUndefined();
    const summaryText = JSON.stringify(summary);
    expect(summaryText).not.toContain(sensitiveActivity.title);
    expect(summaryText).not.toContain(sensitiveActivity.body);
    expect(summaryText).not.toContain(sensitiveActivity.actions[0]?.label ?? "");

    await ntfy.publish(sensitiveActivity, "full");
    const full = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      title: string;
      message: string;
    };
    expect(full.title).toBe(sensitiveActivity.title);
    expect(full.message).toBe(sensitiveActivity.body);

    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = {
      run: vi.fn(async (command: string, args: string[]) => {
        calls.push({ command, args });
      }),
    };
    const notifier = new MacNotifier(
      {
        callbackBaseUrl: "https://gateway.example.invalid",
        callbackSecret: "callback-secret-0123456789abcdef",
        terminalNotifierCommand: "terminal-notifier",
      },
      runner,
    );
    await notifier.notify(sensitiveActivity, "summary");
    const argsText = calls[0]?.args.join(" ") ?? "";
    expect(argsText).not.toContain(sensitiveActivity.title);
    expect(argsText).not.toContain(sensitiveActivity.body);
    expect(argsText).not.toContain(sensitiveActivity.actions[0]?.label ?? "");
    expect(calls[0]?.args).toEqual(
      expect.arrayContaining(["-title", SENSITIVE_SUMMARY_TITLE]),
    );

    await notifier.notify(sensitiveActivity, "full");
    expect(calls[1]?.args).toEqual(
      expect.arrayContaining([
        "-title",
        sensitiveActivity.title,
        "-message",
        sensitiveActivity.body,
      ]),
    );
  });

  it("NtfyAdapter 构造时校验配置，非法字段抛出中文错误", () => {
    const valid = {
      serverUrl: "https://ntfy.sh",
      topic: "private-test-topic",
      callbackBaseUrl: "https://gateway.example.invalid",
      callbackSecret: "callback-secret-0123456789abcdef",
    };
    expect(() => new NtfyAdapter(valid)).not.toThrow();
    expect(() => new NtfyAdapter({ ...valid, serverUrl: "not-a-url" })).toThrow(
      /serverUrl/,
    );
    expect(() => new NtfyAdapter({ ...valid, serverUrl: "ftp://ntfy.sh" })).toThrow(
      /serverUrl/,
    );
    expect(() => new NtfyAdapter({ ...valid, topic: "" })).toThrow(/topic/);
    expect(() => new NtfyAdapter({ ...valid, topic: "   " })).toThrow(/topic/);
    expect(
      () => new NtfyAdapter({ ...valid, callbackBaseUrl: "not-a-url" }),
    ).toThrow(/callbackBaseUrl/);
    expect(() => new NtfyAdapter({ ...valid, callbackSecret: "" })).toThrow(
      /callbackSecret/,
    );
  });

  it("MacNotifier 构造时校验配置，非法字段抛出中文错误", () => {
    const valid = {
      callbackBaseUrl: "https://gateway.example.invalid",
      callbackSecret: "callback-secret-0123456789abcdef",
    };
    expect(() => new MacNotifier(valid)).not.toThrow();
    expect(() => new MacNotifier({ ...valid, callbackBaseUrl: "not-a-url" })).toThrow(
      /callbackBaseUrl/,
    );
    expect(() => new MacNotifier({ ...valid, callbackSecret: "" })).toThrow(
      /callbackSecret/,
    );
  });

  it("ntfy callback 只记 delivery acknowledged，Activity read 不变", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ntfy-"));
    directories.push(directory);
    const callbackSecret = "callback-secret-0123456789abcdef";
    const ntfyFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "sent" }), { status: 200 }),
    );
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
      callback: {
        baseUrl: "http://127.0.0.1:0",
        secret: callbackSecret,
      },
      ntfy: {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "http://127.0.0.1:0",
        callbackSecret,
      },
    };
    const gateway = new Gateway(config, { fetch: ntfyFetch });
    gateways.push(gateway);
    const address = await gateway.start();
    gateway.routing.setContext("away");
    if (config.callback === null || config.ntfy === null) {
      throw new Error("测试 ntfy 配置缺失");
    }
    config.callback.baseUrl = address.url;
    config.ntfy.callbackBaseUrl = address.url;

    const response = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "ntfy", body: "receiver-only" }),
    });
    expect(response.status).toBe(201);
    const created = (await response.json()) as {
      activity: Activity;
      warnings: string[];
    };
    expect(created.warnings).toEqual([]);
    expect(created.activity.deliveries).toEqual([
      expect.objectContaining({ surface_id: "ntfy-mobile", status: "delivered" }),
    ]);

    const publishBody = JSON.parse(
      String(ntfyFetch.mock.calls[0]?.[1]?.body),
    ) as { actions: Array<{ url: string }> };
    const callbackResponse = await fetch(publishBody.actions[0]?.url ?? "", {
      method: "POST",
    });
    expect(callbackResponse.status).toBe(200);
    expect(await callbackResponse.json()).toEqual({
      activity_id: created.activity.id,
      delivery_status: "acknowledged",
      activity_status: "unread",
    });
    expect(gateway.activities.get(created.activity.id)).toMatchObject({
      status: "unread",
      read_at: null,
      deliveries: [
        expect.objectContaining({
          surface_id: "ntfy-mobile",
          status: "acknowledged",
        }),
      ],
    });
  });
});

describe("Mac notification authorization during asynchronous sends", () => {
  it("DND authorized query sync never sends notifications; routed live events still do", async () => {
    const f = await r6Gateway(); const calls: string[][] = [];
    const session = new MacNotificationSession(new MacNotifier({ callbackBaseUrl: "http://127.0.0.1:9999", callbackSecret: "synthetic-routing-secret" }, {
      run: async (_command, args) => { calls.push(args); },
    }));
    try {
      let phone = await f.pair("mac-routing", ["activity:view"], undefined, "mac-notification");
      expect((await f.request("/v1/context", r6Owner, "POST", { context: "dnd" })).status).toBe(200);
      const response = await f.request("/v1/events", r6Source, "POST", { title: "DND fixture", body: "body", sensitivity: "low" });
      const created = await response.json() as { activity: Activity; routing: { targets: string[] } };
      expect(created.routing.targets).not.toContain(`device:${phone.id}`);
      expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, r6Owner, "PUT", {
        source_ids: ["webhook"], activity_ids: [], source_keys: [], include_history: true,
      })).status).toBe(200);
      phone = await f.reconnect(phone.id, phone.token); session.activate();
      expect((phone.sync.activities as Activity[]).some((item) => item.id === created.activity.id)).toBe(true);
      await session.synchronize(phone.sync.activities as Activity[]); expect(calls).toEqual([]);
      expect((await f.request("/v1/context", r6Owner, "POST", { context: "home" })).status).toBe(200);
      expect((await f.request("/v1/events", r6Source, "POST", { title: "Routed fixture", body: "body", sensitivity: "low" })).status).toBe(201);
      await phone.inbox.next("notification.policy.changed");
      await session.policyChanged();
      const routed = await phone.inbox.next("activity.created");
      await session.present(routed.activity as Activity);
      expect(calls.filter((args) => args.includes("-title"))).toHaveLength(1);
      await session.synchronize([]);
      expect(calls.filter((args) => args.includes("-title"))).toHaveLength(1);
      expect(calls.some((args) => args.includes("-remove"))).toBe(true);
    } finally { await session.invalidate(); await f.close(); }
  });
  function pendingNotification() {
    const calls: Array<{ command: string; args: string[]; signal?: AbortSignal }> = [];
    let rejectFirst: (error: Error) => void = () => { throw new Error("notification did not start"); };
    const notifier = new MacNotifier({ callbackBaseUrl: "http://127.0.0.1:9999", callbackSecret: "synthetic-notification-secret" }, {
      run(command, args, signal) {
        calls.push({ command, args, ...(signal === undefined ? {} : { signal }) });
        if (calls.length === 1) return new Promise<void>((_resolve, reject) => { rejectFirst = reject; });
        return Promise.resolve();
      },
    });
    return { calls, session: new MacNotificationSession(notifier), fail: () => rejectFirst(new Error("synthetic delayed failure")) };
  }
  it("invalidating the connection identity cancels pending notification and suppresses fallback", async () => {
    const f = pendingNotification(); f.session.activate(); const pending = f.session.present(activity);
    await f.session.invalidate(); f.session.activate();
    f.fail(); expect(await pending).toMatchObject({ backend: "skipped" });
    expect(f.calls[0]!.signal?.aborted).toBe(true);
    expect(f.calls.some((call) => call.command === "/usr/bin/osascript")).toBe(false);
    expect(f.calls.some((call) => call.args.includes("-remove"))).toBe(true);
  });
  it("a notification policy change cancels an in-flight send while retaining the device session", async () => {
    const f = pendingNotification(); f.session.activate(); const pending = f.session.present(activity);
    await f.session.policyChanged(); f.fail();
    expect(await pending).toMatchObject({ backend: "skipped" });
    expect(f.calls.some((call) => call.command === "/usr/bin/osascript")).toBe(false);
    expect(await f.session.present(activity)).toMatchObject({ backend: "terminal-notifier" });
  });
  it("a changed projection is recomputed immediately before fallback", async () => {
    const f = pendingNotification(); f.session.activate(); const pending = f.session.present(activity);
    await f.session.update({ ...activity, sensitivity: "high" }); f.fail();
    expect(await pending).toMatchObject({ backend: "osascript" });
    const fallback = f.calls.find((call) => call.command === "/usr/bin/osascript")!;
    expect(fallback.args).toContain(SENSITIVE_SUMMARY_TITLE); expect(fallback.args).not.toContain(activity.title);
  });
  it("read/dismiss suppresses pending fallback without another notification", async () => {
    const f = pendingNotification(); f.session.activate(); const pending = f.session.present(activity);
    await f.session.update({ ...activity, status: "read" }); f.fail();
    expect(await pending).toMatchObject({ backend: "skipped" });
    expect(f.calls.some((call) => call.command === "/usr/bin/osascript")).toBe(false);
  });
});
