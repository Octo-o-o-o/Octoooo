import { isAbsolute } from "node:path";
import type { ConsumptionTool } from "./contract.js";

export interface ConsumptionConfig {
  executable: string;
  sha256: string;
  providers: ConsumptionTool[];
  intervalMs: number;
  timeoutMs: number;
  staleMs: number;
}

export function parseConsumptionConfig(env: NodeJS.ProcessEnv): ConsumptionConfig | undefined {
  if (env.OCTO_CONSUMPTION_ENABLED !== "true") return undefined;
  const executable = env.OCTO_CONSUMPTION_EXECUTABLE ?? "";
  const sha256 = env.OCTO_CONSUMPTION_SHA256 ?? "";
  const providers = (env.OCTO_CONSUMPTION_PROVIDERS ?? "codex,claude").split(",");
  if (!isAbsolute(executable) || !/^[a-f0-9]{64}$/.test(sha256) ||
      providers.length < 1 || providers.some((p) => p !== "codex" && p !== "claude")) {
    throw new Error("消耗来源需绝对可执行文件路径、SHA256 和 codex/claude 来源列表");
  }
  return { executable, sha256, providers: [...new Set(providers)] as ConsumptionTool[],
    intervalMs: 300_000, timeoutMs: 90_000, staleMs: 900_000 };
}
