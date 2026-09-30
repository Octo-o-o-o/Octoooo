import type { ConsumptionSnapshot, ConsumptionTool } from "@anyvia/contracts/resources";
import type { ConsumptionConfig } from "../domain/config.js";
export interface ConsumptionReader {
  verify(config: ConsumptionConfig, signal: AbortSignal): Promise<string>;
  identity(config: ConsumptionConfig): Promise<string>;
  read(config: ConsumptionConfig, tool: ConsumptionTool, signal: AbortSignal): Promise<ConsumptionSnapshot>;
  readAll?(config: ConsumptionConfig, signal: AbortSignal): Promise<ConsumptionSnapshot[]>;
}
export interface ConsumptionRepository<View> {
  key(tool: ConsumptionTool): string;
  tools(): ConsumptionTool[];
  query(tool: ConsumptionTool, range: { from?: string; to?: string; days: number }, now: number, staleMs: number): View;
  accept(snapshot: ConsumptionSnapshot, now: number): void;
  retain(tools: readonly ConsumptionTool[]): void;
  fail(tool: ConsumptionTool, failure: string, now: number): void;
}
export interface ConsumptionSupplement {
  read(config: ConsumptionConfig, now: number): Promise<ConsumptionSnapshot[]>;
  assertRoots(config: ConsumptionConfig): void;
}
