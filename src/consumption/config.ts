import { dirname, isAbsolute, join } from "node:path";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { realpathSync, statSync, existsSync, readFileSync } from "node:fs";
import type { ConsumptionTool } from "./contract.js";

export interface ConsumptionConfig {
  yousage?: { home: string; rulesHash: string };
  executable: string;
  sha256: string;
  providers: ConsumptionTool[];
  intervalMs: number;
  timeoutMs: number;
  staleMs: number;
  sourceIdentity: string;
  timeZone: string;
  sourceRoots: string[];
  rootsIdentity: string;
  sourceEnvironment: { HOME: string; CODEX_HOME: string; CLAUDE_CONFIG_DIR: string };
}

export function parseConsumptionConfig(env: NodeJS.ProcessEnv): ConsumptionConfig | undefined {
  if (env.OCTO_CONSUMPTION_ENABLED !== "true") return undefined;
  const executable = env.OCTO_CONSUMPTION_EXECUTABLE ?? "";
  const sha256 = env.OCTO_CONSUMPTION_SHA256 ?? "";
  const providers = (env.OCTO_CONSUMPTION_PROVIDERS ?? "codex,claude").split(",");
  const timeZone = new Intl.DateTimeFormat("en", { timeZone: env.OCTO_CONSUMPTION_TIME_ZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone }).resolvedOptions().timeZone;
  if (!isAbsolute(executable) || !/^[a-f0-9]{64}$/.test(sha256) ||
      providers.length < 1 || providers.some((p) => p !== "codex" && p !== "claude")) {
    throw new Error("消耗来源需绝对可执行文件路径、SHA256 和 codex/claude 来源列表");
  }
  // Pin explicit native roots: the CLI must not discover extra Desktop/profile roots implicitly.
  const sourceEnvironment = { HOME: env.HOME || homedir(), CODEX_HOME: env.CODEX_HOME?.trim() || join(homedir(), ".codex"),
    CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude") };
  if (Object.values(sourceEnvironment).some((path) => !isAbsolute(path))) throw new Error("消耗日志根必须是绝对路径");
  const sourceRoots = [sourceEnvironment.HOME,
    ...(providers.includes("codex") ? [sourceEnvironment.CODEX_HOME, join(sourceEnvironment.CODEX_HOME, "sessions"), join(sourceEnvironment.CODEX_HOME, "archived_sessions")] : []),
    ...(providers.includes("claude") ? [sourceEnvironment.CLAUDE_CONFIG_DIR, join(sourceEnvironment.CLAUDE_CONFIG_DIR, "projects")] : [])];
  const ledgerHome = env.YOUSAGE_HOME ?? env.HUMANUSAGE_HOME ?? [join(sourceEnvironment.HOME, ".yousage"), join(sourceEnvironment.HOME, ".humanusage")].find(path => existsSync(join(path, "ledger")));
  if (ledgerHome && !isAbsolute(ledgerHome)) throw new Error("YoUsage 日志根必须是绝对路径");
  const yousage = ledgerHome ? { home: ledgerHome, rulesHash: ledgerRulesHash(ledgerHome) } : undefined;
  if (yousage) sourceRoots.push(yousage.home, join(yousage.home, "ledger"));
  const rootsIdentity = sourceRootsIdentity(sourceRoots);
  const sourceIdentity = createHash("sha256").update(JSON.stringify([
    "codexbar-cost/0.60.5", executable, sha256, sourceEnvironment, rootsIdentity, yousage, env.OCTO_CONSUMPTION_DATASET_ID ?? "local-native", timeZone,
  ])).digest("hex");
  return { ...(yousage ? { yousage } : {}), executable, sha256, sourceIdentity, timeZone, sourceRoots, rootsIdentity, sourceEnvironment, providers: [...new Set(providers)] as ConsumptionTool[],
    intervalMs: 300_000, timeoutMs: 90_000, staleMs: 900_000 };
}

export function ledgerRulesHash(home: string): string {
  try { return createHash("sha256").update(readFileSync(join(home, "rules-v3.json"))).digest("hex"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing"; throw error; }
}

/** Bind missing roots to their nearest existing ancestor without treating normal appends as a new dataset. */
export function sourceRootsIdentity(roots: string[]): string {
  const identities = roots.map((root) => {
    let existing = root;
    for (;;) {
      try {
        const canonical = realpathSync(existing), info = statSync(canonical, { bigint: true });
        if (!info.isDirectory()) throw new Error("source_root_not_directory");
        return [root, existing, canonical, String(info.dev), String(info.ino)];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(existing) === existing) throw error;
        existing = dirname(existing);
      }
    }
  });
  return createHash("sha256").update(JSON.stringify(identities)).digest("hex");
}

export function assertSourceRoots(config: ConsumptionConfig): void {
  if (config.yousage && ledgerRulesHash(config.yousage.home) !== config.yousage.rulesHash) throw new Error("source_day_boundary_changed");
  if (sourceRootsIdentity(config.sourceRoots) !== config.rootsIdentity) throw new Error("source_roots_changed");
}
