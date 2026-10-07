import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ledger = JSON.parse(readFileSync("docs/api-entrypoints.json", "utf8")) as {
  entries: Array<{ id: string; transport: string; method: string; entry: string; actor: string; authority: string; writes: string[]; sideEffects: string[] }>;
};

it("entry ledger has real authorities, unique entries and actor metadata", () => {
  expect(new Set(ledger.entries.map(entry => entry.id)).size).toBe(ledger.entries.length);
  expect(new Set(ledger.entries.map(entry => `${entry.transport} ${entry.method} ${entry.entry}`)).size).toBe(ledger.entries.length);
  for (const entry of ledger.entries) {
    expect(existsSync(entry.authority), `${entry.id}: ${entry.authority}`).toBe(true);
    expect(entry.actor.length).toBeGreaterThan(0);
    expect(Array.isArray(entry.writes)).toBe(true);
    expect(entry.sideEffects.length).toBeGreaterThan(0);
  }
});
