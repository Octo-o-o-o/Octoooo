import type { SourceIdentity } from "../modules/sources/domain/identity.js";
import { randomUUID } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { ClientError } from "../client-error.js";
import { hash, controlObject, controlText } from "../modules/agent-input/domain/commands.js";
import type { ControlProject } from "../modules/agent-input/domain/records.js";
import type { ControlConnector } from "@anyvia/connector-api";
import { httpConnector, type ConnectorInstance } from "@anyvia/connector-api/http";

interface Registration { sourceIdentity?: SourceIdentity; key: string; provider: string; endpoint: string; instance: ConnectorInstance; tokenEnv: string }
interface Pinned { registration: Registration; token: string; workspace: string }
/** Configuration is a process-start allowlist. Owner HTTP can select a pin, never supply a URL or token. */
export class ExternalConnectors {
  readonly #pins = new Map<string, Pinned>();
  constructor(value: unknown, env: NodeJS.ProcessEnv) {
    if (!Array.isArray(value) || value.length > 32) throw new Error("Connector allowlist must contain at most 32 entries");
    for (const raw of value) {
      const record = controlObject(raw, ["key", "provider", "endpoint", "instance", "tokenEnv", "sourceIdentity"]);
      const key = controlText(record.key, 64), provider = controlText(record.provider, 128), endpoint = controlText(record.endpoint, 2048), tokenEnv = controlText(record.tokenEnv, 128);
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(key) || !/^ANYVIA_CONNECTOR_[A-Z0-9_]+_TOKEN$/.test(tokenEnv) || this.#pins.has(key)) throw new Error("Invalid connector allowlist key");
      const token = env[tokenEnv];
      if (!token || token.length < 32 || [env.OCTO_OWNER_TOKEN, env.OCTO_SOURCE_TOKEN, ...[...this.#pins.values()].map(pin => pin.token)].includes(token)) throw new Error("Connector requires its own secret environment variable");
      const instance = structuredClone(record.instance) as ConnectorInstance;
      const probe = httpConnector(instance, { endpoint, token }); probe.close();
      const source = record.sourceIdentity === undefined ? undefined : controlObject(record.sourceIdentity, ["source_id", "instance_id", "host_id"]);
      const sourceIdentity = source === undefined ? undefined : { source_id: controlText(source.source_id, 128), instance_id: controlText(source.instance_id, 128), host_id: controlText(source.host_id, 128) };
      const registration = { key, provider, endpoint, tokenEnv, instance, ...(sourceIdentity === undefined ? {} : { sourceIdentity }) };
      this.#pins.set(key, { registration, token, workspace: hash(registration) });
    }
  }
  static fromFile(path: string | undefined, env: NodeJS.ProcessEnv): ExternalConnectors | undefined {
    if (!path) return undefined;
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 65536 || (info.mode & 0o022) !== 0) throw new Error("Connector allowlist must be a bounded file not writable by group or others");
    return new ExternalConnectors(JSON.parse(readFileSync(path, "utf8")), env);
  }
  supports(endpoint: unknown): boolean { return typeof endpoint === "string" && endpoint.startsWith("connector:"); }
  private pin(endpoint: string): Pinned {
    const key = endpoint.slice("connector:".length), pin = this.#pins.get(key);
    if (endpoint !== `connector:${key}` || !pin) throw new ClientError("Connector 未在本机允许列表登记", 409);
    return pin;
  }
  register(value: unknown): ControlProject {
    const input = controlObject(value, ["name", "endpoint", "exclusive_runtime"]);
    if (input.exclusive_runtime !== true) throw new ClientError("必须确认这是专用于 Anyvia 的控制实例");
    const endpoint = controlText(input.endpoint), pin = this.pin(endpoint);
    return { id: randomUUID(), name: controlText(input.name), cwd: pin.registration.instance.target.target, endpoint, workspace: pin.workspace };
  }
  acceptsObservation(project: ControlProject, observation: SourceIdentity): boolean {
    const source = this.pin(project.endpoint).registration.sourceIdentity;
    return !!source && source.source_id === observation.source_id && source.instance_id === observation.instance_id && source.host_id === observation.host_id;
  }
  label(project: ControlProject): { provider: string; host: string } {
    const pin = this.pin(project.endpoint);
    return { provider: pin.registration.provider, host: pin.registration.instance.target.host };
  }
  connect(project: ControlProject): ControlConnector {
    const pin = this.pin(project.endpoint);
    if (project.workspace !== pin.workspace || project.cwd !== pin.registration.instance.target.target) throw new ClientError("Connector 实例或配置已变化，须核对未知命令并重新登记", 409);
    return httpConnector(pin.registration.instance, { endpoint: pin.registration.endpoint, token: pin.token });
  }
  toJSON(): object { return { registrations: this.#pins.size }; }
}
