import type { IncomingMessage, ServerResponse } from "node:http";

export function originAllowed(request: IncomingMessage, allowed: readonly string[]): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true; // Native clients still authenticate with their device identity.
  const scheme = (request.socket as { encrypted?: boolean }).encrypted ? "https" : "http";
  return origin === `${scheme}://${request.headers.host}` || allowed.includes(origin);
}

export function applyCors(request: IncomingMessage, response: ServerResponse, allowed: readonly string[]): boolean {
  const origin = request.headers.origin;
  if (!originAllowed(request, allowed)) {
    response.writeHead(403, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: "Origin is not allowed" })); return true;
  }
  if (origin) {
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Expose-Headers", "Octoooo-Protocol-Version, Octoooo-Consumption-Version");
  }
  if (request.method !== "OPTIONS") return false;
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
  const headers = ["authorization", "content-type", "x-octo-device-id", "octoooo-protocol-version", "octoooo-consumption-version", "x-anyvia-personal-boundary"];
  const requested = String(request.headers["access-control-request-headers"] ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!origin || !methods.includes(String(request.headers["access-control-request-method"])) || requested.some((h) => !headers.includes(h))) {
    response.writeHead(403); response.end(); return true;
  }
  response.setHeader("Access-Control-Allow-Methods", methods.join(", "));
  response.setHeader("Access-Control-Allow-Headers", headers.join(", "));
  response.writeHead(204); response.end(); return true;
}
