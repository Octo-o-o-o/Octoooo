import { cpSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Vendor an exact installed dependency closure for an offline local package. */
export function copyRuntimeDependencies(sourcePackage: string, destinationModules: string): string[] {
  const seen = new Map<string, string>(), copied: string[] = [];
  function visit(path: string): void {
    const metadata = JSON.parse(readFileSync(path, "utf8")) as { dependencies?: Record<string, string> };
    const resolve = createRequire(path);
    for (const name of Object.keys(metadata.dependencies ?? {})) {
      const packagePath = resolve.resolve(`${name}/package.json`);
      const info = JSON.parse(readFileSync(packagePath, "utf8")) as { name: string; version: string };
      if (seen.has(name)) { if (seen.get(name) !== info.version) throw new Error(`Offline dependency version conflict: ${name}`); continue; }
      seen.set(name, info.version);
      const target = join(destinationModules, name); mkdirSync(dirname(target), { recursive: true });
      cpSync(realpathSync(dirname(packagePath)), target, { recursive: true, filter: path => !path.replaceAll("\\", "/").includes("/node_modules/" + name + "/node_modules/") });
      copied.push(join(target, "package.json")); visit(packagePath);
    }
  }
  visit(sourcePackage); return copied;
}
