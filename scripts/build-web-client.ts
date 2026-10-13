import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const output = "web/client.js";
const result = await build({ entryPoints: ["src/client/client.ts"], outfile: output, bundle: true, platform: "browser", format: "esm", target: "es2022", write: false });
const bytes = result.outputFiles[0]!.contents;
if (process.argv.includes("--check")) {
  if (!readFileSync(output).equals(Buffer.from(bytes))) throw new Error("web/client.js is stale; run pnpm build:web-client");
} else writeFileSync(output, bytes);
