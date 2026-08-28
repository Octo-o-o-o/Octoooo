import { isIP } from "node:net";
import { resolve } from "node:path";
import { assertStrongSecret } from "./security.js";
import type { NtfyConfig } from "./adapters/ntfy.js";

export interface GatewayConfig {
  host: string;
  port: number;
  databasePath: string;
  eventLogPath: string;
  providerInventoryPath: string;
  sourceToken: string;
  ownerToken: string;
  pairingTtlMs: number;
  maxBodyBytes: number;
  callback: CallbackConfig | null;
  ntfy: NtfyConfig | null;
}

export interface CallbackConfig {
  baseUrl: string;
  secret: string;
}

function optionalCallbackConfig(env: NodeJS.ProcessEnv): CallbackConfig | null {
  const callbackBaseUrl = env.OCTO_CALLBACK_BASE_URL;
  const callbackSecret = env.OCTO_CALLBACK_SECRET;
  const configured = [callbackBaseUrl, callbackSecret].filter(
    (value) => value !== undefined,
  ).length;
  if (configured === 0) return null;
  if (configured !== 2 || callbackBaseUrl === undefined) {
    throw new Error(
      "回调须同时设置 OCTO_CALLBACK_BASE_URL 与 OCTO_CALLBACK_SECRET",
    );
  }
  const callbackUrl = new URL(callbackBaseUrl);
  if (callbackUrl.protocol !== "https:" && callbackUrl.hostname !== "127.0.0.1") {
    throw new Error("OCTO_CALLBACK_BASE_URL 必须使用 HTTPS");
  }
  return {
    baseUrl: callbackUrl.toString(),
    secret: assertStrongSecret("OCTO_CALLBACK_SECRET", callbackSecret),
  };
}

function optionalNtfyConfig(
  env: NodeJS.ProcessEnv,
  callback: CallbackConfig | null,
): NtfyConfig | null {
  const topic = env.OCTO_NTFY_TOPIC;
  if (topic === undefined) return null;
  if (callback === null) {
    throw new Error("启用 ntfy 须同时配置签名回调");
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
    throw new Error("OCTO_NTFY_TOPIC 格式无效");
  }
  const serverUrl = new URL(env.OCTO_NTFY_SERVER ?? "https://ntfy.sh");
  if (serverUrl.protocol !== "https:" && serverUrl.hostname !== "127.0.0.1") {
    throw new Error("OCTO_NTFY_SERVER 必须使用 HTTPS");
  }
  return {
    serverUrl: serverUrl.toString(),
    topic,
    callbackBaseUrl: callback.baseUrl,
    callbackSecret: callback.secret,
    ...(env.OCTO_NTFY_TOKEN === undefined
      ? {}
      : { accessToken: env.OCTO_NTFY_TOKEN }),
  };
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): GatewayConfig {
  const callback = optionalCallbackConfig(env);
  const host = env.OCTO_HOST ?? "127.0.0.1";
  if ((host === "0.0.0.0" || host === "::") && env.OCTO_ALLOW_REMOTE !== "true") {
    throw new Error("监听所有网卡须显式设置 OCTO_ALLOW_REMOTE=true");
  }
  if (host !== "localhost" && isIP(host) === 0) {
    throw new Error("OCTO_HOST 只接受 localhost 或明确 IP，避免意外公网解析");
  }

  const port = Number.parseInt(env.OCTO_PORT ?? "8787", 10);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("OCTO_PORT 必须是 0-65535 的整数");
  }

  return {
    host,
    port,
    databasePath: resolve(cwd, env.OCTO_DB_PATH ?? "data/octoooo.sqlite"),
    eventLogPath: resolve(cwd, env.OCTO_EVENT_LOG ?? "logs/events.jsonl"),
    providerInventoryPath: resolve(
      cwd,
      env.OCTO_DEVICES_PATH ?? "devices.yaml",
    ),
    sourceToken: assertStrongSecret("OCTO_SOURCE_TOKEN", env.OCTO_SOURCE_TOKEN),
    ownerToken: assertStrongSecret("OCTO_OWNER_TOKEN", env.OCTO_OWNER_TOKEN),
    pairingTtlMs: 10 * 60 * 1000,
    maxBodyBytes: 32 * 1024,
    callback,
    ntfy: optionalNtfyConfig(env, callback),
  };
}
