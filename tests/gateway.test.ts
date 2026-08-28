import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";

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
    const index = this.queued.findIndex((message) => message.type === type);
    if (index >= 0) {
      const message = this.queued.splice(index, 1)[0];
      if (message !== undefined) {
        return Promise.resolve(message);
      }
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
    expect(await pageResponse.text()).toContain("Octoooo Surface");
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
      device: { id: "web-test", role: "surface" },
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
});
