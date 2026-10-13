import type { ControlProject } from "./agent-input/records.js";
import type Database from "better-sqlite3";
import { AgentInputService } from "./agent-input/service.js";
import { ConnectorRegistry } from "./agent-input/port.js";
import { codexConnector } from "./adapters/codex-connector.js";
import { registerCodexTarget } from "./adapters/codex-target.js";
import type { AgentControl } from "./adapters/codex-control.js";
export { controlMessageView, controlObject, controlText } from "./agent-input/commands.js";
export type { ControlProject, ControlMessage } from "./agent-input/records.js";

/** Compatibility/composition entry; the gateway exposes only local Codex projects. */
export class AgentInput extends AgentInputService {
  constructor(db: Database.Database, identity: (deviceId: string) => string | null,
    factory?: (endpoint: string) => AgentControl,
    restrictedDispatch: (device: string, project: ControlProject, request: string) => boolean = () => false) {
    const registry = new ConnectorRegistry();
    const registered = new Set<string>();
    const projects = new Map<string, ControlProject>();
    super(db, identity, {
      register: registerCodexTarget,
      label: () => ({ provider: "Codex", host: "网关主机" }),
      connect(project) {
        projects.set(project.id, project);
        if (!registered.has(project.id)) {
          registry.register(project.id, () => codexConnector(projects.get(project.id)!, factory));
          registered.add(project.id);
        }
        return registry.connect(project.id);
      },
    }, restrictedDispatch);
  }
}
