import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { WebSocket, WebSocketServer } from "ws";
import type { GatewayConfig } from "../config.js";
import { deviceTlsOptions } from "../device-ingress.js";
import { originAllowed } from "./origin.js";

export function createTransport(config: GatewayConfig, sockets: WebSocketServer, callbacks: {
  http: (request: IncomingMessage, response: ServerResponse) => void;
  deviceHttp: (request: IncomingMessage, response: ServerResponse) => void;
  ready: () => boolean;
  deviceSocket: (socket: WebSocket) => void;
}) {
  const server = createServer(callbacks.http);
  const deviceServer = config.deviceIngress ? createTlsServer(deviceTlsOptions(config.deviceIngress, config.host), callbacks.deviceHttp) : null;
  for (const listener of [server, deviceServer]) {
    listener?.on("upgrade", (request, socket, head) => {
      if (!callbacks.ready() || !originAllowed(request, config.allowedOrigins ?? []) ||
        request.url?.split("?")[0] !== "/ws") { socket.destroy(); return; }
      sockets.handleUpgrade(request, socket, head, (webSocket) => {
        if (listener === deviceServer) callbacks.deviceSocket(webSocket);
        sockets.emit("connection", webSocket, request);
      });
    });
  }
  return { server, deviceServer };
}
