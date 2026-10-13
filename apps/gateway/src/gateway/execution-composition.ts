import { RuntimeWriterLease } from "../runtime-writer-lease.js";
import { RemoteRecoveryAnchor, type RemoteRecoveryConfiguration } from "../adapters/host-transport/remote-recovery.js";
import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
import { readFileSync, statSync, existsSync, createReadStream, realpathSync, lstatSync, openSync, fstatSync, constants, writeFileSync, fsyncSync, closeSync, unlinkSync } from "node:fs";
import { isAbsolute, resolve, relative, extname, join } from "node:path";
import Database from "better-sqlite3";
import { Pool } from "pg";
import { TLSSocket } from "node:tls";
import { HostError } from "@anyvia/contracts/host";
import { hostDigest, signTicket } from "@anyvia/contracts/host-ticket";
import type { ExecutionDatabase } from "../modules/execution/ports/database.js";
import { ExecutionTransactions } from "../modules/execution/application/transactions.js";
import { HostDirectory } from "../modules/execution/application/host-directory.js";
import { CollaborationService } from "../modules/execution/application/collaboration.js";
import { ExecutionScheduler } from "../modules/execution/application/scheduler.js";
import { ArtifactCleanupWorker } from "../modules/execution/application/artifact-cleanup.js";
import { localRecoveryAnchor, type LocalRecoveryConfiguration } from "../adapters/host-transport/recovery-config.js";
import { PrivateScopedKeyStore } from "../adapters/scoped-key-store.js";
import { ExecutionVaults } from "../modules/execution/application/vaults.js";
import { ExecutionSources } from "../modules/execution/application/sources.js";
import { ArtifactService } from "../modules/execution/application/artifacts.js";
import { PrivateArtifactStore } from "../adapters/host-transport/artifact-store.js";
import { SqliteExecutionDatabase } from "../adapters/sqlite/execution.js";
import { PostgresExecutionDatabase } from "../adapters/postgres/execution.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../adapters/scoped-vault.js";
import { OidcSessions, type OidcConfiguration } from "../adapters/host-transport/identity.js";
import { HostPrepareQueue } from "../adapters/host-transport/prepare-queue.js";
import { HostDeliveryReader } from "../adapters/host-transport/delivery.js";
import { ExecutionServer } from "../adapters/host-transport/server.js";
import { HostedLifecycleTransactions } from "../modules/personal/application/hosted-lifecycle.js";
import { WorkspacePrerequisites } from "../modules/personal/application/workspace-prerequisites.js";
import { HostedCleanupWorker } from "../modules/personal/application/cleanup-worker.js";
import { HostedExecutionController } from "../adapters/hosted-execution/controller.js";
import { HttpIaasAdapter } from "../adapters/hosted-execution/http.js";
import { ExecutionManagement } from "../modules/execution/application/management.js";
import { PasskeySessions, type LocalPasskeyConfiguration } from "../adapters/host-transport/passkey.js";
import { EnrollmentService, OpenSslCertificateIssuer } from "../adapters/host-transport/enrollment.js";
import type { RecoveryAnchor } from "../modules/execution/ports/security.js";

interface ExecutionConfiguration {
  format: "anyvia.execution/1"; home: string; bind: string; port: number; tenants: string[];
  database: { engine: "sqlite"; path: string } | { engine: "postgres"; connection_file: string; require_synchronous_replica: true; pool_max?: number };
  tls: { key: string; cert: string; ca: string }; signing: { kid: string; key: string };
  recovery?: LocalRecoveryConfiguration | RemoteRecoveryConfiguration; oidc?: OidcConfiguration; passkey?: LocalPasskeyConfiguration; vault_key_file: string; web_root: string;
  enrollment?: { ca: string; key: string; openssl: string };
  hosted?: { accounts: Array<{ id: string; endpoint: string; ca: string; key: string; cert: string; hard_cost_bound: boolean; native_expiry?: boolean }>; services: Array<{ tenant: string; service: string }> };
}
function privateFile(path: string): string { if (!isAbsolute(path)) throw new HostError("INVALID_REQUEST"); const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576 || process.platform !== "win32" && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())) throw new HostError("AUTH_REVOKED"); return readFileSync(fd, "utf8"); } finally { closeSync(fd); } }
export async function composeExecutionGateway(configPath: string, recovery: RecoveryAnchor = { append: async () => { throw new HostError("RESTORE_QUARANTINED"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) }) {
  const config = JSON.parse(privateFile(configPath)) as ExecutionConfiguration;
  if (config.format !== "anyvia.execution/1" || !isAbsolute(config.home) || !config.tenants.length || !Number.isSafeInteger(config.port) || config.port < 0 || config.port > 65535 || !isAbsolute(config.web_root)) throw new HostError("INVALID_REQUEST");
  const writerId = randomUUID(), writerPath = join(config.home, "gateway-writer.lock"), writer = openSync(writerPath, "wx", 0o600); try { writeFileSync(writer, JSON.stringify({ format: "anyvia.gateway-writer/1", id: writerId, pid: process.pid, config: configPath, tenants: config.tenants })); fsyncSync(writer); } finally { closeSync(writer); }
  let database: ExecutionDatabase; let sqliteLease: RuntimeWriterLease | null = null;
  if (config.database.engine === "sqlite") {
    const path = resolve(config.database.path); if (relative(config.home, path).startsWith("..") || !existsSync(path)) throw new HostError("RESTORE_QUARANTINED"); sqliteLease = RuntimeWriterLease.acquire(path);
    const raw = new Database(path);
    try { database = new SqliteExecutionDatabase(raw, { wallClock: Date.now, writerGuard: () => sqliteLease!.assertCurrent() }); }
    catch (error) { raw.close(); sqliteLease?.close(); throw error; }
  } else {
    if (config.database.require_synchronous_replica !== true) throw new HostError("RESTORE_QUARANTINED");
    const maximum = config.database.pool_max ?? 20; if (!Number.isSafeInteger(maximum) || maximum < 4 || maximum > 128) throw new HostError("INVALID_REQUEST");
    const pg = new PostgresExecutionDatabase(new Pool({ connectionString: privateFile(config.database.connection_file).trim(), max: maximum, connectionTimeoutMillis: 5000 }), true, Date.now); await pg.verifyRuntime(); database = pg;
  }
  const keys = new ScopedKeyring(); const entries = JSON.parse(privateFile(config.vault_key_file)) as Array<{ tenant: string; owner: string; vault: string; id: string; authorizationGeneration: string; key: string }>;
  for (const entry of entries) keys.unlock({ ...entry, key: Buffer.from(entry.key, "base64") });
  const encryption = new ScopedPayloadEncryption(keys); const signingKey = createPrivateKey(privateFile(config.signing.key)); const signer = { digest: hostDigest, sign: (ticket: Parameters<typeof signTicket>[0]) => signTicket(ticket, config.signing.kid, signingKey) };
  const recoveryAnchor = config.recovery ? "mode" in config.recovery ? localRecoveryAnchor(config.recovery, config.home) : new RemoteRecoveryAnchor(config.recovery) : recovery;
  if (!["127.0.0.1", "::1", "localhost"].includes(config.bind) && !(recoveryAnchor instanceof RemoteRecoveryAnchor)) throw new HostError("RESTORE_QUARANTINED");
  const transactions = new ExecutionTransactions(database, encryption, signer); const directory = new HostDirectory(database); const collaboration = new CollaborationService(database, hostDigest, recoveryAnchor); const delivery = new HostDeliveryReader(database, encryption); const passkeys = config.passkey ? new PasskeySessions(database, config.passkey) : undefined; if (!passkeys && !config.oidc) throw new HostError("INVALID_REQUEST"); const sessions = passkeys ?? new OidcSessions(database, config.oidc!);
  const artifacts = new ArtifactService(database, new PrivateArtifactStore(join(config.home, "objects")));
  const artifactCleanup = new ArtifactCleanupWorker(artifacts, config.tenants);
  const iaas = new Map((config.hosted?.accounts ?? []).map(account => [account.id, new HttpIaasAdapter(account.id, account.endpoint, { ca: readFileSync(account.ca), key: privateFile(account.key), cert: readFileSync(account.cert) }, account.hard_cost_bound, Date.now, account.native_expiry === true)]));
  const hostedLifecycle = new HostedLifecycleTransactions(database, signer); const hostedController = new HostedExecutionController(hostedLifecycle, iaas); const cleanup = new HostedCleanupWorker(database, hostedController, config.hosted?.services ?? []);
  const enrollment = config.enrollment ? new EnrollmentService(database, directory, new OpenSslCertificateIssuer(config.enrollment.ca, config.enrollment.key, config.enrollment.openssl)) : undefined;
  
  const server = new ExecutionServer({ key: privateFile(config.tls.key), cert: readFileSync(config.tls.cert), ca: readFileSync(config.tls.ca) }, { ...(database.engine === "postgres" ? { prepareQueue: new HostPrepareQueue(database) } : {}), schedule: tenant => scheduler?.wake(tenant), receiptWake: tenant => scheduler?.wakeCompletion(tenant), transactions, directory, collaboration, delivery, sessions, artifacts, vaults: new ExecutionVaults(database, new PrivateScopedKeyStore(config.vault_key_file, keys)), sources: new ExecutionSources(database, encryption), management: new ExecutionManagement(database), ...(enrollment ? { enrollment } : {}), ...(passkeys ? { passkeys } : {}), ...(config.hosted ? { hosted: { lifecycle: hostedLifecycle, controller: hostedController, accounts: [...iaas.keys()] } } : {}),
    workspaces: new WorkspacePrerequisites(database, transactions, signer, (tenant, node, draft) => server.requestPrepare(tenant, node, draft)),
    nodeIdentity: async request => {
      if (!(request.socket instanceof TLSSocket) || !request.socket.authorized) throw new HostError("AUTH_REVOKED"); const certificate = request.socket.getPeerCertificate(); const tenant = String(request.headers["x-anyvia-tenant"] ?? ""); const node = String(request.headers["x-anyvia-node"] ?? "");
      return database.transact({ tenant, actor: node, device: null, observedAt: Date.now(), requestId: randomUUID(), service: true }, { readOnly: true, reads: [{ name: "node", table: "nodes", where: { id: node } }], apply: rows => { const record = rows.get("node")![0]; const historical = ["/v1/execution/host/receipt", "/v1/execution/host/receipts"].includes(request.url?.split("?")[0] ?? "") && (record?.previous_certificate_thumbprints as string[] ?? []).includes(certificate.fingerprint256); if (!record || !historical && record.certificate_thumbprint !== certificate.fingerprint256 || record.revoked_at !== null && !["/v1/execution/host/receipt", "/v1/execution/host/receipts"].includes(request.url?.split("?")[0] ?? "")) throw new HostError("AUTH_REVOKED"); return { result: { tenant, node, generation: String(record.generation), certificateThumbprint: certificate.fingerprint256 }, writes: [] }; } });
    },
    resolveEffectActor: async (tenant, effect) => database.transact({ tenant, actor: "evidence-reconciler", device: null, requestId: randomUUID(), observedAt: Date.now(), service: true }, { readOnly: true, reads: [{ name: "effect", table: "effects", where: { id: effect } }, { name: "messages", table: "agent_messages", idsFrom: { read: "effect", field: "agent_message_id" } }, { name: "dispatches", table: "personal_dispatches", idsFrom: { read: "effect", field: "personal_dispatch_id" } }], apply: rows => { const record = rows.get("effect")![0]; if (!record) throw new HostError("DELIVERY_UNKNOWN"); const origin = rows.get(record.agent_message_id === null ? "dispatches" : "messages")!.find(row => row.id === (record.agent_message_id ?? record.personal_dispatch_id)); if (!origin) throw new HostError("DELIVERY_UNKNOWN"); return { result: String(origin.actor_id), writes: [] }; } }),
    staticResponse: async (request, response) => {
      if (request.method !== "GET") return false; const url = new URL(request.url ?? "/", "https://localhost"); if (!url.pathname.startsWith("/execution/")) return false;
      const web = resolve(config.web_root); const path = resolve(web, `.${url.pathname.slice("/execution".length)}`, url.pathname.endsWith("/") ? "index.html" : ""); if (relative(web, path).startsWith("..") || !existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink() || relative(realpathSync(web), realpathSync(path)).startsWith("..") || ![".html", ".js", ".css", ".svg", ".png", ".jpg", ".webp", ".ico", ".woff", ".woff2"].includes(extname(path))) return false;
      response.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" } as Record<string, string>)[extname(path)] ?? "application/octet-stream"); response.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"); createReadStream(path).pipe(response); return true;
    },
  });
  const scheduler = new ExecutionScheduler(database, transactions, { prepare: (tenant, node, draft) => server.requestPrepare(tenant, node, draft), isLocal: (tenant, node) => server.hasLocalNode(tenant, node) }, config.tenants, randomUUID());
  if (database instanceof PostgresExecutionDatabase) await database.subscribeWake((tenant, node, tasks) => { server.wake(tenant, node); if (tasks.length) for (const task of tasks) scheduler.wakeTask(tenant, task); else if (node === null) scheduler.wake(tenant); });
  return { publicKey: createPublicKey(signingKey), start: async () => { const listener = await server.start(config.bind, config.port); scheduler.start(); cleanup.start(); artifactCleanup.start(); return listener; }, stop: async () => { await scheduler.stop(); await cleanup.stop(); await artifactCleanup.stop(); await server.stop(); for (const adapter of iaas.values()) adapter.close(); if (recoveryAnchor instanceof RemoteRecoveryAnchor) recoveryAnchor.close(); keys.close(); await database.close(); sqliteLease?.close(); const marker = JSON.parse(readFileSync(writerPath, "utf8")); if (marker.id !== writerId) throw new HostError("RESTORE_QUARANTINED"); unlinkSync(writerPath); } };
}
