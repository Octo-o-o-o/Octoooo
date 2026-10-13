import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { sourceHost } from "@anyvia/connector-api/source-http";

/** Separate-process example. Deploy with a restricted OS account/container and only provider read credentials. */
export async function startSourceHost(instance, sample, options) {
  const token = Buffer.from(options.token ?? ""), timeoutMs = options.timeoutMs ?? 15_000, maxBytes = options.maxBytes ?? 1_048_576;
  if (token.length < 32 || token.includes(10) || token.includes(13) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 120_000
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 4_194_304) throw new Error("Invalid source host configuration");
  const host = sourceHost(instance, sample); let closing = false;
  const server = createServer({ headersTimeout: 10_000, requestTimeout: timeoutMs, maxHeaderSize: 8192 }, (request, response) => {
    const send = (status, body) => { if (!response.destroyed && !response.writableEnded) { response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); response.end(JSON.stringify(body)); } };
    const supplied = Buffer.from(request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : "");
    if (request.headers.origin !== undefined || supplied.length !== token.length || !timingSafeEqual(supplied, token)) { send(403, { error: "unauthorized" }); request.resume(); return; }
    if (closing) { send(503, { error: "stopping" }); request.resume(); return; }
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method !== "GET" || url.pathname !== "/v1/source/snapshot" || [...url.searchParams.keys()].some(key => key !== "requestId") || url.searchParams.getAll("requestId").length !== 1) { send(404, { error: "not_found" }); request.resume(); return; }
    const controller = new AbortController();
    response.once("close", () => controller.abort());
    const timer = setTimeout(() => { controller.abort(); send(504, { error: "sample_timeout" }); }, timeoutMs);
    void host.snapshot(url.searchParams.get("requestId"), controller.signal).then(reply => {
      if (Buffer.byteLength(JSON.stringify(reply)) > maxBytes) send(502, { error: "response_too_large" }); else send(200, reply);
    }).catch(() => send(502, { error: "sample_failed" })).finally(() => clearTimeout(timer));
  });
  server.on("clientError", (_error, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, "127.0.0.1", resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, async close() {
    closing = true; server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    let timer;
    try { await Promise.race([host.stop(), new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Source provider ignored cancellation; terminate the owned host process")), timeoutMs); })]); }
    finally { clearTimeout(timer); }
  } };
}
