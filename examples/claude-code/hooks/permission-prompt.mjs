#!/usr/bin/env node

import { gatewayEventsUrl } from "../../../scripts/endpoint.mjs";
import { redactErrorMessage } from "../../../scripts/redact-paths.mjs";

const maximumInputBytes = 32 * 1024;
const stdinTimeoutMs = 5_000;
const networkTimeoutMs = 5_000;
const allowedNotificationTypes = new Set(["permission_prompt"]);

function stopStdin(onData, onEnd, onError) {
  process.stdin.removeListener("data", onData);
  process.stdin.removeListener("end", onEnd);
  process.stdin.removeListener("error", onError);
  try {
    process.stdin.pause();
  } catch {
    // 已结束的管道
  }
  try {
    process.stdin.destroy();
  } catch {
    // 已销毁
  }
}

function readStdinBounded() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    let settled = false;
    const timer = setTimeout(() => finish(new Error("hook stdin 超时")), stdinTimeoutMs);
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopStdin(onData, onEnd, onError);
      if (error) reject(error);
      else resolve(value);
    }
    function onData(chunk) {
      length += chunk.length;
      if (length > maximumInputBytes) {
        finish(new Error("hook input 超过 32 KiB"));
        return;
      }
      chunks.push(chunk);
    }
    function onEnd() {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        finish(undefined, text.length === 0 ? {} : JSON.parse(text));
      } catch {
        finish(new Error("hook input 不是合法 JSON"));
      }
    }
    function onError(error) {
      finish(error instanceof Error ? error : new Error("hook stdin 读取失败"));
    }
    process.stdin.on("data", onData);
    process.stdin.on("end", onEnd);
    process.stdin.on("error", onError);
    process.stdin.resume();
  });
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (value === undefined || value.length === 0) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

try {
  const input = await readStdinBounded();
  if (input?.hook_event_name !== "Notification") {
    process.exit(0);
  }
  if (!allowedNotificationTypes.has(input.notification_type)) {
    process.exit(0);
  }
  const endpoint = gatewayEventsUrl(process.env);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnvironment("OCTO_SOURCE_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: "Claude Code 需要确认",
      body: "确认类型：permission_prompt",
    }),
    signal: AbortSignal.timeout(networkTimeoutMs),
  });
  if (!response.ok) throw new Error(`Octoooo gateway 返回 HTTP ${String(response.status)}`);
} catch (error) {
  process.stderr.write(`${redactErrorMessage(error, "未知 hook 错误")}\n`);
  process.exit(1);
}
