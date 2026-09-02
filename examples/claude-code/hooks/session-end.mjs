#!/usr/bin/env node

import { gatewayEventsUrl } from "../../../scripts/endpoint.mjs";
import { redactErrorMessage } from "../../../scripts/redact-paths.mjs";

const maximumInputBytes = 32 * 1024;
const allowedReasons = new Set(["clear", "resume", "logout", "prompt_input_exit", "other"]);

async function readInput() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > maximumInputBytes) throw new Error("hook input 超过 32 KiB");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function requiredEnvironment(name) {
  const value = process.env[name];
  if (value === undefined || value.length === 0) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

function sanitizeLabel(value) {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || codePoint === 0x7f ? " " : character;
    })
    .join("")
    .trim()
    .slice(0, 80);
}

try {
  const input = await readInput();
  if (input?.hook_event_name !== "SessionEnd") {
    throw new Error("仅接受 Claude Code SessionEnd hook 输入");
  }
  const reason = allowedReasons.has(input.reason) ? input.reason : "other";
  const label = sanitizeLabel(process.env.OCTO_HOOK_LABEL ?? "Claude Code");
  const endpoint = gatewayEventsUrl(process.env);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnvironment("OCTO_SOURCE_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: `${label || "Claude Code"} 会话已结束`,
      body: `退出原因：${reason}`,
    }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Octoooo gateway 返回 HTTP ${String(response.status)}`);
} catch (error) {
  process.stderr.write(`${redactErrorMessage(error, "未知 hook 错误")}\n`);
  process.exitCode = 1;
}
