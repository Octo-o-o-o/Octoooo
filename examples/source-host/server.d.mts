import type { SourceInstance, SourceBatch } from "@anyvia/connector-api/source-http";
export function startSourceHost(instance: SourceInstance, sample: (signal: AbortSignal) => Promise<SourceBatch>, options: { token: string; port?: number; timeoutMs?: number; maxBytes?: number }): Promise<{ url: string; close(): Promise<void> }>;
