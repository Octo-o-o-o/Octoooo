import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import tseslint from "typescript-eslint";

const roots = ["protocol", "packages/client", "packages/connector-api", "apps/gateway", "apps/web", "apps/agent-host"];
// Exact capabilities used by core modules. New builtins require boundary review;
// prefixes would also admit filesystem/network subpaths and module loaders.
const coreBuiltins = new Set(["node:crypto", "node:perf_hooks"]);
const allowed: Record<string, readonly string[]> = {
  "@anyvia/agent-host": ["@anyvia/contracts", "@anyvia/connector-api"], "@anyvia/contracts": [], "@anyvia/client": ["@anyvia/contracts"], "@anyvia/connector-api": ["@anyvia/contracts"],
  "@anyvia/gateway": ["@anyvia/contracts", "@anyvia/client", "@anyvia/connector-api"], "@anyvia/web": ["@anyvia/client", "@anyvia/contracts"],
};
export function importDependencies(source: string, filePath: string): Array<{ specifier: string; typeOnly: boolean }> {
  const parse = tseslint.parser.parseForESLint as (source: string, options: { filePath: string; ecmaFeatures: { jsx: boolean } }) => { ast: unknown };
  const ast = parse(source, { filePath, ecmaFeatures: { jsx: filePath.endsWith(".tsx") } }).ast;
  const imports: Array<{ specifier: string; typeOnly: boolean }> = [];
  function visit(value: unknown): void {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.type === "TSImportEqualsDeclaration") {
      const reference = node.moduleReference as { type?: string; expression?: { value?: unknown } } | undefined;
      if (reference?.type === "TSExternalModuleReference") {
        assert.equal(typeof reference.expression?.value, "string", `Computed import forbidden: ${filePath}`);
        imports.push({ specifier: reference.expression!.value as string, typeOnly: node.importKind === "type" });
      }
    }
    if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "ImportExpression", "TSImportType"].includes(String(node.type))) {
      const specifier = (node.source ?? node.argument) as { value?: unknown } | undefined;
      if (specifier) {
        assert.equal(typeof specifier.value, "string", `Computed import forbidden: ${filePath}`);
        const members = node.specifiers as Array<{ importKind?: string; exportKind?: string }> | undefined;
        const typeOnly = node.type === "TSImportType" || node.importKind === "type" || node.exportKind === "type"
          || !!members?.length && members.every(member => member.importKind === "type" || member.exportKind === "type");
        imports.push({ specifier: specifier.value as string, typeOnly });
      }
    }
    if (node.type === "CallExpression" && (node.callee as { name?: string } | undefined)?.name === "require") {
      const specifier = (node.arguments as Array<{ value?: unknown }>)[0];
      assert.equal(typeof specifier?.value, "string", `Computed require forbidden: ${filePath}`); imports.push({ specifier: specifier!.value as string, typeOnly: false });
    }
    for (const [key, child] of Object.entries(node)) if (!["tokens", "comments", "loc", "range", "parent"].includes(key)) visit(child);
  }
  visit(ast); return imports;
}

export function importSpecifiers(source: string, filePath: string): string[] {
  return [...new Set(importDependencies(source, filePath).map(edge => edge.specifier))];
}

export function assertAcyclic(edges: Map<string, Set<string>>): void {
  const visited = new Set<string>(), active = new Set<string>();
  function visit(node: string, path: string[]): void {
    assert(!active.has(node), `Dependency cycle: ${[...path, node].join(" -> ")}`);
    if (visited.has(node)) return;
    active.add(node);
    for (const dependency of edges.get(node) ?? []) visit(dependency, [...path, node]);
    active.delete(node); visited.add(node);
  }
  for (const node of edges.keys()) visit(node, []);
}

export function assertModuleEdge(source: string, specifier: string, destination?: string, typeOnly = false): void {
  source = source.replaceAll("\\", "/");
  destination = destination?.replaceAll("\\", "/");
  if (!source.includes("/modules/")) return;
  if (specifier.startsWith(".")) {
    assert(destination?.includes("/modules/"), `Core imports adapter or transport: ${source} -> ${specifier}`);
    const layer = source.match(/\/(domain|application|ports)\//)?.[1];
    if (layer === "domain" || layer === "ports") assert(!destination?.includes("/application/"), `Inner layer imports application: ${source} -> ${specifier}`);
  } else {
    // This public connector entry exports interfaces only. Erased imports are
    // permitted; runtime/dynamic imports and other subpaths remain forbidden.
    const connectorTypes = typeOnly && specifier === "@anyvia/connector-api/integration";
    assert(coreBuiltins.has(specifier) || (specifier === "@anyvia/contracts" || specifier.startsWith("@anyvia/contracts/")) || specifier === "@anyvia/connector-api" || connectorTypes, `Core imports infrastructure: ${source} -> ${specifier}`);
  }
}

export function checkWorkspaces(root: string): { packages: number; files: number; edges: number } {
  const units = roots.map((path) => {
    const metadata = JSON.parse(readFileSync(join(root, path, "package.json"), "utf8")) as { name: string; dependencies?: Record<string, string>; exports?: Record<string, unknown> };
    return { path, ...metadata };
  });
  const graph = new Map<string, Set<string>>();
  const moduleGraph = new Map<string, Set<string>>();
  let count = 0, edgeCount = 0;
  function files(directory: string): string[] {
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(join(directory, entry.name)) : /\.(?:ts|tsx|mjs|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [join(directory, entry.name)] : []);
  }
  for (const unit of units) {
    const dependencies = new Set<string>(); graph.set(unit.name, dependencies);
    const sourceFiles = [...files(join(root, unit.path, "src")), ...files(join(root, unit.path, "legacy"))].filter((file) => !file.replaceAll("\\", "/").endsWith("/legacy/client.js"));
    if (unit.path === "protocol") sourceFiles.push(join(root, "protocol/browser.ts"));
    for (const file of sourceFiles) {
      const source = readFileSync(file, "utf8"); count++;
      const moduleEdges = new Set<string>(); moduleGraph.set(file, moduleEdges);
      for (const { specifier, typeOnly } of importDependencies(source, file)) {
        edgeCount++;
        assertModuleEdge(file, specifier, specifier.startsWith(".") ? resolve(dirname(file), specifier) : undefined, typeOnly);
        if (specifier.startsWith(".")) {
          if (specifier.endsWith(".node")) continue; // Native addons are runtime assets, not source edges.
          const destination = resolve(dirname(file), specifier);
          const within = relative(resolve(root, unit.path), destination);
          assert(!isAbsolute(within) && within !== ".." && !within.replaceAll("\\", "/").startsWith("../"), `Cross-package source import: ${relative(root, file)} -> ${specifier}`);
          const candidates = [destination, destination.replace(/\.js$/u, ".ts"), destination.replace(/\.js$/u, ".tsx"), destination.replace(/\.mjs$/u, ".mts")];
          const resolved = candidates.find((path) => existsSync(path));
          if (resolved && /\.(?:ts|tsx|mts|mjs|js)$/u.test(resolved) && !resolved.endsWith(".d.ts")) moduleEdges.add(resolved);
          continue;
        }
        if (unit.name === "@anyvia/client") assert(!["@anyvia/contracts/owner", "@anyvia/contracts/browser/owner"].includes(specifier), `Owner contract in Device SDK: ${specifier}`);
        const target = units.find((candidate) => specifier === candidate.name || specifier.startsWith(candidate.name + "/"));
        if (target) {
          assert(allowed[unit.name]?.includes(target.name), `Forbidden package edge: ${unit.name} -> ${target.name}`);
          assert(unit.dependencies?.[target.name], `Undeclared workspace dependency: ${unit.name} -> ${target.name}`);
          const subpath = specifier === target.name ? "." : "." + specifier.slice(target.name.length);
          assert(Object.keys(target.exports ?? {}).some((key) => key === subpath || (key.endsWith("*") && subpath.startsWith(key.slice(0, -1)))), `Unexported package path: ${specifier}`);
          dependencies.add(target.name); continue;
        }
        if (["@anyvia/client", "@anyvia/connector-api"].includes(unit.name)) assert(!specifier.startsWith("node:"), `Host dependency in ${unit.name}: ${specifier}`);
        if (specifier.startsWith("node:")) continue;
        const name = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]!;
        assert(unit.dependencies?.[name], `Undeclared dependency: ${relative(root, file)} -> ${specifier}`);
      }
    }
  }
  assertAcyclic(graph);
  assertAcyclic(moduleGraph);
  return { packages: units.length, files: count, edges: edgeCount };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(checkWorkspaces(resolve(import.meta.dirname, ".."))));
