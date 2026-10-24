import { RuntimeWriterLease } from "../runtime-writer-lease.js";
import { RemoteRecoveryAnchor, type RemoteRecoveryConfiguration } from "../adapters/host-transport/remote-recovery.js";
import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
import { readFileSync, statSync, existsSync, createReadStream, realpathSync, lstatSync } from "node:fs";
import { isAbsolute, resolve, relative, extname, join,sep } from "node:path";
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
import { readPrivateFileSync } from '../private-fs.js';
import { IntegrationExecutionTransactions } from '../modules/execution/application/integration-transactions.js';
import type { IntegrationCommands } from '../modules/personal/application/integration-commands.js';
import { integrationDigest,integrationBindingDigest,signHost2Ticket } from '@anyvia/contracts/integration-digest';
import {ExecutionLifecycleLease} from './execution-lifecycle.js';
import type {ExecutionSessionAuthority} from '../adapters/host-transport/sessions.js';
import {IntegrationHostDirectory} from '../modules/execution/application/integration-host-directory.js';

interface ExecutionConfiguration {
  format: "anyvia.execution/1"; home: string; bind: string; port: number; tenants: string[];
  database: { engine: "sqlite"; path: string } | { engine: "postgres"; connection_file: string; require_synchronous_replica: true; pool_max?: number };
  tls: { key: string; cert: string; ca: string }; signing: { kid: string; key: string };
  recovery?: LocalRecoveryConfiguration | RemoteRecoveryConfiguration; oidc?: OidcConfiguration; passkey?: LocalPasskeyConfiguration; vault_key_file: string; web_root: string;
  enrollment?: { ca: string; key: string; openssl: string };
  hosted?: { accounts: Array<{ id: string; endpoint: string; ca: string; key: string; cert: string; hard_cost_bound: boolean; native_expiry?: boolean }>; services: Array<{ tenant: string; service: string }> };
}
function privateFile(path:string):string{if(!isAbsolute(path))throw new HostError('INVALID_REQUEST');const value=readPrivateFileSync(path);if(Buffer.byteLength(value)>1048576)throw new HostError('CAPACITY_EXHAUSTED');return value;}
export interface ExecutionIntegrationResources {database:ExecutionDatabase;integration:IntegrationExecutionTransactions;directory:HostDirectory;integrationDirectory:IntegrationHostDirectory;sessions:ExecutionSessionAuthority;passkeys:PasskeySessions|undefined;recovery:RecoveryAnchor}
export type ExecutionIntegrationFactory=(resources:ExecutionIntegrationResources)=>{commands:IntegrationCommands;close?:()=>Promise<void>};
export async function composeExecutionGateway(configPath: string, recovery: RecoveryAnchor = { append: async () => { throw new HostError("RESTORE_QUARANTINED"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) },integrate?:ExecutionIntegrationFactory) {
  const config = JSON.parse(privateFile(configPath)) as ExecutionConfiguration;
  if (config.format !== "anyvia.execution/1" || !isAbsolute(config.home) || !config.tenants.length || !Number.isSafeInteger(config.port) || config.port < 0 || config.port > 65535 || !isAbsolute(config.web_root)) throw new HostError("INVALID_REQUEST");
  const lifecycle=ExecutionLifecycleLease.acquire(config.home,configPath,config.tenants),closers:Array<()=>void|Promise<void>>=[];let databaseClosed=true,closing:Promise<void>|undefined;
  const close=()=>closing??=(async()=>{const errors:unknown[]=[];for(const stop of [...closers].reverse())try{await stop();}catch(error){errors.push(error);}if(errors.length)throw new AggregateError(errors,'Execution gateway cleanup failed');})();
  closers.push(()=>{if(!databaseClosed)throw new HostError('RESTORE_QUARANTINED');lifecycle.close();});
  let database: ExecutionDatabase; let sqliteLease: RuntimeWriterLease | null = null;
  try{
  if (config.database.engine === "sqlite") {
    const path = resolve(config.database.path),inside=relative(config.home,path); if (inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside)||!existsSync(path)) throw new HostError("RESTORE_QUARANTINED"); sqliteLease = RuntimeWriterLease.acquire(path);
    closers.push(()=>{if(!databaseClosed)throw new HostError('RESTORE_QUARANTINED');sqliteLease?.close();});databaseClosed=false;
    const raw = new Database(path);
    try { database = new SqliteExecutionDatabase(raw, {migrate:true,wallClock: Date.now, writerGuard: () => {lifecycle.assertCurrent();sqliteLease!.assertCurrent();} }); }
    catch (error) { raw.close();databaseClosed=true;throw error; }
    closers.push(async()=>{await database.close();databaseClosed=true;});
  } else {
    if (config.database.require_synchronous_replica !== true) throw new HostError("RESTORE_QUARANTINED");
    const maximum = config.database.pool_max ?? 20; if (!Number.isSafeInteger(maximum) || maximum < 4 || maximum > 128) throw new HostError("INVALID_REQUEST");
    const pg = new PostgresExecutionDatabase(new Pool({ connectionString: privateFile(config.database.connection_file).trim(), max: maximum, connectionTimeoutMillis: 5000 }), true, Date.now);databaseClosed=false;closers.push(async()=>{await pg.close();databaseClosed=true;});await pg.verifyRuntime(); database = pg;
  }
  const keys = new ScopedKeyring();closers.push(()=>keys.close());const entries = JSON.parse(privateFile(config.vault_key_file)) as Array<{ tenant: string; owner: string; vault: string; id: string; authorizationGeneration: string; key: string }>;
  for (const entry of entries) keys.unlock({ ...entry, key: Buffer.from(entry.key, "base64") });
  const encryption = new ScopedPayloadEncryption(keys); const signingKey = createPrivateKey(privateFile(config.signing.key)); const signer = { digest: hostDigest, sign: (ticket: Parameters<typeof signTicket>[0]) => signTicket(ticket, config.signing.kid, signingKey) };
  const recoveryAnchor = config.recovery ? "mode" in config.recovery ? localRecoveryAnchor(config.recovery, config.home) : new RemoteRecoveryAnchor(config.recovery) : recovery;
  if(recoveryAnchor instanceof RemoteRecoveryAnchor)closers.push(()=>recoveryAnchor.close());
  if (!["127.0.0.1", "::1", "localhost"].includes(config.bind) && !(recoveryAnchor instanceof RemoteRecoveryAnchor)) throw new HostError("RESTORE_QUARANTINED");
  const transactions = new ExecutionTransactions(database, encryption, signer); const directory = new HostDirectory(database); const collaboration = new CollaborationService(database, hostDigest, recoveryAnchor); const delivery = new HostDeliveryReader(database, encryption); const passkeys = config.passkey ? new PasskeySessions(database, config.passkey) : undefined; if (!passkeys && !config.oidc) throw new HostError("INVALID_REQUEST"); const sessions = passkeys ?? new OidcSessions(database, config.oidc!);
  const artifacts = new ArtifactService(database, new PrivateArtifactStore(join(config.home, "objects")));
  const artifactCleanup = new ArtifactCleanupWorker(artifacts, config.tenants);
  const iaas = new Map<string,HttpIaasAdapter>();closers.push(()=>{for(const adapter of iaas.values())adapter.close();});
  for(const account of config.hosted?.accounts??[])iaas.set(account.id,new HttpIaasAdapter(account.id,account.endpoint,{ca:readFileSync(account.ca),key:privateFile(account.key),cert:readFileSync(account.cert)},account.hard_cost_bound,Date.now,account.native_expiry===true));
  const hostedLifecycle = new HostedLifecycleTransactions(database, signer); const hostedController = new HostedExecutionController(hostedLifecycle, iaas); const cleanup = new HostedCleanupWorker(database, hostedController, config.hosted?.services ?? []);
  const enrollment = config.enrollment ? new EnrollmentService(database, directory, new OpenSslCertificateIssuer(config.enrollment.ca, config.enrollment.key, config.enrollment.openssl)) : undefined;
  const integration=new IntegrationExecutionTransactions(database,encryption,{digest:integrationDigest,binding:integrationBindingDigest,sign:ticket=>signHost2Ticket(ticket,config.signing.kid,signingKey)});
  const integrationDirectory=new IntegrationHostDirectory(database);
  const integrated=integrate?.({database,integration,directory,integrationDirectory,sessions,passkeys,recovery:recoveryAnchor});
  if(integrated?.close)closers.push(()=>integrated.close!());

  const server = new ExecutionServer({ key: privateFile(config.tls.key), cert: readFileSync(config.tls.cert), ca: readFileSync(config.tls.ca) }, { ...(integrated?{integration:{execution:integration,commands:integrated.commands,directory:integrationDirectory}}:{}),...(database.engine === "postgres" ? { prepareQueue: new HostPrepareQueue(database) } : {}), schedule: tenant => scheduler?.wake(tenant), receiptWake: tenant => scheduler?.wakeCompletion(tenant), transactions, directory, collaboration, delivery, sessions, artifacts, vaults: new ExecutionVaults(database, new PrivateScopedKeyStore(config.vault_key_file, keys)), sources: new ExecutionSources(database, encryption), management: new ExecutionManagement(database), ...(enrollment ? { enrollment } : {}), ...(passkeys ? { passkeys } : {}), ...(config.hosted ? { hosted: { lifecycle: hostedLifecycle, controller: hostedController, accounts: [...iaas.keys()] } } : {}),
    workspaces: new WorkspacePrerequisites(database, transactions, signer, (tenant, node, draft) => server.requestPrepare(tenant, node, draft)),
    nodeIdentity: async request => {
      if (!(request.socket instanceof TLSSocket) || !request.socket.authorized) throw new HostError("AUTH_REVOKED"); const certificate = request.socket.getPeerCertificate(); const tenant = String(request.headers["x-anyvia-tenant"] ?? ""); const node = String(request.headers["x-anyvia-node"] ?? "");
      return database.transact({ tenant, actor: node, device: null, observedAt: Date.now(), requestId: randomUUID(), service: true }, { readOnly: true, reads: [{ name: "node", table: "nodes", where: { id: node } }], apply: rows => { const record = rows.get("node")![0];const cleanup=['/v1/execution/host/receipt','/v1/execution/host/receipts','/v1/execution/host/integration/receipt','/v1/execution/host/integration/queries'].includes(request.url?.split('?')[0]??''); const historical = cleanup && (record?.previous_certificate_thumbprints as string[] ?? []).includes(certificate.fingerprint256); if (!record || !historical && record.certificate_thumbprint !== certificate.fingerprint256 || record.revoked_at !== null && !cleanup) throw new HostError("AUTH_REVOKED"); return { result: { tenant, node, generation: String(record.generation), certificateThumbprint: certificate.fingerprint256 }, writes: [] }; } });
    },
    resolveEffectActor: async (tenant, effect) => database.transact({ tenant, actor: "evidence-reconciler", device: null, requestId: randomUUID(), observedAt: Date.now(), service: true }, { readOnly: true, reads: [{ name: "effect", table: "effects", where: { id: effect } }, { name: "messages", table: "agent_messages", idsFrom: { read: "effect", field: "agent_message_id" } }, { name: "dispatches", table: "personal_dispatches", idsFrom: { read: "effect", field: "personal_dispatch_id" } }], apply: rows => { const record = rows.get("effect")![0]; if (!record) throw new HostError("DELIVERY_UNKNOWN"); const origin = rows.get(record.agent_message_id === null ? "dispatches" : "messages")!.find(row => row.id === (record.agent_message_id ?? record.personal_dispatch_id)); if (!origin) throw new HostError("DELIVERY_UNKNOWN"); return { result: String(origin.actor_id), writes: [] }; } }),
    staticResponse: async (request, response) => {
      if (request.method !== "GET") return false; const url = new URL(request.url ?? "/", "https://localhost"); if (!url.pathname.startsWith("/execution/")) return false;
      const web = resolve(config.web_root); const path = resolve(web, `.${url.pathname.slice("/execution".length)}`, url.pathname.endsWith("/") ? "index.html" : ""); if (relative(web, path).startsWith("..") || !existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink() || relative(realpathSync(web), realpathSync(path)).startsWith("..") || ![".html", ".js", ".css", ".svg", ".png", ".jpg", ".webp", ".ico", ".woff", ".woff2"].includes(extname(path))) return false;
      response.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" } as Record<string, string>)[extname(path)] ?? "application/octet-stream"); response.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"); createReadStream(path).pipe(response); return true;
    },
  });
  closers.push(()=>server.stop());
  const scheduler = new ExecutionScheduler(database, transactions, { prepare: (tenant, node, draft) => server.requestPrepare(tenant, node, draft), isLocal: (tenant, node) => server.hasLocalNode(tenant, node) }, config.tenants, randomUUID());
  closers.push(()=>scheduler.stop(),()=>cleanup.stop(),()=>artifactCleanup.stop());
  if (database instanceof PostgresExecutionDatabase) await database.subscribeWake((tenant, node, tasks) => { server.wake(tenant, node); if (tasks.length) for (const task of tasks) scheduler.wakeTask(tenant, task); else if (node === null) scheduler.wake(tenant); });
  return { publicKey: createPublicKey(signingKey),start:async()=>{if(closing)throw new HostError('AUTH_REVOKED');lifecycle.assertCurrent();try{const listener=await server.start(config.bind,config.port);scheduler.start();cleanup.start();artifactCleanup.start();return listener;}catch(error){const [cleaned]=await Promise.allSettled([close()]);if(cleaned!.status==='rejected')throw new AggregateError([error,cleaned!.reason],'Execution start and cleanup failed',{cause:error});throw error;}},stop:close};
  }catch(error){const [cleaned]=await Promise.allSettled([close()]);if(cleaned!.status==='rejected')throw new AggregateError([error,cleaned!.reason],'Execution composition and cleanup failed',{cause:error});throw error;}
}
