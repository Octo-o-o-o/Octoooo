import { cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "apps/web/dist");
mkdirSync(output, { recursive: true });
cpSync(resolve(root, "apps/web/legacy"), output, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ["packages/client/src/client.ts"], outfile: resolve(output, "client.js"), bundle: true, platform: "browser", format: "esm", target: "es2022" });
console.log(JSON.stringify({ output, product: "legacy-web", deviceOwnerSplit: false }));
