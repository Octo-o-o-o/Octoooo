import type { ControlConnector, TargetRef } from "@anyvia/connector-api";
export function openCodeConnector(options: {
  endpoint: string; password: string; directory: string; instance: string; revision: string;
  version: string; target: TargetRef; model: { providerID: string; modelID: string }; fetch?: typeof fetch;
}): ControlConnector;
