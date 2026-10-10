import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Use the compiler's CLI contract; neither the JS nor native compiler API is required. */
export function compileTypeScript(files: string[], rootDir: string, outDir: string, declarationOnly = false): void {
  const output = resolve(outDir);
  mkdirSync(output, { recursive: true });
  const config = join(output, ".tsconfig-build.json");
  writeFileSync(config, JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
      types: ["node"], typeRoots: [resolve(import.meta.dirname, "../node_modules/@types")],
      skipLibCheck: true, declaration: true, emitDeclarationOnly: declarationOnly,
      rootDir: resolve(rootDir), outDir: output,
    },
    files: files.map((file) => resolve(file)),
  }));
  try {
    execFileSync(process.execPath, [resolve(import.meta.dirname, "../node_modules/@typescript/native/bin/tsc"), "-p", config], { stdio: "inherit" });
  } finally {
    rmSync(config, { force: true });
  }
}
