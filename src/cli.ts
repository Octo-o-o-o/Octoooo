#!/usr/bin/env node

import { gatewayOrigin } from "./local-env.js";
import { redactErrorMessage } from "./redact.js";
import { applyRuntimeEnv } from "./runtime-env.js";
import { contextModes, deviceTargets, type ContextMode, type DeviceTarget } from "./types.js";

interface CliIo {
  out(value: string): void;
  error(value: string): void;
}

type Fetch = typeof fetch;

const defaultIo: CliIo = {
  out: (value) => process.stdout.write(`${value}\n`),
  error: (value) => process.stderr.write(`${value}\n`),
};

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`缺少环境变量 ${name}`);
  }
  return value;
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

const DEFAULT_TITLE_LIMIT = 40;
const DEFAULT_TITLE_END = /[.?!。？！\r\n]/u;
const DEFAULT_EMPTY_TITLE = "Octoooo 消息";

export function defaultSendTitle(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return DEFAULT_EMPTY_TITLE;
  }
  const end = trimmed.search(DEFAULT_TITLE_END);
  const boundary = end < 0 ? undefined : trimmed[end];
  const excerpt =
    end < 0
      ? trimmed
      : boundary === "\n" || boundary === "\r"
        ? trimmed.slice(0, end)
        : trimmed.slice(0, end + 1);
  const points = Array.from(excerpt);
  if (points.length === 0) {
    return DEFAULT_EMPTY_TITLE;
  }
  return points.length <= DEFAULT_TITLE_LIMIT
    ? points.join("")
    : `${points.slice(0, DEFAULT_TITLE_LIMIT).join("")}…`;
}

async function requestJson(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
): Promise<unknown> {
  const response = await fetchImpl(url, init);
  const value = (await response.json()) as unknown;
  if (!response.ok) {
    const message =
      typeof value === "object" &&
      value !== null &&
      "error" in value &&
      typeof value.error === "string"
        ? value.error
        : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return value;
}

export async function runCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  io: CliIo = defaultIo,
  fetchImpl: Fetch = fetch,
): Promise<number> {
  try {
    const command = args[0];
    const baseUrl = gatewayOrigin(env);

    if (command === "send") {
      const text = args[1];
      if (text === undefined || text.length === 0) {
        throw new Error('用法: octo send "text" [--title "title"]');
      }
      const title = option(args, "--title") ?? defaultSendTitle(text);
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_SOURCE_TOKEN")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body: text }),
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "pair" && args[1] === "approve") {
      const code = args[2];
      const target = option(args, "--target");
      if (
        code === undefined ||
        !/^[0-9]{6}$/.test(code) ||
        target === undefined ||
        !deviceTargets.includes(target as DeviceTarget)
      ) {
        throw new Error(
          "用法: octo pair approve <code> --target web-surface|mac-notification [--role surface] [--scopes activity:view,activity:read,reply:create,quota:view]",
        );
      }
      const role = option(args, "--role") ?? "surface";
      const scopes = (
        option(args, "--scopes") ??
        "activity:view,activity:read,reply:create,quota:view"
      ).split(",");
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/pairings/${code}/approve`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ role, scopes, target }),
        },
      );
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "list") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/devices`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "revoke") {
      const deviceId = args[2];
      if (deviceId === undefined || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
        throw new Error("用法: octo devices revoke <device-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/devices/${deviceId}/revoke`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "rotate") {
      const deviceId = args[2];
      if (deviceId === undefined || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
        throw new Error("用法: octo devices rotate <device-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/devices/${deviceId}/rotate`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "inbox") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/test-inbox`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "context") {
      const requested = args[1];
      if (requested === undefined) {
        const value = await requestJson(fetchImpl, `${baseUrl}/v1/context`, {
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          },
        });
        io.out(JSON.stringify(value, null, 2));
        return 0;
      }
      if (!contextModes.includes(requested as ContextMode)) {
        throw new Error("用法: octo context [home|away|dnd]");
      }
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: requested }),
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "why") {
      const activityId = args[1];
      if (
        activityId === undefined ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          activityId,
        )
      ) {
        throw new Error("用法: octo why <activity-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/activities/${activityId}/why`,
        {
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          },
        },
      );
      if (
        typeof value !== "object" ||
        value === null ||
        !("targets" in value) ||
        !("reasons" in value) ||
        !Array.isArray(value.targets) ||
        !Array.isArray(value.reasons)
      ) {
        throw new Error("why 响应格式无效");
      }
      io.out(
        [
          `Activity ${activityId}`,
          `目标：${value.targets.join("、") || "无"}`,
          ...value.reasons.map((reason) => `- ${String(reason)}`),
        ].join("\n"),
      );
      return 0;
    }

    throw new Error(
      "命令: octo send | octo pair approve | octo devices list | octo devices revoke | octo devices rotate | octo inbox | octo context | octo why",
    );
  } catch (error) {
    io.error(redactErrorMessage(error, "未知 CLI 错误"));
    return 1;
  }
}

async function main(): Promise<void> {
  applyRuntimeEnv();
  process.exitCode = await runCli(process.argv.slice(2));
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === new URL(process.argv[1], "file:").href
) {
  void main().catch((error: unknown) => {
    defaultIo.error(redactErrorMessage(error, "未知 CLI 错误"));
    process.exitCode = 1;
  });
}
