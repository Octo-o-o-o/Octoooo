import { fastifyHttp } from "./fastify-http.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { WebSocket, WebSocketServer } from "ws";
import type { GatewayConfig } from "../config.js";
import { deviceTlsOptions } from "../device-ingress.js";
import { webSocketOriginAllowed } from "./origin.js";

export function createTransport(config: GatewayConfig, sockets: WebSocketServer, callbacks: {
  http: (request: IncomingMessage, response: ServerResponse) => void;
  deviceHttp: (request: IncomingMessage, response: ServerResponse) => void;
  ready: () => boolean;
  deviceSocket: (socket: WebSocket) => void;
}, mode: "node" | "fastify" = "fastify") {
  const framework = mode === "fastify" ? fastifyHttp(callbacks.http) : null;
  const server = framework?.server ?? createServer(callbacks.http);
  const tls = config.deviceIngress ? deviceTlsOptions(config.deviceIngress, config.host) : null;
  const deviceFramework = tls && mode === "fastify" ? fastifyHttp(callbacks.deviceHttp, handler => createTlsServer(tls, handler)) : null;
  const deviceServer = deviceFramework?.server ?? (tls ? createTlsServer(tls, callbacks.deviceHttp) : null);
  for (const listener of [server, deviceServer]) {
    listener?.on("upgrade", (request, socket, head) => {
      if (!callbacks.ready() || !webSocketOriginAllowed(request, config.allowedOrigins ?? []) ||
        request.url?.split("?")[0] !== "/ws") { socket.destroy(); return; }
      sockets.handleUpgrade(request, socket, head, (webSocket) => {
        if (listener === deviceServer) callbacks.deviceSocket(webSocket);
        sockets.emit("connection", webSocket, request);
      });
    });
  }
  return { server, deviceServer, http: framework?.http ?? callbacks.http,
    ready: async () => { await framework?.ready(); await deviceFramework?.ready(); },
    close: async () => {
      const results = await Promise.allSettled([framework?.close(), deviceFramework?.close()]);
      const errors = results.flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
      if (errors.length) throw new AggregateError(errors, "HTTP transports failed to close");
    },
  };
}
