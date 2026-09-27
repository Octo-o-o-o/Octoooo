#!/usr/bin/env node
import { pathToFileURL } from "node:url";

import { createHash } from "node:crypto";
import { hostname as osHostname } from "node:os";
import { WebSocket } from "ws";
import { gatewayWebSocketUrl } from "../local-env.js";
import { redactErrorMessage } from "../redact.js";
import { applyRuntimeEnv } from "../runtime-env.js";
import { assertStrongSecret } from "../security.js";
import type { Activity } from "../types.js";
import { MacNotifier } from "./mac-notifier.js";
import { MacNotificationSession } from "./mac-notification-session.js";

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
  const notifications = new MacNotificationSession(notifier);

  function reportRuntimeError(error: unknown): void {
    process.stderr.write(`${redactErrorMessage(error, "Mac Surface 运行失败")}\n`);
  }

  async function present(activity: Activity): Promise<void> {
    if (activity.status === "read" || activity.status === "dismissed") return;
    const result = await notifications.present(activity);
    if (result.backend === "skipped") return;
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
    if (stopping) return;
    const connection = new WebSocket(`${gatewayUrl.replace(/\/$/, "")}/ws`);
    socket = connection;
    connection.on("message", (raw) => {
      if (socket !== connection || stopping) return;
      try {
        const message = JSON.parse(raw.toString()) as {
          type: string;
          token?: string;
          code?: string;
          activity?: Activity;
          activities?: Activity[];
        };
        if (message.type === "hello") {
          connection.send(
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
          connection.send(
            JSON.stringify({ type: "auth", device_id: deviceId, token: deviceToken }),
          );
        } else if (message.type === "auth.ok") {
          reconnectAttempt = 0;
          notifications.activate();
        } else if (message.type === "error" && ["authorization_changed", "auth_failed", "device_revoked", "missing_token", "device_not_found"].includes(message.code ?? "")) {
          void notifications.invalidate().catch(reportRuntimeError);
          if (message.code !== "authorization_changed") deviceToken = undefined;
          connection.close();
        } else if (message.type === "notification.policy.changed") {
          void notifications.policyChanged().catch(reportRuntimeError);
        } else if (message.type === "sync" && message.activities !== undefined) {
          void notifications.synchronize(message.activities).catch(reportRuntimeError);
        } else if (message.type === "activity.created" && message.activity !== undefined) {
          void present(message.activity).catch(reportRuntimeError);
        } else if (message.type === "activity.updated" && message.activity !== undefined) {
          void notifications.update(message.activity).catch(reportRuntimeError);
        }
      } catch (error) {
        reportRuntimeError(error);
      }
    });
    connection.on("close", () => {
      if (socket !== connection) return;
      socket = null;
      void notifications.invalidate().catch(reportRuntimeError);
      if (stopping) return;
      const delay = Math.min(1_000 * 2 ** reconnectAttempt, 10_000);
      reconnectAttempt += 1;
      setTimeout(connect, delay);
    });
    connection.on("error", () => connection.close());
  }

  function stop(): void {
    stopping = true;
    void notifications.invalidate().catch(reportRuntimeError);
    socket?.close(1000, "stopping");
  }

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  connect();
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${redactErrorMessage(error, "Mac Surface 启动失败")}\n`);
    process.exitCode = 1;
  });
}
