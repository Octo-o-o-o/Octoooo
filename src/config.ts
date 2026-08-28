import { isIP } from "node:net";
import { resolve } from "node:path";
import { assertStrongSecret } from "./security.js";

export interface GatewayConfig {
  host: string;
  port: number;
  databasePath: string;
  eventLogPath: string;
  sourceToken: string;
  ownerToken: string;
  pairingTtlMs: number;
  maxBodyBytes: number;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): GatewayConfig {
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
    sourceToken: assertStrongSecret("OCTO_SOURCE_TOKEN", env.OCTO_SOURCE_TOKEN),
    ownerToken: assertStrongSecret("OCTO_OWNER_TOKEN", env.OCTO_OWNER_TOKEN),
    pairingTtlMs: 10 * 60 * 1000,
    maxBodyBytes: 32 * 1024,
  };
}
