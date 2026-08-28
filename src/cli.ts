#!/usr/bin/env node

import "dotenv/config";
import { contextModes, type ContextMode } from "./types.js";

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
    const baseUrl = (env.OCTO_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");

    if (command === "send") {
      const text = args[1];
      if (text === undefined || text.length === 0) {
        throw new Error('用法: octo send "text" [--title "title"]');
      }
      const title = option(args, "--title") ?? text.slice(0, 80);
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
      if (code === undefined || !/^[0-9]{6}$/.test(code)) {
        throw new Error(
          "用法: octo pair approve <code> [--role surface] [--scopes activity:view,activity:read,reply:create]",
        );
      }
      const role = option(args, "--role") ?? "surface";
      const scopes = (
        option(args, "--scopes") ??
        "activity:view,activity:read,reply:create"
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
          body: JSON.stringify({ role, scopes }),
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
      "命令: octo send | octo pair approve | octo inbox | octo context | octo why",
    );
  } catch (error) {
    io.error(error instanceof Error ? error.message : "未知 CLI 错误");
    return 1;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === new URL(process.argv[1], "file:").href
) {
  const exitCode = await runCli(process.argv.slice(2));
  process.exitCode = exitCode;
}
