import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { connectorHost } from "@anyvia/connector-api/http";

/** Run in a separate restricted process/container; this module grants no OS sandbox. */
export async function startConnectorHost(instance, connector, options) {
  const token = Buffer.from(options.token ?? "");
  const maxBytes = options.maxBytes ?? 1_048_576, timeoutMs = options.timeoutMs ?? 30_000;
  if (token.length < 32 || token.includes(10) || token.includes(13) || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 4_194_304
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 120_000) throw new Error("Invalid host limits or token");
  const host = connectorHost(instance, connector);
  let closing = false, active = 0;
  const server = createServer({ requestTimeout: timeoutMs, headersTimeout: Math.min(timeoutMs, 10_000), maxHeaderSize: 8192 }, (request, response) => {
    response.setHeader("Content-Type", "application/json"); response.setHeader("Cache-Control", "no-store");
    function send(status, body) { if (!response.destroyed && !response.writableEnded) { response.writeHead(status); response.end(JSON.stringify(body)); } }
    const authorization = request.headers.authorization;
    const supplied = Buffer.from(typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : "");
    if (request.headers.origin !== undefined || supplied.length !== token.length || !timingSafeEqual(token, supplied)) { send(403, { error: "unauthorized" }); request.resume(); return; }
    if (closing || active >= 32) { send(503, { error: "host_unavailable" }); request.resume(); return; }
    if (request.method === "GET" && request.url === "/v1/connector/manifest") { send(200, instance); return; }
    if (request.method !== "POST" || request.url !== "/v1/connector/call") { send(404, { error: "not_found" }); request.resume(); return; }
    if (request.headers["content-type"]?.split(";")[0] !== "application/json" || Number(request.headers["content-length"]) > maxBytes) { send(413, { error: "invalid_body" }); request.resume(); return; }
    active++;
    const timeout = setTimeout(() => { send(504, { error: "delivery_unknown" }); request.resume(); }, timeoutMs);
    void (async () => {
      let size = 0; const chunks = [];
      try {
        for await (const chunk of request) {
          size += chunk.length;
          if (size > maxBytes) { send(413, { error: "body_too_large" }); return; }
          if (response.writableEnded) return;
          chunks.push(chunk);
        }
        if (response.writableEnded) return;
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
        catch { send(400, { error: "invalid_json" }); return; }
        const reply = await host.dispatch(body);
        const encoded = JSON.stringify(reply);
        if (Buffer.byteLength(encoded) > maxBytes) { send(502, { error: "response_too_large_delivery_unknown" }); return; }
        if (!response.destroyed && !response.writableEnded) { response.writeHead(200); response.end(encoded); }
      } catch { send(502, { error: "invocation_unconfirmed" }); }
      finally { clearTimeout(timeout); active--; }
    })();
  });
  server.on("clientError", (_error, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, "127.0.0.1", resolve); });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      closing = true; server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      let timer;
      try { await Promise.race([host.stop(), new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Connector did not stop; terminate the owned host process")), timeoutMs); })]); }
      finally { clearTimeout(timer); }
    },
  };
}
