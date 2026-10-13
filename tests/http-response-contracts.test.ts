import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as node from "@anyvia/contracts/r6";
import * as browser from "@anyvia/contracts/browser/r6";

it("executes every Device HTTP golden vector through Node and the standalone browser export", () => {
  const vectors = JSON.parse(readFileSync(new URL("./fixtures/architecture/http-responses.json", import.meta.url), "utf8")) as Array<{ contract: node.DeviceHttpContract; valid: boolean; value: unknown }>;
  expect([...new Set(vectors.map(vector => vector.contract))].sort()).toEqual([...node.deviceHttpContractNames].sort());
  for (const api of [node, browser]) {
    for (const vector of vectors) expect(api.validDeviceHttpContract(vector.contract, vector.value), vector.contract).toBe(vector.valid);
    for (const kind of ["catalog", "queue", "message"] as const) expect(api.validAgentInputContract(kind, {})).toBe(false);
  }
});
