import { cpSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
// Existing installed launchers still use dist/cli.js and dist/index.js.
cpSync(resolve(root, "apps/gateway/dist"), resolve(root, "dist"), { recursive: true });
