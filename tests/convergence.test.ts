import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
import type { Activity } from "../src/types.js";

interface Message {
  type: string;
  [key: string]: unknown;
}

class Inbox {
  private readonly queue: Message[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data) => {
      this.queue.push(JSON.parse(data.toString()) as Message);
      for (const listener of this.listeners) listener();
      this.listeners.clear();
    });
  }

  async next(type: string, timeoutMs = 2_000): Promise<Message> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const index = this.queue.findIndex((message) => message.type === type);
      if (index >= 0) {
        const message = this.queue.splice(index, 1)[0];
        if (message !== undefined) return message;
      }
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.listeners.delete(onMessage);
          reject(new Error(`等待 ${type} 超时`));
        }, Math.max(1, deadline - Date.now()));
        const onMessage = (): void => {
          clearTimeout(timeout);
          resolve();
        };
        this.listeners.add(onMessage);
      });
    }
    throw new Error(`等待 ${type} 超时`);
  }
}

async function pairSurface(
  baseUrl: string,
  ownerToken: string,
  id: string,
  sockets: WebSocket[],
): Promise<{ inbox: Inbox; token: string }> {
  const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
  sockets.push(socket);
  const inbox = new Inbox(socket);
  await inbox.next("hello");
  socket.send(
    JSON.stringify({ type: "pair.request", device_id: id, label: id }),
  );
  const challenge = await inbox.next("pairing.required");
  const approval = await fetch(
    `${baseUrl}/v1/pairings/${String(challenge.code)}/approve`,
    {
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
    },
  );
  const value = (await approval.json()) as { token: string };
  await inbox.next("pairing.approved");
  socket.send(JSON.stringify({ type: "auth", device_id: id, token: value.token }));
  await inbox.next("auth.ok");
  await inbox.next("sync");
  return { inbox, token: value.token };
}

async function postActivity(
  baseUrl: string,
  sourceToken: string,
  title: string,
): Promise<Activity> {
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sourceToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title, body: title }),
  });
  const value = (await response.json()) as { activity: Activity };
  return value.activity;
}

describe("Activity 权威状态收敛", () => {
  const gateways: Gateway[] = [];
  const sockets: WebSocket[] = [];
  const directories: string[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.terminate();
    for (const gateway of gateways.splice(0)) await gateway.stop();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("双 Surface 在线 ≤2s 收敛，离线重连按权威状态补收敛", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-convergence-"));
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
    const first = await pairSurface(
      address.url,
      config.ownerToken,
      "web-first",
      sockets,
    );
    const second = await pairSurface(
      address.url,
      config.ownerToken,
      "web-second",
      sockets,
    );

    const firstVisible = first.inbox.next("activity.created");
    const secondVisible = second.inbox.next("activity.created");
    const online = await postActivity(address.url, config.sourceToken, "在线收敛");
    await Promise.all([firstVisible, secondVisible]);

    const firstUpdate = first.inbox.next("activity.updated");
    const secondUpdate = second.inbox.next("activity.updated");
    const startedAt = performance.now();
    first.inbox.socket.send(
      JSON.stringify({ type: "activity.read", activity_id: online.id }),
    );
    const updates = await Promise.all([firstUpdate, secondUpdate]);
    const elapsedMs = performance.now() - startedAt;
    expect(elapsedMs).toBeLessThanOrEqual(2_000);
    expect(updates).toEqual([
      expect.objectContaining({ activity: expect.objectContaining({ status: "read" }) }),
      expect.objectContaining({ activity: expect.objectContaining({ status: "read" }) }),
    ]);

    const firstOfflineVisible = first.inbox.next("activity.created");
    const secondOfflineVisible = second.inbox.next("activity.created");
    const offline = await postActivity(address.url, config.sourceToken, "离线补收敛");
    await Promise.all([firstOfflineVisible, secondOfflineVisible]);
    await new Promise<void>((resolve) => {
      second.inbox.socket.once("close", () => resolve());
      second.inbox.socket.terminate();
    });

    const firstOfflineUpdate = first.inbox.next("activity.updated");
    first.inbox.socket.send(
      JSON.stringify({ type: "activity.read", activity_id: offline.id }),
    );
    await firstOfflineUpdate;

    const reconnected = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(reconnected);
    const reconnectedInbox = new Inbox(reconnected);
    await reconnectedInbox.next("hello");
    reconnected.send(
      JSON.stringify({
        type: "auth",
        device_id: "web-second",
        token: second.token,
      }),
    );
    await reconnectedInbox.next("auth.ok");
    const sync = await reconnectedInbox.next("sync");
    expect(sync.activities).toEqual([]);
    expect(gateway.activities.get(offline.id)?.status).toBe("read");

    gateway.routing.setContext("away");
    await postActivity(address.url, config.sourceToken, "away 不广播到 Web");
    await expect(first.inbox.next("activity.created", 100)).rejects.toThrow(
      "等待 activity.created 超时",
    );
  });
});
