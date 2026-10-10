import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function nativePackages(): Map<string, string> {
  return runtimePackages(["better-sqlite3"]);
}

// Some bundled SDKs resolve package files at runtime through createRequire.
// Include their complete required dependency trees in delivery and npm packing.
export function runtimePackages(roots = ["better-sqlite3", "ws"]): Map<string, string> {
  const found = new Map<string, string>();
  function visit(name: string, from: NodeJS.Require): void {
    if (found.has(name)) return;
    const metadataPath = from.resolve(`${name}/package.json`);
    const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as { dependencies?: Record<string, string> };
    found.set(name, dirname(metadataPath));
    for (const dependency of Object.keys(metadata.dependencies ?? {})) visit(dependency, createRequire(metadataPath));
  }
  for (const name of roots) visit(name, createRequire(import.meta.url));
  return found;
}

export function sqliteBinding(packageRoot: string): string {
  const { header } = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  const platform = process.platform === "linux" && !header.glibcVersionRuntime ? "linuxmusl" : process.platform;
  for (const path of [`prebuilds/${platform}-${process.arch}.node`, "build/Release/better_sqlite3.node"]) {
    const file = join(packageRoot, path);
    if (existsSync(file)) return file;
  }
  throw new Error(`SQLite native binding missing for ${platform}/${process.arch}`);
}
