import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { WebSocket } from "ws";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { desktopRequest, installDesktopTls, loadDesktopTls, parseDesktopTls } from "../apps/gateway/src/desktop-tls.js";
import { Gateway } from "../src/gateway.js";
import { Inbox, owner, source } from "./helpers/r6-gateway.js";

function certificate(root: string, name: string) {
  const key = join(root, name + ".key"), cert = join(root, name + ".pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=Anyvia-test", "-addext", "subjectAltName=IP:127.0.0.1", "-addext", "basicConstraints=critical,CA:FALSE"], { stdio: "ignore" });
  return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
}

it("the private installation keeps its first identity and rejects mismatched key material", () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-tls-"));
  try {
    const a = certificate(root, "a"), b = certificate(root, "b");
    const first = installDesktopTls(root, a);
    expect(installDesktopTls(root, b).sha256).toBe(first.sha256);
    expect(loadDesktopTls(root)?.sha256).toBe(first.sha256);
    expect(() => parseDesktopTls({ cert: a.cert, key: b.key })).toThrow();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it.each(["node", "fastify"] as const)("%s HTTPS serves actual Gateway HTTP and WebSocket traffic; port replacement receives no credentials", async transport => {
  const root = mkdtempSync(join(tmpdir(), "desktop-tls-gateway-"));
  const tls = parseDesktopTls(certificate(root, "owner")), other = parseDesktopTls(certificate(root, "attacker"));
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, desktopTls: tls,
    databasePath: join(root, "state.sqlite"), eventLogPath: join(root, "events.jsonl"), providerInventoryPath: join(process.cwd(), "devices.yaml"),
    ownerToken: owner, sourceToken: source, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null }, { transport });
  let socket: WebSocket | undefined;
  let fake: ReturnType<typeof createServer> | undefined;
  try {
    const address = await gateway.start(); expect(address.url.startsWith("https://127.0.0.1:")).toBe(true);
    const response = await desktopRequest(address.url, tls, "/v1/devices", { headers: { Authorization: `Bearer ${owner}` } });
    expect(response.status).toBe(200);
    socket = new WebSocket(address.url.replace("https", "wss") + "/ws", { ca: tls.cert, origin: address.url });
    const inbox = new Inbox(socket); await inbox.next("hello");
    socket.terminate(); socket = undefined; await gateway.stop();
    let requests = 0;
    fake = createServer(other, (_req, res) => { requests++; res.end("attacker"); });
    fake.on("tlsClientError", () => {});
    await new Promise<void>(resolve => fake!.listen(address.port, "127.0.0.1", resolve));
    await expect(desktopRequest(address.url, tls, "/v1/devices", { headers: { Authorization: `Bearer ${owner}` } })).rejects.toBeInstanceOf(Error);
    expect(requests).toBe(0);
    await expect(desktopRequest(address.url, tls, "https://example.invalid/", { headers: { Authorization: "synthetic" } })).rejects.toThrow("边界");
  } finally {
    socket?.terminate(); await gateway.stop();
    if (fake) { fake.closeAllConnections(); await new Promise<void>(resolve => fake!.close(() => resolve())); }
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);
