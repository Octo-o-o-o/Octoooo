#!/usr/bin/env node

import { createHash } from "node:crypto";
import { hostname as osHostname } from "node:os";
import { WebSocket } from "ws";
import { gatewayWebSocketUrl } from "../local-env.js";
import { redactErrorMessage } from "../redact.js";
import { applyRuntimeEnv } from "../runtime-env.js";
import { assertStrongSecret } from "../security.js";
import type { Activity } from "../types.js";
import { MacNotifier } from "./mac-notifier.js";

export function derivedMacDeviceId(hostname: string): string {
  const digest = createHash("sha256")
    .update(hostname.trim().toLowerCase(), "utf8")
    .digest("hex");
  return `mac-${digest.slice(0, 12)}`;
}

export function resolveMacDeviceId(
  env: NodeJS.ProcessEnv,
  hostname: string,
): string {
  const configured = env.OCTO_MAC_DEVICE_ID;
  if (configured !== undefined && configured.length > 0) {
    return configured;
  }
  return derivedMacDeviceId(hostname);
}

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`缺少环境变量 ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  applyRuntimeEnv();
  const gatewayUrl = gatewayWebSocketUrl(process.env);
  const deviceId = resolveMacDeviceId(process.env, osHostname());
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

  function reportRuntimeError(error: unknown): void {
    process.stderr.write(`${redactErrorMessage(error, "Mac Surface 运行失败")}\n`);
  }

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
      try {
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
              next: "octo pair approve <code> --target mac-notification",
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
          for (const activity of message.activities) {
            void present(activity).catch(reportRuntimeError);
          }
        } else if (message.type === "activity.created" && message.activity !== undefined) {
          void present(message.activity).catch(reportRuntimeError);
        } else if (
          message.type === "activity.updated" &&
          message.activity !== undefined &&
          (message.activity.status === "read" || message.activity.status === "dismissed")
        ) {
          void notifier.remove(message.activity.id).catch(reportRuntimeError);
        }
      } catch (error) {
        reportRuntimeError(error);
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
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === new URL(process.argv[1], "file:").href
) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${redactErrorMessage(error, "Mac Surface 启动失败")}\n`);
    process.exitCode = 1;
  });
}
