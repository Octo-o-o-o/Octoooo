import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  derivedMacDeviceId,
  resolveMacDeviceId,
} from "../src/adapters/mac-surface.js";
import { NtfyAdapter } from "../src/adapters/ntfy.js";
import {
  MacNotifier,
  type CommandRunner,
} from "../src/adapters/mac-notifier.js";
import { verifyCallback } from "../src/callbacks.js";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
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
  sensitivity: "high",
  presentation_request: "full",
  actions: [],
  status: "unread",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  read_at: null,
  dismissed_at: null,
  deliveries: [],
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
    expect(summary.title).toBe(activity.title);
    expect(summary.message).toBeUndefined();
    expect(JSON.stringify(summary)).not.toContain(activity.body);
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

    await notifier.notify(activity, "full");
    expect(calls[1]?.args).toEqual(
      expect.arrayContaining(["-title", activity.title, "-message", activity.body]),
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
