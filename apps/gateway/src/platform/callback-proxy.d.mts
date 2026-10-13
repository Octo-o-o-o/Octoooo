import type { Server } from "node:http";

export function callbackPathAllowed(method: string, target: string): boolean;
export function startCallbackProxy(options: {
  port: number;
  upstream: string;
  log?: (entry: Record<string, unknown>) => void;
}): Promise<Server>;
