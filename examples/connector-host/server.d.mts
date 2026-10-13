import type { ControlConnector } from "@anyvia/connector-api";
import type { ConnectorInstance } from "@anyvia/connector-api/http";
export function startConnectorHost(instance: ConnectorInstance, connector: ControlConnector, options: { token: string; port?: number; timeoutMs?: number; maxBytes?: number }): Promise<{ url: string; close(): Promise<void> }>;
