#!/usr/bin/env node
import {IntegrationStrongJournal} from './integration-strong-journal.js';
import {IntegrationStrongRelay} from './integration-strong-relay.js';
import { createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, fstatSync, openSync, closeSync, unlinkSync, existsSync, constants, fsyncSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isAbsolute, join } from "node:path";
import Database from "better-sqlite3";
import { HostError } from "@anyvia/contracts/host";
import { HostJournal } from "./journal.js";
import { HostSupervisor } from "./supervisor.js";
import { OutboundHostTransport, type HostTransportConfiguration } from "./transport.js";
import { WorkspaceConnector, type WorkspaceConfiguration } from "./workspace-connector.js";
import type { ExecutionConnector } from "@anyvia/connector-api/execution";
import { serveHostControl, hostControl } from "./control.js";
import { pairingCommand } from "./pairing.js";
import { OpenCodeHostConnector, type OpenCodeHostConfiguration } from "./opencode-connector.js";
import { probeHost } from "./probe.js";
import { NativeRpcConnector, type NativeRpcConfiguration } from "./native-rpc.js";
import { composeHostModelBrokers, type HostModelBrokerConfiguration } from "./model-broker-composition.js";
import { OctoDeskIntegrationConnector, type OctoDeskHostConfiguration } from './octodesk-connector.js';
import { IntegrationHostJournal } from './integration-journal.js';
import {IntegrationSourceJournal} from './integration-source-journal.js';
import {IntegrationSourceRelay} from './integration-source-relay.js';
import { IntegrationHostSupervisor } from './integration-supervisor.js';
import { IntegrationHostTransport } from './integration-transport.js';
import {probeIntegrationHost} from './integration-probe.js';
import {readHostFile} from './private-file.js';
import {verifyRetainedHostSetupConfiguration,resolveHostTransportCertificate} from './host-enrollment.js';

interface HostConfiguration { format: "anyvia.agent-host/1"; setup_only?:boolean; home: string; node_generation: string; authority_id: string; authority_epoch: string; trusted_keys: Array<{ kid: string; file: string }>; transport: Omit<HostTransportConfiguration, "key" | "ca" | "cert"> & { key: string; ca: string; cert: string }; instances: Array<NativeRpcConfiguration | OpenCodeHostConfiguration>; workspaces?: WorkspaceConfiguration[]; model_brokers?: HostModelBrokerConfiguration[]; integrations?: OctoDeskHostConfiguration[]; integration_journal_key?: string }
function privateFile(path: string): string {
  if (!isAbsolute(path)) throw new HostError("AUTH_REVOKED");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576 || process.platform !== "win32" && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())) throw new HostError("AUTH_REVOKED"); return readFileSync(fd, "utf8"); } finally { closeSync(fd); }
}
async function main(): Promise<void> {
  const [command, path] = process.argv.slice(2);
  if (command === "--help" || !command) { process.stdout.write("anyvia-host connect <public-bootstrap-file> | connect-home <private-home> | pairing-status <private-home>\nExpired certificate: recover-certificate <private-home> prepares a same-Host request for Owner verification; certificate-recovery-status <private-home> only queries and imports that original result.\nAlso: init <absolute-home> | probe/run/status/drain/resume/stop <absolute-config> | pair/poll-pairing/rotate-certificate <private-pairing-config>\nReceipt recovery: describe-integration-receipt <private-input.json> | recover-integration-receipt <private-window-input.json>; queries one original effect, starts no execution.\nMaintenance: apply-release-policy/rotate-root <private-input.json>, rollback/recover-root <installation-root>, install/upgrade <private-input.json>, register-service/uninstall <installation-root>.\nConnect is a foreground wizard; it does not start a service or grant Native/model execution. Uninstall preserves journals and checkouts.\n"); return; }
  const installationRoot = process.argv[4] === "--installation-root" && process.argv.length === 6 ? process.argv[5] : undefined;
  if (!path || !isAbsolute(path) || process.argv.length !== 4 && !(command === "run" && installationRoot && isAbsolute(installationRoot))) throw new HostError("INVALID_REQUEST");
  if(command==='connect'||command==='connect-home'){const {hostSetupWizard}=await import('./setup-wizard.js');await hostSetupWizard(path,command==='connect-home');return;}
  if(command==='pairing-status'){const{queryHostSetupPairing}=await import('./host-enrollment.js');process.stdout.write(JSON.stringify(await queryHostSetupPairing(path))+'\n');return;}
  if(command==='recover-certificate'||command==='certificate-recovery-status'){const{recoverHostSetupCertificate,queryHostCertificateRecovery}=await import('./host-enrollment.js');process.stdout.write(JSON.stringify(await (command==='recover-certificate'?recoverHostSetupCertificate(path):queryHostCertificateRecovery(path)))+'\n');return;}
  if(command==='connect-octodesk'){const{hostIntegrationPairingWizard}=await import('./integration-pairing-wizard.js');await hostIntegrationPairingWizard(path);return;}
  if(command==='export-integration-operation'){const{exportRetainedIntegrationOperation}=await import('./integration-operation-recovery.js');process.stdout.write(JSON.stringify(exportRetainedIntegrationOperation(JSON.parse(readHostFile(path).toString('utf8'))))+'\n');return;}
  if(command==='describe-integration-receipt'||command==='recover-integration-receipt'){const recovery=await import('./integration-receipt-recovery.js');process.stdout.write(JSON.stringify(command==='describe-integration-receipt'?recovery.describeIntegrationReceiptRecovery(JSON.parse(readHostFile(path).toString('utf8'))):await recovery.recoverIntegrationReceipt(path))+'\n');return;}
  if (command === "init") {
    mkdirSync(path, { recursive: false, mode: 0o700 }); const keys = generateKeyPairSync("ed25519"); writeFileSync(join(path, "enrollment.key"), keys.privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600, flag: "wx" }); writeFileSync(join(path, "enrollment.pub"), keys.publicKey.export({ format: "pem", type: "spki" }), { mode: 0o600, flag: "wx" }); process.stdout.write(JSON.stringify({ initialized: true, home: path }) + "\n"); return;
  }
  if (["install", "upgrade", "register-service", "uninstall", "rollback", "apply-release-policy", "rotate-root", "recover-root"].includes(command)) { const installer = await import("./installer.js"); if (command === "recover-root") { process.stdout.write(JSON.stringify(await installer.recoverHostRoot(path)) + "\n"); return; } if (command === "rollback") { process.stdout.write(JSON.stringify(await installer.rollbackHost(path)) + "\n"); return; } if (command === "apply-release-policy" || command === "rotate-root") { const input = JSON.parse(privateFile(path)); process.stdout.write(JSON.stringify(command === "rotate-root" ? await installer.rotateHostRoot(input.root, input.envelope) : await installer.applyHostPolicy(input.root, input.envelope)) + "\n"); return; } if (command === "install") process.stdout.write(JSON.stringify(await installer.installHost(JSON.parse(privateFile(path)))) + "\n"); else if (command === "upgrade") { const input = JSON.parse(privateFile(path)); process.stdout.write(JSON.stringify(await installer.upgradeHost(input.root, input)) + "\n"); } else if (command === "register-service") { await installer.registerService(installer.readInstallation(path)); process.stdout.write(JSON.stringify({ registered: true }) + "\n"); } else { await installer.unregisterService(installer.readInstallation(path)); process.stdout.write(JSON.stringify({ uninstalled: true, journals_and_workspaces_retained: true }) + "\n"); } return; }
  if (["pair", "poll-pairing", "rotate-certificate"].includes(command)) { process.stdout.write(JSON.stringify(await pairingCommand(command as "pair" | "poll-pairing" | "rotate-certificate", path)) + "\n"); return; }
  const config = JSON.parse(privateFile(path)) as HostConfiguration;
  if (config.format !== "anyvia.agent-host/1" || !isAbsolute(config.home) || !config.instances.length && !config.workspaces?.length && !config.integrations?.length&&!config.setup_only) throw new HostError("INVALID_REQUEST");
  if(config.setup_only){if(JSON.stringify(JSON.parse(readHostFile(path).toString('utf8')))!==JSON.stringify(config))throw new HostError('AUTH_REVOKED');verifyRetainedHostSetupConfiguration(config);}
  if(config.integrations?.length){if(JSON.stringify(JSON.parse(readHostFile(path).toString('utf8')))!==JSON.stringify(config)||new Set(config.integrations.map(c=>c.schemaDigest)).size!==1)throw new HostError('AUTH_REVOKED');}
  if (command === "probe") {
    config.transport.cert=resolveHostTransportCertificate(config);
    const lock = join(config.home, "writer.lock"), fd = openSync(lock, "wx", 0o600);
    try { writeFileSync(fd, JSON.stringify({ pid: process.pid, purpose: "capability-probe" })); fsyncSync(fd);const legacy=config.instances.length||config.workspaces?.length?await probeHost(config):null;const integration=config.integrations?.length?await probeIntegrationHost({...config,integrations:config.integrations}):null;process.stdout.write(JSON.stringify(integration?{...(legacy??{}),integration}:legacy) + "\n"); } finally { closeSync(fd); unlinkSync(lock); }
    return;
  }
  if (["drain", "resume", "stop"].includes(command)) { process.stdout.write(JSON.stringify(await hostControl(config.home, config.transport.hello.node_id, command as "drain" | "resume" | "stop")) + "\n"); return; }
  const journalPath = join(config.home, "journal.sqlite"); if (command === "status") {
    if (!existsSync(journalPath)) throw new HostError("NODE_UNAVAILABLE"); const db = new Database(journalPath, { readonly: true }); try { process.stdout.write(JSON.stringify({ unresolved: (db.prepare("SELECT count(*) AS n FROM inbox WHERE terminal IS NULL").get() as { n: number }).n, journal_receipts: (db.prepare("SELECT count(*) AS n FROM journal WHERE acknowledged=0").get() as { n: number }).n }) + "\n"); } finally { db.close(); } return;
  }
  if (command !== "run") throw new HostError("INVALID_REQUEST");
  config.transport.cert=resolveHostTransportCertificate(config);
  if (installationRoot) { const installer = await import("./installer.js"), installed = installer.readInstallation(installationRoot); if (installed.config !== path || installed.runtime_home !== config.home) throw new HostError("AUTH_REVOKED"); await installer.assertInstalledSecurity(installed); }
  if (config.instances.some(instance => !instance.control_scope || instance.control_scope.tenant_id !== config.transport.hello.tenant_id)) throw new HostError("AUTH_REVOKED");
  const bootId = randomUUID(); const lock = join(config.home, "writer.lock"); const lockFd = openSync(lock, "wx", 0o600); writeFileSync(lockFd, JSON.stringify({ pid: process.pid, boot_id: bootId })); fsyncSync(lockFd); closeSync(lockFd);
  const connectors = new Map<string, ExecutionConnector>(); const journal = new HostJournal(new Database(journalPath), { tenant: config.transport.hello.tenant_id, node: config.transport.hello.node_id });
  const modelBrokers = await composeHostModelBrokers(config.instances, config.model_brokers ?? [], journal, bootId, config.instances.flatMap(instance => [instance.runtime_home, ...(instance.provider !== "opencode" && instance.linux_worker ? [instance.linux_worker.task_root] : [])]));
  const supervisor = new HostSupervisor(journal, { tenant: config.transport.hello.tenant_id, node: config.transport.hello.node_id, nodeGeneration: config.node_generation, authorityId: config.authority_id, authorityEpoch: config.authority_epoch, bootId, trustedKeys: new Map(config.trusted_keys.map(key => [key.kid, createPublicKey(readFileSync(key.file))])), writerExclusion: { prove: () => false, continuity: () => false }, now: Date.now, monotonicMs: () => Number(process.hrtime.bigint() / 1000000n), currentTarget: ticket => ticket.target.target_kind === "workspace" ? (config.workspaces ?? []).some(workspace => ticket.target.target_kind === "workspace" && workspace.root_id === ticket.target.root_id && workspace.repository_id === ticket.target.repository_id && workspace.checkout_id === ticket.target.checkout_id) : ticket.target.target_kind === "native" && config.instances.some(instance => ticket.target.target_kind === "native" && instance.instance_id === ticket.target.instance_id && instance.connector_revision === ticket.target.connector_revision && instance.checkout_id === ticket.target.checkout_id), revoked: () => false, connector: ticket => { if (ticket.target.target_kind === "workspace") { const workspace = config.workspaces?.find(workspace => ticket.target.target_kind === "workspace" && workspace.checkout_id === ticket.target.checkout_id); if (!workspace) throw new HostError("TARGET_CHANGED"); const id = `workspace:${workspace.checkout_id}`; let connector = connectors.get(id); if (!connector) { connector = new WorkspaceConnector(workspace, (ticket, path, id) => transport.uploadArtifact(ticket, path, id)); connectors.set(id, connector); } return connector; } if (ticket.target.target_kind !== "native") throw new HostError("TARGET_CHANGED"); const instance = config.instances.find(instance => instance.instance_id === (ticket.target as { instance_id: string }).instance_id); if (!instance) throw new HostError("CAPABILITY_UNVERIFIED"); let connector = connectors.get(instance.instance_id); if (!connector) { const configured = modelBrokers.instances.get(instance.instance_id) ?? instance; const native = configured.provider === "opencode" ? new OpenCodeHostConnector(configured) : new NativeRpcConnector(configured); connector = native; native.onApprovalCleared = (ticket, approval) => { void transport.publishApprovalCleared(ticket, approval).catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); }; native.onApproval = (ticket, approval) => { void transport.publishApproval(ticket, approval).catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); }; native.onEvidence = (ticket, evidence) => { const receipt = supervisor.recordNativeEvidence(ticket.effect_id, evidence); void transport.publishReceipt(receipt).catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); }; connectors.set(instance.instance_id, connector); } return connector; } });
  const transport = new OutboundHostTransport({ ...config.transport, hello: { ...config.transport.hello, boot_id: bootId, telemetry: true }, key: privateFile(config.transport.key), ca: readFileSync(config.transport.ca), cert: readFileSync(config.transport.cert) }, supervisor);
  const integrationConnectors = new Map<string, OctoDeskIntegrationConnector>();
  const integrationKey=config.integrations?.length?Buffer.from(readHostFile(config.integration_journal_key??'').toString('utf8').trim(),'base64'):null;
  const integrationJournal = integrationKey ? new IntegrationHostJournal(journal.db,integrationKey) : null;
  const integrationConnector=(id:string,connectionId:string)=>{const key=JSON.stringify([id,connectionId]);let connector=integrationConnectors.get(key);if(!connector){const configured=config.integrations!.find(c=>c.instance_id===id&&c.binding.connectionId===connectionId);if(!configured||configured.binding.hostId!==config.transport.hello.node_id||configured.binding.tenantId!==config.transport.hello.tenant_id)throw new HostError('TARGET_CHANGED');connector=new OctoDeskIntegrationConnector(configured);integrationConnectors.set(key,connector);}return connector;};
  const integrationSource=integrationKey?new IntegrationSourceRelay(new IntegrationSourceJournal(journal.db,integrationKey),()=>config.integrations!.map(configured=>integrationConnector(configured.instance_id,configured.binding.connectionId))):undefined;
  const integrationStrong=integrationKey?new IntegrationStrongRelay(new IntegrationStrongJournal(journal.db,integrationKey),()=>config.integrations!.map(configured=>integrationConnector(configured.instance_id,configured.binding.connectionId))):undefined;
  const integrationSupervisor = integrationJournal ? new IntegrationHostSupervisor(integrationJournal, {
    tenantId: config.transport.hello.tenant_id, hostId: config.transport.hello.node_id, bootId, now: Date.now,
    trustedKeys: new Map(config.trusted_keys.map(key => [key.kid, createPublicKey(readFileSync(key.file))])),
    revoked: command => command.authorityEpoch !== config.authority_epoch,
    connector:integrationConnector,
  }) : null;
  const integrationTransport = integrationSupervisor ? new IntegrationHostTransport({ ...config.transport,hello:{...config.transport.hello,boot_id:bootId,telemetry:true}, key: privateFile(config.transport.key), ca: readFileSync(config.transport.ca), cert: readFileSync(config.transport.cert) }, integrationSupervisor, () => transport.connectionEpoch,config.integrations![0]!.schemaDigest,integrationSource,integrationStrong) : null;
  let stopped = false; const controlState: { stop?: () => Promise<void> } = {};
  transport.start(); integrationTransport?.start(); process.stdout.write(JSON.stringify({ event: "host.started", boot_id: bootId, profile: "owned-runtime", strong_nonexecution_proof: false }) + "\n");
  const stopping = async () => { if (stopped) return; stopped = true; supervisor.drain(); integrationSupervisor?.drain(); await controlState.stop?.(); await integrationTransport?.stop(); await transport.stop(); await supervisor.stop(); await Promise.allSettled([...connectors.values()].map(c => c.close())); await Promise.allSettled([...integrationConnectors.values()].map(c => c.close())); await modelBrokers.close(); journal.close();integrationKey?.fill(0); unlinkSync(lock); };
  controlState.stop = await serveHostControl(config.home, config.transport.hello.node_id, supervisor, async () => { await stopping(); process.exit(0); }, integrationSupervisor ?? undefined);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void stopping().then(() => process.exit(0), () => { process.exitCode = 1; }); });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main().catch(() => { process.stderr.write(JSON.stringify({ event: "host.failed", error: "check_private_configuration_and_recovery_state" }) + "\n"); process.exitCode = 1; });
