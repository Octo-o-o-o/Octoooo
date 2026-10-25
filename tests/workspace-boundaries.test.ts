import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertAcyclic, assertModuleEdge, checkWorkspaces, importSpecifiers, importDependencies } from "../scripts/workspace-boundaries.js";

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
  it.each([
    ['import type { IntegrationOperationHandle } from "@anyvia/connector-api/integration";', true],
    ['import { type IntegrationOperationHandle } from "@anyvia/connector-api/integration";', true],
    ['export type { IntegrationOperationHandle } from "@anyvia/connector-api/integration";', true],
    ['import { IntegrationOperationHandle } from "@anyvia/connector-api/integration";', false],
    ['import { type IntegrationOperationHandle, runtime } from "@anyvia/connector-api/integration";', false],
    ['export * from "@anyvia/connector-api/integration";', false],
    ['const value = import("@anyvia/connector-api/integration");', false],
    ['const value = require("@anyvia/connector-api/integration");', false],
    ['import runtime = require("@anyvia/connector-api/integration");', false],
    ['import type types = require("@anyvia/connector-api/integration");', true],
    ['import runtime = require("node:fs");', false],
  ])("permits only erased public connector dependencies: %s", (source, accepted) => {
    const edges = importDependencies(source, "sample.ts");
    expect(edges).toHaveLength(1);
    for (const edge of edges) {
      const check = () => assertModuleEdge("/gateway/modules/input/application/service.ts", edge.specifier, undefined, edge.typeOnly);
      if (accepted) expect(check).not.toThrow(); else expect(check).toThrow(/infrastructure/);
    }
  });
  it("does not admit arbitrary connector subpaths even as types", () => {
    expect(() => assertModuleEdge("/gateway/modules/input/ports/service.ts", "@anyvia/connector-api/private", undefined, true)).toThrow(/infrastructure/);
  });
  it.each(["better-sqlite3", "fastify", "node:http", "node:https", "node:http2", "node:child_process", "node:fs", "node:fs/promises", "node:net", "node:tls", "node:dgram", "node:sqlite", "node:module", "node:worker_threads", "node:vm", "fs", "fs/promises", "net", "module", "node:crypto/private", "node:perf_hooks/private"])("rejects infrastructure %s", specifier => {
    expect(() => assertModuleEdge("/gateway/modules/input/application/service.ts", specifier)).toThrow(/infrastructure/);
  });
  it.each(["domain", "application", "ports", "shared"])("retains explicit capabilities in %s", layer => {
    for (const specifier of ["node:crypto", "node:perf_hooks", "@anyvia/contracts", "@anyvia/contracts/types", "@anyvia/connector-api"]) {
      expect(() => assertModuleEdge(`/gateway/modules/input/${layer}/service.ts`, specifier)).not.toThrow();
    }
  });
  it.each(['import "node:fs/promises";', 'export * from "node:net";', 'const transport = import("node:tls");', 'const loader = require("node:module");'])("rejects alternate import syntax: %s", source => {
    const specifiers = importSpecifiers(source, "sample.ts");
    expect(specifiers).toHaveLength(1);
    for (const specifier of specifiers) {
      expect(() => assertModuleEdge("/gateway/modules/input/application/service.ts", specifier)).toThrow(/infrastructure/);
    }
  });
  it("keeps infrastructure available to adapters", () => {
    expect(() => assertModuleEdge("/gateway/adapters/storage.ts", "node:fs/promises")).not.toThrow();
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
