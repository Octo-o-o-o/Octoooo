import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildDesktop } from "./build-desktop.js";

const supplied = process.argv.indexOf("--artifact");
if (supplied >= 0 && !process.argv[supplied + 1]) throw new Error("--artifact requires a desktop-build.json path");
const metadataPath = supplied >= 0 ? resolve(process.argv[supplied + 1]!) : undefined;
const built = metadataPath ? undefined : await buildDesktop();
const metadata = JSON.parse(readFileSync(metadataPath ?? join(built!.directory, "desktop-build.json"), "utf8")) as { app: string; dmg: string; notarized: boolean };
const artifact = { app: metadata.app, dmg: metadata.dmg, directory: resolve(metadataPath ?? join(built!.directory, "desktop-build.json"), "..") };
const temporary = mkdtempSync(join(tmpdir(), "Anyvia desktop walkthrough "));
const mount = join(temporary, "Read only disk"); mkdirSync(mount);
const installed = join(temporary, "Applications simulation", "Anyvia.app");
const home = join(temporary, "Private gateway state");
const report = join(artifact.directory, metadata.notarized ? "desktop-walkthrough-notarized.json" : "desktop-walkthrough.json");
let mounted = false;
try {
  execFileSync("hdiutil", ["attach", "-readonly", "-nobrowse", "-mountpoint", mount, artifact.dmg], { timeout: 30000, stdio: "pipe" }); mounted = true;
  mkdirSync(join(temporary, "Applications simulation"), { recursive: true });
  execFileSync("ditto", [join(mount, "Anyvia.app"), installed], { timeout: 30000, stdio: "pipe" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", installed], { stdio: "pipe" });
  if (metadata.notarized) {
    execFileSync("xcrun", ["stapler", "validate", artifact.dmg], { timeout: 30000, stdio: "pipe" });
    execFileSync("xcrun", ["stapler", "validate", installed], { timeout: 30000, stdio: "pipe" });
    execFileSync("spctl", ["--assess", "--type", "execute", "--verbose=4", installed], { timeout: 60000, stdio: "pipe" });
    const status = spawnSync("spctl", ["--status"], { encoding: "utf8", timeout: 10000 });
    const systemCheck = spawnSync("syspolicy_check", ["distribution", installed], { encoding: "utf8", timeout: 120000 });
    if (systemCheck.error && (systemCheck.error as NodeJS.ErrnoException).code !== "ENOENT") throw systemCheck.error;
    if (!systemCheck.error) assert.equal(systemCheck.status, 0, systemCheck.stderr);
    writeFileSync(join(artifact.directory, "installed-system-policy.json"), JSON.stringify({
      enforcementEnabled: `${status.stdout}${status.stderr}`.trim() === "assessments enabled",
      status: `${status.stdout}${status.stderr}`.trim(),
      distributionCheck: { available: !systemCheck.error, exitCode: systemCheck.status, output: `${systemCheck.stdout ?? ""}${systemCheck.stderr ?? ""}` },
      scope: "Current host, not a clean machine; no system security settings changed",
    }, null, 2));
  }
  execFileSync("hdiutil", ["detach", mount], { timeout: 30000, stdio: "pipe" }); mounted = false;
  const reservation = createServer();
  await new Promise<void>((done) => reservation.listen(0, "127.0.0.1", done));
  const port = (reservation.address() as { port: number }).port;
  await new Promise<void>((done) => reservation.close(() => done()));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OCTO_") && !key.startsWith("DOTENV_") && !key.startsWith("ANYVIA_") && !key.startsWith("NODE_")));
  env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  const output = execFileSync(join(installed, "Contents/MacOS/Anyvia"), ["--walkthrough", "--home", home, "--port", String(port), "--report", report], { cwd: temporary, env, timeout: 240000, encoding: "utf8", stdio: "pipe" });
  writeFileSync(join(artifact.directory, "desktop-process.log"), output);
  const result = JSON.parse(readFileSync(report, "utf8")) as { passed: boolean; checks: string[]; failure: string };
  assert(result.passed, result.failure);
  const privateEnv = readFileSync(join(home, "gateway.env"), "utf8");
  rmSync(installed, { recursive: true });
  assert.equal(readFileSync(join(home, "gateway.env"), "utf8"), privateEnv);
  result.checks.push("DMG read-only mount -> copy -> detach -> no-Node PATH launch -> remove app preserves state");
  writeFileSync(report, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ passed: true, checks: result.checks.length, ...artifact, report }));
} finally {
  if (mounted) execFileSync("hdiutil", ["detach", mount], { timeout: 30000, stdio: "pipe" });
  rmSync(temporary, { recursive: true, force: true });
}
