#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const tsxCli = join(root, "../node_modules/tsx/dist/cli.mjs");
const script = join(root, "../src/backup.ts");
const result = spawnSync(process.execPath, [tsxCli, script, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});
if (result.error) {
  throw result.error;
}
process.exit(result.status === null ? 1 : result.status);
