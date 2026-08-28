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

  constructor(socket: WebSocket) {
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

async function main(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "octoooo-e2e-"));
  const config: GatewayConfig = {
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "state.sqlite"),
    eventLogPath: join(directory, "events.jsonl"),
    sourceToken: "e2e-source-token-0123456789abcdef",
    ownerToken: "e2e-owner-token-0123456789abcdefg",
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
  };
  const gateway = new Gateway(config);
  let socket: WebSocket | null = null;

  try {
    const address = await gateway.start();
    socket = new WebSocket(address.url.replace("http", "ws") + "/ws");
    const inbox = new Inbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "e2e-web",
        label: "E2E Web",
      }),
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
      JSON.stringify({
        type: "auth",
        device_id: "e2e-web",
        token: approval.token,
      }),
    );
    await inbox.next("auth.ok");
    await inbox.next("sync");

    const startedAt = performance.now();
    const visible = inbox.next("activity.created");
    const sendResponse = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sourceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "hello", body: "P3 golden path" }),
    });
    if (sendResponse.status !== 201) throw new Error("投递失败");
    const created = await visible;
    const elapsedMs = Math.round(performance.now() - startedAt);
    if (elapsedMs > 2_000) throw new Error(`实时显示超过 2s: ${elapsedMs}ms`);
    const activity = created.activity as { id: string };

    socket.send(
      JSON.stringify({
        type: "reply.submit",
        activity_id: activity.id,
        text: "只进测试收件箱",
      }),
    );
    const accepted = await inbox.next("reply.accepted");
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

    process.stdout.write(
      `${JSON.stringify({
        status: "passed",
        chain: "source -> gateway -> websocket surface -> test-inbox",
        visible_within_ms: elapsedMs,
        activity_id: activity.id,
        reply_side_effect_allowed: false,
      })}\n`,
    );
  } finally {
    socket?.terminate();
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
