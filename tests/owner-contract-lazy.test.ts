import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ownerHttpContractNames, validOwnerHttpContract } from "@anyvia/contracts/browser/owner";
import { loadOwnerHttpValidator } from "@anyvia/contracts/browser/owner-lazy";

const fixtures = JSON.parse(readFileSync("tests/fixtures/owner/valid-responses.json", "utf8")) as Record<string, unknown>;
const groups = JSON.parse(readFileSync("protocol/generated/browser/owner-groups.json", "utf8")) as Record<string, string>;

function mutations(value: unknown): unknown[] {
  const values: unknown[] = [null, [], {}, { success: true }, false, "invalid"];
  function walk(node: unknown, path: (string | number)[]) {
    if (!node || typeof node !== "object") return;
    for (const key of Object.keys(node)) {
      const next = [...path, key];
      for (const replacement of [undefined, null, "invalid-format", -1, {}, []]) {
        const copy = structuredClone(value);
        let target = copy as Record<string, unknown>;
        for (const segment of path) target = target[segment] as Record<string, unknown>;
        if (replacement === undefined) delete target[key]; else target[key] = replacement;
        values.push(copy);
      }
      walk((node as Record<string, unknown>)[key], next);
    }
    const copy = structuredClone(value);
    let target = copy as Record<string, unknown>;
    for (const segment of path) target = target[segment] as Record<string, unknown>;
    if (!Array.isArray(target)) { target.unexpectedContractField = true; values.push(copy); }
  }
  walk(value, []); return values;
}

it("lazy groups cover exactly the public Owner contracts and default startup reads", () => {
  expect(Object.keys(groups).sort()).toEqual([...ownerHttpContractNames].sort());
  expect(Object.keys(fixtures).sort()).toEqual([...ownerHttpContractNames].sort());
  expect(Object.keys(groups).filter(kind => groups[kind] === "startup").sort()).toEqual(["devices", "pairing-attention", "pairings", "personal-spaces", "personal-vault", "personal-workspace-history"]);
});

it.each(ownerHttpContractNames)("%s preserves positive, missing, extra, malformed and nested schema decisions", async kind => {
  const validate = await loadOwnerHttpValidator(kind), positive = fixtures[kind];
  expect(validOwnerHttpContract(kind, positive)).toBe(true);
  expect(validate(positive)).toBe(true);
  let rejected = 0;
  for (const value of mutations(positive)) {
    const before = structuredClone(value), expected = validOwnerHttpContract(kind, value);
    expect(validate(value), JSON.stringify(value)).toBe(expected);
    expect(value).toEqual(before);
    if (!expected) rejected++;
  }
  expect(rejected).toBeGreaterThan(5);
});
