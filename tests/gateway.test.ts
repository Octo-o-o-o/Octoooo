import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedCallbackUrl } from "../src/callbacks.js";
import type { GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { SQLITE_SIDECAR_SUFFIXES, lstatOptional } from "../src/private-fs.js";
import { hashToken } from "../src/security.js";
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

function waitForClose(socket: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("等待 close 超时")), 2_000);
    socket.once("close", (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    });
  });
}

function isolatedConfig(
  directory: string,
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  return {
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
    ...overrides,
  };
}

function captureStderr(): { dump: () => string; restore: () => void } {
  const chunks: string[] = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | ((err?: Error | null) => void),
    cb?: (err?: Error | null) => void,
  ) => {
    chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    if (typeof encoding === "function") {
      return originalWrite(chunk, encoding);
    }
    return originalWrite(chunk, encoding, cb);
  }) as typeof process.stderr.write;
  return {
    dump: () => chunks.join(""),
    restore: () => {
      process.stderr.write = originalWrite;
    },
  };
}

async function approvePairing(
  baseUrl: string,
  code: string,
  ownerToken: string,
  target = "web-surface",
): Promise<Response> {
  return fetch(`${baseUrl}/v1/pairings/${code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: "surface",
      scopes: ["activity:view", "activity:read", "reply:create"],
      target,
    }),
  });
}

describe("HTTP + WebSocket 网关", () => {
  const gateways: Gateway[] = [];
  const sockets: WebSocket[] = [];
  const directories: string[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.terminate();
    }
    for (const gateway of gateways.splice(0)) {
      await gateway.stop();
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("未批准设备无业务权限，批准后可收显、已读和安全回程", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-"));
    directories.push(directory);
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
    };
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const pageResponse = await fetch(address.url);
    expect(pageResponse.status).toBe(200);
    expect(pageResponse.headers.get("content-security-policy")).toContain(
      "object-src 'none'",
    );
    expect(await pageResponse.text()).toContain("OCTOOOO");
    const deviceIdScript = await fetch(`${address.url}/device-id.js`);
    expect(deviceIdScript.status).toBe(200);
    expect(await deviceIdScript.text()).toContain("getRandomValues");
    const socket = new WebSocket(address.url.replace("http", "ws") + "/ws");
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");

    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-test",
        label: "测试网页",
      }),
    );
    const challenge = await inbox.next("pairing.required");
    expect(challenge.code).toMatch(/^[0-9]{6}$/);

    socket.send(
      JSON.stringify({ type: "reply.submit", text: "批准前不应写入" }),
    );
    expect(await inbox.next("error")).toMatchObject({ error: "设备尚未认证" });

    const approvalResponse = await fetch(
      `${address.url}/v1/pairings/${String(challenge.code)}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
          target: "web-surface",
        }),
      },
    );
    expect(approvalResponse.status).toBe(200);
    const approval = (await approvalResponse.json()) as {
      token: string;
      device_id: string;
    };
    expect(await inbox.next("pairing.approved")).toMatchObject({
      device_id: "web-test",
      token: approval.token,
    });

    socket.send(
      JSON.stringify({
        type: "auth",
        device_id: approval.device_id,
        token: approval.token,
      }),
    );
    expect(await inbox.next("auth.ok")).toMatchObject({
      device: { id: "web-test", role: "surface", target: "web-surface" },
    });
    expect(await inbox.next("sync")).toMatchObject({ activities: [] });

    const createdMessage = inbox.next("activity.created");
    const createResponse = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "hello", body: "完整链路" }),
    });
    expect(createResponse.status).toBe(201);
    const created = await createdMessage;
    const activity = created.activity as { id: string; status: string };
    expect(activity.status).toBe("unread");

    const updateMessage = inbox.next("activity.updated");
    socket.send(
      JSON.stringify({ type: "activity.read", activity_id: activity.id }),
    );
    expect(await updateMessage).toMatchObject({
      activity: { id: activity.id, status: "read" },
    });

    socket.send(
      JSON.stringify({
        type: "reply.submit",
        activity_id: activity.id,
        text: "回到测试端",
      }),
    );
    expect(await inbox.next("reply.accepted")).toMatchObject({
      destination: "test-inbox",
      event: { security: { side_effect_allowed: false } },
    });

    const testInboxResponse = await fetch(`${address.url}/v1/test-inbox`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(testInboxResponse.status).toBe(200);
    expect(await testInboxResponse.json()).toMatchObject({
      replies: [{ device_id: "web-test", text: "回到测试端" }],
    });

    const unauthorized = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "拒绝", body: "无 token" }),
    });
    expect(unauthorized.status).toBe(401);
  });

  it("历史/dismiss/待批准配对列表端点按认证与 scope 收敛", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-history-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    const pairViaWs = async (
      deviceId: string,
      label: string,
    ): Promise<{ socket: WebSocket; inbox: SocketInbox; token: string }> => {
      const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
      sockets.push(socket);
      const inbox = new SocketInbox(socket);
      await inbox.next("hello");
      socket.send(JSON.stringify({ type: "pair.request", device_id: deviceId, label }));
      const challenge = await inbox.next("pairing.required");
      const approvalResponse = await approvePairing(
        address.url,
        String(challenge.code),
        config.ownerToken,
      );
      expect(approvalResponse.status).toBe(200);
      const approval = (await approvalResponse.json()) as {
        token: string;
        device_id: string;
      };
      socket.send(
        JSON.stringify({
          type: "auth",
          device_id: approval.device_id,
          token: approval.token,
        }),
      );
      await inbox.next("auth.ok");
      await inbox.next("sync");
      return { socket, inbox, token: approval.token };
    };

    const first = await pairViaWs("web-history-1", "第一台");
    const second = await pairViaWs("web-history-2", "第二台");

    const postEvent = async (title: string): Promise<string> => {
      const response = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body: `${title} 正文` }),
      });
      expect(response.status).toBe(201);
      const body = (await response.json()) as { activity: { id: string } };
      return body.activity.id;
    };
    const readId = await postEvent("将已读");
    const dismissedId = await postEvent("将关闭");
    const unreadId = await postEvent("保持未读");

    // WS 已读 + WS 关闭，双端各自收敛。
    const firstReadUpdate = first.inbox.next("activity.updated");
    const secondReadUpdate = second.inbox.next("activity.updated");
    first.socket.send(
      JSON.stringify({ type: "activity.read", activity_id: readId }),
    );
    expect(await firstReadUpdate).toMatchObject({
      activity: { id: readId, status: "read" },
    });
    expect(await secondReadUpdate).toMatchObject({
      activity: { id: readId, status: "read" },
    });

    const firstDismissUpdate = first.inbox.next("activity.updated");
    const secondDismissUpdate = second.inbox.next("activity.updated");
    first.socket.send(
      JSON.stringify({ type: "activity.dismiss", activity_id: dismissedId }),
    );
    expect(await firstDismissUpdate).toMatchObject({
      activity: { id: dismissedId, status: "dismissed" },
    });
    expect(await secondDismissUpdate).toMatchObject({
      activity: { id: dismissedId, status: "dismissed" },
    });

    const deviceHeaders = {
      Authorization: `Bearer ${first.token}`,
      "x-octo-device-id": "web-history-1",
    };

    const syncList = await fetch(`${address.url}/v1/activities`, {
      headers: deviceHeaders,
    });
    expect(syncList.status).toBe(200);
    const syncBody = (await syncList.json()) as {
      activities: Array<{ id: string }>;
    };
    expect(syncBody.activities.map((item) => item.id)).toEqual([unreadId]);

    const historyList = await fetch(
      `${address.url}/v1/activities?scope=history`,
      { headers: deviceHeaders },
    );
    expect(historyList.status).toBe(200);
    const historyBody = (await historyList.json()) as {
      activities: Array<{ id: string; status: string; dismissed_at: string | null }>;
    };
    expect(historyBody.activities.map((item) => item.id).sort()).toEqual(
      [readId, dismissedId, unreadId].sort(),
    );
    const dismissed = historyBody.activities.find(
      (item) => item.id === dismissedId,
    );
    expect(dismissed?.status).toBe("dismissed");
    expect(dismissed?.dismissed_at).not.toBeNull();

    const badScope = await fetch(`${address.url}/v1/activities?scope=whatever`, {
      headers: deviceHeaders,
    });
    expect(badScope.status).toBe(400);

    const historyNoAuth = await fetch(
      `${address.url}/v1/activities?scope=history`,
    );
    expect(historyNoAuth.status).toBe(401);

    const httpDismiss = await fetch(
      `${address.url}/v1/activities/${unreadId}/dismiss`,
      { method: "POST", headers: deviceHeaders },
    );
    expect(httpDismiss.status).toBe(200);
    expect(await httpDismiss.json()).toMatchObject({
      activity: { id: unreadId, status: "dismissed" },
      event: { type: "activity.dismissed" },
    });

    const missingDismiss = await fetch(
      `${address.url}/v1/activities/${randomUUID()}/dismiss`,
      { method: "POST", headers: deviceHeaders },
    );
    expect(missingDismiss.status).toBe(400);
    expect(await missingDismiss.json()).toEqual({ error: "Activity 不存在" });

    // 待批准配对列表：owner 可见，过期与已批准的不出现。
    const pending = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(pending);
    const pendingInbox = new SocketInbox(pending);
    await pendingInbox.next("hello");
    pending.send(
      JSON.stringify({ type: "pair.request", device_id: "web-pending", label: "待批准" }),
    );
    const pendingChallenge = await pendingInbox.next("pairing.required");
    gateway.store.createPairing({
      code: "111000",
      device_id: "web-expired",
      label: "已过期",
      requested_at: new Date(Date.now() - 120_000).toISOString(),
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      approved_at: null,
    });

    const pairingsNoAuth = await fetch(`${address.url}/v1/pairings`);
    expect(pairingsNoAuth.status).toBe(401);
    const pairingsDevice = await fetch(`${address.url}/v1/pairings`, {
      headers: deviceHeaders,
    });
    expect(pairingsDevice.status).toBe(401);

    const pairings = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(pairings.status).toBe(200);
    const pairingsBody = (await pairings.json()) as {
      pairings: Array<{ code: string; device_id: string }>;
    };
    expect(pairingsBody.pairings).toHaveLength(1);
    expect(pairingsBody.pairings[0]).toMatchObject({
      code: String(pendingChallenge.code),
      device_id: "web-pending",
      label: "待批准",
    });

    // 批准后从待批准列表消失。
    const approveResponse = await approvePairing(
      address.url,
      String(pendingChallenge.code),
      config.ownerToken,
    );
    expect(approveResponse.status).toBe(200);
    const afterApprove = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(((await afterApprove.json()) as { pairings: unknown[] }).pairings).toEqual(
      [],
    );
  });

  it("PWA 静态资源按正确内容类型服务，未知路径 404", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-pwa-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    const cases: Array<[string, string, string]> = [
      ["/manifest.webmanifest", "application/manifest+json", "Octoooo Surface"],
      ["/sw.js", "text/javascript", "octoooo-shell"],
      ["/offline.html", "text/html", "离线"],
      ["/favicon.svg", "image/svg", "svg"],
      ["/icons/icon.svg", "image/svg", "svg"],
      ["/icons/icon-192.png", "image/png", ""],
      ["/icons/icon-512.png", "image/png", ""],
      ["/icons/icon-maskable-512.png", "image/png", ""],
    ];
    for (const [path, contentType, bodyHint] of cases) {
      const response = await fetch(`${address.url}${path}`);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("content-type"), path).toContain(contentType);
      if (bodyHint) {
        expect(await response.text(), path).toContain(bodyHint);
      } else {
        const buffer = await response.arrayBuffer();
        expect(new Uint8Array(buffer).slice(1, 4), path).toEqual(
          new Uint8Array([0x50, 0x4e, 0x47]),
        );
      }
    }

    const missing = await fetch(`${address.url}/icons/nope.png`);
    expect(missing.status).toBe(404);
  });

  it("WS 显式客户端错误仍返回原消息，非法 JSON 为消息格式错误", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-client-error-"));
    directories.push(directory);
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
    };
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const socket = new WebSocket(address.url.replace("http", "ws") + "/ws");
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");

    socket.send("{not-json");
    expect(await inbox.next("error")).toMatchObject({ error: "消息格式错误" });

    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-client-error",
        label: "测试",
        extra: true,
      }),
    );
    expect(await inbox.next("error")).toMatchObject({ error: "消息含未知字段" });

    socket.send(JSON.stringify({ type: "ping" }));
    expect(await inbox.next("error")).toMatchObject({ error: "设备尚未认证" });
  });

  it("未认证 pair.request 的未知 Error 即使含不存在等词也只回固定内部错误", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-ws-internal-"));
    directories.push(directory);
    const sourceToken = "source-token-0123456789abcdef";
    const ownerToken = "owner-token-0123456789abcdefg";
    const posixPath = "/Users/Secret Workspace/events.jsonl";
    const privateIp = "10.20.30.40";
    const secrets = [sourceToken, ownerToken, posixPath, "Secret Workspace", privateIp];
    const config = isolatedConfig(directory, { sourceToken, ownerToken });
    const stderr = captureStderr();
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      rejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    const appendSpy = vi.spyOn(EventJournal.prototype, "append").mockImplementation(() => {
      throw new Error(
        `持久化文件不存在 ${posixPath} 已过期 不能恢复 违反契约 token=${sourceToken} owner=${ownerToken} addr=${privateIp}`,
      );
    });

    try {
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
      sockets.push(socket);
      const inbox = new SocketInbox(socket);
      await inbox.next("hello");
      socket.send(
        JSON.stringify({
          type: "pair.request",
          device_id: "web-journal-io",
          label: "journal-io",
        }),
      );
      const clientError = await inbox.next("error");
      expect(clientError).toEqual({ type: "error", error: "网关内部错误" });
      const clientDump = JSON.stringify(clientError);
      const stderrDump = stderr.dump();
      const rejectionDump = JSON.stringify(
        rejections.map((reason) =>
          reason instanceof Error ? { message: reason.message, stack: reason.stack } : reason,
        ),
      );
      expect(stderrDump).toContain("gateway.internal");
      expect(stderrDump).toContain("[path]");
      expect(stderrDump.split("\n").filter((line) => line.includes("gateway.internal"))).toHaveLength(
        1,
      );
      for (const secret of secrets) {
        expect(clientDump, secret).not.toContain(secret);
        expect(stderrDump, secret).not.toContain(secret);
        expect(rejectionDump, secret).not.toContain(secret);
      }
      expect(rejections).toEqual([]);
    } finally {
      appendSpy.mockRestore();
      stderr.restore();
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("HTTP typed client/domain error 保留原文与状态，未知 Error 即使含不存在也是 500", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-http-errors-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    const missingRoute = await fetch(`${address.url}/v1/not-a-route`);
    expect(missingRoute.status).toBe(404);
    expect(await missingRoute.json()).toEqual({ error: "未找到接口" });

    const missingPairing = await approvePairing(address.url, "000000", config.ownerToken);
    expect(missingPairing.status).toBe(400);
    expect(await missingPairing.json()).toEqual({ error: "配对码不存在" });

    gateway.store.createPairing({
      code: "654321",
      device_id: "expired-http",
      label: "过期",
      requested_at: new Date(Date.now() - 120_000).toISOString(),
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      approved_at: null,
    });
    const expired = await approvePairing(address.url, "654321", config.ownerToken);
    expect(expired.status).toBe(400);
    expect(await expired.json()).toEqual({ error: "配对码已过期" });

    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-http-client",
        label: "http-client",
      }),
    );
    const challenge = await inbox.next("pairing.required");
    const firstApproval = await approvePairing(
      address.url,
      String(challenge.code),
      config.ownerToken,
    );
    expect(firstApproval.status).toBe(200);
    const approval = (await firstApproval.json()) as { token: string; device_id: string };
    const reused = await approvePairing(address.url, String(challenge.code), config.ownerToken);
    expect(reused.status).toBe(400);
    expect(await reused.json()).toEqual({ error: "配对码已使用" });

    const missingActivity = await fetch(
      `${address.url}/v1/activities/${randomUUID()}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${approval.token}`,
          "x-octo-device-id": approval.device_id,
        },
      },
    );
    expect(missingActivity.status).toBe(400);
    expect(await missingActivity.json()).toEqual({ error: "Activity 不存在" });

    const created = gateway.activities.create({
      title: "dismissed",
      body: "dismissed",
      sourceId: "webhook",
    });
    gateway.store.updateActivityStatus(
      created.activity.id,
      "dismissed",
      new Date().toISOString(),
    );
    const dismissed = await fetch(
      `${address.url}/v1/activities/${created.activity.id}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${approval.token}`,
          "x-octo-device-id": approval.device_id,
        },
      },
    );
    expect(dismissed.status).toBe(400);
    expect(await dismissed.json()).toEqual({ error: "已 dismissed 的 Activity 不能恢复" });

    const posixPath = "/Users/Secret Workspace/events.jsonl";
    const privateIp = "10.20.30.40";
    const secrets = [config.sourceToken, config.ownerToken, posixPath, "Secret Workspace", privateIp];
    const stderr = captureStderr();
    const appendSpy = vi.spyOn(EventJournal.prototype, "append").mockImplementation(() => {
      throw new Error(
        `持久化文件不存在 ${posixPath} 已过期 不能恢复 违反契约 token=${config.sourceToken} addr=${privateIp}`,
      );
    });
    try {
      const internal = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "internal", body: "internal" }),
      });
      expect(internal.status).toBe(500);
      const body = (await internal.json()) as { error: string };
      expect(body).toEqual({ error: "网关内部错误" });
      const visible = `${JSON.stringify(body)}\n${stderr.dump()}`;
      expect(stderr.dump()).toContain("gateway.internal");
      for (const secret of secrets) {
        expect(visible, secret).not.toContain(secret);
      }
    } finally {
      appendSpy.mockRestore();
      stderr.restore();
    }
  });

  it("callback secret 与短 ntfy token 在 ntfy warning 和内部日志中按精确值脱敏", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-short-secrets-"));
    directories.push(directory);
    const callbackSecret = "short-callback-secret-24";
    const ntfyToken = "ntfy-tok";
    expect(callbackSecret.length).toBeGreaterThanOrEqual(24);
    expect(callbackSecret.length).toBeLessThan(40);
    expect(ntfyToken.length).toBeGreaterThan(0);
    expect(ntfyToken.length).toBeLessThan(24);
    const posixPath = "/Users/Secret Workspace/ntfy.log";
    const secrets = [callbackSecret, ntfyToken, posixPath, "Secret Workspace"];
    const ntfyFetch = vi.fn<typeof fetch>().mockRejectedValue(
      new Error(
        `ntfy failed callback=${callbackSecret} token=${ntfyToken} 不存在 ${posixPath}`,
      ),
    );
    const config = isolatedConfig(directory, {
      callback: {
        baseUrl: "http://127.0.0.1:1",
        secret: callbackSecret,
      },
      ntfy: {
        serverUrl: "https://ntfy.sh",
        topic: "private-test-topic",
        callbackBaseUrl: "http://127.0.0.1:1",
        callbackSecret,
        accessToken: ntfyToken,
      },
    });
    const gateway = new Gateway(config, { fetch: ntfyFetch });
    gateways.push(gateway);
    const address = await gateway.start();
    gateway.routing.setContext("away");
    if (config.callback === null || config.ntfy === null) {
      throw new Error("测试 ntfy 配置缺失");
    }
    config.callback.baseUrl = address.url;
    config.ntfy.callbackBaseUrl = address.url;

    const warningResponse = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "ntfy-secret", body: "ntfy-secret" }),
    });
    expect(warningResponse.status).toBe(201);
    const created = (await warningResponse.json()) as { warnings: string[] };
    expect(created.warnings.length).toBeGreaterThan(0);
    const warningDump = JSON.stringify(created);
    for (const secret of secrets) {
      expect(warningDump, secret).not.toContain(secret);
    }

    const stderr = captureStderr();
    const appendSpy = vi.spyOn(EventJournal.prototype, "append").mockImplementation(() => {
      throw new Error(
        `持久化文件不存在 ${posixPath} callback=${callbackSecret} ntfy=${ntfyToken}`,
      );
    });
    try {
      const internal = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "log-secret", body: "log-secret" }),
      });
      expect(internal.status).toBe(500);
      const body = (await internal.json()) as { error: string };
      expect(body).toEqual({ error: "网关内部错误" });
      const visible = `${JSON.stringify(body)}\n${stderr.dump()}`;
      expect(stderr.dump()).toContain("gateway.internal");
      for (const secret of secrets) {
        expect(visible, secret).not.toContain(secret);
      }
    } finally {
      appendSpy.mockRestore();
      stderr.restore();
    }
  });

  function persistenceSnapshot(directory: string, databasePath: string, eventLogPath: string) {
    const paths = [
      databasePath,
      ...SQLITE_SIDECAR_SUFFIXES.map((suffix) => `${databasePath}${suffix}`),
      eventLogPath,
      join(directory, "data"),
      join(directory, "logs"),
    ];
    const listing = existsSync(directory) ? readdirSync(directory).sort() : [];
    const files = Object.fromEntries(
      paths.map((path) => {
        const stats = lstatOptional(path);
        if (stats === null) {
          return [path, { exists: false as const }];
        }
        const snapshot: {
          exists: boolean;
          mode: number;
          size: number;
          ino: number;
          mtimeMs: number;
          nlink: number;
          content?: string;
        } = {
          exists: true,
          mode: stats.mode,
          size: stats.size,
          ino: stats.ino,
          mtimeMs: stats.mtimeMs,
          nlink: stats.nlink,
        };
        if (stats.isFile() && !stats.isSymbolicLink()) {
          snapshot.content = readFileSync(path, "utf8");
        }
        return [path, snapshot];
      }),
    );
    return { listing, files };
  }

  async function captureGatewayRollbackError(gateway: Gateway): Promise<AggregateError> {
    try {
      await gateway.start();
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      return error as AggregateError;
    }
    throw new Error("应当启动失败");
  }

  function expectGatewayOriginalError(error: AggregateError, expected: string | RegExp): void {
    expect(error.message).toBe("网关启动回滚失败");
    expect(error.errors.length).toBeGreaterThan(1);
    expect(error.errors[0]).toBeInstanceOf(Error);
    const original = error.errors[0] as Error;
    if (typeof expected === "string") {
      expect(original.message).toContain(expected);
    } else {
      expect(original.message).toMatch(expected);
    }
    expect(error.cause).toBe(error.errors[0]);
  }

  function recoveryFiles(directory: string): string[] {
    if (!existsSync(directory)) {
      return [];
    }
    return readdirSync(directory)
      .filter((name) => name.startsWith(".octoooo-recovery-"))
      .sort()
      .map((name) => join(directory, name));
  }

  function expectRetainedSqliteArtifacts(mainPath: string, sidecarBase = mainPath): void {
    const main = lstatOptional(mainPath);
    expect(main).not.toBeNull();
    expect(main!.isSymbolicLink()).toBe(false);
    expect(main!.isFile()).toBe(true);
    expect(main!.mode & 0o777).toBe(0o600);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = lstatOptional(`${sidecarBase}${suffix}`);
      if (sidecar === null) continue;
      expect(sidecar.isSymbolicLink()).toBe(false);
      expect(sidecar.isFile()).toBe(true);
      expect(sidecar.mode & 0o777).toBe(0o600);
    }
  }

  function sidecarExistence(databasePath: string): Record<string, boolean> {
    return Object.fromEntries(
      SQLITE_SIDECAR_SUFFIXES.map((suffix) => {
        const path = `${databasePath}${suffix}`;
        return [path, existsSync(path)];
      }),
    );
  }

  function captureExistingSqlite(databasePath: string, database: Database.Database) {
    const stats = lstatOptional(databasePath);
    expect(stats).not.toBeNull();
    return {
      lstat: stats!,
      listing: readdirSync(dirname(databasePath)).sort(),
      master: database
        .prepare(
          "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
        )
        .all(),
      schemaVersion: database.pragma("schema_version", { simple: true }),
      userVersion: database.pragma("user_version", { simple: true }),
      journalMode: database.pragma("journal_mode", { simple: true }) as string,
      sidecars: sidecarExistence(databasePath),
    };
  }

  function expectUnchangedExistingSqlite(
    databasePath: string,
    before: ReturnType<typeof captureExistingSqlite>,
    inspect?: (database: Database.Database) => void,
  ): void {
    const afterLstat = lstatOptional(databasePath);
    expect(afterLstat).not.toBeNull();
    expect(afterLstat!.dev).toBe(before.lstat.dev);
    expect(afterLstat!.ino).toBe(before.lstat.ino);
    expect(afterLstat!.isFile()).toBe(true);
    expect(afterLstat!.nlink).toBe(1);
    expect(afterLstat!.mode & 0o777).toBe(0o600);
    expect(readdirSync(dirname(databasePath)).sort()).toEqual(before.listing);
    expect(sidecarExistence(databasePath)).toEqual(before.sidecars);
    const reopened = new Database(databasePath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(reopened.pragma("journal_mode", { simple: true })).toBe(
        before.journalMode,
      );
      expect(reopened.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(reopened.pragma("foreign_key_check")).toEqual([]);
      expect(
        reopened
          .prepare(
            "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
          )
          .all(),
      ).toEqual(before.master);
      expect(reopened.pragma("schema_version", { simple: true })).toBe(
        before.schemaVersion,
      );
      expect(reopened.pragma("user_version", { simple: true })).toBe(
        before.userVersion,
      );
      inspect?.(reopened);
    } finally {
      reopened.close();
    }
  }

  it("occupied-port 直接 new Gateway; start() 零落盘且既有文件不变", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-occupied-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    mkdirSync(join(directory, "logs"), { mode: 0o700 });
    chmodSync(join(directory, "logs"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const eventLogPath = join(directory, "logs", "events.jsonl");
    writeFileSync(databasePath, "keep-db", { mode: 0o600 });
    chmodSync(databasePath, 0o600);
    writeFileSync(eventLogPath, "keep-log\n", { mode: 0o600 });
    chmodSync(eventLogPath, 0o600);
    const blocker = createServer();
    await new Promise<void>((resolveListen) => blocker.listen(0, "127.0.0.1", resolveListen));
    const port = (blocker.address() as AddressInfo).port;
    const config = isolatedConfig(directory, { port, databasePath, eventLogPath });
    const before = persistenceSnapshot(directory, databasePath, eventLogPath);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    expect(persistenceSnapshot(directory, databasePath, eventLogPath)).toEqual(before);
    await expect(gateway.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
    expect(persistenceSnapshot(directory, databasePath, eventLogPath)).toEqual(before);
    await new Promise<void>((resolveClose, reject) => {
      blocker.close((error) => (error === undefined ? resolveClose() : reject(error)));
    });
  });

  it("occupied-port 在缺失产物时不创建 DB/sidecar/JSONL", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-occupied-fresh-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const blocker = createServer();
    await new Promise<void>((resolveListen) => blocker.listen(0, "127.0.0.1", resolveListen));
    const port = (blocker.address() as AddressInfo).port;
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const eventLogPath = join(directory, "logs", "events.jsonl");
    const config = isolatedConfig(directory, { port, databasePath, eventLogPath });
    const before = persistenceSnapshot(directory, databasePath, eventLogPath);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    await expect(gateway.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
    expect(persistenceSnapshot(directory, databasePath, eventLogPath)).toEqual(before);
    expect(existsSync(databasePath)).toBe(false);
    expect(existsSync(eventLogPath)).toBe(false);
    expect(existsSync(join(directory, "data"))).toBe(false);
    expect(existsSync(join(directory, "logs"))).toBe(false);
    await new Promise<void>((resolveClose, reject) => {
      blocker.close((error) => (error === undefined ? resolveClose() : reject(error)));
    });
  });

  it("监听已建立但尚未 ready 时拒绝请求且不崩溃", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-not-ready-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const config = isolatedConfig(directory);
    let seen = 0;
    const gateway = new Gateway(config, {
      afterListen: async () => {
        const address = gateway.address();
        const health = await fetch(`${address.url}/health`);
        expect(health.status).toBe(503);
        const created = await fetch(`${address.url}/v1/events`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.sourceToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ title: "too-early", body: "too-early" }),
        });
        expect(created.status).toBe(503);
        seen += 1;
      },
    });
    gateways.push(gateway);
    const address = await gateway.start();
    expect(seen).toBe(1);
    const health = await fetch(`${address.url}/health`);
    expect(health.status).toBe(200);
  });

  function sha256File(path: string): string {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  it("listen 后日志目录变 0755 时既有 DB/sidecar/JSONL 不变且关闭 listener", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-late-fail-db-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    mkdirSync(join(directory, "logs"), { mode: 0o700 });
    chmodSync(join(directory, "logs"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const eventLogPath = join(directory, "logs", "events.jsonl");
    writeFileSync(databasePath, Buffer.alloc(0), { mode: 0o600 });
    chmodSync(databasePath, 0o600);
    writeFileSync(eventLogPath, "", { mode: 0o600 });
    chmodSync(eventLogPath, 0o600);
    const config = isolatedConfig(directory, { databasePath, eventLogPath });
    const beforeDb = persistenceSnapshot(directory, databasePath, eventLogPath).files[databasePath];
    const beforeLog = persistenceSnapshot(directory, databasePath, eventLogPath).files[eventLogPath];
    const beforeSha = sha256File(databasePath);
    const beforeListing = readdirSync(join(directory, "data")).sort();
    const gateway = new Gateway(config, {
      afterListen: () => {
        chmodSync(join(directory, "logs"), 0o755);
      },
    });
    gateways.push(gateway);
    await expect(gateway.start()).rejects.toThrow(/权限过宽|不安全/);
    const after = persistenceSnapshot(directory, databasePath, eventLogPath);
    expect(after.files[databasePath]).toEqual(beforeDb);
    expect(after.files[eventLogPath]).toEqual(beforeLog);
    expect(sha256File(databasePath)).toBe(beforeSha);
    expect(readFileSync(databasePath).length).toBe(0);
    expect(readdirSync(join(directory, "data")).sort()).toEqual(beforeListing);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      expect(existsSync(`${databasePath}${suffix}`)).toBe(false);
    }
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  it("回滚不得递归删除并发创建的非本进程文件", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-rollback-victim-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const eventLogPath = join(directory, "logs", "events.jsonl");
    const dataDir = join(directory, "data");
    const victim = join(dataDir, "victim.txt");
    const config = isolatedConfig(directory, { databasePath, eventLogPath });
    const gateway = new Gateway(config, {
      afterListen: () => {
        mkdirSync(dataDir, { mode: 0o700 });
        chmodSync(dataDir, 0o700);
        writeFileSync(victim, "keep-victim", { mode: 0o600 });
        chmodSync(victim, 0o600);
        throw new Error("injected-after-listen");
      },
    });
    gateways.push(gateway);
    await expect(gateway.start()).rejects.toThrow("injected-after-listen");
    expect(existsSync(victim)).toBe(true);
    expect(readFileSync(victim, "utf8")).toBe("keep-victim");
    expect(existsSync(dataDir)).toBe(true);
    expect(readdirSync(dataDir).sort()).toEqual(["victim.txt"]);
    expect(existsSync(databasePath)).toBe(false);
    expect(existsSync(eventLogPath)).toBe(false);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      expect(existsSync(`${databasePath}${suffix}`)).toBe(false);
    }
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  it.each(["database", "eventLog"] as const)(
    "persist 中途失败保留同路径外部替换文件 %s",
    async (target) => {
      const directory = mkdtempSync(join(tmpdir(), "octoooo-path-replacement-"));
      directories.push(directory);
      chmodSync(directory, 0o700);
      const dataDir = join(directory, "data");
      const logsDir = join(directory, "logs");
      const databasePath = join(dataDir, "octoooo.sqlite");
      const eventLogPath = join(logsDir, "events.jsonl");
      const movedOwned = join(dataDir, "moved-owned.sqlite");
      const targetPath = target === "database" ? databasePath : eventLogPath;
      const externalContent = `external-${target}`;
      let externalBefore: unknown;
      const config = isolatedConfig(directory, { databasePath, eventLogPath });
      const gateway = new Gateway(config, {
        afterStore: () => {
          if (target === "database") {
            renameSync(databasePath, movedOwned);
          } else {
            mkdirSync(logsDir, { mode: 0o700 });
            chmodSync(logsDir, 0o700);
          }
          writeFileSync(targetPath, externalContent, { mode: 0o600 });
          chmodSync(targetPath, 0o600);
          externalBefore = persistenceSnapshot(
            directory,
            databasePath,
            eventLogPath,
          ).files[targetPath];
          throw new Error(`injected-path-replacement-${target}`);
        },
      });
      gateways.push(gateway);
      const error = await captureGatewayRollbackError(gateway);
      expectGatewayOriginalError(error, `injected-path-replacement-${target}`);
      const after = persistenceSnapshot(directory, databasePath, eventLogPath);
      expect(externalBefore).toBeDefined();
      expect(after.files[targetPath]).toEqual(externalBefore);
      expect(readFileSync(targetPath, "utf8")).toBe(externalContent);
      expect(recoveryFiles(logsDir)).toEqual([]);
      expect(recoveryFiles(dataDir)).toEqual([]);
      if (target === "database") {
        expect(existsSync(movedOwned)).toBe(true);
        expect(lstatOptional(movedOwned)?.isFile()).toBe(true);
        expect((lstatOptional(movedOwned)!.mode & 0o777)).toBe(0o600);
      } else {
        expect(existsSync(databasePath)).toBe(true);
      }
      expectRetainedSqliteArtifacts(
        target === "database" ? movedOwned : databasePath,
        target === "database" ? databasePath : undefined,
      );
      expect(() => gateway.address()).toThrow("尚未监听");
    },
  );

  it("EventJournal 拒绝外部 0644 日志时保留外部日志并隔离 owned DB", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-external-log-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    const logsDir = join(directory, "logs");
    const databasePath = join(dataDir, "octoooo.sqlite");
    const eventLogPath = join(logsDir, "events.jsonl");
    let externalBefore: unknown;
    const config = isolatedConfig(directory, { databasePath, eventLogPath });
    const gateway = new Gateway(config, {
      afterStore: () => {
        mkdirSync(logsDir, { mode: 0o700 });
        chmodSync(logsDir, 0o700);
        writeFileSync(eventLogPath, "external-log", { mode: 0o644 });
        chmodSync(eventLogPath, 0o644);
        externalBefore = persistenceSnapshot(
          directory,
          databasePath,
          eventLogPath,
        ).files[eventLogPath];
      },
    });
    gateways.push(gateway);
    const error = await captureGatewayRollbackError(gateway);
    expectGatewayOriginalError(error, /权限过宽|不安全/);
    const after = persistenceSnapshot(directory, databasePath, eventLogPath);
    expect(after.files[eventLogPath]).toEqual(externalBefore);
    expect(readFileSync(eventLogPath, "utf8")).toBe("external-log");
    expect(existsSync(databasePath)).toBe(true);
    expect(existsSync(dataDir)).toBe(true);
    expectRetainedSqliteArtifacts(databasePath);
    expect(recoveryFiles(dataDir)).toEqual([]);
    expect(recoveryFiles(logsDir)).toEqual([]);
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  it("Store 迁移 SQL 失败会关闭连接并回滚 schema/data", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-store-migration-fail-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec("CREATE TABLE pairings (code TEXT PRIMARY KEY)");
    const before = captureExistingSqlite(databasePath, prepared);
    expect(before.journalMode).toBe("delete");
    prepared.close();
    chmodSync(databasePath, 0o600);

    expect(() => new Store(databasePath)).toThrow();

    expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    });
  });

  it("afterMigrate 失败会回滚迁移并保持既有 legacy DB 不变", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-store-after-migrate-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-legacy",
    );
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    const before = captureExistingSqlite(databasePath, prepared);
    expect(before.journalMode).toBe("delete");
    prepared.close();
    chmodSync(databasePath, 0o600);

    expect(() => {
      new Store(databasePath, undefined, {
        afterMigrate: () => {
          throw new Error("injected-after-migrate");
        },
      });
    }).toThrow("injected-after-migrate");

    expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    });
  });

  it("afterMigrate 后 sidecar 权限变化会在 commit 前回滚 schema/data", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "octoooo-store-after-migrate-sidecar-"),
    );
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-before-sidecar-check",
    );
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    const before = captureExistingSqlite(databasePath, prepared);
    expect(before.journalMode).toBe("delete");
    prepared.close();
    chmodSync(databasePath, 0o600);

    expect(() => {
      new Store(databasePath, undefined, {
        afterMigrate: () => chmodSync(`${databasePath}-wal`, 0o644),
      });
    }).toThrow(/权限过宽|不安全/);

    expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    });
  });

  it.each(["throws", "returns-delete"] as const)(
    "WAL 初始化 %s 时在 migration 前失败且 legacy schema/data 不变",
    (mode) => {
      const directory = mkdtempSync(join(tmpdir(), "octoooo-store-wal-init-"));
      directories.push(directory);
      chmodSync(directory, 0o700);
      const dataDir = join(directory, "data");
      mkdirSync(dataDir, { mode: 0o700 });
      chmodSync(dataDir, 0o700);
      const databasePath = join(dataDir, "octoooo.sqlite");
      const prepared = new Database(databasePath);
      prepared.pragma("journal_mode = DELETE");
      expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
      prepared.exec(
        "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
      );
      prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
        1,
        "keep-before-wal",
      );
      const before = captureExistingSqlite(databasePath, prepared);
      expect(before.journalMode).toBe("delete");
      prepared.close();
      chmodSync(databasePath, 0o600);

      const originalPragma = Database.prototype.pragma;
      const spy = vi.spyOn(Database.prototype, "pragma").mockImplementation(
        function (
          this: Database.Database,
          ...args: Parameters<Database.Database["pragma"]>
        ) {
          const [source] = args;
          if (source === "journal_mode = WAL") {
            if (mode === "throws") {
              throw new Error("injected-wal-pragma");
            }
            return "delete";
          }
          return originalPragma.apply(this, args);
        },
      );
      try {
        if (mode === "throws") {
          expect(() => new Store(databasePath)).toThrow("injected-wal-pragma");
        } else {
          expect(() => new Store(databasePath)).toThrow("SQLite WAL 初始化失败");
        }
      } finally {
        spy.mockRestore();
      }

      expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
        expect(
          reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
        ).toEqual([{ id: 1, note: "keep-before-wal" }]);
        expect(
          reopened
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
            )
            .get(),
        ).toBeUndefined();
      });
    },
  );

  it("journal_mode 已切换为 WAL 后构造失败会恢复原 delete mode", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-store-wal-then-fail-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-after-wal-switch",
    );
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    const before = captureExistingSqlite(databasePath, prepared);
    expect(before.journalMode).toBe("delete");
    prepared.close();
    chmodSync(databasePath, 0o600);

    const originalPragma = Database.prototype.pragma;
    let walEnabled = false;
    const spy = vi.spyOn(Database.prototype, "pragma").mockImplementation(
      function (
        this: Database.Database,
        ...args: Parameters<Database.Database["pragma"]>
      ) {
        const result = originalPragma.apply(this, args);
        if (args[0] === "journal_mode = WAL" && result === "wal") {
          walEnabled = true;
        }
        return result;
      },
    );
    try {
      expect(() => {
        new Store(databasePath, undefined, {
          afterMigrate: () => {
            expect(walEnabled).toBe(true);
            throw new Error("injected-after-wal-switch");
          },
        });
      }).toThrow("injected-after-wal-switch");
      expect(walEnabled).toBe(true);
    } finally {
      spy.mockRestore();
    }

    expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    });
  });

  it("journal_mode 恢复失败会与原始构造异常聚合且不掩盖", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-store-restore-fail-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-restore-fail",
    );
    const beforeMaster = prepared
      .prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
      )
      .all();
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    prepared.close();
    chmodSync(databasePath, 0o600);

    const originalPragma = Database.prototype.pragma;
    const spy = vi.spyOn(Database.prototype, "pragma").mockImplementation(
      function (
        this: Database.Database,
        ...args: Parameters<Database.Database["pragma"]>
      ) {
        if (args[0] === "journal_mode = delete") {
          throw new Error("injected-journal-restore");
        }
        return originalPragma.apply(this, args);
      },
    );
    let thrown: unknown;
    try {
      try {
        new Store(databasePath, undefined, {
          afterMigrate: () => {
            throw new Error("injected-after-migrate");
          },
        });
      } catch (error) {
        thrown = error;
      }
    } finally {
      spy.mockRestore();
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    const aggregate = thrown as AggregateError;
    expect(aggregate.message).toBe("SQLite 初始化回滚失败");
    expect(aggregate.errors.length).toBeGreaterThanOrEqual(2);
    expect(aggregate.errors[0]).toBeInstanceOf(Error);
    expect((aggregate.errors[0] as Error).message).toBe("injected-after-migrate");
    expect(aggregate.cause).toBe(aggregate.errors[0]);
    expect(
      aggregate.errors.some(
        (item) =>
          item instanceof Error && item.message === "SQLite journal_mode 恢复失败",
      ),
    ).toBe(true);
    expect(aggregate.message).not.toBe("injected-after-migrate");

    const reopened = new Database(databasePath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(
        reopened
          .prepare(
            "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
          )
          .all(),
      ).toEqual(beforeMaster);
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    } finally {
      reopened.close();
    }
  });

  it("构造失败后 close 失败会与原始异常聚合且不掩盖", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-store-close-fail-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    expect(prepared.pragma("journal_mode", { simple: true })).toBe("delete");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-close-fail",
    );
    const beforeMaster = prepared
      .prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
      )
      .all();
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    prepared.close();
    chmodSync(databasePath, 0o600);

    const originalClose = Database.prototype.close;
    let injectClose = false;
    const spy = vi.spyOn(Database.prototype, "close").mockImplementation(function (
      this: Database.Database,
      ...args: Parameters<Database.Database["close"]>
    ) {
      if (injectClose) {
        throw new Error("injected-close");
      }
      return originalClose.apply(this, args);
    });
    let thrown: unknown;
    try {
      try {
        new Store(databasePath, undefined, {
          afterMigrate: () => {
            injectClose = true;
            throw new Error("injected-after-migrate");
          },
        });
      } catch (error) {
        thrown = error;
      }
    } finally {
      spy.mockRestore();
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    const aggregate = thrown as AggregateError;
    expect(aggregate.message).toBe("SQLite 初始化回滚失败");
    expect(aggregate.errors.length).toBeGreaterThanOrEqual(2);
    expect(aggregate.errors[0]).toBeInstanceOf(Error);
    expect((aggregate.errors[0] as Error).message).toBe("injected-after-migrate");
    expect(aggregate.cause).toBe(aggregate.errors[0]);
    expect(
      aggregate.errors.some(
        (item) => item instanceof Error && item.message === "SQLite 关闭失败",
      ),
    ).toBe(true);

    const reopened = new Database(databasePath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(
        reopened
          .prepare(
            "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
          )
          .all(),
      ).toEqual(beforeMaster);
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
    } finally {
      reopened.close();
    }
  });

  it("既有有效 SQLite 在 afterStore 失败后文件身份与内容不变", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-existing-db-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    const logsDir = join(directory, "logs");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    mkdirSync(logsDir, { mode: 0o700 });
    chmodSync(logsDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const eventLogPath = join(logsDir, "events.jsonl");
    const prepared = new Store(databasePath);
    prepared.close();
    writeFileSync(eventLogPath, "existing-log", { mode: 0o600 });
    chmodSync(eventLogPath, 0o600);
    const watched = [
      databasePath,
      ...SQLITE_SIDECAR_SUFFIXES.map((suffix) => `${databasePath}${suffix}`),
      eventLogPath,
    ];
    const beforeSnapshot = persistenceSnapshot(
      directory,
      databasePath,
      eventLogPath,
    );
    const beforeFiles = new Map(
      watched.map((path) => [path, beforeSnapshot.files[path]]),
    );
    const beforeDataListing = readdirSync(dataDir).sort();
    const beforeLogsListing = readdirSync(logsDir).sort();
    const config = isolatedConfig(directory, { databasePath, eventLogPath });
    const gateway = new Gateway(config, {
      afterStore: () => {
        throw new Error("injected-existing-db");
      },
    });
    gateways.push(gateway);
    const error = await captureGatewayRollbackError(gateway);
    expectGatewayOriginalError(error, "injected-existing-db");
    expect(recoveryFiles(dataDir)).toEqual([]);
    expect(recoveryFiles(logsDir)).toEqual([]);
    const after = persistenceSnapshot(directory, databasePath, eventLogPath);
    for (const path of watched) {
      expect(after.files[path], path).toEqual(beforeFiles.get(path));
    }
    expect(readdirSync(dataDir).sort()).toEqual(beforeDataListing);
    expect(readdirSync(logsDir).sort()).toEqual(beforeLogsListing);
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  it("legacy DELETE DB 在 afterStore 失败后回滚迁移并恢复原状态", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-legacy-after-store-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    const logsDir = join(directory, "logs");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    mkdirSync(logsDir, { mode: 0o700 });
    chmodSync(logsDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const eventLogPath = join(logsDir, "events.jsonl");
    const prepared = new Database(databasePath);
    prepared.pragma("journal_mode = DELETE");
    prepared.exec(
      "CREATE TABLE legacy_keep (id INTEGER PRIMARY KEY, note TEXT NOT NULL)",
    );
    prepared.prepare("INSERT INTO legacy_keep (id, note) VALUES (?, ?)").run(
      1,
      "keep-gateway-rollback",
    );
    const beforeLegacyKeep = prepared
      .prepare("SELECT id, note FROM legacy_keep ORDER BY id")
      .all();
    const before = captureExistingSqlite(databasePath, prepared);
    prepared.close();
    chmodSync(databasePath, 0o600);
    writeFileSync(eventLogPath, "existing-log", { mode: 0o600 });
    chmodSync(eventLogPath, 0o600);

    const gateway = new Gateway(
      isolatedConfig(directory, { databasePath, eventLogPath }),
      {
        afterStore: () => {
          throw new Error("injected-legacy-after-store");
        },
      },
    );
    gateways.push(gateway);
    let thrown: unknown;
    try {
      await gateway.start();
    } catch (error) {
      thrown = error;
    }
    const original =
      thrown instanceof AggregateError ? thrown.errors[0] : thrown;
    expect(original).toBeInstanceOf(Error);
    expect((original as Error).message).toContain(
      "injected-legacy-after-store",
    );
    if (thrown instanceof AggregateError) {
      expect(thrown.cause).toBe(thrown.errors[0]);
    }
    expectUnchangedExistingSqlite(databasePath, before, (reopened) => {
      expect(
        reopened.prepare("SELECT id, note FROM legacy_keep ORDER BY id").all(),
      ).toEqual(beforeLegacyKeep);
      expect(
        reopened
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
          )
          .get(),
      ).toBeUndefined();
    });
    expect(readFileSync(eventLogPath, "utf8")).toBe("existing-log");
    expect(recoveryFiles(dataDir)).toEqual([]);
    expect(recoveryFiles(logsDir)).toEqual([]);
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  it("persist 中途失败隔离本次新 DB 并保留外部 victim", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-after-store-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const dataDir = join(directory, "data");
    const logsDir = join(directory, "logs");
    mkdirSync(dataDir, { mode: 0o700 });
    chmodSync(dataDir, 0o700);
    mkdirSync(logsDir, { mode: 0o700 });
    chmodSync(logsDir, 0o700);
    const databasePath = join(dataDir, "octoooo.sqlite");
    const eventLogPath = join(logsDir, "events.jsonl");
    const victim = join(dataDir, "victim.txt");
    const config = isolatedConfig(directory, { databasePath, eventLogPath });
    const gateway = new Gateway(config, {
      afterStore: () => {
        writeFileSync(victim, "keep-after-store", { mode: 0o600 });
        chmodSync(victim, 0o600);
        chmodSync(logsDir, 0o755);
      },
    });
    gateways.push(gateway);
    const error = await captureGatewayRollbackError(gateway);
    expectGatewayOriginalError(error, /权限过宽|不安全/);
    expect(existsSync(victim)).toBe(true);
    expect(readFileSync(victim, "utf8")).toBe("keep-after-store");
    expect(existsSync(dataDir)).toBe(true);
    expect(existsSync(databasePath)).toBe(true);
    expectRetainedSqliteArtifacts(databasePath);
    const listing = readdirSync(dataDir).sort();
    expect(listing).toContain("victim.txt");
    expect(listing).toContain("octoooo.sqlite");
    expect(listing.some((name) => name.startsWith(".octoooo-recovery-"))).toBe(false);
    expect(recoveryFiles(dataDir)).toEqual([]);
    expect(recoveryFiles(logsDir)).toEqual([]);
    expect(existsSync(eventLogPath)).toBe(false);
    expect(() => gateway.address()).toThrow("尚未监听");
  });

  async function pairAuthenticated(
    url: string,
    ownerToken: string,
    deviceId: string,
    target: "web-surface" | "mac-notification",
  ): Promise<{ socket: WebSocket; inbox: SocketInbox; token: string }> {
    const socket = new WebSocket(`${url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }),
    );
    const challenge = await inbox.next("pairing.required");
    const response = await approvePairing(url, String(challenge.code), ownerToken, target);
    expect(response.status).toBe(200);
    const approval = (await response.json()) as {
      token: string;
      device_id: string;
      target: string;
      event_id: string;
    };
    expect(approval.device_id).toBe(deviceId);
    expect(approval.target).toBe(target);
    expect(approval).not.toHaveProperty("token_hash");
    expect(await inbox.next("pairing.approved")).toMatchObject({
      device_id: deviceId,
      target,
      token: approval.token,
    });
    socket.send(
      JSON.stringify({ type: "auth", device_id: deviceId, token: approval.token }),
    );
    expect(await inbox.next("auth.ok")).toMatchObject({
      device: { id: deviceId, target },
    });
    await inbox.next("sync");
    return { socket, inbox, token: approval.token };
  }

  it("owner 设备 API 与审计不含 secret，revoke/rotate 使在线会话与旧 token 失效", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-devices-api-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const { socket, inbox, token: oldToken } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-lifecycle",
      "web-surface",
    );

    const unauthorized = await fetch(`${address.url}/v1/devices`);
    expect(unauthorized.status).toBe(401);

    const listed = await fetch(`${address.url}/v1/devices`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(listed.status).toBe(200);
    const listBody = (await listed.json()) as { devices: Array<Record<string, unknown>> };
    expect(listBody.devices).toHaveLength(1);
    expect(listBody.devices[0]).toMatchObject({
      id: "web-lifecycle",
      target: "web-surface",
      revoked_at: null,
    });
    expect(listBody.devices[0]).not.toHaveProperty("token_hash");
    expect(JSON.stringify(listBody)).not.toContain(oldToken);
    expect(JSON.stringify(listBody)).not.toContain(hashToken(oldToken));

    const missing = await fetch(`${address.url}/v1/devices/no-such-device/revoke`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.ownerToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "设备不存在" });

    const rotatedClose = waitForClose(socket);
    const rotate = await fetch(`${address.url}/v1/devices/web-lifecycle/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(rotate.status).toBe(200);
    const rotateBody = (await rotate.json()) as {
      token: string;
      device: Record<string, unknown>;
      event_id: string;
    };
    expect(typeof rotateBody.token).toBe("string");
    expect(rotateBody.token).not.toBe(oldToken);
    expect(rotateBody.device).toMatchObject({ id: "web-lifecycle", revoked_at: null });
    expect(rotateBody.device).not.toHaveProperty("token_hash");
    expect(JSON.stringify(rotateBody.device)).not.toContain(rotateBody.token);
    expect(JSON.stringify(rotateBody)).not.toContain(hashToken(rotateBody.token));
    expect(await inbox.next("error")).toMatchObject({
      error: "设备认证已失效",
      code: "device_revoked",
    });
    expect(await rotatedClose).toEqual({ code: 4403, reason: "设备认证已失效" });

    const oldHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${oldToken}`,
        "x-octo-device-id": "web-lifecycle",
      },
    });
    expect(oldHttp.status).toBe(401);

    const newHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${rotateBody.token}`,
        "x-octo-device-id": "web-lifecycle",
      },
    });
    expect(newHttp.status).toBe(200);

    const stale = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(stale);
    const staleInbox = new SocketInbox(stale);
    await staleInbox.next("hello");
    const staleClose = waitForClose(stale);
    stale.send(
      JSON.stringify({ type: "auth", device_id: "web-lifecycle", token: oldToken }),
    );
    expect(await staleInbox.next("error")).toMatchObject({
      error: "设备认证失败",
      code: "auth_failed",
    });
    expect(await staleClose).toEqual({ code: 4401, reason: "设备认证失败" });

    const reuse = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(reuse);
    const reuseInbox = new SocketInbox(reuse);
    await reuseInbox.next("hello");
    reuse.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-lifecycle",
        label: "still-active",
      }),
    );
    expect(await reuseInbox.next("error")).toMatchObject({
      error: "设备已配对，请使用已有 token 认证",
    });
    expect(reuse.readyState).toBe(reuse.OPEN);
    reuse.send(
      JSON.stringify({ type: "auth", device_id: "web-lifecycle", token: rotateBody.token }),
    );
    expect(await reuseInbox.next("auth.ok")).toMatchObject({
      device: { id: "web-lifecycle", target: "web-surface" },
    });

    const revokedClose = waitForClose(reuse);
    const revoke = await fetch(`${address.url}/v1/devices/web-lifecycle/revoke`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.ownerToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(revoke.status).toBe(200);
    const revokeBody = (await revoke.json()) as { device: Record<string, unknown> };
    expect(revokeBody.device).toMatchObject({ id: "web-lifecycle" });
    expect(revokeBody.device.revoked_at).toEqual(expect.any(String));
    expect(revokeBody.device).not.toHaveProperty("token_hash");
    expect(await reuseInbox.next("error")).toMatchObject({
      error: "设备认证已失效",
      code: "device_revoked",
    });
    expect(await revokedClose).toEqual({ code: 4403, reason: "设备认证已失效" });

    const already = await fetch(`${address.url}/v1/devices/web-lifecycle/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(already.status).toBe(400);
    expect(await already.json()).toEqual({ error: "设备已撤销" });

    const repair = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(repair);
    const repairInbox = new SocketInbox(repair);
    await repairInbox.next("hello");
    const repairClose = waitForClose(repair);
    repair.send(
      JSON.stringify({
        type: "auth",
        device_id: "web-lifecycle",
        token: rotateBody.token,
      }),
    );
    expect(await repairInbox.next("error")).toMatchObject({
      error: "设备认证已失效",
      code: "device_revoked",
    });
    expect(await repairClose).toEqual({ code: 4403, reason: "设备认证已失效" });

    const repairPair = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(repairPair);
    const repairPairInbox = new SocketInbox(repairPair);
    await repairPairInbox.next("hello");
    repairPair.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-lifecycle",
        label: "re-pair-after-revoke",
      }),
    );
    expect(await repairPairInbox.next("pairing.required")).toMatchObject({
      code: expect.stringMatching(/^[0-9]{6}$/),
    });
    expect(repairPair.readyState).toBe(repairPair.OPEN);

    const events = gateway.store.listEvents();
    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain(oldToken);
    expect(serialized).not.toContain(rotateBody.token);
    expect(serialized).not.toContain(hashToken(oldToken));
    expect(serialized).not.toContain(hashToken(rotateBody.token));
    expect(events.some((event) => event.type === "device.token_rotated")).toBe(true);
    expect(events.some((event) => event.type === "device.revoked")).toBe(true);
    expect(events.some((event) => event.type === "pairing.approved")).toBe(true);
    const approved = events.find((event) => event.type === "pairing.approved");
    expect(approved?.payload).toMatchObject({
      data: { device_id: "web-lifecycle", target: "web-surface" },
    });
  });

  it("Mac callback 只接受 POST：同一签名 URL 的 GET 返回 404 且 delivery 不变", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-mac-cb-"));
    directories.push(directory);
    const secret = "callback-secret-0123456789abcdef";
    const config = isolatedConfig(directory, {
      callback: { baseUrl: "http://127.0.0.1:0", secret },
    });
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    if (config.callback === null) {
      throw new Error("测试 callback 配置缺失");
    }
    config.callback.baseUrl = address.url;

    const created = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "mac-cb", body: "ack" }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { activity: { id: string } };
    gateway.activities.recordDelivery(body.activity.id, "mac-notification");
    expect(gateway.activities.get(body.activity.id)?.deliveries).toEqual([
      expect.objectContaining({ surface_id: "mac-notification", status: "delivered" }),
    ]);

    const url = signedCallbackUrl(address.url, secret, "mac", body.activity.id);
    const get = await fetch(url, { method: "GET" });
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ error: "未找到接口" });
    expect(gateway.activities.get(body.activity.id)?.deliveries).toEqual([
      expect.objectContaining({ surface_id: "mac-notification", status: "delivered" }),
    ]);

    const post = await fetch(url, { method: "POST" });
    expect(post.status).toBe(200);
    expect(await post.json()).toEqual({
      activity_id: body.activity.id,
      delivery_status: "acknowledged",
      activity_status: "unread",
    });
    expect(gateway.activities.get(body.activity.id)?.deliveries).toEqual([
      expect.objectContaining({ surface_id: "mac-notification", status: "acknowledged" }),
    ]);
  });

  it("WS 认证失败发送稳定 code 并关闭，其它业务错误不带 code 也不关连接", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ws-auth-code-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const wsUrl = `${address.url.replace("http", "ws")}/ws`;

    const missing = new WebSocket(wsUrl);
    sockets.push(missing);
    const missingInbox = new SocketInbox(missing);
    await missingInbox.next("hello");
    const missingClose = waitForClose(missing);
    missing.send(
      JSON.stringify({
        type: "auth",
        device_id: "no-such-device",
        token: "old-token-value",
      }),
    );
    expect(await missingInbox.next("error")).toMatchObject({
      error: "设备认证失败",
      code: "auth_failed",
    });
    expect(await missingClose).toEqual({ code: 4401, reason: "设备认证失败" });

    const { socket, inbox } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-other-error",
      "web-surface",
    );
    socket.send(JSON.stringify({ type: "not-a-real-type" }));
    expect(await inbox.next("error")).toEqual({
      type: "error",
      error: "未知 WS 消息类型",
    });
    expect(socket.readyState).toBe(socket.OPEN);
  });

  it("rotate JSONL 失败仍交付新 token、旧 session 失效，随后可 reconcile", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-rotate-jsonl-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config, {
      journalHooks: {
        beforeJsonl: (envelope) => {
          if (envelope.type === "device.token_rotated") {
            throw new Error("injected-jsonl");
          }
        },
      },
    });
    gateways.push(gateway);
    const address = await gateway.start();
    const { socket, inbox, token: oldToken } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-jsonl",
      "web-surface",
    );
    const rotate = await fetch(`${address.url}/v1/devices/web-jsonl/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(rotate.status).toBe(200);
    const rotateBody = (await rotate.json()) as { token: string; event_id: string };
    expect(typeof rotateBody.token).toBe("string");
    expect(rotateBody.token).not.toBe(oldToken);
    expect(await inbox.next("error")).toMatchObject({ error: "设备认证已失效" });
    const oldHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${oldToken}`,
        "x-octo-device-id": "web-jsonl",
      },
    });
    expect(oldHttp.status).toBe(401);
    const newHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${rotateBody.token}`,
        "x-octo-device-id": "web-jsonl",
      },
    });
    expect(newHttp.status).toBe(200);
    expect(gateway.store.listEvents().some((event) => event.type === "device.token_rotated")).toBe(
      true,
    );
    expect(readFileSync(config.eventLogPath, "utf8")).not.toContain("device.token_rotated");
    const journal = new EventJournal(gateway.store, config.eventLogPath);
    journal.reconcileJsonl();
    expect(readFileSync(config.eventLogPath, "utf8")).toContain("device.token_rotated");
    expect(JSON.stringify(gateway.store.listEvents())).not.toContain(rotateBody.token);
    void socket;
  });

  it("revoke JSONL 失败仍提交撤销并失效在线 session", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-revoke-jsonl-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config, {
      journalHooks: {
        beforeJsonl: (envelope) => {
          if (envelope.type === "device.revoked") {
            throw new Error("injected-jsonl");
          }
        },
      },
    });
    gateways.push(gateway);
    const address = await gateway.start();
    const { inbox, token } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-revoke-jsonl",
      "web-surface",
    );
    const revoke = await fetch(`${address.url}/v1/devices/web-revoke-jsonl/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(revoke.status).toBe(200);
    expect(await inbox.next("error")).toMatchObject({ error: "设备认证已失效" });
    expect(gateway.store.getDevice("web-revoke-jsonl")?.revoked_at).not.toBeNull();
    const oldHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-octo-device-id": "web-revoke-jsonl",
      },
    });
    expect(oldHttp.status).toBe(401);
    expect(gateway.store.listEvents().some((event) => event.type === "device.revoked")).toBe(true);
    expect(readFileSync(config.eventLogPath, "utf8")).not.toContain("device.revoked");
  });

  it("rotate SQLite 审计失败会回滚 token 且旧 session 仍可用", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-rotate-sqlite-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const { inbox, token: oldToken } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-sqlite",
      "web-surface",
    );
    const beforeHash = gateway.store.getDevice("web-sqlite")?.token_hash;
    const spy = vi.spyOn(Store.prototype, "appendEvent").mockImplementation(() => {
      throw new Error("injected-sqlite-audit");
    });
    try {
      const rotate = await fetch(`${address.url}/v1/devices/web-sqlite/rotate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.ownerToken}` },
      });
      expect(rotate.status).toBe(500);
      expect(await rotate.json()).toEqual({ error: "网关内部错误" });
    } finally {
      spy.mockRestore();
    }
    expect(gateway.store.getDevice("web-sqlite")?.token_hash).toBe(beforeHash);
    const stillHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${oldToken}`,
        "x-octo-device-id": "web-sqlite",
      },
    });
    expect(stillHttp.status).toBe(200);
    inbox.takeQueued("error");
    const ping = inbox.next("pong");
    const socket = [...sockets].at(-1);
    socket?.send(JSON.stringify({ type: "ping" }));
    await expect(ping).resolves.toMatchObject({ type: "pong" });
  });

  it("revoke SQLite 审计失败会回滚且设备仍 active", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-revoke-sqlite-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const { token } = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-revoke-sqlite",
      "web-surface",
    );
    const spy = vi.spyOn(Store.prototype, "appendEvent").mockImplementation(() => {
      throw new Error("injected-sqlite-audit");
    });
    try {
      const revoke = await fetch(`${address.url}/v1/devices/web-revoke-sqlite/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.ownerToken}` },
      });
      expect(revoke.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(gateway.store.getDevice("web-revoke-sqlite")?.revoked_at).toBeNull();
    const stillHttp = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-octo-device-id": "web-revoke-sqlite",
      },
    });
    expect(stillHttp.status).toBe(200);
  });

  it("客户端伪造 target 被拒，owner 缺失或非法 target 为 400", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-pair-target-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-forged",
        label: "forged",
        target: "mac-notification",
      }),
    );
    expect(await inbox.next("error")).toMatchObject({ error: "消息含未知字段" });

    socket.send(
      JSON.stringify({ type: "pair.request", device_id: "web-forged", label: "forged" }),
    );
    const challenge = await inbox.next("pairing.required");
    const missing = await fetch(
      `${address.url}/v1/pairings/${String(challenge.code)}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
        }),
      },
    );
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "target 无效" });

    const illegal = await fetch(
      `${address.url}/v1/pairings/${String(challenge.code)}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
          target: "desktop",
        }),
      },
    );
    expect(illegal.status).toBe(400);
    expect(await illegal.json()).toEqual({ error: "target 无效" });
  });

  it("两台 Mac 与一台 Web 按数据库 target 收广播和 sync，不按 device id 猜测", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-route-target-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const web = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "surface-gamma",
      "web-surface",
    );
    const macA = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "surface-alpha",
      "mac-notification",
    );
    const macB = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "surface-beta",
      "mac-notification",
    );
    expect(gateway.store.getDevice("surface-alpha")?.target).toBe("mac-notification");
    expect(gateway.store.getDevice("surface-beta")?.target).toBe("mac-notification");
    expect(gateway.store.getDevice("surface-gamma")?.target).toBe("web-surface");

    const originalDecide = gateway.routing.decide.bind(gateway.routing);
    const journal = new EventJournal(gateway.store, config.eventLogPath);
    const decideSpy = vi.spyOn(gateway.routing, "decide").mockImplementation((activity) => {
      const decided = originalDecide(activity);
      const targets =
        activity.title === "web-only"
          ? (["web-surface"] as const)
          : (["mac-notification"] as const);
      const event = journal.append({
        correlationId: activity.correlation_id,
        type: "routing.decided",
        source: { id: "gateway", kind: "gateway" },
        subject: { kind: "activity", id: activity.id },
        security: {
          sourceTrust: "owner",
          actionRisk: "L1",
          sideEffectAllowed: false,
        },
        payload: {
          kind: "inline",
          content_type: "application/json",
          data: {
            activity_id: activity.id,
            targets: [...targets],
            reasons: [`测试强制目标：${targets.join(",")}`],
          },
        },
      });
      return { ...decided, targets: [...targets], event };
    });

    async function postTitled(title: string): Promise<void> {
      const response = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body: title }),
      });
      expect(response.status).toBe(201);
    }

    try {
      const macAMac = macA.inbox.next("activity.created");
      const macBMac = macB.inbox.next("activity.created");
      await postTitled("mac-only");
      expect((await macAMac).activity as { title: string }).toMatchObject({ title: "mac-only" });
      expect((await macBMac).activity as { title: string }).toMatchObject({ title: "mac-only" });
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(web.inbox.takeQueued("activity.created")).toBeUndefined();

      const webOnly = web.inbox.next("activity.created");
      await postTitled("web-only");
      expect((await webOnly).activity as { title: string }).toMatchObject({ title: "web-only" });
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(macA.inbox.takeQueued("activity.created")).toBeUndefined();
      expect(macB.inbox.takeQueued("activity.created")).toBeUndefined();
    } finally {
      decideSpy.mockRestore();
    }

    expect(gateway.routing.why(gateway.activities.list().find((item) => item.title === "mac-only")!)?.targets).toEqual([
      "mac-notification",
    ]);
    expect(gateway.routing.why(gateway.activities.list().find((item) => item.title === "web-only")!)?.targets).toEqual([
      "web-surface",
    ]);

    for (const session of [web, macA, macB]) {
      session.socket.close();
    }

    async function reconnect(deviceId: string, token: string): Promise<string[]> {
      const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
      sockets.push(socket);
      const inbox = new SocketInbox(socket);
      await inbox.next("hello");
      socket.send(JSON.stringify({ type: "auth", device_id: deviceId, token }));
      await inbox.next("auth.ok");
      const synced = await inbox.next("sync");
      return ((synced.activities as Array<{ title: string }> | undefined) ?? []).map(
        (activity) => activity.title,
      );
    }

    const macASync = await reconnect("surface-alpha", macA.token);
    const macBSync = await reconnect("surface-beta", macB.token);
    const webSync = await reconnect("surface-gamma", web.token);
    expect(macASync).toContain("mac-only");
    expect(macASync).not.toContain("web-only");
    expect(macBSync).toContain("mac-only");
    expect(macBSync).not.toContain("web-only");
    expect(webSync).toContain("web-only");
    expect(webSync).not.toContain("mac-only");
  });

  it("非 surface 设备不能 revoke/rotate", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-non-surface-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    gateway.store.createPairing({
      code: "111111",
      device_id: "src-device",
      label: "source",
      requested_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      approved_at: null,
    });
    gateway.store.approvePairing(
      "111111",
      "source",
      "web-surface",
      ["event:create"],
      hashToken("source-device-token-0123456789ab"),
      new Date().toISOString(),
    );
    const revoke = await fetch(`${address.url}/v1/devices/src-device/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(revoke.status).toBe(400);
    expect(await revoke.json()).toEqual({ error: "设备不是 surface" });
    const rotate = await fetch(`${address.url}/v1/devices/src-device/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(rotate.status).toBe(400);
    expect(await rotate.json()).toEqual({ error: "设备不是 surface" });
  });
});
