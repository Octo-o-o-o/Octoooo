// 签名回调 HTTPS 入口的最小反向代理：只放行 ntfy 签名回调，其余一律 404。
// 只监听 127.0.0.1，由外部 HTTPS 入口（如 Tailscale Funnel 独立端口）指向；签名仍由网关校验。
// 用法：node scripts/callback-proxy.mjs <listen-port> <gateway-origin>
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const CALLBACK_PATH = /^\/v1\/callbacks\/ntfy\/[0-9a-f-]{36}\/[a-f0-9]{64}$/u;

export function callbackPathAllowed(method, target) {
  const url = new URL(target, "http://placeholder");
  return url.search === "" && CALLBACK_PATH.test(url.pathname) && (method === "POST" || method === "OPTIONS");
}

export function startCallbackProxy({ port, upstream, log = () => {} }) {
  const origin = new URL(upstream);
  const server = createServer((request, response) => {
    const method = request.method ?? "GET";
    const target = request.url ?? "/";
    request.resume();
    if (!callbackPathAllowed(method, target)) {
      response.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"not found"}');
      log({ method, status: 404 });
      return;
    }
    const path = new URL(target, "http://placeholder").pathname;
    fetch(new URL(path, origin), {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "POST" ? "{}" : undefined,
      signal: AbortSignal.timeout(5000),
    })
      .then(async (forwarded) => {
        const text = await forwarded.text();
        response.writeHead(forwarded.status, { "Content-Type": forwarded.headers.get("content-type") ?? "application/json" }).end(text);
        log({ method, status: forwarded.status });
      })
      .catch(() => {
        response.writeHead(502).end();
        log({ method, status: 502 });
      });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2]);
  const upstream = process.argv[3];
  if (!Number.isInteger(port) || port < 1 || port > 65535 || upstream === undefined) {
    process.stderr.write("用法: node scripts/callback-proxy.mjs <listen-port> <gateway-origin>\n");
    process.exit(2);
  }
  const log = (entry) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  startCallbackProxy({ port, upstream, log }).then(
    () => log({ ready: true, port, upstream: new URL(upstream).origin }),
    (error) => {
      process.stderr.write(`${String(error)}\n`);
      process.exit(1);
    },
  );
}
