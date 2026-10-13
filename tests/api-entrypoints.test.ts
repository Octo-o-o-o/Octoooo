import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { presentationRoute } from "../apps/gateway/src/speech/routes.js";
import { r6Gateway } from "./helpers/r6-gateway.js";

const ledger = JSON.parse(readFileSync("docs/api-entrypoints.json", "utf8")) as {
  entries: Array<{ id: string; transport: string; method: string; entry: string; actor: string; authority: string; writes: string[]; sideEffects: string[] }>;
};
function sample(path: string): string {
  const values: Record<string, string> = { uuid: "11111111-1111-4111-8111-111111111111", hex32: "a".repeat(32), id: "ledger-device", code: "123456", signature: "a".repeat(64), asset: "poster.png" };
  return path.replace(/:([a-z0-9]+)/g, (_, key: string) => { if (!values[key]) throw new Error(`Unknown route parameter ${key}`); return values[key]; });
}

it("entry ledger has real authorities, unique entries and all inbound WS branches", () => {
  expect(new Set(ledger.entries.map(entry => entry.id)).size).toBe(ledger.entries.length);
  expect(new Set(ledger.entries.map(entry => `${entry.transport} ${entry.method} ${entry.entry}`)).size).toBe(ledger.entries.length);
  for (const entry of ledger.entries) {
    expect(existsSync(entry.authority), `${entry.id}: ${entry.authority}`).toBe(true);
    expect(entry.actor.length).toBeGreaterThan(0);
    expect(Array.isArray(entry.writes)).toBe(true);
    expect(entry.sideEffects.length).toBeGreaterThan(0);
  }
  const source = readFileSync("apps/gateway/src/gateway/protocol-adapter.ts", "utf8");
  const actual = [...source.matchAll(/(?<![\w.])type === "([a-z.-]+)"/g)].map(match => match[1]).filter(type => type !== "assistant.action_result" && type !== "hello");
  expect(ledger.entries.filter(entry => entry.transport === "WS").map(entry => entry.entry).sort()).toEqual([...new Set(actual)].sort());
  const cli = readFileSync("apps/gateway/src/cli.ts", "utf8");
  for (const match of cli.matchAll(/"([a-z-]+-(?:hook|event))": \{ sourceId:/g)) {
    expect(ledger.entries.some(entry => entry.transport === "CLI" && entry.entry === `observe ${match[1]}`)).toBe(true);
  }
});

it("every indexed protected HTTP route rejects anonymous access before any business action", { timeout: 30_000 }, async () => {
  const gateway = await r6Gateway();
  try {
    for (const entry of ledger.entries.filter(entry => entry.transport === "HTTP" && entry.actor !== "public" && entry.method !== "OPTIONS" && entry.entry !== "/v1/local/identity")) {
      const path = sample(entry.entry);
      const response = await fetch(gateway.url + path, { method: entry.method, headers: { "Content-Type": "application/json", "Octoooo-Consumption-Version": "1", "Octoooo-Protocol-Version": "1.1.0" }, ...(["POST", "PUT", "PATCH"].includes(entry.method) ? { body: "{}" } : {}) });
      expect([401, 403], `${entry.id} ${entry.method} ${path}: ${response.status} ${await response.text()}`).toContain(response.status);
      if (path.startsWith("/v2/presentation/") || path.startsWith("/v2/owner/presentation/")) expect(presentationRoute(entry.method, path), entry.id).not.toBeNull();
    }
  } finally { await gateway.close(); }
});
