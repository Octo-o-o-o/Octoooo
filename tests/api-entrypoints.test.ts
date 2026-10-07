import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ledger = JSON.parse(readFileSync("docs/api-entrypoints.json", "utf8")) as {
  entries: Array<{ id: string; transport: string; method: string; entry: string; actor: string; authority: string; writes: string[]; sideEffects: string[] }>;
};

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
