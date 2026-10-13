import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("dist/avatars", { recursive: true });
for (const name of ["inspect-pack.mjs", "decode-pack.mjs"]) {
  copyFileSync(`src/avatars/${name}`, `dist/avatars/${name}`);
}
