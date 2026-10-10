import { test, expect } from "vitest";
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, cpSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";

test.runIf(process.platform === "darwin" || process.platform === "linux")("packaged service retains the existing node identity and data while serving installed assets", async () => {
  mkdirSync("artifacts", { recursive: true });
  const root = mkdtempSync(resolve("artifacts/packaged-service-"));
  const resources = join(root, "package"), home = join(root, "existing-node");
  for (const dir of [resources, home, join(resources, "runtime"), join(resources, "web/owner")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const reserve = createServer();
  await new Promise<void>(resolve => reserve.listen(0, "127.0.0.1", resolve));
  const port = (reserve.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => reserve.close(error => error ? reject(error) : resolve()));
  const owner = "public-existing-node-owner-0123456789abcdef";
  const envFile = join(home, "original.env");
  writeFileSync(envFile, `OCTO_HOST=127.0.0.1\nOCTO_PORT=${port}\nOCTO_SOURCE_TOKEN=public-existing-node-source-0123456789abcdef\nOCTO_OWNER_TOKEN=${owner}\nOCTO_SESSION_SCAN=false\nOCTO_DB_PATH=data/original.sqlite\nOCTO_EVENT_LOG=logs/original.jsonl\nOCTO_DEVICES_PATH=${resolve("devices.yaml")}\n`, { mode: 0o600 });
  writeFileSync(join(resources, "web/owner/index.html"), "<html><head></head><body>installed-assets-sentinel</body></html>");
  cpSync("docs/contracts", join(resources, "docs/contracts"), { recursive: true });
  await build({ entryPoints: ["apps/gateway/src/packaged-service.ts"], outfile: join(resources, "runtime/service.mjs"), bundle: true, platform: "node", format: "esm", external: ["better-sqlite3"],
    plugins: [{ name: "desktop-host-singleton", setup(builder) { builder.onResolve({ filter: /^\.\/desktop\/managed-desktop-host\.mjs$/ }, () => ({ path: "./managed-desktop-host.mjs", external: true })); } }],
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' } });
  for (const name of ["managed-desktop-host.mjs", "private-channel.mjs"]) cpSync(join("apps/gateway/src/desktop", name), join(resources, "runtime", name));
  const child = spawn(process.execPath, [join(resources, "runtime/service.mjs")], { cwd: home, env: { PATH: process.env.PATH, HOME: home, SystemRoot: process.env.SystemRoot, DOTENV_CONFIG_PATH: envFile }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const closed = new Promise<number | null>(resolve => child.once("close", resolve));
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Packaged service startup timed out: " + output)), 15000);
      child.stdout.on("data", chunk => { output += String(chunk); if (output.includes('"gateway.started"')) { clearTimeout(timeout); resolve(); } });
      child.stderr.on("data", chunk => { output += String(chunk); });
      child.once("error", error => { clearTimeout(timeout); reject(error); });
      child.once("close", () => { clearTimeout(timeout); reject(Error("Packaged service exited: " + output)); });
    });
    const origin = `http://127.0.0.1:${port}`;
    expect((await fetch(origin + "/health")).status).toBe(200);
    expect(await (await fetch(origin + "/owner")).text()).toContain("installed-assets-sentinel");
    const challenge = "abcd".repeat(16);
    const identity = await (await fetch(origin + "/v1/local/identity?challenge=" + challenge)).json();
    expect(identity.proof).toBe(createHmac("sha256", owner).update("anyvia-desktop-v1:" + challenge).digest("hex"));
    expect(existsSync(join(home, "data/original.sqlite"))).toBe(true);
    expect(existsSync(join(resources, "data"))).toBe(false);
    child.kill("SIGTERM");
    expect(await closed).toBe(0);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await closed; }
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
