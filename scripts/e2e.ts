import { mkdtempSync } from "../src/test-support/temp-directory.js";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { WebSocket } from "ws";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
import { redactErrorMessage } from "../src/redact.js";

interface Message {
  type: string;
  [key: string]: unknown;
}

class Inbox {
  private readonly messages: Message[] = [];
  private readonly waiters = new Map<
    string,
    Array<{ resolve: (message: Message) => void; reject: (error: Error) => void }>
  >();

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Message;
      const waiter = this.waiters.get(message.type)?.shift();
      if (waiter === undefined) {
        this.messages.push(message);
      } else {
        waiter.resolve(message);
      }
    });
  }

  async next(type: string, timeoutMs = 2_000): Promise<Message> {
    const queuedIndex = this.messages.findIndex((message) => message.type === type);
    if (queuedIndex >= 0) {
      const message = this.messages.splice(queuedIndex, 1)[0];
      if (message !== undefined) return message;
    }
    return new Promise<Message>((resolve, reject) => {
      const entry = { resolve, reject };
      const entries = this.waiters.get(type) ?? [];
      entries.push(entry);
      this.waiters.set(type, entries);
      setTimeout(() => {
        const waiting = this.waiters.get(type);
        const index = waiting?.indexOf(entry) ?? -1;
        if (waiting !== undefined && index >= 0) {
          waiting.splice(index, 1);
          reject(new Error(`等待 ${type} 超时`));
        }
      }, timeoutMs);
    });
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
        scopes: ["activity:view", "activity:read", "reply:create", "quota:view"],
        target: "web-surface",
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
  const quotaSync = await inbox.next("quota.sync");
  const quota = quotaSync.quota as { sampler: { configured: boolean } };
  if (quota.sampler.configured !== false) {
    throw new Error("未配置采样命令时 quota.sampler.configured 应为 false");
  }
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
    quota: { command: null, official: false, claudeUsageFile: null, intervalMs: 300_000, timeoutMs: 10_000, staleMs: 900_000 },
    // 假 STT：固定回显文本，绝不调用真实 whisper；{wav} 参数被忽略
    stt: {
      command: `${JSON.stringify(process.execPath)} -e "console.log('e2e 语音回发')" {wav}`,
      timeoutMs: 30_000,
    },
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

    const quotaResponse = await fetch(`${address.url}/v1/quota`, {
      headers: {
        Authorization: `Bearer ${first.token}`,
        "x-octo-device-id": "e2e-web-first",
      },
    });
    if (quotaResponse.status !== 200) throw new Error("GET /v1/quota 失败");
    const quotaBody = (await quotaResponse.json()) as {
      quota: { sampler: { configured: boolean }; accounts: unknown[] };
    };
    if (quotaBody.quota.sampler.configured !== false) {
      throw new Error("GET /v1/quota 未如实报告 sampler 未配置");
    }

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

    // 语音输入回路：audio.begin/chunk/end → 假 STT 识别 → 同一 test-inbox 回程
    // 网关拦截短于 300ms 或静音的录音，这里发 500ms 的 440Hz 正弦波
    const tone = Buffer.alloc(16_000);
    for (let index = 0; index < tone.length / 2; index += 1) {
      tone.writeInt16LE(Math.round(8_000 * Math.sin((index / 16_000) * 2 * Math.PI * 440)), index * 2);
    }
    const audioId = randomUUID();
    first.inbox.socket.send(
      JSON.stringify({
        type: "audio.begin",
        audio_id: audioId,
        codec: "pcm-s16le",
        sample_rate: 16_000,
        channels: 1,
        duration_ms: 1_000,
        request_id: randomUUID(),
      }),
    );
    first.inbox.socket.send(
      JSON.stringify({
        type: "audio.chunk",
        audio_id: audioId,
        seq: 0,
        data: tone.toString("base64"),
      }),
    );
    first.inbox.socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));
    const audioAccepted = await first.inbox.next("audio.accepted");
    if (audioAccepted.bytes !== tone.length) throw new Error("audio.accepted 字节数不符");
    const audioResult = await first.inbox.next("audio.result");
    if (audioResult.status !== "recognized" || audioResult.text !== "e2e 语音回发") {
      throw new Error("语音回发未被识别");
    }
    const audioReply = await first.inbox.next("reply.accepted");
    if (audioReply.destination !== "test-inbox") {
      throw new Error("语音回发未进入 test-inbox");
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

    const firstDismiss = first.inbox.next("activity.updated");
    const secondDismiss = reconnected.next("activity.updated");
    const dismissVisibleFirst = first.inbox.next("activity.created");
    const dismissVisibleSecond = reconnected.next("activity.created");
    await sendActivity(address.url, config.sourceToken, "dismiss convergence");
    const [dismissCreated] = await Promise.all([
      dismissVisibleFirst,
      dismissVisibleSecond,
    ]);
    const dismissActivity = dismissCreated.activity as { id: string };
    const dismissStartedAt = performance.now();
    first.inbox.socket.send(
      JSON.stringify({
        type: "activity.dismiss",
        activity_id: dismissActivity.id,
      }),
    );
    const [dismissUpdateA, dismissUpdateB] = await Promise.all([
      firstDismiss,
      secondDismiss,
    ]);
    const dismissConvergenceMs = Math.round(performance.now() - dismissStartedAt);
    if (dismissConvergenceMs > 2_000) {
      throw new Error(`在线关闭收敛超过 2s: ${dismissConvergenceMs}ms`);
    }
    for (const update of [dismissUpdateA, dismissUpdateB]) {
      if ((update.activity as { status: string }).status !== "dismissed") {
        throw new Error("关闭后广播的 Activity 状态不是 dismissed");
      }
    }

    const history = (await (
      await fetch(`${address.url}/v1/activities?scope=history`, {
        headers: {
          Authorization: `Bearer ${first.token}`,
          "x-octo-device-id": "e2e-web-first",
        },
      })
    ).json()) as { activities: Array<{ id: string; status: string }> };
    const historyStatuses = new Map(
      history.activities.map((item) => [item.id, item.status]),
    );
    if (
      historyStatuses.get(dismissActivity.id) !== "dismissed" ||
      historyStatuses.get(offlineActivity.id) !== "read"
    ) {
      throw new Error("历史接口未包含已读与已关闭事项");
    }

    const pendingSocket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(pendingSocket);
    const pendingInbox = new Inbox(pendingSocket);
    await pendingInbox.next("hello");
    pendingSocket.send(
      JSON.stringify({
        type: "pair.request",
        device_id: "e2e-web-pending",
        label: "e2e-web-pending",
      }),
    );
    await pendingInbox.next("pairing.required");
    const pairingsBefore = (await (
      await fetch(`${address.url}/v1/pairings`, {
        headers: { Authorization: `Bearer ${config.ownerToken}` },
      })
    ).json()) as { pairings: Array<{ device_id: string; code: string }> };
    if (
      !pairingsBefore.pairings.some(
        (item) => item.device_id === "e2e-web-pending",
      )
    ) {
      throw new Error("待批准配对列表未包含新配对");
    }
    const pendingEntry = pairingsBefore.pairings.find(
      (item) => item.device_id === "e2e-web-pending",
    );
    if (pendingEntry === undefined) throw new Error("待批准配对缺失");
    const pendingApprove = await fetch(
      `${address.url}/v1/pairings/${pendingEntry.code}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create", "quota:view"],
          target: "web-surface",
        }),
      },
    );
    if (pendingApprove.status !== 200) throw new Error("待批准配对批准失败");
    await pendingInbox.next("pairing.approved");
    const pairingsAfter = (await (
      await fetch(`${address.url}/v1/pairings`, {
        headers: { Authorization: `Bearer ${config.ownerToken}` },
      })
    ).json()) as { pairings: Array<{ device_id: string }> };
    if (
      pairingsAfter.pairings.some((item) => item.device_id === "e2e-web-pending")
    ) {
      throw new Error("批准后待批准配对列表仍包含该设备");
    }

    process.stdout.write(
      `${JSON.stringify({
        status: "passed",
        chain: "source -> gateway -> two websocket surfaces -> test-inbox",
        visible_within_ms: visibleMs,
        read_convergence_within_ms: readConvergenceMs,
        dismiss_convergence_within_ms: dismissConvergenceMs,
        offline_reconnect_converged: true,
        history_statuses: Object.fromEntries(historyStatuses),
        pending_pairings_listed: true,
        quota_sync_received: true,
        quota_rest_ok: true,
        audio_recognized: true,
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
      error: redactErrorMessage(error, "未知错误"),
    })}\n`,
  );
  process.exitCode = 1;
});
