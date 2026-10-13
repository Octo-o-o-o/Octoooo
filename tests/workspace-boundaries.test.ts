import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertAcyclic, assertModuleEdge, checkWorkspaces, importSpecifiers } from "../scripts/workspace-boundaries.js";

describe("workspace dependency counterexamples", () => {
  it("recognizes imports hidden behind re-exports, type imports and dynamic imports", () => {
    expect(importSpecifiers('export * from "one"; import type { X } from "two"; const x = import("three");', "sample.ts")).toEqual(["one", "two", "three"]);
    expect(() => importSpecifiers("const x = import(name)", "sample.ts")).toThrow(/Computed import/);
  });
  it("rejects a dependency cycle", () => {
    expect(() => assertAcyclic(new Map([["client", new Set(["contracts"])], ["contracts", new Set(["client"])]]))).toThrow(/cycle/);
  });
  it.each([
    ['import "../../../apps/gateway/src/store.js";', /Cross-package/],
    ['export * from "@anyvia/gateway";', /Forbidden package/],
    ['const read = import("node:fs");', /Host dependency/],
    ['import "@anyvia/contracts/src/private.js";', /Unexported/],
    ['import "@anyvia/contracts/browser/owner";', /Owner contract/],
    ['import "@anyvia/contracts/owner";', /Owner contract/],
    ['import "undeclared-alias";', /Undeclared/],
    ['export * from "./index.js";', /Dependency cycle/],
  ])("rejects actual invalid consumer source: %s", (source, error) => {
    const root = mkdtempSync(join(tmpdir(), "anyvia-boundaries-"));
    try {
      for (const [path, name] of [["protocol", "contracts"], ["packages/client", "client"], ["packages/connector-api", "connector-api"], ["apps/gateway", "gateway"], ["apps/web", "web"], ["apps/agent-host", "agent-host"]]) {
        mkdirSync(join(root, path!, "src"), { recursive: true });
        writeFileSync(join(root, path!, "package.json"), JSON.stringify({ name: `@anyvia/${name}`, dependencies: { "@anyvia/contracts": "workspace:*" }, exports: { ".": "./dist/index.js" } }));
      }
      writeFileSync(join(root, "protocol/browser.ts"), "export {};");
      writeFileSync(join(root, "packages/client/src/index.ts"), source);
      expect(() => checkWorkspaces(root)).toThrow(error);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("Gateway core layer counterexamples", () => {
  it.each(["better-sqlite3", "fastify", "node:http", "node:child_process"])("rejects infrastructure %s", specifier => {
    expect(() => assertModuleEdge("/gateway/modules/input/application/service.ts", specifier)).toThrow(/infrastructure/);
  });
  it("enforces core layers for Windows paths", () => {
    expect(() => assertModuleEdge("C:\\gateway\\modules\\input\\domain\\state.ts", "../application/usecase.js", "C:\\gateway\\modules\\input\\application\\usecase.ts")).toThrow(/Inner layer/);
    expect(() => assertModuleEdge("C:\\gateway\\modules\\input\\application\\service.ts", "node:fs")).toThrow(/infrastructure/);
  });
  it("rejects direct adapters and inverse domain dependencies", () => {
    expect(() => assertModuleEdge("/gateway/modules/input/application/service.ts", "../../adapter.js", "/gateway/adapters/sqlite.js")).toThrow(/adapter/);
    expect(() => assertModuleEdge("/gateway/modules/input/domain/state.ts", "../application/usecase.js", "/gateway/modules/input/application/usecase.js")).toThrow(/Inner layer/);
  });
});
