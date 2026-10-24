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
} from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:http";
import { createConnection, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import Database from "better-sqlite3";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedCallbackUrl } from "../src/callbacks.js";
import type { GatewayConfig } from "../src/config.js";
import { validateContractAtVersion } from "../src/contracts.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { ExternalSources } from "../apps/gateway/src/adapters/external-sources.js";
import { SQLITE_SIDECAR_SUFFIXES, lstatOptional } from "../src/private-fs.js";
import { hashToken } from "../src/security.js";
import { Store } from "../src/store.js";
import { RuntimeWriterLease } from "../apps/gateway/src/runtime-writer-lease.js";
import { assertSafeWritableFile } from "../apps/gateway/src/private-fs.js";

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

function pendingPairing(fields: {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
}) {
  return {
    ...fields,
    requested_protocol_version: null,
    requested_capabilities: null,
    requested_profile: null,
  };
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
  profile?: Record<string, unknown>,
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
      ...(profile === undefined ? {} : { profile }),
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

  it("stops while a real HTTP client holds incomplete request headers", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-stop-http-")); directories.push(directory);
    const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: "source-token-0123456789abcdef", ownerToken: "owner-token-0123456789abcdefg",
      pairingTtlMs: 60_000, maxBodyBytes: 32768, callback: null, ntfy: null });
    gateways.push(gateway);
    const address = await gateway.start();
    const client = createConnection({ host: address.host, port: address.port });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped: Promise<void> | undefined;
    try {
      await new Promise<void>((resolve, reject) => { client.once("connect", resolve); client.once("error", reject); });
      await new Promise<void>(resolve => client.write("GET /health HTTP/1.1\r\nHost: localhost\r\n", () => resolve()));
      await new Promise<void>(resolve => setImmediate(resolve));
      stopped = gateway.stop();
      const finished = await Promise.race([stopped.then(() => true), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 1000); })]);
      expect(finished).toBe(true);
    } finally {
      clearTimeout(timer); client.destroy(); await stopped;
    }
  });

  it("stop during startup never reopens readiness or creates persistence after the stop request", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-stop-start-")); directories.push(directory);
    let release!: () => void, entered!: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    const listening = new Promise<void>(resolve => { entered = resolve; });
    const databasePath = join(directory, "state.sqlite");
    const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath, eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: "source-token-0123456789abcdef", ownerToken: "owner-token-0123456789abcdefg",
      pairingTtlMs: 60_000, maxBodyBytes: 32768, callback: null, ntfy: null }, { afterListen: async () => { entered(); await paused; } });
    gateways.push(gateway);
    const starting = gateway.start();
    await listening; const address = gateway.address(), stopping = gateway.stop();
    expect((await fetch(address.url + "/health")).status).toBe(503);
    release(); expect(await starting).toEqual(address);
    await stopping; expect(existsSync(databasePath)).toBe(false);
    await expect(fetch(address.url + "/health")).rejects.toThrow();
  });

  it("drains later services and releases listener/store when one owned service rejects stop", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-stop-failure-")); directories.push(directory);
    const externalSources = new ExternalSources([], {});
    const failure = new Error("injected source shutdown failure");
    const stop = vi.fn(async () => { throw failure; });
    vi.spyOn(externalSources, "start").mockReturnValue({ stop });
    const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: "source-token-0123456789abcdef", ownerToken: "owner-token-0123456789abcdefg",
      pairingTtlMs: 60_000, maxBodyBytes: 32768, callback: null, ntfy: null, externalSources });
    const address = await gateway.start();
    const closed = vi.spyOn(Store.prototype, "close");
    try {
      const results = await Promise.allSettled([gateway.stop(), gateway.stop()]);
      expect(results.every(result => result.status === "rejected" && result.reason instanceof AggregateError && result.reason.errors.includes(failure))).toBe(true);
      expect(stop).toHaveBeenCalledTimes(1); expect(closed).toHaveBeenCalledTimes(1);
      await expect(fetch(`${address.url}/health`, { signal: AbortSignal.timeout(2000) })).rejects.toThrow();
      await expect(gateway.start()).rejects.toThrow("网关已停止");
    } finally { closed.mockRestore(); await gateway.stop().catch(() => undefined); }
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
    const html = await pageResponse.text();
    expect(html).toContain("<title>Anyvia · 设备</title>");
    const script = /src="([^"]+\.js)"/.exec(html)?.[1];
    expect(script).toBeTruthy();
    const deviceIdScript = await fetch(new URL(script!, address.url));
    expect(deviceIdScript.status).toBe(200);
    expect(await deviceIdScript.text()).toContain("randomUUID");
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
    const authOk = await inbox.next("auth.ok");
    expect(authOk).toMatchObject({
      device: { id: "web-test", role: "surface", target: "web-surface" },
    });
    expect(authOk.server_time).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.+\dZ$/));
    expect(await inbox.next("sync")).toMatchObject({
      activities: [],
      server_time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.+\dZ$/),
    });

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

  it("WS reply.submit 幂等：同 request_id 只入一条且 reply.accepted 回显 request_id", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-reply-idem-"));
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
      JSON.stringify({ type: "pair.request", device_id: "web-idem", label: "幂等" }),
    );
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
    await inbox.next("pairing.approved");
    socket.send(
      JSON.stringify({
        type: "auth",
        device_id: approval.device_id,
        token: approval.token,
      }),
    );
    await inbox.next("auth.ok");
    await inbox.next("sync");

    const requestId = randomUUID();
    const submit = (text: string) =>
      socket.send(
        JSON.stringify({ type: "reply.submit", text, request_id: requestId }),
      );

    submit("幂等回发");
    const first = await inbox.next("reply.accepted");
    expect(first.request_id).toBe(requestId);
    expect(first.reply).toMatchObject({ request_id: requestId, text: "幂等回发" });
    const replyId = (first.reply as { id: string }).id;

    submit("幂等回发");
    const replay = await inbox.next("reply.accepted");
    expect(replay.request_id).toBe(requestId);
    expect(replay.reply).toMatchObject({ id: replyId });
    expect(replay.event).toBeNull();

    submit("同键不同文");
    expect(await inbox.next("error")).toMatchObject({
      error: expect.stringContaining("request_id"),
    });

    const testInboxResponse = await fetch(`${address.url}/v1/test-inbox`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(testInboxResponse.status).toBe(200);
    const inboxBody = (await testInboxResponse.json()) as {
      replies: Array<{ request_id: string | null; text: string }>;
    };
    expect(inboxBody.replies).toHaveLength(1);
    expect(inboxBody.replies[0]).toMatchObject({
      request_id: requestId,
      text: "幂等回发",
    });
  });

  it("REST /v1/replies 幂等：同 request_id 返回原 reply，同键不同文 409", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-rest-idem-"));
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
      JSON.stringify({ type: "pair.request", device_id: "web-rest-idem", label: "REST 幂等" }),
    );
    const challenge = await inbox.next("pairing.required");
    const approvalResponse = await approvePairing(
      address.url,
      String(challenge.code),
      config.ownerToken,
    );
    const approval = (await approvalResponse.json()) as {
      token: string;
      device_id: string;
    };

    const requestId = randomUUID();
    const postReply = (text: string, key: string | undefined) =>
      fetch(`${address.url}/v1/replies`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${approval.token}`,
          "x-octo-device-id": approval.device_id,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          ...(key === undefined ? {} : { request_id: key }),
        }),
      });

    const firstResponse = await postReply("REST 幂等回发", requestId);
    expect(firstResponse.status).toBe(202);
    const firstBody = (await firstResponse.json()) as {
      reply: { id: string; request_id: string | null };
    };
    expect(firstBody.reply.request_id).toBe(requestId);

    const replayResponse = await postReply("REST 幂等回发", requestId);
    expect(replayResponse.status).toBe(202);
    const replayBody = (await replayResponse.json()) as {
      reply: { id: string };
      event: unknown;
    };
    expect(replayBody.reply.id).toBe(firstBody.reply.id);
    expect(replayBody.event).toBeNull();

    const conflictResponse = await postReply("REST 同键不同文", requestId);
    expect(conflictResponse.status).toBe(409);
    expect(await conflictResponse.json()).toMatchObject({
      error: expect.stringContaining("request_id"),
    });

    const invalidResponse = await postReply("request_id 非 UUID", "not-a-uuid");
    expect(invalidResponse.status).toBe(400);

    const testInboxResponse = await fetch(`${address.url}/v1/test-inbox`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    const inboxBody = (await testInboxResponse.json()) as { replies: unknown[] };
    expect(inboxBody.replies).toHaveLength(1);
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
    gateway.store.createPairing(
      pendingPairing({
        code: "111000",
        device_id: "web-expired",
        label: "已过期",
        requested_at: new Date(Date.now() - 120_000).toISOString(),
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        approved_at: null,
      }),
    );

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
      ["/manifest.webmanifest", "application/manifest+json", "Anyvia Surface"],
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

  it.each(["node", "fastify"] as const)("legacy PWA palette remains available through %s transport", async transport => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-legacy-palette-"));
    directories.push(directory);
    const root = new URL("../apps/web/legacy/", import.meta.url);
    const gateway = new Gateway(isolatedConfig(directory, { webRoot: root.href }), { transport });
    gateways.push(gateway);
    const address = await gateway.start();
    const response = await fetch(`${address.url}/ui-palette.css`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/css");
    expect(await response.text()).toBe(readFileSync(new URL("ui-palette.css", root), "utf8"));
    expect((await fetch(`${address.url}/unknown-palette.css`)).status).toBe(404);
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

    gateway.store.createPairing(
      pendingPairing({
        code: "654321",
        device_id: "expired-http",
        label: "过期",
        requested_at: new Date(Date.now() - 120_000).toISOString(),
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        approved_at: null,
      }),
    );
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
    const objectGrant = await fetch(`${address.url}/v1/owner/devices/${approval.device_id}/query-grant`, {
      method: "PUT", headers: { Authorization: `Bearer ${config.ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ source_ids: [], activity_ids: [created.activity.id], source_keys: [], include_history: false }),
    });
    expect(objectGrant.status).toBe(200);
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
          ino: number | bigint;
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

  function expectReleasedPersistentWriterLease(databasePath: string, beforeListing: string[]): void {
    const lockPath = `${databasePath}.writer-lease.sqlite`;
    expect(readdirSync(dirname(databasePath)).sort()).toEqual(
      [...new Set([...beforeListing, basename(lockPath)])].sort(),
    );
    const identity = assertSafeWritableFile(lockPath);
    expect(identity.isFile()).toBe(true);
    expect(identity.nlink).toBe(1);
    const lock = new Database(lockPath, { readonly: true, fileMustExist: true });
    try {
      expect(lock.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all()).toEqual([]);
    } finally {
      lock.close();
    }
    // 失败后释放写锁，但保留同一私有 inode，避免不同写者锁住不同文件。
    for (let attempt = 0; attempt < 2; attempt++) {
      const lease = RuntimeWriterLease.acquire(databasePath);
      expect(lease).not.toBeNull();
      try {
        lease!.assertCurrent();
        const current = assertSafeWritableFile(lockPath);
        expect(current.dev).toBe(identity.dev);
        expect(current.ino).toBe(identity.ino);
        expect(() => RuntimeWriterLease.acquire(databasePath)).toThrow("已有写者");
      } finally {
        lease!.close();
      }
    }
  }

  function expectUnchangedExistingSqlite(
    databasePath: string,
    before: ReturnType<typeof captureExistingSqlite>,
    inspect?: (database: Database.Database) => void,
    persistentWriterLease = false,
  ): void {
    const afterLstat = lstatOptional(databasePath);
    expect(afterLstat).not.toBeNull();
    expect(afterLstat!.dev).toBe(before.lstat.dev);
    expect(afterLstat!.ino).toBe(before.lstat.ino);
    expect(afterLstat!.isFile()).toBe(true);
    expect(afterLstat!.nlink).toBe(1);
    expect(afterLstat!.mode & 0o777).toBe(0o600);
    if (persistentWriterLease) expectReleasedPersistentWriterLease(databasePath, before.listing);
    else expect(readdirSync(dirname(databasePath)).sort()).toEqual(before.listing);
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
            target === "database" ? databasePath : join(dataDir,"snapshot-unused.sqlite"),
            eventLogPath,
          ).files[targetPath];
          throw new Error(`injected-path-replacement-${target}`);
        },
      });
      gateways.push(gateway);
      const error = await captureGatewayRollbackError(gateway);
      if(process.platform === "win32" && target === "database") {
        expectGatewayOriginalError(error,/EBUSY|EPERM/);
        expect(externalBefore).toBeUndefined();expect(existsSync(movedOwned)).toBe(false);
        expect(existsSync(databasePath)).toBe(true);expectRetainedSqliteArtifacts(databasePath);
        expect(() => gateway.address()).toThrow("尚未监听");return;
      }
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
          join(dataDir,"snapshot-unused.sqlite"),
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
    const failedCloses: Database.Database[] = [];
    const spy = vi.spyOn(Database.prototype, "close").mockImplementation(function (
      this: Database.Database,
      ...args: Parameters<Database.Database["close"]>
    ) {
      if (injectClose) {
        failedCloses.push(this);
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
      for(const failedClose of failedCloses)if(failedClose.open)originalClose.call(failedClose);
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
    expectReleasedPersistentWriterLease(databasePath, beforeDataListing);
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
    }, true);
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
    profile?: Record<string, unknown>,
  ): Promise<{ socket: WebSocket; inbox: SocketInbox; token: string }> {
    const socket = new WebSocket(`${url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }),
    );
    const challenge = await inbox.next("pairing.required");
    const response = await approvePairing(
      url,
      String(challenge.code),
      ownerToken,
      target,
      profile,
    );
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

  it.each([
    ["ntfy", "ntfy-mobile"],
    ["mac", "mac-notification"],
  ] as const)(
    "首次 ack POST /v1/callbacks/%s 写一条 1.1 activity.delivered 并 broadcast",
    async (channel, surfaceId) => {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-s3-first-ack-${channel}-`));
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
      const paired = await pairAuthenticated(
        address.url,
        config.ownerToken,
        `web-s3-first-${channel}`,
        "web-surface",
      );
      const createdMessage = paired.inbox.next("activity.created");
      const created = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: `s3-first-${channel}`, body: "ack" }),
      });
      expect(created.status).toBe(201);
      const body = (await created.json()) as {
        activity: { id: string; correlation_id: string; status: string };
      };
      await createdMessage;
      gateway.activities.recordDelivery(body.activity.id, surfaceId);
      const deliveredBefore = gateway.store
        .listEvents(body.activity.correlation_id)
        .filter((event) => event.type === "activity.delivered").length;
      const updated = paired.inbox.next("activity.delivery.updated");
      const response = await fetch(
        signedCallbackUrl(address.url, secret, channel, body.activity.id),
        { method: "POST" },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        activity_id: body.activity.id,
        delivery_status: "acknowledged",
        activity_status: "unread",
      });
      expect(await updated).toMatchObject({
        type: "activity.delivery.updated",
        activity: { id: body.activity.id, status: "unread" },
      });
      const ackEvents = gateway.store
        .listEvents(body.activity.correlation_id)
        .filter(
          (event) =>
            event.type === "activity.delivered" &&
            event.payload.kind === "inline" &&
            (event.payload.data as { status?: string }).status === "acknowledged",
        );
      expect(ackEvents).toHaveLength(1);
      expect(ackEvents[0]?.schema_version).toBe("1.1.0");
      expect(
        gateway.store
          .listEvents(body.activity.correlation_id)
          .filter((event) => event.type === "activity.delivered"),
      ).toHaveLength(deliveredBefore + 1);
      expect(
        gateway.store
          .listEvents()
          .some((event) => (event.type as string) === "activity.acknowledged"),
      ).toBe(false);
      expect(gateway.activities.get(body.activity.id)?.status).toBe("unread");
      expect(
        gateway.activities
          .get(body.activity.id)
          ?.deliveries.find((item) => item.surface_id === surfaceId),
      ).toEqual(expect.objectContaining({ surface_id: surfaceId, status: "acknowledged" }));
    },
  );

  it.each(["read", "dismissed"] as const)(
    "terminal late-ack delivery 已 %s 时 HTTP 回显 Store 且不 broadcast",
    async (terminal) => {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-s3-late-ack-${terminal}-`));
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
      const paired = await pairAuthenticated(
        address.url,
        config.ownerToken,
        `web-s3-late-${terminal}`,
        "web-surface",
      );
      const createdMessage = paired.inbox.next("activity.created");
      const created = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: `s3-late-${terminal}`, body: terminal }),
      });
      expect(created.status).toBe(201);
      const body = (await created.json()) as { activity: { id: string; correlation_id: string } };
      await createdMessage;
      gateway.activities.recordDelivery(body.activity.id, "mac-notification");
      const terminalMessage = paired.inbox.next("activity.updated");
      const terminalResponse = await fetch(
        `${address.url}/v1/activities/${body.activity.id}/${terminal === "read" ? "read" : "dismiss"}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${paired.token}`,
            "x-octo-device-id": `web-s3-late-${terminal}`,
          },
        },
      );
      expect(terminalResponse.status).toBe(200);
      await terminalMessage;
      const before = gateway.activities.get(body.activity.id);
      const deliveryBefore = before?.deliveries.find(
        (item) => item.surface_id === "mac-notification",
      );
      expect(deliveryBefore?.status).toBe(terminal);
      const eventCount = gateway.store.listEvents(body.activity.correlation_id).length;
      const lateUpdated = paired.inbox.next("activity.delivery.updated");
      const response = await fetch(
        signedCallbackUrl(address.url, secret, "mac", body.activity.id),
        { method: "POST" },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        activity_id: body.activity.id,
        delivery_status: terminal,
        activity_status: terminal,
      });
      await expect(lateUpdated).rejects.toThrow("等待 WS 消息超时");
      expect(gateway.store.listEvents(body.activity.correlation_id)).toHaveLength(eventCount);
      expect(
        gateway.activities.get(body.activity.id)?.deliveries.find(
          (item) => item.surface_id === "mac-notification",
        ),
      ).toEqual(deliveryBefore);
    },
  );

  it("重复 acknowledged 回调不新增事件、不改 acknowledged_at、不 broadcast", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s3-repeat-ack-"));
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
    const paired = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-s3-repeat-ack",
      "web-surface",
    );
    const createdMessage = paired.inbox.next("activity.created");
    const created = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "s3-repeat-ack", body: "ack" }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { activity: { id: string; correlation_id: string } };
    await createdMessage;
    gateway.activities.recordDelivery(body.activity.id, "ntfy-mobile");
    const firstUpdated = paired.inbox.next("activity.delivery.updated");
    const url = signedCallbackUrl(address.url, secret, "ntfy", body.activity.id);
    const first = await fetch(url, { method: "POST" });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      activity_id: body.activity.id,
      delivery_status: "acknowledged",
      activity_status: "unread",
    });
    await firstUpdated;
    const acknowledgedAt = gateway.activities
      .get(body.activity.id)
      ?.deliveries.find((item) => item.surface_id === "ntfy-mobile")?.acknowledged_at;
    expect(acknowledgedAt).not.toBeNull();
    const eventCount = gateway.store.listEvents(body.activity.correlation_id).length;
    const secondUpdated = paired.inbox.next("activity.delivery.updated");
    const second = await fetch(url, { method: "POST" });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      activity_id: body.activity.id,
      delivery_status: "acknowledged",
      activity_status: "unread",
    });
    await expect(secondUpdated).rejects.toThrow("等待 WS 消息超时");
    expect(gateway.store.listEvents(body.activity.correlation_id)).toHaveLength(eventCount);
    expect(
      gateway.activities
        .get(body.activity.id)
        ?.deliveries.find((item) => item.surface_id === "ntfy-mobile")?.acknowledged_at,
    ).toBe(acknowledgedAt);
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

  it("pairing audit failure rolls back approval; JSONL failure preserves committed credential delivery", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-pair-audit-")); directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config, { journalHooks: { beforeJsonl: event => { if (event.type === "pairing.approved") throw Error("injected-pair-jsonl"); } } });
    gateways.push(gateway); const address = await gateway.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`); sockets.push(socket);
    const inbox = new SocketInbox(socket); await inbox.next("hello");
    socket.send(JSON.stringify({ type: "pair.request", device_id: "web-audit-pair", label: "audit" }));
    const challenge = await inbox.next("pairing.required");
    const spy = vi.spyOn(Store.prototype, "appendEvent").mockImplementation(() => { throw Error("injected-pair-audit"); });
    try {
      expect((await approvePairing(address.url, String(challenge.code), config.ownerToken)).status).toBe(500);
      expect(gateway.store.getDevice("web-audit-pair")).toBeNull();
      expect(gateway.store.listPendingPairings(new Date().toISOString()).some(pairing => pairing.code === challenge.code)).toBe(true);
      expect(inbox.takeQueued("pairing.approved")).toBeUndefined();
    } finally { spy.mockRestore(); }
    const approved = await approvePairing(address.url, String(challenge.code), config.ownerToken);
    expect(approved.status).toBe(200);
    const body = await approved.json() as { token: string };
    expect((await inbox.next("pairing.approved")).token).toBe(body.token);
    expect(gateway.store.listEvents().filter(event => event.type === "pairing.approved")).toHaveLength(1);
    expect(readFileSync(config.eventLogPath, "utf8")).not.toContain("pairing.approved");
    expect((await fetch(`${address.url}/v1/activities`, { headers: { Authorization: `Bearer ${body.token}`, "X-Octo-Device-Id": "web-audit-pair" } })).status).toBe(200);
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
      const webOnly = activity.title === "web-only";
      const targets = webOnly
        ? (["device:surface-gamma"] as const)
        : (["device:surface-alpha", "device:surface-beta"] as const);
      const channels = webOnly ? (["web-surface"] as const) : (["mac-notification"] as const);
      const presentation_by_target = webOnly
        ? { "device:surface-gamma": "full" as const }
        : {
            "device:surface-alpha": "summary" as const,
            "device:surface-beta": "summary" as const,
          };
      const action_policy_by_target = webOnly
        ? { "device:surface-gamma": "none" as const }
        : {
            "device:surface-alpha": "none" as const,
            "device:surface-beta": "none" as const,
          };
      const event = journal.append({
        schemaVersion: "1.1.0",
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
            channels: [...channels],
            targets: [...targets],
            presentation_by_target,
            action_policy_by_target,
            reasons: [`测试强制目标：${targets.join(",")}`],
          },
        },
      });
      return {
        ...decided,
        channels: [...channels],
        targets: [...targets],
        presentation_by_target,
        action_policy_by_target,
        event,
      };
    });

    async function postTitled(title: string): Promise<void> {
      const response = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": "1.1.0",
        },
        // 低敏感性保证 summary 档保留真实 title，本用例聚焦按 target 路由
        body: JSON.stringify({ title, body: title, sensitivity: "low" }),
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
      "device:surface-alpha",
      "device:surface-beta",
    ]);
    expect(gateway.routing.why(gateway.activities.list().find((item) => item.title === "web-only")!)?.targets).toEqual([
      "device:surface-gamma",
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

  it("broadcast 按 device presentation 投递：summary 不含原文 body，full 保留，同通道 silent 设备不收", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s5-present-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretBody = "UNIQUE-SECRET-BODY-S5B2";
    const title = "s5-present-title";
    const full = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-cap-full",
      "web-surface",
      { presentation_cap: "full" },
    );
    const summary = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-cap-summ",
      "web-surface",
      { presentation_cap: "summary" },
    );
    const silent = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-cap-mute",
      "web-surface",
      { presentation_cap: "silent" },
    );
    expect(gateway.store.getDevice("web-cap-full")?.presentation_cap).toBe("full");
    expect(gateway.store.getDevice("web-cap-summ")?.presentation_cap).toBe("summary");
    expect(gateway.store.getDevice("web-cap-mute")?.presentation_cap).toBe("silent");

    const fullCreated = full.inbox.next("activity.created");
    const summaryCreated = summary.inbox.next("activity.created");
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title,
        body: secretBody,
        sensitivity: "low",
        presentation_request: "full",
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string; body: string };
      routing: {
        targets: string[];
        presentation_by_target: Record<string, string>;
      };
    };
    expect(created.activity.body).toBe(secretBody);
    expect(created.routing.targets).toEqual([
      "device:web-cap-full",
      "device:web-cap-summ",
    ]);
    expect(created.routing.presentation_by_target).toEqual({
      "device:web-cap-full": "full",
      "device:web-cap-summ": "summary",
    });

    const fullFrame = await fullCreated;
    const summaryFrame = await summaryCreated;
    expect(fullFrame.activity as { title: string; body: string }).toMatchObject({
      title,
      body: secretBody,
    });
    expect(JSON.stringify(fullFrame)).toContain(secretBody);
    expect(summaryFrame.activity as { title: string; body: string }).toMatchObject({
      title,
      body: "有更新",
    });
    expect(JSON.stringify(summaryFrame)).not.toContain(secretBody);
    const summaryEvent = summaryFrame.event as {
      payload?: { data?: { body?: string } };
    };
    expect(summaryEvent.payload?.data?.body).toBe("有更新");
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(silent.inbox.takeQueued("activity.created")).toBeUndefined();

    const stored = gateway.activities.get(created.activity.id);
    expect(stored?.body).toBe(secretBody);
    expect(
      stored?.deliveries.map((item) => item.surface_id).sort(),
    ).toEqual(["web-cap-full", "web-cap-summ"]);

    async function fetchActivities(
      deviceId: string,
      token: string,
      scope?: "history",
    ): Promise<unknown> {
      const query = scope === undefined ? "" : "?scope=history";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": deviceId,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return response.json();
    }

    const summaryList = await fetchActivities("web-cap-summ", summary.token);
    expect(JSON.stringify(summaryList)).not.toContain(secretBody);
    expect(
      (summaryList as { activities: Array<{ body: string }> }).activities[0]?.body,
    ).toBe("有更新");
    const fullList = await fetchActivities("web-cap-full", full.token);
    expect(JSON.stringify(fullList)).toContain(secretBody);
    const summaryHistory = await fetchActivities(
      "web-cap-summ",
      summary.token,
      "history",
    );
    expect(JSON.stringify(summaryHistory)).not.toContain(secretBody);
    const fullHistory = await fetchActivities("web-cap-full", full.token, "history");
    expect(JSON.stringify(fullHistory)).toContain(secretBody);

    const summaryUpdated = summary.inbox.next("activity.updated");
    const fullUpdated = full.inbox.next("activity.updated");
    const readResponse = await fetch(
      `${address.url}/v1/activities/${created.activity.id}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${summary.token}`,
          "x-octo-device-id": "web-cap-summ",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(readResponse.status).toBe(200);
    const readBody = await readResponse.json();
    expect(JSON.stringify(readBody)).not.toContain(secretBody);
    expect((readBody as { activity: { body: string } }).activity.body).toBe("有更新");
    expect(JSON.stringify(await summaryUpdated)).not.toContain(secretBody);
    expect(JSON.stringify(await fullUpdated)).toContain(secretBody);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(silent.inbox.takeQueued("activity.updated")).toBeUndefined();
    expect(gateway.activities.get(created.activity.id)?.body).toBe(secretBody);
  });

  it("high+weak 封顶 summary，不强改设备 cap，created/sync/history/update/read 不泄漏正文", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s5-high-weak-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretBody = "UNIQUE-SECRET-BODY-HIGH-WEAK";
    const title = "s5-high-weak-title";
    const weak = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-wk-full",
      "web-surface",
      { auth_class: "weak", presentation_cap: "full", occasion: "mixed" },
    );
    const strong = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-st-work",
      "web-surface",
      { auth_class: "strong", presentation_cap: "full", occasion: "work" },
    );
    expect(gateway.store.getDevice("web-wk-full")).toMatchObject({
      auth_class: "weak",
      presentation_cap: "full",
    });
    expect(gateway.store.getDevice("web-st-work")).toMatchObject({
      auth_class: "strong",
      presentation_cap: "full",
      occasion: "work",
    });

    const weakCreated = weak.inbox.next("activity.created");
    const strongCreated = strong.inbox.next("activity.created");
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title, body: secretBody, presentation_request: "full" }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string; body: string; sensitivity: string };
      routing: { presentation_by_target: Record<string, string> };
    };
    expect(created.activity.sensitivity).toBe("high");
    expect(created.activity.body).toBe(secretBody);
    expect(created.routing.presentation_by_target).toEqual({
      "device:web-st-work": "full",
      "device:web-wk-full": "summary",
    });

    const weakFrame = JSON.stringify(await weakCreated);
    const strongFrame = JSON.stringify(await strongCreated);
    expect(weakFrame).not.toContain(secretBody);
    expect(weakFrame).not.toContain(title);
    expect(weakFrame).toContain("有更新");
    expect(strongFrame).toContain(secretBody);
    expect(strongFrame).toContain(title);

    async function listFor(
      deviceId: string,
      token: string,
      scope?: "history",
    ): Promise<unknown> {
      const query = scope === undefined ? "" : "?scope=history";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": deviceId,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return response.json();
    }

    const weakList = JSON.stringify(await listFor("web-wk-full", weak.token));
    const strongList = JSON.stringify(await listFor("web-st-work", strong.token));
    expect(weakList).not.toContain(secretBody);
    expect(weakList).not.toContain(title);
    expect(strongList).toContain(secretBody);
    expect(strongList).toContain(title);
    expect(
      JSON.stringify(await listFor("web-wk-full", weak.token, "history")),
    ).not.toContain(secretBody);
    expect(
      JSON.stringify(await listFor("web-st-work", strong.token, "history")),
    ).toContain(secretBody);

    weak.socket.close();
    const resync = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(resync);
    const resyncInbox = new SocketInbox(resync);
    await resyncInbox.next("hello");
    resync.send(
      JSON.stringify({ type: "auth", device_id: "web-wk-full", token: weak.token }),
    );
    await resyncInbox.next("auth.ok");
    const synced = await resyncInbox.next("sync");
    expect(JSON.stringify(synced)).not.toContain(secretBody);
    expect(JSON.stringify(synced)).not.toContain(title);

    const weakUpdated = resyncInbox.next("activity.updated");
    const strongUpdated = strong.inbox.next("activity.updated");
    const dismissResponse = await fetch(
      `${address.url}/v1/activities/${created.activity.id}/dismiss`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${weak.token}`,
          "x-octo-device-id": "web-wk-full",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(dismissResponse.status).toBe(200);
    expect(JSON.stringify(await dismissResponse.json())).not.toContain(secretBody);
    expect(JSON.stringify(await weakUpdated)).not.toContain(secretBody);
    expect(JSON.stringify(await strongUpdated)).toContain(secretBody);
    expect(gateway.activities.get(created.activity.id)?.body).toBe(secretBody);
  });

  it("high 敏感性在 summary 设备上经 broadcast/列表/history 不泄漏 title/body/action 标签", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s5-high-redact-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretTitle = "UNIQUE-SECRET-TITLE-HIGH";
    const secretBody = "UNIQUE-SECRET-BODY-HIGH";
    const secretLabel = "UNIQUE-SECRET-LABEL-HIGH";
    const weak = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-wk-redact",
      "web-surface",
      { auth_class: "weak", presentation_cap: "full", occasion: "mixed" },
    );
    const strong = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-st-redact",
      "web-surface",
      { auth_class: "strong", presentation_cap: "full", occasion: "work" },
    );

    const weakCreated = weak.inbox.next("activity.created");
    const strongCreated = strong.inbox.next("activity.created");
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: secretTitle,
        body: secretBody,
        sensitivity: "high",
        presentation_request: "full",
        actions: [{ id: "approve", label: secretLabel, kind: "choice" }],
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string };
      routing: { presentation_by_target: Record<string, string> };
    };
    expect(created.routing.presentation_by_target).toEqual({
      "device:web-st-redact": "full",
      "device:web-wk-redact": "summary",
    });

    const weakFrame = await weakCreated;
    const weakActivity = weakFrame.activity as {
      title: string;
      body: string;
      actions?: unknown[];
    };
    expect(weakActivity.title).toBe("有敏感事项");
    expect(weakActivity.body).toBe("有更新");
    // 1.0 会话出站会整体剥离 actions 字段，1.1 会话则投影为空数组
    expect(weakActivity.actions ?? []).toEqual([]);
    const weakFrameText = JSON.stringify(weakFrame);
    expect(weakFrameText).not.toContain(secretTitle);
    expect(weakFrameText).not.toContain(secretBody);
    expect(weakFrameText).not.toContain(secretLabel);

    const strongFrameText = JSON.stringify(await strongCreated);
    expect(strongFrameText).toContain(secretTitle);
    expect(strongFrameText).toContain(secretBody);
    // strong 设备为 1.0 会话，出站本就不含 actions 字段；full 档 actions 由下方 1.1 列表断言覆盖

    async function listFor(
      deviceId: string,
      token: string,
      scope?: "history",
    ): Promise<unknown> {
      const query = scope === undefined ? "" : "?scope=history";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": deviceId,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return response.json();
    }

    const weakList = JSON.stringify(await listFor("web-wk-redact", weak.token));
    expect(weakList).not.toContain(secretTitle);
    expect(weakList).not.toContain(secretBody);
    expect(weakList).not.toContain(secretLabel);
    expect(weakList).toContain("有敏感事项");
    const weakHistory = JSON.stringify(
      await listFor("web-wk-redact", weak.token, "history"),
    );
    expect(weakHistory).not.toContain(secretTitle);
    expect(weakHistory).not.toContain(secretBody);
    expect(weakHistory).not.toContain(secretLabel);

    const strongList = JSON.stringify(await listFor("web-st-redact", strong.token));
    expect(strongList).toContain(secretTitle);
    expect(strongList).toContain(secretLabel);

    const stored = gateway.activities.get(created.activity.id);
    expect(stored?.title).toBe(secretTitle);
    expect(stored?.body).toBe(secretBody);
    expect(stored?.actions).toHaveLength(1);
  });

  it("未授权设备 read/dismiss 拒绝且不泄漏正文，目标 full 设备仍保留", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s5-nontarget-read-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretBody = "UNIQUE-SECRET-BODY-NONTARGET";
    const outsider = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-out-read",
      "web-surface",
      { presentation_cap: "full", auth_class: "weak" },
    );
    const full = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-in-full",
      "web-surface",
      { presentation_cap: "full", auth_class: "strong", occasion: "work" },
    );

    const silentPost = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "inbox-only-read",
        body: secretBody,
        sensitivity: "low",
        presentation_request: "silent",
      }),
    });
    expect(silentPost.status).toBe(201);
    const silentCreated = (await silentPost.json()) as {
      activity: { id: string; body: string };
      routing: { targets: string[] };
    };
    expect(silentCreated.routing.targets).toEqual(["channel:activity-inbox"]);
    expect(silentCreated.activity.body).toBe(secretBody);

    const readResponse = await fetch(
      `${address.url}/v1/activities/${silentCreated.activity.id}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${outsider.token}`,
          "x-octo-device-id": "web-out-read",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(readResponse.status).toBe(403);
    const readBody = await readResponse.json();
    expect(JSON.stringify(readBody)).not.toContain(secretBody);
    expect(gateway.activities.get(silentCreated.activity.id)?.body).toBe(secretBody);

    const silentDismissPost = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "inbox-only-dismiss",
        body: secretBody,
        sensitivity: "low",
        presentation_request: "silent",
      }),
    });
    expect(silentDismissPost.status).toBe(201);
    const silentDismissed = (await silentDismissPost.json()) as {
      activity: { id: string };
    };
    const dismissResponse = await fetch(
      `${address.url}/v1/activities/${silentDismissed.activity.id}/dismiss`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${outsider.token}`,
          "x-octo-device-id": "web-out-read",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(dismissResponse.status).toBe(403);
    expect(JSON.stringify(await dismissResponse.json())).not.toContain(secretBody);
    expect(gateway.activities.get(silentDismissed.activity.id)?.body).toBe(secretBody);

    const fullPost = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "full-target-read",
        body: secretBody,
        sensitivity: "low",
        presentation_request: "full",
      }),
    });
    expect(fullPost.status).toBe(201);
    const fullCreated = (await fullPost.json()) as {
      activity: { id: string };
      routing: { presentation_by_target: Record<string, string> };
    };
    expect(fullCreated.routing.presentation_by_target["device:web-in-full"]).toBe("full");
    const fullRead = await fetch(
      `${address.url}/v1/activities/${fullCreated.activity.id}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${full.token}`,
          "x-octo-device-id": "web-in-full",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(fullRead.status).toBe(200);
    const fullReadBody = await fullRead.json();
    expect(JSON.stringify(fullReadBody)).toContain(secretBody);
    expect((fullReadBody as { activity: { body: string } }).activity.body).toBe(secretBody);
  });

  it("非 surface 设备不能 revoke/rotate", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-non-surface-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    gateway.store.createPairing(
      pendingPairing({
        code: "111111",
        device_id: "src-device",
        label: "source",
        requested_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approved_at: null,
      }),
    );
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

  it("强制 1.0 出站剥离 1.1 事属性，存储 routing.decided 为信封 1.1", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-gateway-1oh-out-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const paired = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-legacy-out",
      "web-surface",
    );
    const hello = await new Promise<Message>((resolve, reject) => {
      const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
      sockets.push(socket);
      socket.once("message", (data) => {
        resolve(JSON.parse(data.toString()) as Message);
      });
      socket.once("error", reject);
    });
    expect(hello).toEqual({
      type: "hello",
      protocol_version: "1.1.0",
      authentication: ["pair.request", "auth"],
      capabilities: ["device_profile", "presentation_tiers"],
      activity_schema: "1.1.0",
      event_schema: "1.1.0",
    });

    const createdMessage = paired.inbox.next("activity.created");
    const createResponse = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "出站投影", body: "强制 1.0" }),
    });
    expect(createResponse.status).toBe(201);
    const createdBody = (await createResponse.json()) as {
      activity: Record<string, unknown>;
      event: Record<string, unknown> & { payload?: { data?: Record<string, unknown> } };
      routing: Record<string, unknown> & { event_id: string; targets: string[] };
    };
    const activity11Keys = [
      "source",
      "urgency",
      "sensitivity",
      "presentation_request",
      "actions",
    ];
    expect(createdBody.activity.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(createdBody.activity).not.toHaveProperty(key);
    }
    expect(createdBody.event.schema_version).toBe("1.0.0");
    const inline = createdBody.event.payload?.data;
    expect(inline?.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(inline).not.toHaveProperty(key);
    }
    const stored = gateway.activities.get(String(createdBody.activity.id));
    expect(stored?.schema_version).toBe("1.1.0");
    expect(stored?.urgency).toBe("normal");
    const custom = gateway.activities.create({
      title: "非默认出站",
      body: "库内非默认仍剥离",
      sourceId: "webhook",
      urgency: "critical",
      sensitivity: "low",
      presentationRequest: "summary",
      actions: [{ id: "a1", label: "确认", kind: "choice" }],
    });
    expect(custom.activity.urgency).toBe("critical");
    gateway.routing.decide(custom.activity);
    const routingEvent = gateway.store
      .listEvents(stored?.correlation_id)
      .find((event) => event.type === "routing.decided");
    expect(routingEvent?.schema_version).toBe("1.1.0");
    expect(validateContractAtVersion("event-envelope", "1.1.0", routingEvent).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.0.0", routingEvent).valid).toBe(false);
    expect(createdBody.routing.targets.every((target) => !target.includes(":"))).toBe(true);
    expect(createdBody.routing).not.toHaveProperty("channels");
    expect(createdBody.routing).not.toHaveProperty("presentation_by_target");
    expect(createdBody.routing).not.toHaveProperty("action_policy_by_target");

    const wsCreated = await createdMessage;
    const wsActivity = wsCreated.activity as Record<string, unknown>;
    const wsEvent = wsCreated.event as Record<string, unknown>;
    expect(wsActivity.schema_version).toBe("1.0.0");
    expect(wsEvent.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(wsActivity).not.toHaveProperty(key);
    }

    const listResponse = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        "x-octo-device-id": "web-legacy-out",
      },
    });
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { activities: Array<Record<string, unknown>> };
    expect(listBody.activities.some((item) => item.schema_version !== "1.0.0")).toBe(false);
    for (const item of listBody.activities) {
      for (const key of activity11Keys) {
        expect(item).not.toHaveProperty(key);
      }
    }
    expect(
      listBody.activities.some((item) => item.title === "非默认出站" && item.schema_version === "1.0.0"),
    ).toBe(true);

    const historyResponse = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        "x-octo-device-id": "web-legacy-out",
      },
    });
    expect(historyResponse.status).toBe(200);
    const historyBody = (await historyResponse.json()) as {
      activities: Array<Record<string, unknown>>;
    };
    expect(historyBody.activities[0]?.schema_version).toBe("1.0.0");

    const updatedMessage = paired.inbox.next("activity.updated");
    const readResponse = await fetch(
      `${address.url}/v1/activities/${String(createdBody.activity.id)}/read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${paired.token}`,
          "x-octo-device-id": "web-legacy-out",
        },
      },
    );
    expect(readResponse.status).toBe(200);
    const readBody = (await readResponse.json()) as {
      activity: Record<string, unknown>;
      event: Record<string, unknown>;
    };
    expect(readBody.activity.schema_version).toBe("1.0.0");
    expect(readBody.event.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(readBody.activity).not.toHaveProperty(key);
    }
    const wsUpdated = await updatedMessage;
    expect((wsUpdated.activity as Record<string, unknown>).schema_version).toBe("1.0.0");

    const created2 = gateway.activities.create({
      title: "dismiss-out",
      body: "dismiss-out",
      sourceId: "webhook",
    });
    const granted = await fetch(`${address.url}/v1/owner/devices/web-legacy-out/query-grant`, {
      method: "PUT", headers: { Authorization: `Bearer ${config.ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ source_ids: [], activity_ids: [created2.activity.id], source_keys: [], include_history: false }),
    });
    expect(granted.status).toBe(200);
    const dismissResponse = await fetch(
      `${address.url}/v1/activities/${created2.activity.id}/dismiss`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${paired.token}`,
          "x-octo-device-id": "web-legacy-out",
        },
      },
    );
    expect(dismissResponse.status).toBe(200);
    const dismissBody = (await dismissResponse.json()) as {
      activity: Record<string, unknown>;
      event: Record<string, unknown>;
    };
    expect(dismissBody.activity.schema_version).toBe("1.0.0");
    expect(dismissBody.event.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(dismissBody.activity).not.toHaveProperty(key);
    }
  });

  it("S2 legacy GET pairings/devices 不暴露 protocol/capabilities/profile", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-legacy-pair-device-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const pairingSocket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(pairingSocket);
    const pairingInbox = new SocketInbox(pairingSocket);
    await pairingInbox.next("hello");
    pairingSocket.send(JSON.stringify({
      type: "pair.request",
      device_id: "web-s2-shape",
      label: "形状",
      protocol_version: "1.1.0",
      capabilities: ["device_profile", "presentation_tiers"],
      profile: {
        occasion: "work",
        presentation_cap: "summary",
      },
    }));
    const ownedChallenge = await pairingInbox.next("pairing.required");

    const pairingsResponse = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(pairingsResponse.status).toBe(200);
    const pairingsBody = (await pairingsResponse.json()) as {
      pairings: Array<Record<string, unknown>>;
    };
    expect(pairingsBody.pairings).toHaveLength(1);
    const pairing = pairingsBody.pairings[0];
    expect(pairing).toMatchObject({
      code: ownedChallenge.code,
      device_id: "web-s2-shape",
      label: "形状",
    });
    expect(Object.keys(pairing ?? {}).sort()).toEqual([
      "approved_at",
      "code",
      "device_id",
      "expires_at",
      "label",
      "requested_at",
    ]);
    for (const key of [
      "requested_protocol_version",
      "requested_capabilities",
      "requested_profile",
    ]) {
      expect(pairing).not.toHaveProperty(key);
    }

    const approveResponse = await approvePairing(
      address.url,
      String(ownedChallenge.code),
      config.ownerToken,
    );
    expect(approveResponse.status).toBe(200);
    expect(gateway.store.getDevice("web-s2-shape")).toMatchObject({
      protocol_version: "1.1.0",
      capabilities: ["device_profile", "presentation_tiers"],
      occasion: "work",
      presentation_cap: "summary",
    });

    const devicesResponse = await fetch(`${address.url}/v1/devices`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(devicesResponse.status).toBe(200);
    const devicesBody = (await devicesResponse.json()) as {
      devices: Array<Record<string, unknown>>;
    };
    expect(devicesBody.devices).toHaveLength(1);
    const device = devicesBody.devices[0];
    expect(device).toMatchObject({
      id: "web-s2-shape",
      label: "形状",
      target: "web-surface",
    });
    expect(Object.keys(device ?? {}).sort()).toEqual([
      "approved_at",
      "id",
      "label",
      "revoked_at",
      "role",
      "scopes",
      "target",
    ]);
    for (const key of [
      "protocol_version",
      "capabilities",
      "form_factor",
      "occasion",
      "mobility",
      "presentation_cap",
      "auth_class",
      "profile_source",
      "token_hash",
    ]) {
      expect(device).not.toHaveProperty(key);
    }
  });

  const activity11Keys = [
    "source",
    "urgency",
    "sensitivity",
    "presentation_request",
    "actions",
  ] as const;
  const b7Actions = [
    { id: "act-ok", label: "确认", kind: "choice" as const },
    { id: "act-later", label: "稍后", kind: "choice" as const },
  ];
  const b7Fields = {
    urgency: "critical" as const,
    sensitivity: "low" as const,
    presentation_request: "summary" as const,
    actions: b7Actions,
  };

  function expectExactB7Fields(activity: Record<string, unknown> | undefined): void {
    expect(activity).toMatchObject(b7Fields);
    expect(activity?.urgency).toBe("critical");
    expect(activity?.sensitivity).toBe("low");
    expect(activity?.presentation_request).toBe("summary");
    expect(activity?.actions).toEqual(b7Actions);
  }

  it("REST 缺省与显式 1.0 出站通过 1.0 校验器，显式 1.1 含新字段且回显协议头", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-rest-select-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    const defaultPost = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "缺省1.0", body: "三键" }),
    });
    expect(defaultPost.status).toBe(201);
    expect(defaultPost.headers.get("octoooo-protocol-version")).toBe("1.0.0");
    const defaultBody = (await defaultPost.json()) as {
      activity: Record<string, unknown>;
      event: Record<string, unknown>;
    };
    expect(defaultBody.activity.schema_version).toBe("1.0.0");
    expect(validateContractAtVersion("activity", "1.0.0", defaultBody.activity).valid).toBe(true);
    expect(validateContractAtVersion("activity", "1.1.0", defaultBody.activity).valid).toBe(false);
    for (const key of activity11Keys) {
      expect(defaultBody.activity).not.toHaveProperty(key);
    }

    const explicit10 = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.0.0",
      },
      body: JSON.stringify({ title: "显式1.0", body: "三键" }),
    });
    expect(explicit10.status).toBe(201);
    expect(explicit10.headers.get("octoooo-protocol-version")).toBe("1.0.0");
    const explicit10Body = (await explicit10.json()) as { activity: Record<string, unknown> };
    expect(explicit10Body.activity.schema_version).toBe("1.0.0");
    expect(validateContractAtVersion("activity", "1.0.0", explicit10Body.activity).valid).toBe(
      true,
    );

    const explicit11 = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "显式1.1", body: "新字段" }),
    });
    expect(explicit11.status).toBe(201);
    expect(explicit11.headers.get("octoooo-protocol-version")).toBe("1.1.0");
    const explicit11Body = (await explicit11.json()) as { activity: Record<string, unknown> };
    expect(explicit11Body.activity.schema_version).toBe("1.1.0");
    expect(explicit11Body.activity.urgency).toBe("normal");
    expect(explicit11Body.activity.sensitivity).toBe("high");
    expect(explicit11Body.activity.presentation_request).toBe("full");
    expect(explicit11Body.activity.actions).toEqual([]);
    expect(explicit11Body.activity.source).toEqual({ id: "webhook", kind: "source" });
    expect(validateContractAtVersion("activity", "1.1.0", explicit11Body.activity).valid).toBe(
      true,
    );

    const viaAccept = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        Accept: "application/vnd.octoooo+json; version=1.1.0",
      },
      body: JSON.stringify({ title: "Accept1.1", body: "accept" }),
    });
    expect(viaAccept.status).toBe(201);
    expect(viaAccept.headers.get("octoooo-protocol-version")).toBe("1.1.0");
    expect(((await viaAccept.json()) as { activity: { schema_version: string } }).activity.schema_version).toBe(
      "1.1.0",
    );

    const viaVnd = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/vnd.octoooo.v1.1.0+json",
        Accept: "application/vnd.octoooo.v1.1.0+json",
      },
      body: JSON.stringify({ title: "vnd1.1", body: "vnd" }),
    });
    expect(viaVnd.status).toBe(201);
    expect(viaVnd.headers.get("octoooo-protocol-version")).toBe("1.1.0");
  });

  it("1.1 POST 非默认事属性在 201、Store、created inline、routing 输入上精确相等", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-b7-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const paired = await pairAuthenticated(
      address.url,
      config.ownerToken,
      "web-s4-b7",
      "web-surface",
    );
    const decideSpy = vi.spyOn(gateway.routing, "decide");
    const createdMessage = paired.inbox.next("activity.created");
    const beforeCount = gateway.activities.list(true).length;
    const response = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "B7 非默认",
        body: "端到端 oracle",
        ...b7Fields,
      }),
    });
    expect(response.status).toBe(201);
    expect(response.headers.get("octoooo-protocol-version")).toBe("1.1.0");
    const created = (await response.json()) as {
      activity: Record<string, unknown> & { id: string; correlation_id: string };
      event: { type: string; payload?: { data?: Record<string, unknown> } };
    };
    expectExactB7Fields(created.activity);
    expect(created.activity.schema_version).toBe("1.1.0");
    expect(validateContractAtVersion("activity", "1.1.0", created.activity).valid).toBe(true);

    const stored = gateway.activities.get(created.activity.id);
    expect(stored).not.toBeNull();
    expectExactB7Fields(stored as unknown as Record<string, unknown>);
    const listed = gateway.activities.list().find((item) => item.id === created.activity.id);
    const listedTerminal = gateway.activities
      .list(true)
      .find((item) => item.id === created.activity.id);
    expectExactB7Fields(listed as unknown as Record<string, unknown>);
    expectExactB7Fields(listedTerminal as unknown as Record<string, unknown>);
    expect(gateway.store.getActivity(created.activity.id)).toEqual(stored);

    expect(created.event.type).toBe("activity.created");
    expectExactB7Fields(created.event.payload?.data);
    const persistedCreated = gateway.store
      .listEvents(created.activity.correlation_id)
      .find((event) => event.type === "activity.created");
    expect(persistedCreated?.payload.kind).toBe("inline");
    if (persistedCreated?.payload.kind === "inline") {
      expectExactB7Fields(persistedCreated.payload.data as Record<string, unknown>);
    }

    expect(decideSpy).toHaveBeenCalled();
    const routed = decideSpy.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expectExactB7Fields(routed);
    decideSpy.mockRestore();

    const list11 = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        "x-octo-device-id": "web-s4-b7",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(list11.status).toBe(200);
    const list11Body = (await list11.json()) as { activities: Array<Record<string, unknown>> };
    const listedHttp = list11Body.activities.find((item) => item.id === created.activity.id);
    expect(listedHttp).toMatchObject({ ...b7Fields, actions: [] });

    const list10 = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        "x-octo-device-id": "web-s4-b7",
        "Octoooo-Protocol-Version": "1.0.0",
      },
    });
    expect(list10.status).toBe(200);
    const list10Body = (await list10.json()) as { activities: Array<Record<string, unknown>> };
    const projected = list10Body.activities.find((item) => item.id === created.activity.id);
    expect(projected?.schema_version).toBe("1.0.0");
    for (const key of activity11Keys) {
      expect(projected).not.toHaveProperty(key);
    }
    expect(validateContractAtVersion("activity", "1.0.0", projected).valid).toBe(true);

    const afterDevice = gateway.store.getDevice("web-s4-b7");
    expect(afterDevice?.protocol_version).toBe("1.0.0");
    expect(gateway.activities.list(true).length).toBe(beforeCount + 1);
    await createdMessage;
  });

  it("1.0 POST 拒 1.1 事属性键；1.1 POST 出现 source 为 400 且不写库", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-post-grammar-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const before = gateway.activities.list(true).length;

    const rejected10 = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "拒新键",
        body: "1.0",
        urgency: "critical",
      }),
    });
    expect(rejected10.status).toBe(400);
    expect(gateway.activities.list(true)).toHaveLength(before);

    const rejectedSource = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "source禁",
        body: "1.1",
        source: { id: "webhook", kind: "source" },
      }),
    });
    expect(rejectedSource.status).toBe(400);
    expect(gateway.activities.list(true)).toHaveLength(before);
  });

  it("REST 未知版本 406、头与 Accept 冲突 400，均不写库", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-rest-failclosed-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const before = gateway.activities.list(true).length;

    const unknown = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({ title: "未知版本", body: "三键" }),
    });
    expect(unknown.status).toBe(406);
    expect(await unknown.json()).toEqual({
      error: "不支持的协议版本",
      code: "unsupported_protocol_version",
      requested: "2.0.0",
      supported: ["1.0.0", "1.1.0"],
    });
    expect(gateway.activities.list(true)).toHaveLength(before);

    const conflict = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
        Accept: "application/vnd.octoooo+json; version=1.0.0",
      },
      body: JSON.stringify({ title: "冲突", body: "三键" }),
    });
    expect(conflict.status).toBe(400);
    expect(await conflict.json()).toEqual({
      error: "协议版本头冲突",
      code: "version_conflict",
    });
    expect(gateway.activities.list(true)).toHaveLength(before);

    const mismatchedType = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/vnd.octoooo+json; version=1.1.0",
      },
      body: JSON.stringify({ title: "CT不一致", body: "三键" }),
    });
    expect(mismatchedType.status).toBe(400);
    expect(gateway.activities.list(true)).toHaveLength(before);
  });

  it("已认证 Device 协议用于缺省 REST 选择，单次头不回写 Device", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-device-proto-"));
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
        device_id: "web-s4-device-proto",
        label: "device-proto",
        protocol_version: "1.1.0",
        capabilities: ["device_profile"],
      }),
    );
    const challenge = await inbox.next("pairing.required");
    const approved = await approvePairing(
      address.url,
      String(challenge.code),
      config.ownerToken,
    );
    expect(approved.status).toBe(200);
    const approval = (await approved.json()) as { token: string };
    await inbox.next("pairing.approved");
    socket.send(
      JSON.stringify({
        type: "auth",
        device_id: "web-s4-device-proto",
        token: approval.token,
        protocol_version: "1.1.0",
      }),
    );
    expect(await inbox.next("auth.ok")).toMatchObject({
      protocol_version: "1.1.0",
      capabilities: ["device_profile"],
      activity_schema: "1.1.0",
      event_schema: "1.1.0",
      device: {
        id: "web-s4-device-proto",
        occasion: "mixed",
        auth_class: "weak",
      },
    });
    await inbox.next("sync");
    expect(gateway.store.getDevice("web-s4-device-proto")?.protocol_version).toBe("1.1.0");

    const created = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "device-proto", body: "x", urgency: "critical" }),
    });
    expect(created.status).toBe(201);
    await inbox.next("activity.created");

    const implicit = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${approval.token}`,
        "x-octo-device-id": "web-s4-device-proto",
      },
    });
    expect(implicit.status).toBe(200);
    expect(implicit.headers.get("octoooo-protocol-version")).toBe("1.1.0");
    const implicitBody = (await implicit.json()) as { activities: Array<Record<string, unknown>> };
    expect(implicitBody.activities[0]?.urgency).toBe("critical");

    const override = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${approval.token}`,
        "x-octo-device-id": "web-s4-device-proto",
        "Octoooo-Protocol-Version": "1.0.0",
      },
    });
    expect(override.status).toBe(200);
    expect(override.headers.get("octoooo-protocol-version")).toBe("1.0.0");
    const overrideBody = (await override.json()) as { activities: Array<Record<string, unknown>> };
    expect(overrideBody.activities[0]).not.toHaveProperty("urgency");
    expect(gateway.store.getDevice("web-s4-device-proto")?.protocol_version).toBe("1.1.0");
  });

  it("1.1 会话 routing.decided 信封 1.1，1.0 会话出站不含 by-target", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s5-routing-11-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const created = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "routing-11", body: "1.1信封" }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as {
      activity: { correlation_id: string };
      routing: {
        channels: string[];
        targets: string[];
        presentation_by_target: Record<string, string>;
        action_policy_by_target: Record<string, string>;
      };
    };
    expect(body.routing.channels).toEqual(["activity-inbox"]);
    expect(body.routing.targets).toEqual(["channel:activity-inbox"]);
    expect(body.routing.presentation_by_target).toEqual({
      "channel:activity-inbox": "silent",
    });
    expect(body.routing.action_policy_by_target).toEqual({
      "channel:activity-inbox": "none",
    });
    const routingEvent = gateway.store
      .listEvents(body.activity.correlation_id)
      .find((event) => event.type === "routing.decided");
    expect(routingEvent?.schema_version).toBe("1.1.0");
    expect(validateContractAtVersion("event-envelope", "1.1.0", routingEvent).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.0.0", routingEvent).valid).toBe(false);
    if (routingEvent?.payload.kind === "inline") {
      const data = routingEvent.payload.data as Record<string, unknown>;
      expect(data).toHaveProperty("channels");
      expect(data).toHaveProperty("presentation_by_target");
      expect(data).toHaveProperty("action_policy_by_target");
    }

    const created10 = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.0.0",
      },
      body: JSON.stringify({ title: "routing-10-out", body: "1.0出站" }),
    });
    expect(created10.status).toBe(201);
    const body10 = (await created10.json()) as { routing: Record<string, unknown> };
    expect(body10.routing.targets).toEqual(["activity-inbox"]);
    expect(body10.routing).not.toHaveProperty("channels");
    expect(body10.routing).not.toHaveProperty("presentation_by_target");
    expect(body10.routing).not.toHaveProperty("action_policy_by_target");
  });

  it("WS 首包未知 protocol/capability 关闭且不写 pairings/devices", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-ws-unknown-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const wsUrl = `${address.url.replace("http", "ws")}/ws`;

    const unknownProto = new WebSocket(wsUrl);
    sockets.push(unknownProto);
    const unknownInbox = new SocketInbox(unknownProto);
    await unknownInbox.next("hello");
    const unknownClose = waitForClose(unknownProto);
    unknownProto.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-unknown-proto",
        label: "unknown",
        protocol_version: "9.9.9",
      }),
    );
    expect(await unknownInbox.next("error")).toMatchObject({
      code: "unsupported_protocol_version",
    });
    expect(await unknownClose).toMatchObject({ code: 4406 });

    const unknownCap = new WebSocket(wsUrl);
    sockets.push(unknownCap);
    const capInbox = new SocketInbox(unknownCap);
    await capInbox.next("hello");
    const capClose = waitForClose(unknownCap);
    unknownCap.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-unknown-cap",
        label: "unknown-cap",
        protocol_version: "1.1.0",
        capabilities: ["enrollment"],
      }),
    );
    expect(await capInbox.next("error")).toMatchObject({
      code: "unsupported_capability",
    });
    expect((await capClose).code).toBe(4400);

    const mismatch = new WebSocket(wsUrl);
    sockets.push(mismatch);
    const mismatchInbox = new SocketInbox(mismatch);
    await mismatchInbox.next("hello");
    const mismatchClose = waitForClose(mismatch);
    mismatch.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-mismatch",
        label: "mismatch",
        protocol_version: "1.0.0",
        capabilities: ["device_profile"],
      }),
    );
    expect(await mismatchInbox.next("error")).toMatchObject({
      code: "capability_version_mismatch",
    });
    expect((await mismatchClose).code).toBe(4400);

    const pairings = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(((await pairings.json()) as { pairings: unknown[] }).pairings).toEqual([]);
    const devices = await fetch(`${address.url}/v1/devices`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(((await devices.json()) as { devices: unknown[] }).devices).toEqual([]);
  });

  it("profile durable：规范化写入、重启旧码失效后重新配对、owner override 与 auth_class 丢弃", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-profile-durable-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const first = new Gateway(config);
    gateways.push(first);
    const address = await first.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-profile",
        label: "profile",
        protocol_version: "1.1.0",
        capabilities: ["device_profile"],
        profile: {
          occasion: "work",
          presentation_cap: "summary",
          auth_class: "strong",
        },
      }),
    );
    const challenge = await inbox.next("pairing.required");
    expect(challenge).toMatchObject({
      protocol_version: "1.1.0",
      capabilities: ["device_profile"],
      requested_profile: { occasion: "work", presentation_cap: "summary" },
    });
    expect(challenge.requested_profile).not.toHaveProperty("auth_class");
    const stored = first.store.getPairing(String(challenge.code));
    expect(stored?.requested_profile).toBe(
      JSON.stringify({ occasion: "work", presentation_cap: "summary" }),
    );
    expect(stored?.requested_profile).not.toContain("auth_class");

    const snapshotCode = String(challenge.code);
    socket.close();
    await first.stop();
    gateways.splice(gateways.indexOf(first), 1);

    const restarted = new Gateway(config);
    gateways.push(restarted);
    const restartedAddress = await restarted.start();
    const approve = await fetch(
      `${restartedAddress.url}/v1/pairings/${snapshotCode}/approve`,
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
    expect(approve.status).toBe(409);
    expect(restarted.store.getPairing(snapshotCode)?.requested_profile).toBe(stored?.requested_profile);
    const freshSocket = new WebSocket(`${restartedAddress.url.replace("http", "ws")}/ws`);
    sockets.push(freshSocket); const freshInbox = new SocketInbox(freshSocket); await freshInbox.next("hello");
    freshSocket.send(JSON.stringify({ type: "pair.request", device_id: "web-s4-profile", label: "profile", protocol_version: "1.1.0", capabilities: ["device_profile"], profile: { occasion: "work", presentation_cap: "summary", auth_class: "strong" } }));
    const freshChallenge = await freshInbox.next("pairing.required");
    expect(freshChallenge.code).not.toBe(snapshotCode);
    expect((await approvePairing(restartedAddress.url, String(freshChallenge.code), config.ownerToken)).status).toBe(200);
    const copied = restarted.store.getDevice("web-s4-profile");
    expect(copied).toMatchObject({
      occasion: "work",
      presentation_cap: "summary",
      form_factor: "computer",
      mobility: "fixed",
      auth_class: "weak",
      profile_source: {
        form_factor: "default",
        occasion: "requested_profile",
        mobility: "default",
        presentation_cap: "requested_profile",
        auth_class: "default",
      },
    });

    const overrideSocket = new WebSocket(`${restartedAddress.url.replace("http", "ws")}/ws`);
    sockets.push(overrideSocket);
    const overrideInbox = new SocketInbox(overrideSocket);
    await overrideInbox.next("hello");
    overrideSocket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-profile-owner",
        label: "owner-profile",
        protocol_version: "1.1.0",
        capabilities: ["device_profile"],
        profile: { occasion: "work", presentation_cap: "summary" },
      }),
    );
    const ownerChallenge = await overrideInbox.next("pairing.required");
    const ownerApprove = await fetch(
      `${restartedAddress.url}/v1/pairings/${String(ownerChallenge.code)}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": "1.1.0",
        },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
          target: "web-surface",
          profile: { presentation_cap: "silent", auth_class: "strong" },
        }),
      },
    );
    expect(ownerApprove.status).toBe(200);
    const overridden = restarted.store.getDevice("web-s4-profile-owner");
    expect(overridden).toMatchObject({
      occasion: "work",
      presentation_cap: "silent",
      auth_class: "strong",
      profile_source: {
        occasion: "requested_profile",
        presentation_cap: "owner_override",
        auth_class: "owner_override",
      },
    });
    const ownerBody = (await ownerApprove.json()) as {
      profile: Record<string, unknown>;
      profile_source: Record<string, unknown>;
    };
    expect(ownerBody.profile).toMatchObject({
      presentation_cap: "silent",
      auth_class: "strong",
      occasion: "work",
    });
    expect(ownerBody.profile_source.presentation_cap).toBe("owner_override");
  });

  it("相同元组 pair.request 保持 code，只改 presentation_cap 则新 code", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-pair-idempotent-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    const requestBody = {
      type: "pair.request",
      device_id: "web-s4-idem",
      label: "idem",
      protocol_version: "1.1.0",
      capabilities: ["device_profile"],
      profile: { occasion: "work", presentation_cap: "summary" },
    };
    socket.send(JSON.stringify(requestBody));
    const first = await inbox.next("pairing.required");
    socket.send(JSON.stringify(requestBody));
    const second = await inbox.next("pairing.required");
    expect(second.code).toBe(first.code);
    expect(second.expires_at).toBe(first.expires_at);
    expect(
      gateway.store.listPendingPairings(new Date().toISOString()).filter(
        (item) => item.device_id === "web-s4-idem",
      ),
    ).toHaveLength(1);

    socket.send(
      JSON.stringify({
        ...requestBody,
        profile: { occasion: "work", presentation_cap: "full" },
      }),
    );
    const third = await inbox.next("pairing.required");
    expect(third.code).not.toBe(first.code);
    const pending = gateway.store
      .listPendingPairings(new Date().toISOString())
      .filter((item) => item.device_id === "web-s4-idem");
    expect(pending).toHaveLength(1);
    expect(pending[0]?.code).toBe(third.code);
    expect(gateway.store.getPairing(String(first.code))).toBeNull();
  });

  it("1.1 GET pairings/devices 含 profile，1.0 仍下投影", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-get-shapes-"));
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
        device_id: "web-s4-get-shape",
        label: "get-shape",
        protocol_version: "1.1.0",
        capabilities: ["device_profile"],
        profile: { occasion: "life", presentation_cap: "summary" },
      }),
    );
    const challenge = await inbox.next("pairing.required");

    const pairings11 = await fetch(`${address.url}/v1/pairings`, {
      headers: {
        Authorization: `Bearer ${config.ownerToken}`,
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(pairings11.status).toBe(200);
    const pairings11Body = (await pairings11.json()) as {
      pairings: Array<Record<string, unknown>>;
    };
    expect(pairings11Body.pairings[0]).toMatchObject({
      code: challenge.code,
      requested_profile: { occasion: "life", presentation_cap: "summary" },
    });
    expect(pairings11Body.pairings[0]?.requested_profile).not.toHaveProperty("auth_class");

    const pairings10 = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    const pairing10 = ((await pairings10.json()) as { pairings: Array<Record<string, unknown>> })
      .pairings[0];
    expect(pairing10).not.toHaveProperty("requested_profile");

    const approved = await approvePairing(
      address.url,
      String(challenge.code),
      config.ownerToken,
    );
    expect(approved.status).toBe(200);

    const devices11 = await fetch(`${address.url}/v1/devices`, {
      headers: {
        Authorization: `Bearer ${config.ownerToken}`,
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    const device11 = ((await devices11.json()) as { devices: Array<Record<string, unknown>> })
      .devices[0];
    expect(device11).toMatchObject({
      id: "web-s4-get-shape",
      occasion: "life",
      presentation_cap: "summary",
      protocol_version: "1.1.0",
    });
    expect(device11).not.toHaveProperty("token_hash");

    const devices10 = await fetch(`${address.url}/v1/devices`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    const device10 = ((await devices10.json()) as { devices: Array<Record<string, unknown>> })
      .devices[0];
    expect(device10).not.toHaveProperty("occasion");
    expect(device10).not.toHaveProperty("protocol_version");
  });

  it("profile 出现但无 device_profile 能力则 capability_required 且不写库", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-cap-required-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    const closed = waitForClose(socket);
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-cap-required",
        label: "cap-required",
        protocol_version: "1.1.0",
        profile: { occasion: "work" },
      }),
    );
    expect(await inbox.next("error")).toMatchObject({ code: "capability_required" });
    expect((await closed).code).toBe(4400);
    const pairings = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(((await pairings.json()) as { pairings: unknown[] }).pairings).toEqual([]);
  });

  it("非法 profile 枚举 invalid_profile 关闭且不写库", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-s4-invalid-profile-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    const closed = waitForClose(socket);
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "web-s4-invalid-profile",
        label: "invalid-profile",
        protocol_version: "1.1.0",
        capabilities: ["device_profile"],
        profile: { occasion: "weekend" },
      }),
    );
    expect(await inbox.next("error")).toMatchObject({ code: "invalid_profile" });
    expect((await closed).code).toBe(4400);
    const pairings = await fetch(`${address.url}/v1/pairings`, {
      headers: { Authorization: `Bearer ${config.ownerToken}` },
    });
    expect(((await pairings.json()) as { pairings: unknown[] }).pairings).toEqual([]);
    expect(gateway.store.getDevice("web-s4-invalid-profile")).toBeNull();
  });
});
