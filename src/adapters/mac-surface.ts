#!/usr/bin/env node

import "dotenv/config";
import { WebSocket } from "ws";
import { assertStrongSecret } from "../security.js";
import type { Activity } from "../types.js";
import { MacNotifier } from "./mac-notifier.js";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`缺少环境变量 ${name}`);
  }
  return value;
}

const gatewayUrl = (process.env.OCTO_URL ?? "http://127.0.0.1:8787").replace(
  /^http/,
  "ws",
);
const deviceId = process.env.OCTO_MAC_DEVICE_ID ?? "mac-notification";
let deviceToken = process.env.OCTO_MAC_DEVICE_TOKEN;
const notifier = new MacNotifier({
  callbackBaseUrl: required("OCTO_CALLBACK_BASE_URL"),
  callbackSecret: assertStrongSecret(
    "OCTO_CALLBACK_SECRET",
    process.env.OCTO_CALLBACK_SECRET,
  ),
  ...(process.env.OCTO_TERMINAL_NOTIFIER === undefined
    ? {}
    : { terminalNotifierCommand: process.env.OCTO_TERMINAL_NOTIFIER }),
});
let reconnectAttempt = 0;
let stopping = false;
let socket: WebSocket | null = null;

async function present(activity: Activity): Promise<void> {
  if (activity.status === "read" || activity.status === "dismissed") return;
  const result = await notifier.notify(activity);
  process.stdout.write(
    `${JSON.stringify({
      level: "info",
      event: "mac.notification.sent",
      activity_id: activity.id,
      ...result,
    })}\n`,
  );
}

function connect(): void {
  socket = new WebSocket(`${gatewayUrl.replace(/\/$/, "")}/ws`);
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString()) as {
      type: string;
      token?: string;
      code?: string;
      activity?: Activity;
      activities?: Activity[];
    };
    if (message.type === "hello") {
      socket?.send(
        JSON.stringify(
          deviceToken === undefined
            ? { type: "pair.request", device_id: deviceId, label: "Mac 通知" }
            : { type: "auth", device_id: deviceId, token: deviceToken },
        ),
      );
    } else if (message.type === "pairing.required") {
      process.stdout.write(
        `${JSON.stringify({
          level: "info",
          event: "mac.pairing.required",
          code: message.code,
          next: "octo pair approve <code>",
        })}\n`,
      );
    } else if (message.type === "pairing.approved" && message.token !== undefined) {
      deviceToken = message.token;
      socket?.send(
        JSON.stringify({ type: "auth", device_id: deviceId, token: deviceToken }),
      );
    } else if (message.type === "auth.ok") {
      reconnectAttempt = 0;
    } else if (message.type === "sync" && message.activities !== undefined) {
      for (const activity of message.activities) void present(activity);
    } else if (message.type === "activity.created" && message.activity !== undefined) {
      void present(message.activity);
    } else if (
      message.type === "activity.updated" &&
      message.activity !== undefined &&
      (message.activity.status === "read" || message.activity.status === "dismissed")
    ) {
      void notifier.remove(message.activity.id);
    }
  });
  socket.on("close", () => {
    if (stopping) return;
    const delay = Math.min(1_000 * 2 ** reconnectAttempt, 10_000);
    reconnectAttempt += 1;
    setTimeout(connect, delay);
  });
  socket.on("error", () => socket?.close());
}

function stop(): void {
  stopping = true;
  socket?.close(1000, "stopping");
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
connect();
