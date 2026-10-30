import { request } from "node:https";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync, existsSync, realpathSync, openSync, fstatSync, closeSync, constants } from "node:fs";
import { execFileSync } from "node:child_process";
import { HostError, type HostHandshake } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import { HttpsProxyAgent } from "https-proxy-agent";
import { NativeRpcConnector, type NativeRpcConfiguration } from "./native-rpc.js";
import { OpenCodeHostConnector, type OpenCodeHostConfiguration } from "./opencode-connector.js";
import type { WorkspaceConfiguration } from "./workspace-connector.js";
import { composeHostModelBrokers, type HostModelBrokerConfiguration } from "./model-broker-composition.js";
import {resolveHostTransportCertificate} from './host-enrollment.js';

export async function probeHost(config: { home?:string; format: string; instances: Array<NativeRpcConfiguration | OpenCodeHostConfiguration>; model_brokers?: HostModelBrokerConfiguration[]; workspaces?: Array<WorkspaceConfiguration & { space_id?: string }>; transport: { gateway: string; key: string; cert: string; ca: string; proxy: string | null; hello: HostHandshake } }) {
  const endpoint = new URL(config.transport.gateway); if (config.format !== "anyvia.agent-host/1" || endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) throw new HostError("AUTH_REVOKED");
  const keyFd = openSync(config.transport.key, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); let key: Buffer;
  try { const st = fstatSync(keyFd); if (!st.isFile() || st.nlink !== 1 || process.platform !== "win32" && (st.uid !== process.geteuid?.() || (st.mode & 0o077))) throw new HostError("AUTH_REVOKED"); key = readFileSync(keyFd); } finally { closeSync(keyFd); }
  const agent = config.transport.proxy ? new HttpsProxyAgent(config.transport.proxy) : undefined;
  const certificatePath=resolveHostTransportCertificate(config);
  const brokers = await composeHostModelBrokers(config.instances, config.model_brokers ?? [], { get: () => null }, "capability-probe", config.instances.flatMap(instance => [instance.runtime_home, ...(instance.provider !== "opencode" && instance.linux_worker ? [instance.linux_worker.task_root] : [])]));
  const exchange = (path: string, body?: unknown) => new Promise<unknown>((resolve, reject) => { const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body)); const req = request(new URL(path, endpoint), { method: bytes ? "POST" : "GET", agent: agent ?? false, ca: readFileSync(config.transport.ca), cert: readFileSync(certificatePath), key, minVersion: "TLSv1.3", rejectUnauthorized: true, timeout: 10000, headers: { "x-anyvia-tenant": config.transport.hello.tenant_id, "x-anyvia-node": config.transport.hello.node_id, ...(bytes ? { "content-type": "application/json", "content-length": String(bytes.length) } : {}) } }, res => { let raw = ""; res.on("data", part => { raw += part; if (Buffer.byteLength(raw) > 262144) res.destroy(); }); res.once("error", () => reject(new HostError("CAPABILITY_UNVERIFIED"))); res.once("end", () => { try { if (res.statusCode !== 200) throw new HostError("CAPABILITY_UNVERIFIED"); resolve(JSON.parse(raw)); } catch { reject(new HostError("CAPABILITY_UNVERIFIED")); } }); }); req.once("timeout", () => req.destroy()); req.once("error", () => reject(new HostError("CAPABILITY_UNVERIFIED"))); req.end(bytes); });
  try {
    const challenge = await exchange("/v1/execution/host/probe/challenge") as { nonce: string; expires_at: number }; if (!challenge.nonce || challenge.expires_at <= Date.now()) throw new HostError("CAPABILITY_UNVERIFIED");
    const instances = [];
    for (const instance of config.instances) {
      if (!instance.control_scope || instance.control_scope.tenant_id !== config.transport.hello.tenant_id) throw new HostError("AUTH_REVOKED");
      const configured = brokers.instances.get(instance.instance_id) ?? instance, connector = configured.provider === "opencode" ? new OpenCodeHostConnector(configured) : new NativeRpcConnector(configured);
      try { await connector.probe(); const worker = instance.provider !== "opencode" ? instance.linux_worker : undefined; instances.push({ id: instance.instance_id, revision: "1", node_id: config.transport.hello.node_id, account_owner: instance.control_scope.actor_id, connector_revision: instance.connector_revision, checkout_id: instance.checkout_id, provider: instance.provider, manifest_approved: false, capability_verified: true, executable_digest: instance.executable_digest, operations: [...connector.capabilities.operations], context_trace_complete: false, cost_enforceable: false, runtime_profile: "owned-runtime", ...(worker ? { resource_enforcement: { format: "anyvia.runtime.resource-enforcement/1", profile: "linux-uid-cgroup-landlock", limits: worker.limits, launcher_digest: worker.launcher_digest, network: worker.network_bridge ? "namespace-unix-broker" : "none" } } : {}) }); } finally { await connector.close(); }
    }
    const checkouts = (config.workspaces ?? []).map(workspace => {
      const stat = lstatSync(workspace.checkout_parent); if (stat.isSymbolicLink() || !stat.isDirectory() || realpathSync(workspace.checkout_parent) !== workspace.checkout_parent || "sha256:" + createHash("sha256").update(readFileSync(workspace.git_executable)).digest("hex") !== workspace.git_digest) throw new HostError("WORKSPACE_CHANGED");
      const provisioned = existsSync(workspace.checkout);
      if (provisioned) { if (lstatSync(workspace.checkout).isSymbolicLink() || realpathSync(workspace.checkout) !== workspace.checkout) throw new HostError("WORKSPACE_CHANGED"); const result = execFileSync(workspace.git_executable, ["-C", workspace.checkout, "rev-parse", "--git-common-dir", "--git-dir"], { timeout: 10000, encoding: "utf8", env: { HOME: workspace.home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" } }).trim().split(/\r?\n/); if (result.length !== 2 || result[0] === result[1]) throw new HostError("WORKSPACE_CHANGED"); }
      const owner = config.instances.find(instance => instance.checkout_id === workspace.checkout_id); const space = workspace.space_id ?? owner?.control_scope?.space_ids[0]; if (!space) throw new HostError("WORKSPACE_CHANGED");
      return { id: workspace.checkout_id, revision: "1", node_id: config.transport.hello.node_id, space_id: space, generation: "1", active_attempt: null, mode: "isolated", root_id: workspace.root_id, repository_id: workspace.repository_id, relative_path: workspace.checkout.slice(workspace.checkout_parent.length + 1).replaceAll("\\", "/"), base_commit: workspace.commit, local_fingerprint: hostDigest({ commit: workspace.commit, id: workspace.checkout_id }), provisioned, locality_score: 0 };
    });
    if (instances.some(instance => !checkouts.some(checkout => checkout.id === config.instances.find(item => item.instance_id === instance.id)?.checkout_id))) throw new HostError("WORKSPACE_CHANGED");
    const manifest = { instances, checkouts }, digest = hostDigest(manifest); await exchange("/v1/execution/host/probe", { ...manifest, nonce: challenge.nonce, digest }); return { recorded: true, manifest_digest: digest, instances: instances.length, checkouts: checkouts.length, trust_profile: "owned-runtime", strong_os_isolation: "NOT_VERIFIED" };
  } finally { await brokers.close(); agent?.destroy(); }
}
