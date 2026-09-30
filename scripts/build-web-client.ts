import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const outputs = ["web/client.js", "apps/web/legacy/client.js"];
const output = outputs[0]!;
const result = await build({ entryPoints: ["packages/client/src/client.ts"], outfile: output, bundle: true, platform: "browser", format: "esm", target: "es2022", write: false });
const bytes = result.outputFiles[0]!.contents;
if (process.argv.includes("--check")) {
  if (outputs.some((path) => !readFileSync(path).equals(Buffer.from(bytes)))) throw new Error("web/client.js is stale; run pnpm build:web-client");
} else for (const path of outputs) writeFileSync(path, bytes);
