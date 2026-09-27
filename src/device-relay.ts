import { pathToFileURL } from "node:url";
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { callbackPathAllowed } from "../scripts/callback-proxy.mjs";
import { deviceHttpAllowed, deviceSocketAllowed } from "./device-ingress.js";

/**
 * 设备入口中继：由 owner 控制的 HTTPS 入口（如 Tailscale Funnel）指向本机。
 * 只转发设备查询/读态 HTTP、项目提问 HTTP、文本助手 turns/confirmations、项目转写 WS 与 ntfy 签名回调。
 * owner/source/test-inbox/事件写入、旧助手 audio.begin 与 owner 控制面仍不经此入口。鉴权仍由网关完成。
 */
export interface DeviceRelayOptions {
  port: number;
  upstream: string;
  log?: (entry: Record<string, unknown>) => void;
}

const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "host"]);

export function relayHttpAllowed(method: string, target: string): boolean {
  return deviceHttpAllowed(method, target) || callbackPathAllowed(method, target);
}

function forwardHeaders(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(name) || name.startsWith("x-forwarded-")) continue;
    result[name] = value;
  }
  return result;
}

export function startDeviceRelay({ port, upstream, log = () => {} }: DeviceRelayOptions): Promise<Server> {
  const origin = new URL(upstream);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  const server = createServer((request, response) => {
    const method = request.method ?? "GET";
    const target = request.url ?? "/";
    if (!relayHttpAllowed(method, target)) {
      request.resume();
      response.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"设备入口不支持此请求"}');
      log({ kind: "http", method, status: 404 });
      return;
    }
    if (target.split('?')[0] === '/v1/assistant/status' && typeof request.headers['x-octo-device-id'] !== 'string') {
      request.resume();
      response.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"设备认证失败"}');
      return;
    }
    const forwarded = httpRequest(new URL(target, origin), { method, headers: forwardHeaders(request.headers) }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, forwardHeaders(upstreamResponse.headers));
      upstreamResponse.pipe(response);
      log({ kind: "http", method, status: upstreamResponse.statusCode ?? 502 });
    });
    forwarded.setTimeout(10_000, () => forwarded.destroy(new Error("upstream timeout")));
    forwarded.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(forwarded);
  });
  server.on("upgrade", (request, socket, head) => {
    if (new URL(request.url ?? "/", "http://placeholder").pathname !== "/ws") {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => {
      const wsOrigin = new URL("/ws", origin);
      if (new URL(request.url ?? "/", "http://placeholder").searchParams.get("consumption") === "1") wsOrigin.searchParams.set("consumption", "1");
      wsOrigin.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
      const upstreamSocket = new WebSocket(wsOrigin, { maxPayload: 1024 * 1024 });
      const pending: Array<{ data: RawData; binary: boolean }> = [];
      const closeBoth = () => { client.terminate(); upstreamSocket.terminate(); };
      upstreamSocket.on("open", () => { for (const message of pending.splice(0)) upstreamSocket.send(message.data, { binary: message.binary }); });
      upstreamSocket.on("message", (data: RawData, isBinary) => { if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary }); });
      upstreamSocket.on("close", closeBoth);
      upstreamSocket.on("error", closeBoth);
      client.on("close", closeBoth);
      client.on("error", closeBoth);
      client.on("message", (data: RawData, isBinary) => {
        // 与网关一致：文本帧与二进制帧都按 UTF-8 JSON 解析（iOS URLSessionWebSocketTask 以 .data 发送）。
        let type: unknown;
        try { type = (JSON.parse(data.toString()) as { type?: unknown }).type; } catch { type = undefined; }
        if (typeof type !== "string" || !deviceSocketAllowed(type)) {
          client.send(JSON.stringify({ type: "error", error: "设备入口仅支持查询与读态" }));
          log({ kind: "ws", status: "rejected", type: typeof type === "string" ? type.slice(0, 40) : null, binary: isBinary });
          return;
        }
        if (upstreamSocket.readyState === WebSocket.OPEN) upstreamSocket.send(data, { binary: isBinary });
        else pending.push({ data, binary: isBinary });
      });
      log({ kind: "ws", status: "open" });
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
    process.stderr.write("用法: node --import tsx src/device-relay.ts <listen-port> <gateway-origin>\n");
    process.exit(2);
  }
  const log = (entry: Record<string, unknown>) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  startDeviceRelay({ port, upstream, log }).then(
    () => log({ ready: true, port, upstream: new URL(upstream).origin }),
    (error: unknown) => { process.stderr.write(`${String(error)}\n`); process.exit(1); },
  );
}
