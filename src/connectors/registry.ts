import { ClientError } from "../client-error.js";
import type { ObservationInput, SourceIdentity } from "../source-observations.js";
import type { UsageFact } from "../usage-facts.js";
import type { ControlConnector } from "../agent-input/port.js";

export interface ObservationContext { identity: SourceIdentity; observedAt: string; eventId: string }
export interface ConnectorHandlers {
  observe(input: unknown, context: ObservationContext): ObservationInput;
  usage(input: unknown): UsageFact;
  control(): ControlConnector;
}
export interface ConnectorDefinition {
  id: string;
  version: string;
  nativeCompatibility: string;
  capabilities: readonly (keyof ConnectorHandlers)[];
  handlers: Partial<ConnectorHandlers>;
}
/** Read-only sources are first-class; registering observation never grants control. */
export class SourceConnectors {
  private readonly entries = new Map<string, ConnectorDefinition>();
  register(definition: ConnectorDefinition): void {
    if (this.entries.has(definition.id)) throw new ClientError("Connector 重复登记", 409);
    for (const capability of new Set([...definition.capabilities, ...Object.keys(definition.handlers)])) {
      if (!["observe", "usage", "control"].includes(capability) || !definition.capabilities.includes(capability as keyof ConnectorHandlers) ||
        typeof definition.handlers[capability as keyof ConnectorHandlers] !== "function") throw new ClientError("Connector 声明与实现不一致");
    }
    this.entries.set(definition.id, definition);
  }
  describe(): Array<Omit<ConnectorDefinition, "handlers">> {
    return [...this.entries.values()].map(({ handlers: _handlers, ...definition }) => { void _handlers; return { ...definition, capabilities: [...definition.capabilities] }; });
  }
  handler<K extends keyof ConnectorHandlers>(id: string, capability: K): ConnectorHandlers[K] {
    const definition = this.entries.get(id);
    const handler = definition?.handlers[capability];
    if (!handler || !definition?.capabilities.includes(capability)) throw new ClientError("Connector 能力不可用", 409);
    return handler.bind(definition.handlers) as ConnectorHandlers[K];
  }
}
