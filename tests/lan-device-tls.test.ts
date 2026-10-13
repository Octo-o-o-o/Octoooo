import { expect, test } from "vitest";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { request } from "node:https";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { deviceHttpAllowed } from "../src/device-ingress.js";

test("LAN compatibility TLS bridge forwards exact personal and leased speech requests, denies Owner paths", async () => {
  const policyUrl = pathToFileURL(resolve("scripts/lan-device-policy.mjs")).href;
  const { lanDeviceAllowed } = await import(policyUrl);
  const id = "a".repeat(32);
  const allowed: Array<[string, string]> = [
    ["POST", "/v3/device/personal/input"], ["GET", "/v3/device/personal/catalog"],
    ["GET", "/v3/device/personal/summary"], ["GET", "/v3/device/personal/artifacts?grantId=fixture&content=1"],
    ["GET", "/v2/agent-input/catalog"], ["POST", "/v2/agent-input/requests"],
    ["GET", "/v2/presentation/bootstrap"], ["POST", "/v2/presentation/speech-jobs"],
    ["GET", `/v2/presentation/audio/${id}`], ["POST", `/v2/presentation/speech-jobs/${id}/renew`],
    ["POST", `/v2/presentation/speech-jobs/${id}/cancel`],
  ];
  for (const [method, target] of allowed) {
    expect(lanDeviceAllowed(method, target)).toBe(true);
    expect(deviceHttpAllowed(method, target)).toBe(true);
  }
  const denied = ["/v3/owner/personal/device-input", "/v2/owner/presentation/profiles", "/v1/pairings",
    "/v3/device/personal/artifacts/extra", "/v3/device/personal/../owner", "//example.test/v3/device/personal/input"];
  const root = mkdtempSync(join(tmpdir(), "anyvia-lan-tls-"));
  const key = join(root, "key.pem"), cert = join(root, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
  const received: Array<{ method: string; url: string; body: string; token: string }> = [];
  const upstream = createServer((req, res) => {
    let body = "";
    req.on("data", part => { body += String(part); });
    req.on("end", () => {
      received.push({ method: req.method!, url: req.url!, body, token: req.headers.authorization ?? "" });
      res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"fixture":true}');
    });
  });
  await new Promise<void>(r => upstream.listen(0, "127.0.0.1", r));
  const reserve = createServer();
  await new Promise<void>(r => reserve.listen(0, "127.0.0.1", r));
  const port = (reserve.address() as { port: number }).port;
  await new Promise<void>(r => reserve.close(() => r()));
  const child = spawn(process.execPath, [resolve("scripts/lan-device-tls.mjs")], {
    env: { ...process.env, OCTO_LAN_TLS_HOST: "127.0.0.1", OCTO_LAN_TLS_PORT: String(port), OCTO_LAN_TLS_CERT: cert,
      OCTO_LAN_TLS_KEY: key, OCTO_LAN_TLS_UPSTREAM: `http://127.0.0.1:${(upstream.address() as { port: number }).port}` },
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  try {
    await once(child.stdout!, "data", { signal: AbortSignal.timeout(8000) });
    const send = (method: string, target: string) => new Promise<number>((done, fail) => {
      const req = request({ hostname: "127.0.0.1", port, path: target, method, rejectUnauthorized: false,
        headers: { authorization: "Bearer synthetic-device", "content-type": "application/json" } }, res => {
        res.resume(); res.on("end", () => done(res.statusCode!));
      });
      req.on("error", fail); req.setTimeout(5000, () => req.destroy(Error("fixture timeout")));
      req.end(method === "POST" ? '{"action":"catalog"}' : undefined);
    });
    for (const [method, target] of allowed) expect(await send(method, target)).toBe(200);
    expect(received).toHaveLength(allowed.length);
    expect(received[0]).toEqual({ method: "POST", url: "/v3/device/personal/input", body: '{"action":"catalog"}', token: "Bearer synthetic-device" });
    for (const target of denied) for (const method of ["GET", "POST"]) expect(await send(method, target)).toBe(404);
    expect(await send("POST", "/v3/device/personal/artifacts")).toBe(404);
    expect(received).toHaveLength(allowed.length);
  } finally {
    child.kill(); await closed;
    upstream.closeAllConnections(); await new Promise<void>(r => upstream.close(() => r()));
    rmSync(root, { recursive: true, force: true });
  }
}, 25000);
