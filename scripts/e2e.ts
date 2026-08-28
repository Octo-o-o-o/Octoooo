import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { WebSocket } from "ws";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";

interface Message {
  type: string;
  [key: string]: unknown;
}

class Inbox {
  private readonly messages: Message[] = [];
  private notify: (() => void) | null = null;

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data) => {
      this.messages.push(JSON.parse(data.toString()) as Message);
      this.notify?.();
      this.notify = null;
    });
  }

  async next(type: string, timeoutMs = 2_000): Promise<Message> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const index = this.messages.findIndex((message) => message.type === type);
      if (index >= 0) {
        const message = this.messages.splice(index, 1)[0];
        if (message !== undefined) return message;
      }
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(`等待 ${type} 超时`)),
          Math.max(1, deadline - Date.now()),
        );
        this.notify = () => {
          clearTimeout(timeout);
          resolve();
        };
      });
    }
    throw new Error(`等待 ${type} 超时`);
  }
}

async function pairSurface(
  baseUrl: string,
  ownerToken: string,
  deviceId: string,
  sockets: WebSocket[],
): Promise<{ inbox: Inbox; token: string }> {
  const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
  sockets.push(socket);
  const inbox = new Inbox(socket);
  await inbox.next("hello");
  socket.send(
    JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }),
  );
  const challenge = await inbox.next("pairing.required");
  const approvalResponse = await fetch(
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
      }),
    },
  );
  if (!approvalResponse.ok) throw new Error("配对批准失败");
  const approval = (await approvalResponse.json()) as { token: string };
  await inbox.next("pairing.approved");
  socket.send(
    JSON.stringify({ type: "auth", device_id: deviceId, token: approval.token }),
  );
  await inbox.next("auth.ok");
  await inbox.next("sync");
  return { inbox, token: approval.token };
}

async function reconnectSurface(
  baseUrl: string,
  deviceId: string,
  token: string,
  sockets: WebSocket[],
): Promise<Inbox> {
  const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
  sockets.push(socket);
  const inbox = new Inbox(socket);
  await inbox.next("hello");
  socket.send(JSON.stringify({ type: "auth", device_id: deviceId, token }));
  await inbox.next("auth.ok");
  return inbox;
}

async function sendActivity(
  baseUrl: string,
  sourceToken: string,
  title: string,
): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sourceToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title, body: title }),
  });
  if (response.status !== 201) throw new Error("投递失败");
}

async function main(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "octoooo-e2e-"));
  const config: GatewayConfig = {
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "state.sqlite"),
    eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"),
    sourceToken: "e2e-source-token-0123456789abcdef",
    ownerToken: "e2e-owner-token-0123456789abcdefg",
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
    callback: null,
    ntfy: null,
  };
  const gateway = new Gateway(config);
  const sockets: WebSocket[] = [];

  try {
    const address = await gateway.start();
    const first = await pairSurface(
      address.url,
      config.ownerToken,
      "e2e-web-first",
      sockets,
    );
    const second = await pairSurface(
      address.url,
      config.ownerToken,
      "e2e-web-second",
      sockets,
    );

    const firstVisible = first.inbox.next("activity.created");
    const secondVisible = second.inbox.next("activity.created");
    const visibleStartedAt = performance.now();
    await sendActivity(address.url, config.sourceToken, "P4 golden path");
    const [created] = await Promise.all([firstVisible, secondVisible]);
    const visibleMs = Math.round(performance.now() - visibleStartedAt);
    if (visibleMs > 2_000) throw new Error(`实时显示超过 2s: ${visibleMs}ms`);
    const activity = created.activity as { id: string };

    first.inbox.socket.send(
      JSON.stringify({
        type: "reply.submit",
        activity_id: activity.id,
        text: "只进测试收件箱",
      }),
    );
    const accepted = await first.inbox.next("reply.accepted");
    const replyEvent = accepted.event as {
      security: { side_effect_allowed: boolean };
    };
    if (replyEvent.security.side_effect_allowed) {
      throw new Error("回程事件错误地允许副作用");
    }
    const replies = (await (
      await fetch(`${address.url}/v1/test-inbox`, {
        headers: { Authorization: `Bearer ${config.ownerToken}` },
      })
    ).json()) as { replies: Array<{ text: string }> };
    if (replies.replies[0]?.text !== "只进测试收件箱") {
      throw new Error("回程未到测试收件箱");
    }

    const firstRead = first.inbox.next("activity.updated");
    const secondRead = second.inbox.next("activity.updated");
    const readStartedAt = performance.now();
    first.inbox.socket.send(
      JSON.stringify({ type: "activity.read", activity_id: activity.id }),
    );
    await Promise.all([firstRead, secondRead]);
    const readConvergenceMs = Math.round(performance.now() - readStartedAt);
    if (readConvergenceMs > 2_000) {
      throw new Error(`在线已读收敛超过 2s: ${readConvergenceMs}ms`);
    }

    const firstOfflineVisible = first.inbox.next("activity.created");
    const secondOfflineVisible = second.inbox.next("activity.created");
    await sendActivity(address.url, config.sourceToken, "offline convergence");
    const [offlineCreated] = await Promise.all([
      firstOfflineVisible,
      secondOfflineVisible,
    ]);
    const offlineActivity = offlineCreated.activity as { id: string };
    await new Promise<void>((resolve) => {
      second.inbox.socket.once("close", () => resolve());
      second.inbox.socket.terminate();
    });
    const firstOfflineRead = first.inbox.next("activity.updated");
    first.inbox.socket.send(
      JSON.stringify({
        type: "activity.read",
        activity_id: offlineActivity.id,
      }),
    );
    await firstOfflineRead;
    const reconnected = await reconnectSurface(
      address.url,
      "e2e-web-second",
      second.token,
      sockets,
    );
    const sync = await reconnected.next("sync");
    const syncedActivities = sync.activities as Array<{ id: string }>;
    if (syncedActivities.some((item) => item.id === offlineActivity.id)) {
      throw new Error("离线 Surface 重连后仍收到已 read Activity");
    }

    process.stdout.write(
      `${JSON.stringify({
        status: "passed",
        chain: "source -> gateway -> two websocket surfaces -> test-inbox",
        visible_within_ms: visibleMs,
        read_convergence_within_ms: readConvergenceMs,
        offline_reconnect_converged: true,
        activity_id: activity.id,
        reply_side_effect_allowed: false,
      })}\n`,
    );
  } finally {
    for (const socket of sockets) socket.terminate();
    await gateway.stop();
    rmSync(directory, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      status: "failed",
      error: error instanceof Error ? error.message : "未知错误",
    })}\n`,
  );
  process.exitCode = 1;
});
