import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Agent, request } from "node:https";
import { loadProjection, type ProjectionState } from "../apps/web/src/execution/projection.js";

// Diagnostic control only: exercise the product's real projection loader and
// per-request server authorization without Chromium's process/memory cost.
// This process never emits a Paint observation or an acceptance PASS.
const path = process.argv[2]!;
if (!path || statSync(path).mode & 0o077) throw new Error("Private HTTP Surface configuration required");
const config = JSON.parse(readFileSync(path, "utf8")) as { origins: string[]; tenants: string[]; ca: string };
if (!config.origins.length || config.origins.some(origin => !/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(origin))) throw new Error("HTTP Surface diagnostic requires local endpoints");
const agent = new Agent({ keepAlive: true, maxSockets: 128, ca: Buffer.from(config.ca, "base64") });
const states = new Map<string, ProjectionState>(), work = new Set<Promise<void>>(), timers: NodeJS.Timeout[] = [];
const requests: Record<string, number> = {}, failures: Record<string, number> = {};
let stopping = false, responseBytes = 0, refreshes = 0;
const api = <T>(tenant: string, path: string, payload?: unknown): Promise<T> => new Promise((resolve, reject) => {
  const origin = config.origins[config.tenants.indexOf(tenant) % config.origins.length]!, body = payload === undefined ? null : Buffer.from(JSON.stringify(payload));
  const kind = path.split("?")[0]!.replace(/snapshots\/[^/]+\/pages\/\d+/, "snapshots/pages"); requests[kind] = (requests[kind] ?? 0) + 1;
  const req = request(origin + "/v1/execution/" + path, { method: body ? "POST" : "GET", agent, headers: { cookie: "__Host-anyvia-session=load-cookie", "x-anyvia-tenant": tenant, ...(body ? { "content-type": "application/json", "content-length": String(body.length), "x-anyvia-csrf": "load-csrf", origin } : {}) } }, response => {
    const chunks: Buffer[] = [];
    response.on("data", bytes => { chunks.push(Buffer.from(bytes)); });
    response.on("end", () => { try { const bytes = Buffer.concat(chunks); responseBytes += bytes.length; const value = JSON.parse(bytes.toString()); if ((response.statusCode ?? 500) >= 400) throw Object.assign(new Error(String(value.error ?? "request_failed")), { code: value.error }); resolve(value); } catch (error) { reject(error); } });
  });
  req.setTimeout(15000, () => req.destroy(new Error("http_surface_request_timeout"))); req.on("error", reject); req.end(body);
});
async function refresh(tenant: string): Promise<void> {
  const prior = states.get(tenant) ?? null; let combined = false;
  const next = await loadProjection(<T>(path: string, body?: unknown): Promise<T> => {
    if (body === undefined && path.startsWith("delta?")) {
      return api<{ delta?: T }>(tenant, "view?" + path.slice(6) + "&directory=profiles").then(value => { if (!value.delta) throw new Error("CURSOR_EXPIRED"); combined = true; return value.delta; });
    }
    return api<T>(tenant, path, body);
  }, prior, false);
  if (!combined || prior?.generation !== next.generation || prior.authority !== next.authority) await api(tenant, "view?directory=profiles");
  states.set(tenant, next); refreshes++;
}
async function stop(): Promise<void> {
  if (stopping) return; stopping = true; timers.forEach(clearInterval); await Promise.allSettled(work);
  writeFileSync(join(dirname(path), "http-surface-runtime.json"), JSON.stringify({ status: "OBSERVATION_ONLY", browser_paint: "NOT_RUN", tenants: states.size, refreshes, requests, response_bytes: responseBytes, projected_item_counts: config.tenants.map(tenant => states.get(tenant)?.items.length ?? 0), failures, polling_ms: 1000, authorization: "actual server session/RLS/clock/disclosure on every request; original product projection loader" }, null, 2), { mode: 0o600 });
  agent.destroy(); process.send?.({ type: "stopped", ok: Object.keys(failures).length === 0, samples: 0 }); process.disconnect?.();
}
async function main(): Promise<void> {
  for (let index = 0; index < config.tenants.length; index += 4) {
    await Promise.all(config.tenants.slice(index, index + 4).map(async tenant => {
      await api(tenant, "session"); await refresh(tenant); let busy = false;
      const timer = setInterval(() => {
        if (stopping || busy) return; busy = true;
        const pending = refresh(tenant).catch(error => { const code = String((error as { code?: unknown }).code ?? (error as Error).name ?? "unknown"); failures[code] = (failures[code] ?? 0) + 1; process.send?.({ type: "failure", code }); }).finally(() => { busy = false; work.delete(pending); }); work.add(pending);
      }, 1000);
      timer.unref(); timers.push(timer);
    }));
  }
  process.on("message", message => { if ((message as { kind?: string }).kind === "stop") void stop(); });
  process.once("SIGTERM", () => { void stop(); }); process.once("disconnect", () => { void stop(); });
  process.send?.({ type: "ready" });
}
void main().catch(() => { process.send?.({ type: "failed" }); timers.forEach(clearInterval); agent.destroy(); process.exitCode = 1; });
