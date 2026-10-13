import { ConnectorError, UnsupportedCapability, type ControlConnector } from "./index.js";
import type { ObservationInput, SourceObservation, UsageFact } from "@anyvia/contracts/resources";

export interface ObservationContext { identity: Pick<SourceObservation, "source_id" | "instance_id" | "host_id">; observedAt: string; eventId: string }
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
/** Pure source decoders do not gain control merely by registering observation. */
export class SourceConnectors {
  private readonly entries = new Map<string, ConnectorDefinition>();
  register(definition: ConnectorDefinition): void {
    if (this.entries.has(definition.id)) throw new ConnectorError("duplicate_registration", "Connector 重复登记");
    for (const capability of new Set([...definition.capabilities, ...Object.keys(definition.handlers)])) {
      if (!["observe", "usage", "control"].includes(capability) || !definition.capabilities.includes(capability as keyof ConnectorHandlers) ||
        typeof definition.handlers[capability as keyof ConnectorHandlers] !== "function") throw new UnsupportedCapability(capability);
    }
    this.entries.set(definition.id, Object.freeze({ ...definition,
      capabilities: Object.freeze([...definition.capabilities]), handlers: Object.freeze({ ...definition.handlers }),
    }));
  }
  describe(): Array<Omit<ConnectorDefinition, "handlers">> {
    return [...this.entries.values()].map(({ handlers: _handlers, ...definition }) => { void _handlers; return { ...definition, capabilities: [...definition.capabilities] }; });
  }
  handler<K extends keyof ConnectorHandlers>(id: string, capability: K): ConnectorHandlers[K] {
    const definition = this.entries.get(id);
    const handler = definition?.handlers[capability];
    if (!handler || !definition?.capabilities.includes(capability)) throw new UnsupportedCapability(capability);
    return handler.bind(definition.handlers) as ConnectorHandlers[K];
  }
}
