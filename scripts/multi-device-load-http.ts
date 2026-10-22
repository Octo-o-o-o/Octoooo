import { request, type Agent } from "node:https";

/** Local synthetic traffic only. A timeout retains its original request ID in
 * the caller; this function never retries a possibly committed side effect. */
export function loadRequest<T>(origin: string, tenant: string, path: string, agent: Agent, method = "GET", value?: unknown, timeoutMs = 15000): Promise<T> {
  if (!/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)) return Promise.reject(Object.assign(new Error("local_endpoint_required"), { code: "LOAD_ENDPOINT_INVALID" }));
  return new Promise((resolve, reject) => {
    const bytes = value === undefined ? null : Buffer.from(JSON.stringify(value));
    const req = request(`${origin}/v1/execution/${path}`, { method, agent, headers: { cookie: "__Host-anyvia-session=load-cookie", "x-anyvia-tenant": tenant, "x-anyvia-csrf": "load-csrf", origin, ...(bytes ? { "content-type": "application/json", "content-length": String(bytes.length) } : {}) } }, response => {
      const chunks: Buffer[] = []; let size = 0;
      response.on("data", chunk => { size += chunk.length; if (size > 16 * 1024 * 1024) req.destroy(Object.assign(new Error("response_bound"), { code: "LOAD_RESPONSE_OVERFLOW" })); else chunks.push(Buffer.from(chunk)); });
      response.on("aborted", () => reject(Object.assign(new Error("response_aborted"), { code: "LOAD_RESPONSE_ABORTED" })));
      response.on("error", reject);
      response.on("end", () => {
        let data: T & { error?: unknown };
        try { data = JSON.parse(Buffer.concat(chunks).toString()); }
        catch { reject(Object.assign(new Error("invalid_response"), { code: "LOAD_RESPONSE_INVALID" })); return; }
        if ((response.statusCode ?? 500) >= 400) reject(Object.assign(new Error("load_request_rejected"), { code: typeof data?.error === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(data.error) ? data.error : "UNKNOWN_ERROR", rejected: (response.statusCode ?? 500) < 500 }));
        else resolve(data);
      });
    });
    // Absolute request deadline also covers waiting for an Agent socket. Keep
    // the original 15s bound; no transport-level side-effect retry is possible.
    const timer = setTimeout(() => req.destroy(Object.assign(new Error("load_request_timeout"), { code: "LOAD_REQUEST_TIMEOUT" })), timeoutMs);
    req.once("close", () => clearTimeout(timer)); req.on("error", reject); req.end(bytes);
  });
}
