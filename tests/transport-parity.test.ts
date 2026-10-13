import { readFileSync } from "node:fs";
import { presentationRoute } from "../apps/gateway/src/speech/routes.js";
import { httpRoutes } from "../apps/gateway/src/gateway/http-routes.js";
import { EXECUTION_HTTP_OPERATIONS } from "../apps/gateway/src/adapters/host-transport/server.js";
import { expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it("Fastify preserves read/write, raw rejection, CORS and WS pairing semantics", async () => {
  const results: unknown[][] = [];
  for (const transport of ["node", "fastify"] as const) {
    const origin = "https://owned-web.example";
    const f = await r6Gateway(undefined, { transport, allowedOrigins: [origin] });
    try {
      const device = await f.pair("transport-device");
      expect(device.sync.type).toBe("sync");
      const cases: Array<[string, string, string | undefined, Record<string, string>]> = [
        ["/health", "GET", undefined, {}],
        ["/v1/context", "POST", '{"context":"dnd"}', { Authorization: `Bearer ${owner}` }],
        ["/v1/context/", "GET", undefined, { Authorization: `Bearer ${owner}` }],
        ["/v1/owner/devices/%zz/query-grant", "GET", undefined, { Authorization: `Bearer ${owner}` }],
        ["/v1/owner/devices/" + "x".repeat(150) + "/query-grant", "GET", undefined, { Authorization: `Bearer ${owner}` }],
        ["/v2/agent-control/projects", "DELETE", undefined, { Authorization: `Bearer ${owner}` }],
        ["/v2/owner/management/device/%2f", "PUT", '{}', { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "GET", undefined, { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "POST", '{"mode":"focus"}', { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "POST", '{"mode":"focus","extra":true}', { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "POST", '{"mode":true}', { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "POST", '{', { Authorization: `Bearer ${owner}` }],
        ["/v1/context", "POST", ' '.repeat(40000), { Authorization: `Bearer ${owner}` }],
        ["/health", "GET", undefined, { Origin: "https://untrusted.example" }],
        ["/v1/context", "POST", '{}', {}],
        ["/missing%zz", "GET", undefined, {}],
      ];
      const rows: unknown[] = [];
      for (const [path, method, body, headers] of cases) {
        const response = await fetch(f.url + path, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body === undefined ? {} : { body }) });
        const value = await response.json() as Record<string, unknown>;
        delete value.updated_at; delete value.event_id;
        if (value.context && typeof value.context === "object") delete (value.context as Record<string, unknown>).updated_at;
        rows.push({ status: response.status, contentType: response.headers.get("content-type"), nosniff: response.headers.get("x-content-type-options"), body: value });
      }
      for (const [requestOrigin, method, header, status] of [[origin, "PATCH", "authorization,content-type,x-octo-device-id", 204], ["https://untrusted.example", "PATCH", "authorization", 403], [origin, "TRACE", "authorization", 403], [origin, "PATCH", "x-owner-only", 403]] as const) {
        const response = await fetch(f.url + "/v2/presentation/preferences", { method: "OPTIONS", headers: { Origin: requestOrigin, "Access-Control-Request-Method": method, "Access-Control-Request-Headers": header } });
        expect(response.status).toBe(status); rows.push({ status, allowed: response.headers.get("Access-Control-Allow-Methods") });
      }
      results.push(rows);
    } finally { await f.close(); }
  }
  expect(results[1]).toEqual(results[0]);
});


it("registers every inventoried HTTP entry exactly once, including embedded product assets", () => {
  const inventory = JSON.parse(readFileSync(new URL("../docs/api-entrypoints.json", import.meta.url), "utf8")) as { entries: Array<{ transport: string; method: string; entry: string; useCase: string }> };
  const expected = inventory.entries.filter(entry => entry.transport === "HTTP").map(entry => `${entry.method} ${entry.entry} ${entry.useCase}`).sort();
  const actual = [...httpRoutes.map(route => `${route.method} ${route.url} ${route.useCase}`), ...EXECUTION_HTTP_OPERATIONS.map(route => `${route.method} ${route.path} ${route.effect}`)].sort();
  expect(actual).toEqual(expected);
  expect(new Set(actual).size).toBe(actual.length);
});

it("every registered business operation reaches the same explicit public/authentication boundary on both transports", async () => {
  const inventory = JSON.parse(readFileSync(new URL("../docs/api-entrypoints.json", import.meta.url), "utf8")) as {
    entries: Array<{ transport: string; method: string; entry: string; actor: string }>;
  };
  const protectedRoutes = new Set(inventory.entries
    .filter(entry => entry.transport === "HTTP" && entry.actor !== "public" && entry.method !== "OPTIONS" && entry.entry !== "/v1/local/identity")
    .map(entry => `${entry.method} ${entry.entry}`));
  const routes = httpRoutes.filter(route => !route.useCase.startsWith("static."));
  const results: unknown[][] = [];
  for (const transport of ["node", "fastify"] as const) {
    const f = await r6Gateway(undefined, { transport });
    try {
      const before = f.gateway.store.listEvents().length;
      const rows: unknown[] = [];
      for (const route of routes) {
        const values: Record<string, string> = { uuid: "00000000-0000-4000-8000-000000000001", id: "missing-device", code: "000001", signature: "a".repeat(64), hex32: "a".repeat(32), asset: "missing.png" };
        const path = route.url.replace(/:([a-z0-9_]+)/g, (_, key: string) => values[key]!);
        const response = await fetch(f.url + path, { method: route.method,
          headers: { "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0", "Octoooo-Consumption-Version": "1" },
          ...(["POST", "PUT", "PATCH"].includes(route.method) ? { body: "{}" } : {}) });
        // This fixture deliberately leaves MCP disabled. Configured OAuth and SDK boundaries
        // are exercised on both real transports by T04.708/T04.790; disabled routes expose nothing.
        if (route.useCase.startsWith("mcp.")) {
          if (route.method === "OPTIONS") {
            expect(response.status).toBe(403);
            expect(await response.text()).toBe("");
            rows.push({ entry: `${route.method} ${route.url}`, status: 403, body: "" });
          } else {
            expect(response.status).toBe(404);
            const body = await response.json();
            expect(body).toEqual({ error: "未找到接口" });
            rows.push({ entry: `${route.method} ${route.url}`, status: 404, body });
          }
          continue;
        }
        const body = await response.json() as { error?: string; status?: string };
        expect(body.error, `${route.method} ${route.url}`).not.toBe("未找到接口");
        if (route.useCase === "health.readiness") expect(response.status).toBe(200);
        else if (route.useCase === "health.desktopInstanceProof") expect(response.status).toBe(400);
        else if (protectedRoutes.has(`${route.method} ${route.url}`)) {
          expect([401, 403], `${route.method} ${route.url}: ${JSON.stringify(body)}`).toContain(response.status);
          if (path.startsWith("/v2/presentation/") || path.startsWith("/v2/owner/presentation/")) expect(presentationRoute(route.method, path)).not.toBeNull();
        }
        else expect([400, 401, 403], `${route.method} ${route.url}: ${JSON.stringify(body)}`).toContain(response.status);
        rows.push({ entry: `${route.method} ${route.url}`, status: response.status, body });
      }
      expect(rows).toHaveLength(routes.length);
      expect(f.gateway.store.listEvents()).toHaveLength(before); expect(f.gateway.store.listDevices()).toEqual([]);
      results.push(rows);
    } finally { await f.close(); }
  }
  expect(results[1]).toEqual(results[0]);
});
