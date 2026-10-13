import { openSync, fstatSync, readFileSync, closeSync, constants } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import { HostModelBroker } from "./model-broker.js";
import type { HostJournal } from "./journal.js";
import type { OpenCodeHostConfiguration } from "./opencode-connector.js";
import type { NativeRpcConfiguration } from "./native-rpc.js";

export interface HostModelBrokerConfiguration { id: string; account_ref: string; origin: string; secret_file: string; ca_file?: string; authentication: "bearer" | "x-api-key"; paths: string[]; max_requests: number; max_request_bytes: number; max_response_bytes: number }
function privateSecret(path: string): string {
  if (!isAbsolute(path)) throw new HostError("AUTH_REVOKED"); const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 8192 || process.platform !== "win32" && ((stat.mode & 0o077) || stat.uid !== process.getuid?.())) throw new HostError("AUTH_REVOKED"); return readFileSync(fd, "utf8").trim(); } finally { closeSync(fd); }
}
export async function composeHostModelBrokers(instances: readonly (OpenCodeHostConfiguration | NativeRpcConfiguration)[], configurations: readonly HostModelBrokerConfiguration[], journal: Pick<HostJournal, "get">, bootId: string, allRuntimeHomes: readonly string[] = instances.map(instance => instance.runtime_home)): Promise<{ instances: Map<string, OpenCodeHostConfiguration | NativeRpcConfiguration>; close(): Promise<void> }> {
  if (configurations.length > 64 || new Set(configurations.map(c => c.id)).size !== configurations.length) throw new HostError("AUTH_REVOKED");
  const brokers: HostModelBroker[] = [], updated = new Map<string, OpenCodeHostConfiguration | NativeRpcConfiguration>();
  try {
    for (const instance of instances) {
      if (instance.model_broker) throw new HostError("AUTH_REVOKED");
      if (!instance.model_broker_ref) continue;
      const config = configurations.find(c => c.id === instance.model_broker_ref); if (!config || instance.provider === "acp" || instance.provider === "opencode" && instance.model_broker_token_file || !instance.control_scope) throw new HostError("AUTH_REVOKED");
      for (const home of allRuntimeHomes) { const path = relative(home, config.secret_file); if (!path || !path.startsWith(`..${sep}`) && path !== ".." && !isAbsolute(path)) throw new HostError("AUTH_REVOKED"); }
      const handoff = (ticket: ExecutionTicket) => { const entry = journal.get(ticket.effect_id); return !!entry && entry.boot_id === bootId && entry.phase !== "received" && entry.phase !== "blocked" && !entry.terminal && hostDigest(entry.ticket) === hostDigest(ticket); };
      const broker = new HostModelBroker({ tenant: instance.control_scope.tenant_id, actor: instance.control_scope.actor_id, spaces: instance.control_scope.space_ids, instance: instance.instance_id, checkout: instance.checkout_id, revision: instance.connector_revision, origin: config.origin, secret: privateSecret(config.secret_file), authentication: config.authentication, paths: config.paths, maxRequests: config.max_requests, maxRequestBytes: config.max_request_bytes, maxResponseBytes: config.max_response_bytes, ...(config.ca_file ? { ca: readFileSync(config.ca_file) } : {}) }, handoff);
      const bridge = instance.provider === "codex" ? instance.linux_worker?.network_bridge : undefined;
      if (instance.provider === "codex" && instance.linux_worker && !bridge) throw new HostError("CAPABILITY_UNVERIFIED");
      brokers.push(broker); const location = await broker.start(bridge?.broker_socket), endpoint = bridge ? `http://127.0.0.1:${bridge.listen_port}/v1` : location;
      const { secret_file: _, ca_file: __, ...publicPolicy } = config; void _; void __;
      updated.set(instance.instance_id, { ...instance, model_broker: { endpoint, token: broker.token, identity: hostDigest(publicPolicy), lease: broker } });
    }
    return { instances: updated, close: async () => { await Promise.all(brokers.map(broker => broker.close())); } };
  } catch (error) { await Promise.allSettled(brokers.map(broker => broker.close())); throw error; }
}
