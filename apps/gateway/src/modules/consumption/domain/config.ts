import type { ConsumptionTool } from "@anyvia/contracts/resources";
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
