import { createServer } from "node:https";
import { request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { lanDeviceAllowed } from "./lan-device-policy.mjs";

const port = Number(process.env.OCTO_LAN_TLS_PORT ?? 9443);
const host = process.env.OCTO_LAN_TLS_HOST ?? "192.168.31.132";
const upstream = process.env.OCTO_LAN_TLS_UPSTREAM ?? "http://127.0.0.1:8788";
const certFile = process.env.OCTO_LAN_TLS_CERT;
const keyFile = process.env.OCTO_LAN_TLS_KEY;
if (!certFile || !keyFile || !Number.isInteger(port)) {
  process.stderr.write("需要 OCTO_LAN_TLS_CERT 与 OCTO_LAN_TLS_KEY\n");
  process.exit(2);
}
const server = createServer({ cert: readFileSync(certFile), key: readFileSync(keyFile), minVersion: "TLSv1.2" }, (request, response) => {
  const method = request.method ?? "GET";
  const target = request.url ?? "/";
  if (!lanDeviceAllowed(method, target)) {
    request.resume();
    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" }).end('{"error":"设备入口不支持此请求"}');
    return;
  }
  const forwarded = httpRequest(new URL(target, upstream), { method, headers: { ...request.headers, host: new URL(upstream).host } }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });
  forwarded.on("error", () => {
    if (!response.headersSent) response.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
    response.end('{"error":"项目入口暂时不可用"}');
  });
  request.pipe(forwarded);
});
server.listen(port, host, () => process.stdout.write(`lan-device-tls ${host}:${port} -> ${upstream}\n`));
