import type { IncomingMessage, ServerResponse } from "node:http";
import { DELIVERY_UUID, SourceDeliveryError, SOURCE_DELIVERY_PROTOCOL, strictSourceJson, validateSourceDelivery } from "@anyvia/contracts/source-delivery";
import { sourceDeliveryIdentity, type SourceDeliveryConfig } from "../adapters/source-delivery/config.js";
import type { SourceDeliveryService } from "../modules/source-delivery/application/service.js";
export function sourceDeliveryPath(path: string): boolean { return path.startsWith("/v2/source-deliveries"); }
function scope(request: IncomingMessage): void {
  const { remoteAddress: peer, localAddress: local, localPort: port } = request.socket;
  const literal = local === "127.0.0.1" ? "127.0.0.1" : local === "::1" ? "[::1]" : null;
  const peers = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  if (!literal || !peer || !peers.includes(peer) || request.headers.host !== `${literal}:${port}` || request.headers.origin !== undefined) throw new SourceDeliveryError("scope_denied");
  for (const name of ["host", "authorization", "anyvia-receiver-epoch", "content-type", "content-encoding"]) {
    if (request.rawHeaders.filter((_, i) => i % 2 === 0 && request.rawHeaders[i]?.toLowerCase() === name).length > 1) throw new SourceDeliveryError("invalid_request");
  }
}
async function bytes(request: IncomingMessage): Promise<Buffer> {
  const size = Number(request.headers["content-length"] ?? 0);
  if (size > 65536) throw new SourceDeliveryError("payload_too_large");
  const chunks: Buffer[] = []; let length = 0;
  // Do not destroy the socket on an over-limit stream: return the contract error.
  return await new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); request.resume(); reject(new SourceDeliveryError("temporarily_unavailable")); }, 5000);
    const cleanup = () => { clearTimeout(timer); request.off("data", data); request.off("end", end); request.off("error", error); request.off("aborted", error); };
    const data = (chunk: Buffer) => { length += chunk.length; if (length > 65536) { cleanup(); request.resume(); reject(new SourceDeliveryError("payload_too_large")); } else chunks.push(chunk); };
    const end = () => { cleanup(); resolve(Buffer.concat(chunks)); };
    const error = () => { cleanup(); reject(new SourceDeliveryError("temporarily_unavailable")); };
    request.on("data", data); request.once("end", end); request.once("error", error); request.once("aborted", error);
  });
}
export async function sourceDeliveryHttp(request: IncomingMessage, response: ServerResponse, config: SourceDeliveryConfig | undefined, service: SourceDeliveryService | null): Promise<void> {
  response.setHeader("Cache-Control", "no-store"); response.setHeader("Content-Type", "application/json; charset=utf-8"); response.setHeader("X-Content-Type-Options", "nosniff");
  try {
    scope(request);
    if (!request.headers.authorization) throw new SourceDeliveryError("authentication_failed");
    if (!config || !service) throw new SourceDeliveryError("temporarily_unavailable");
    const source = sourceDeliveryIdentity(config, request.headers.authorization);
    const epoch = request.headers["anyvia-receiver-epoch"];
    if (typeof epoch !== "string" || !DELIVERY_UUID.test(epoch)) throw new SourceDeliveryError("invalid_request");
    service.check(source, epoch);
    const match = /^\/v2\/source-deliveries\/([^/?]+)$/u.exec(request.url ?? "");
    if (!match || !DELIVERY_UUID.test(match[1]!)) throw new SourceDeliveryError("invalid_request");
    const id = match[1]!;
    if (request.method === "GET") {
      if (request.headers["transfer-encoding"] !== undefined || Number(request.headers["content-length"] ?? 0) !== 0) throw new SourceDeliveryError("invalid_request");
      response.statusCode = 200; response.end(JSON.stringify(service.get(source, epoch, id))); return;
    }
    if (request.method !== "PUT") throw new SourceDeliveryError("invalid_request");
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(String(request.headers["content-type"] ?? "")) || request.headers["content-encoding"] !== undefined) throw new SourceDeliveryError("unsupported_media_type");
    const body = validateSourceDelivery(strictSourceJson(await bytes(request)));
    const result = service.accept(source, epoch, id, body);
    response.statusCode = result.status; response.end(JSON.stringify(result.receipt));
    void service.pump().catch(() => {});
  } catch (error) {
    const failure = error instanceof SourceDeliveryError ? error : new SourceDeliveryError("temporarily_unavailable");
    response.statusCode = failure.status; response.end(JSON.stringify({ protocol: SOURCE_DELIVERY_PROTOCOL, code: failure.code }));
    request.resume();
  }
}
