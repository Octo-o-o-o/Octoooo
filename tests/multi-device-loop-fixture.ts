import type { ExecutionConnector, NativeEvidence } from "@anyvia/connector-api/execution";
import type { ExecutionTicket, NativeApproval } from "@anyvia/contracts/host";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID, X509Certificate } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, createReadStream, existsSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TLSSocket } from "node:tls";
import { createServer as createProxy } from "node:http";
import { connect as connectTunnel } from "node:net";
import type { Duplex } from "node:stream";
import Database from "better-sqlite3";
import { executionFixture, fixtureTime } from "./multi-device-fixture.js";
import { HostDirectory } from "../apps/gateway/src/modules/execution/application/host-directory.js";
import { CollaborationService } from "../apps/gateway/src/modules/execution/application/collaboration.js";
import { HostDeliveryReader } from "../apps/gateway/src/adapters/host-transport/delivery.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { ExecutionServer } from "../apps/gateway/src/adapters/host-transport/server.js";
import { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import { HostJournal } from "../apps/agent-host/src/journal.js";
import { HostSupervisor } from "../apps/agent-host/src/supervisor.js";
import { NativeRpcConnector } from "../apps/agent-host/src/native-rpc.js";
import { OutboundHostTransport } from "../apps/agent-host/src/transport.js";
import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
import { WorkspacePrerequisites } from "../apps/gateway/src/modules/personal/application/workspace-prerequisites.js";
import { ArtifactService } from "../apps/gateway/src/modules/execution/application/artifacts.js";
import { PrivateArtifactStore } from "../apps/gateway/src/adapters/host-transport/artifact-store.js";
import { HostError } from "@anyvia/contracts/host";
import { HostPrepareQueue } from "../apps/gateway/src/adapters/host-transport/prepare-queue.js";
import { ExecutionManagement } from "../apps/gateway/src/modules/execution/application/management.js";
import { ExecutionVaults } from "../apps/gateway/src/modules/execution/application/vaults.js";
import { PrivateScopedKeyStore } from "../apps/gateway/src/adapters/scoped-key-store.js";

export async function loopFixture(webRoot?: string, pollFallback = false, realtimeHostOnly = false, factory?: (home: string, fixture: Awaited<ReturnType<typeof executionFixture>>) => ExecutionConnector & { onEvidence: ((ticket: ExecutionTicket, evidence: NativeEvidence) => void) | undefined; onApproval: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined; onApprovalCleared?: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined }, relayForTest = false, telemetry = false, throughProxy = false) {
  const clock = realtimeHostOnly ? Date.now : () => fixtureTime;
  const temporary = mkdtempSync(join(tmpdir(), "anyvia-multidevice-loop-")); mkdirSync(join(temporary, "runtime"), { mode: 0o700 });
  const openssl = (args: string[]) => execFileSync("openssl", args, { cwd: temporary, stdio: "pipe", timeout: 10000 });
  openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt", "-days", "1", "-subj", "/CN=Anyvia isolated fixture CA"]);
  writeFileSync(join(temporary, "server.ext"), "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n");
  writeFileSync(join(temporary, "client.ext"), "extendedKeyUsage=clientAuth\n");
  for (const kind of ["server", "client"]) { openssl(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", `${kind}.key`, "-out", `${kind}.csr`, "-subj", `/CN=${kind}`]); openssl(["x509", "-req", "-in", `${kind}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", `${kind}.crt`, "-days", "1", "-extfile", `${kind}.ext`]); }
  const f = await executionFixture(); const fingerprint = new X509Certificate(readFileSync(join(temporary, "client.crt"))).fingerprint256;
  const keyFile = join(temporary, "fixture-vault-keys.json"), vaultKey = f.keys.acquire({ tenant: "tenant-a", owner: "alice", vault: "private:alice", object: "fixture", revision: "1" }); writeFileSync(keyFile, JSON.stringify([{ id: vaultKey.id, tenant: vaultKey.tenant, owner: vaultKey.owner, vault: vaultKey.vault, authorizationGeneration: vaultKey.authorizationGeneration, key: vaultKey.key.toString("base64") }]), { mode: 0o600 });
  const nodeRow = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data); nodeRow.certificate_thumbprint = fingerprint; f.raw.prepare("UPDATE collaboration_nodes SET data=? WHERE id='node-a'").run(JSON.stringify(nodeRow));
  const directory = new HostDirectory(f.database), encryption = new ScopedPayloadEncryption(f.keys), collaboration = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("no recovery operations in fixture"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
  let origin = "";
  const server = new ExecutionServer({ key: readFileSync(join(temporary, "server.key")), cert: readFileSync(join(temporary, "server.crt")), ca: readFileSync(join(temporary, "ca.crt")) }, { ...(relayForTest ? { prepareQueue: new HostPrepareQueue(f.database, () => fixtureTime) } : {}), transactions: f.transactions, management: new ExecutionManagement(f.database), vaults: new ExecutionVaults(f.database, new PrivateScopedKeyStore(keyFile, f.keys)), directory, collaboration, delivery: new HostDeliveryReader(f.database, encryption), artifacts: new ArtifactService(f.database, new PrivateArtifactStore(join(temporary, "objects"))), sources: new ExecutionSources(f.database, encryption), workspaces: new WorkspacePrerequisites(f.database, f.transactions, f.signer, (tenant, node, draft) => server.requestPrepare(tenant, node, draft)), now: clock,
    sessions: { authenticate: async (tenant, bearer) => { if (tenant !== "tenant-a" || bearer !== "fixture-session-cookie") throw new HostError("AUTH_REVOKED"); return { tenant, actor: "alice", device: "device-a", csrf: "fixture-csrf", strongAuthAt: fixtureTime, sessionId: "fixture-session" }; }, csrf: (session, value, from) => { if (session.csrf !== value || from !== origin) throw new HostError("AUTH_REVOKED"); }, logout: async () => {}, rotate: async () => "fixture-rotated", begin: async () => { throw new HostError("AUTH_REVOKED"); }, callback: async () => { throw new HostError("AUTH_REVOKED"); } },
    nodeIdentity: async request => { if (!(request.socket instanceof TLSSocket) || !request.socket.authorized || request.socket.getPeerCertificate().fingerprint256 !== fingerprint) throw new HostError("AUTH_REVOKED"); return { tenant: "tenant-a", node: "node-a", generation: "1", certificateThumbprint: fingerprint }; },
    resolveEffectActor: async () => "alice",
    ...(webRoot ? { staticResponse: async (request, response) => { const path = new URL(request.url ?? "/", "https://localhost").pathname; if (!path.startsWith("/execution/")) return false; const file = resolve(webRoot, `.${path.slice(10)}`, path.endsWith("/") ? "index.html" : ""); if (!file.startsWith(resolve(webRoot)) || !existsSync(file)) return false; response.setHeader("content-type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); createReadStream(file).pipe(response); return true; } } : {}),
  });
  if (pollFallback) { server.server.removeAllListeners("upgrade"); server.server.on("upgrade", (_request, socket) => socket.destroy()); }
  const address = await server.start("127.0.0.1", 0); origin = `https://127.0.0.1:${address.port}`;
  const tunnels = new Set<Duplex>(), proxyConnections: string[] = [];
  const proxyServer = throughProxy ? createProxy((_request, response) => { response.writeHead(405); response.end(); }) : undefined;
  let proxy: string | null = null;
  if (proxyServer) {
    proxyServer.on("connect", (request, socket, head) => {
      if (request.url !== `127.0.0.1:${address.port}`) { socket.destroy(); return; }
      proxyConnections.push(request.url);
      const upstream = connectTunnel(address.port, "127.0.0.1");
      for (const stream of [socket, upstream]) { tunnels.add(stream); stream.once("close", () => tunnels.delete(stream)); stream.on("error", () => { socket.destroy(); upstream.destroy(); }); }
      upstream.once("connect", () => { socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (head.length) upstream.write(head); socket.pipe(upstream); upstream.pipe(socket); });
    });
    await new Promise<void>(resolve => proxyServer.listen(0, "127.0.0.1", resolve));
    proxy = `http://127.0.0.1:${(proxyServer.address() as { port: number }).port}`;
  }
  const journal = new HostJournal(new Database(join(temporary, "host.sqlite")), { tenant: "tenant-a", node: "node-a" });
  const connector = factory ? factory(temporary, f) : new NativeRpcConnector({ provider: "codex", executable: process.execPath, executable_digest: `sha256:${createHash("sha256").update(readFileSync(process.execPath)).digest("hex")}`, args: [resolve("tests/fixtures/multi-device/native-rpc.cjs")], cwd: temporary, runtime_home: join(temporary, "runtime"), instance_id: "instance-a", connector_revision: "connector-1", checkout_id: "checkout-a", model: null });
  const supervisor = new HostSupervisor(journal, { tenant: "tenant-a", node: "node-a", nodeGeneration: "1", authorityId: "authority-a", authorityEpoch: "1", bootId: randomUUID(), trustedKeys: new Map([["key-a", f.signing.publicKey]]), now: clock, monotonicMs: realtimeHostOnly ? () => Number(process.hrtime.bigint()/1000000n) : () => fixtureTime, currentTarget: () => true, revoked: () => false, connector: () => connector, writerExclusion: { prove: () => false, continuity: () => false } });
  const transport = new OutboundHostTransport({ gateway: `${origin}/`, cert: readFileSync(join(temporary, "client.crt")), key: readFileSync(join(temporary, "client.key")), ca: readFileSync(join(temporary, "ca.crt")), proxy, allow_poll_fallback: true, hello: { protocol: "anyvia.host/1", node_id: "node-a", tenant_id: "tenant-a", node_generation: "1", boot_id: randomUUID(), host_version: "fixture", manifest_digest: hostDigest("manifest-a"), cursor: "0", stream_id: null, stream_generation: null, ...(telemetry ? { telemetry: true } : {}) } }, supervisor);
  connector.onApproval = (ticket, approval) => { void transport.publishApproval(ticket, approval).catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); };
  connector.onApprovalCleared = (ticket, approval) => { void transport.publishApprovalCleared(ticket, approval).catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); };
  connector.onEvidence = (ticket, evidence) => { supervisor.recordNativeEvidence(ticket.effect_id, evidence); void transport.flushReceipts().catch(() => { /* Durable journal keeps unacknowledged notifications/receipts for reconnect. */ }); };
  const scheduler = new ExecutionScheduler(f.database, f.transactions, { prepare: (tenant, node, draft) => server.requestPrepare(tenant, node, draft) }, ["tenant-a"], "worker-fixture", () => fixtureTime); transport.start(); scheduler.start();
  return { ...f, temporary, origin, server, transport, journal, scheduler, proxyConnections, close: async () => { await scheduler.stop(); await transport.stop(); for (const socket of tunnels) socket.destroy(); if (proxyServer) await new Promise<void>(resolve => proxyServer.close(() => resolve())); await supervisor.stop(); await connector.close(); await server.stop(); journal.close(); await f.close(); rmSync(temporary, { recursive: true, force: true }); } };
}
