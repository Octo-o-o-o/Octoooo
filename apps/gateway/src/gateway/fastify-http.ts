import { httpRoutes } from "./http-routes.js";
import Fastify, { type HTTPMethods, type onRequestHookHandler } from "fastify";
import type { IncomingMessage, ServerResponse, RequestListener, Server } from "node:http";

/** Keep the byte stream and existing rejection semantics while migrating handlers. */
export function fastifyHttp(dispatch: (request: IncomingMessage, response: ServerResponse) => void, serverFactory?: (handler: RequestListener) => Server) {
  const app = Fastify({
    ...(serverFactory ? { serverFactory } : {}),
    logger: false, trustProxy: false, exposeHeadRoutes: false,
    ajv: { customOptions: { coerceTypes: false, useDefaults: false, removeAdditional: false } },
    routerOptions: { querystringParser: () => ({}), onBadUrl: (_path, request, response) => dispatch(request, response),
      onMaxParamLength: (_path, request, response) => dispatch(request, response) },
    frameworkErrors: (_error, request, reply) => { reply.hijack(); dispatch(request.raw, reply.raw); },
  });
  const raw: onRequestHookHandler = (request, reply, done) => { reply.hijack(); dispatch(request.raw, reply.raw); done(); };
  const unreachable = () => { throw new Error("Raw route did not claim request"); };
  const paths = new Map<string, { methods: HTTPMethods[]; useCases: Record<string, string> }>();
  for (const route of httpRoutes) {
    const group = paths.get(route.url) ?? { methods: [], useCases: {} };
    group.methods.push(route.method); group.useCases[route.method] = route.useCase; paths.set(route.url, group);
  }
  for (const [url, group] of paths) {
    app.route({ method: group.methods, url, config: { useCases: group.useCases }, onRequest: raw, handler: unreachable });
  }
  app.all("/*", { onRequest: raw }, unreachable);
  app.setNotFoundHandler((request, reply) => { reply.hijack(); dispatch(request.raw, reply.raw); });
  return { server: app.server, http: (request: IncomingMessage, response: ServerResponse) => app.routing(request, response), ready: async () => { await app.ready(); }, close: async () => { await app.close(); } };
}
