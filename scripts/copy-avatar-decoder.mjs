import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "apps/gateway/dist/avatars");
mkdirSync(output, { recursive: true });
for (const name of ["inspect-pack.mjs", "decode-pack.mjs", "avatar-limits.mjs"]) {
  copyFileSync(resolve(root, `apps/gateway/src/avatars/${name}`), resolve(output, name));
}

cpSync(resolve(root, "apps/gateway/src/platform"), resolve(root, "apps/gateway/dist/platform"), { recursive: true });
