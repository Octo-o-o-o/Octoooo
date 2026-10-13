import type { ExternalConnectors } from "./adapters/external-connectors.js";
import { InputRepository } from "./adapters/sqlite/agent-input.js";
import type { ControlProject } from "./modules/agent-input/domain/records.js";
import type Database from "better-sqlite3";
import { AgentInputService } from "./modules/agent-input/application/service.js";
import { ConnectorRegistry } from "@anyvia/connector-api";
import { codexConnector } from "./adapters/codex-connector.js";
import { registerCodexTarget } from "./adapters/codex-target.js";
import type { AgentControl } from "./adapters/codex-control.js";
export { controlMessageView, controlObject, controlText } from "./modules/agent-input/domain/commands.js";
export type { ControlProject, ControlMessage } from "./modules/agent-input/domain/records.js";

/** Composition selects an explicitly pinned control implementation; the queue remains provider-neutral. */
export class AgentInput extends AgentInputService {
  constructor(db: Database.Database, identity: (deviceId: string) => string | null,
    factory?: (endpoint: string) => AgentControl,
    restrictedDispatch: (device: string, project: ControlProject, request: string) => boolean = () => false,
    external?: ExternalConnectors) {
    const registry = new ConnectorRegistry();
    const registered = new Set<string>();
    const projects = new Map<string, ControlProject>();
    const repository = new InputRepository(db);
    repository.recoverOrphanedDispatches();
    super(repository, identity, {
      register: (value) => {
        const endpoint = value && typeof value === "object" ? (value as Record<string, unknown>).endpoint : undefined;
        return external?.supports(endpoint) ? external.register(value) : registerCodexTarget(value);
      },
      acceptsObservation: (project, observation) => external?.supports(project.endpoint) ? external.acceptsObservation(project, observation) : observation.source_id === "codex",
      label: (project) => external?.supports(project.endpoint) ? external.label(project) : ({ provider: "Codex", host: "网关主机" }),
      connect(project) {
        projects.set(project.id, project);
        if (!registered.has(project.id)) {
          registry.register(project.id, () => { const current = projects.get(project.id)!; return external?.supports(current.endpoint) ? external.connect(current) : codexConnector(current, factory); });
          registered.add(project.id);
        }
        return registry.connect(project.id);
      },
    }, restrictedDispatch);
  }
}
