import { it, expect } from "vitest";
import { createServer } from "node:https";
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { canonicalHost } from "@anyvia/contracts/host";
import { publicTlsFixture } from "./w13-public-tls-fixture.js";
import { advanceSecurityFloor, RemoteHostSecurity, type HostSecurityFloor } from "../apps/agent-host/src/security-anchor.js";
import { installHost, readInstallation, upgradeHost, applyHostPolicy, registerService, assertInstalledSecurity } from "../apps/agent-host/src/installer.js";

it("A27 independent durable security floor rejects complete local policy/root rollback and unavailable/replayed authority responses before service registration", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-security-floor-")), authority = join(directory, "authority"), home = join(directory, "home"), root = join(directory, "installation"); mkdirSync(authority, { mode: 0o700 }); mkdirSync(home, { mode: 0o700 });
  const db = new Database(join(authority, "floor.sqlite")); db.pragma("journal_mode=WAL"); db.pragma("synchronous=FULL"); db.exec("CREATE TABLE floor(id TEXT PRIMARY KEY,data TEXT NOT NULL)");
  const publisher = generateKeyPairSync("ed25519"), signer = generateKeyPairSync("ed25519"), tls = publicTlsFixture("localhost"); let fault = "", writes = 0;
  const server = createServer({ ...tls, ca: tls.cert, requestCert: true, rejectUnauthorized: true, minVersion: "TLSv1.3" }, (req, res) => {
    let bytes = ""; req.on("data", chunk => { bytes += chunk; if (bytes.length > 1048576) req.destroy(); }); req.once("end", () => { try {
      const request = JSON.parse(bytes); let floor = (db.prepare("SELECT data FROM floor WHERE id=?").get(request.host_id) as { data: string } | undefined)?.data; let value: HostSecurityFloor | null = floor ? JSON.parse(floor) : null;
      if (req.url === "/advance") value = db.transaction(() => { floor = (db.prepare("SELECT data FROM floor WHERE id=?").get(request.host_id) as { data: string } | undefined)?.data; const prior: HostSecurityFloor | null = floor ? JSON.parse(floor) : null; if (request.expected_sequence !== (prior?.sequence ?? "0")) throw new Error("CAS"); const next = advanceSecurityFloor(prior, request.floor, request.transition); db.prepare("INSERT INTO floor(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(request.host_id, canonicalHost(next)); writes++; return next; })();
      else if (req.url !== "/read") throw new Error("unsupported");
      const proof = { format: "anyvia.host.security-proof/1", host_id: request.host_id, nonce: fault === "nonce" ? "replayed" : request.nonce, issued_at: Date.now(), expires_at: fault === "expired" ? Date.now() - 1 : Date.now() + 30000, floor: value };
      res.writeHead(200); res.end(JSON.stringify({ proof, signature: fault === "signature" ? "invalid" : sign(null, Buffer.from(canonicalHost(proof)), signer.privateKey).toString("base64url") }));
    } catch { res.writeHead(409); res.end('{"error":"floor_denied"}'); } });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const endpoint = `https://localhost:${(server.address() as { port: number }).port}/`;
  const paths = { ca: join(authority, "ca.crt"), cert: join(authority, "client.crt"), key: join(authority, "client.key"), proof_key: join(authority, "proof.pub") }; writeFileSync(paths.ca, tls.cert); writeFileSync(paths.cert, tls.cert); writeFileSync(paths.key, tls.key, { mode: 0o600 }); writeFileSync(paths.proof_key, signer.publicKey.export({ type: "spki", format: "pem" }));
  const config = join(directory, "host.json"), security = join(authority, "config.json"); writeFileSync(config, JSON.stringify({ format: "anyvia.agent-host/1", home }), { mode: 0o600 }); writeFileSync(security, JSON.stringify({ format: "anyvia.host.security-authority/1", host_id: "host-a", endpoint, ...paths }), { mode: 0o600 });
  const candidate = (version: string) => { const folder = join(directory, version); mkdirSync(folder); const body = `synthetic ${version}`, file = join(folder, "main.js"); writeFileSync(file, body); const manifest = { format: "anyvia.host.release/1", version, minimum_secure_version: "0.1.0", os: process.platform, arch: process.arch, node_abi: process.versions.modules, schema_versions: [1], protocol: "anyvia.host/1", issued_at: Date.now(), expires_at: Date.now() + 60000, signing: "local_test_key", platform_signing: "NOT_RUN", published: false, files: [{ path: "main.js", digest: "sha256:" + createHash("sha256").update(body).digest("hex") }] }; const manifestFile = join(directory, `${version}.json`), pub = join(directory, "publisher.pub"); writeFileSync(pub, publisher.publicKey.export({ type: "spki", format: "pem" })); writeFileSync(manifestFile, JSON.stringify({ manifest, signature: sign(null, Buffer.from(canonicalHost(manifest)), publisher.privateKey).toString("base64url") })); return { package: folder, manifest: manifestFile, trusted_root: pub, allow_local_test_signature: true }; };
  try {
    const installed = await installHost({ ...candidate("0.1.0"), root, runtime_home: home, config, node: process.execPath, security_authority: security }); const oldRecord = readFileSync(join(root, "installation.json")), oldRoot = readFileSync(join(root, "trust-root.pub"));
    await upgradeHost(root, candidate("0.2.0")); const policy = { format: "anyvia.host.policy/1", sequence: "1", minimum_secure_version: "0.2.0", revoked_digests: [], issued_at: Date.now(), expires_at: Date.now() + 60000 }, policyFile = join(directory, "policy.json"); writeFileSync(policyFile, JSON.stringify({ policy, signature: sign(null, Buffer.from(canonicalHost(policy)), publisher.privateKey).toString("base64url") })); const current = await applyHostPolicy(root, policyFile); await assertInstalledSecurity(current);
    writeFileSync(join(root, "installation.json"), oldRecord); writeFileSync(join(root, "trust-root.pub"), oldRoot); expect(readInstallation(root).current).toBe(installed.current);
    await expect(registerService(readInstallation(root))).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); expect(readInstallation(root).service_registered).toBe(false);
    const anchor = new RemoteHostSecurity(security, root, home), floor = (await anchor.read())!; expect(floor.minimum_version).toBe("0.2.0"); await expect(anchor.advance({ ...floor, minimum_version: "0.1.0" })).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" });
    writeFileSync(join(root, "installation.json"), canonicalHost(current));
    for (const injection of ["nonce", "expired", "signature"]) { fault = injection; await expect(assertInstalledSecurity(current)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); }
    fault = ""; expect(writes).toBe(3);
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await expect(assertInstalledSecurity(current)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" });
  } finally { if (server.listening) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } db.close(); rmSync(directory, { recursive: true, force: true }); }
}, 15000);
