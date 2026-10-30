import { buildStaticAssets } from "./build-static-assets.mjs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const product = process.argv[2];
if (!["device", "owner", "execution"].includes(product)) throw new Error("Web product must be device or owner");
const workspace = fileURLToPath(new URL("../apps/web/", import.meta.url));
const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const entry = join(dirname(require.resolve("vite/package.json")), "bin/vite.js");
const result = spawnSync(process.execPath, [entry, "build", "--mode", product], {
  cwd: workspace, env: { ...process.env, NODE_ENV: "production" }, stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status === 0) buildStaticAssets(join(workspace, "dist", product));
process.exitCode = result.status ?? 1;
