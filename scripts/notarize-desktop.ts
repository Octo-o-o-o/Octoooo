import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const input = process.argv[2];
const profile = process.env.ANYVIA_NOTARY_PROFILE;
if (!input || !profile) throw new Error("Usage: ANYVIA_NOTARY_PROFILE=<Keychain profile> pnpm exec tsx scripts/notarize-desktop.ts <desktop-build.json>");
const metadataPath = resolve(input), directory = dirname(metadataPath);
const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as {
  app: string; dmg: string; signingIdentity: string; architecture: string;
  developerIDSigned: boolean; notarized: boolean; dmgSha256: string;
  notarization?: { app: string; dmg: string };
};
if (!metadata.developerIDSigned || !metadata.signingIdentity?.startsWith("Developer ID Application:")) throw new Error("A Developer ID signed candidate is required");
const run = (tool: string, args: string[], timeout = 120000) => execFileSync(tool, args, { encoding: "utf8", stdio: "pipe", timeout });
const record = (name: string, value: unknown) => writeFileSync(join(directory, name), JSON.stringify(value, null, 2));
function notarize(file: string, name: string): string {
  const receipt = join(directory, `${name}-notary-submit.json`);
  const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
  let submitted: { id: string; sha256?: string };
  if (existsSync(receipt)) {
    submitted = JSON.parse(readFileSync(receipt, "utf8")) as typeof submitted;
    if (submitted.sha256 !== sha256) throw new Error("Submission bytes changed; keep the old receipt and build a new candidate");
  } else {
    submitted = JSON.parse(run("xcrun", ["notarytool", "submit", file, "--keychain-profile", profile!, "--output-format", "json"], 180000)) as typeof submitted;
    submitted.sha256 = sha256; record(`${name}-notary-submit.json`, submitted);
  }
  if (!submitted.id) throw new Error("Notary submission did not provide an ID");
  const result = JSON.parse(run("xcrun", ["notarytool", "wait", submitted.id, "--keychain-profile", profile!, "--output-format", "json", "--timeout", "20m"], 1230000)) as { status: string };
  record(`${name}-notary-result.json`, result);
  const log = JSON.parse(run("xcrun", ["notarytool", "log", submitted.id, "--keychain-profile", profile!]));
  record(`${name}-notary-log.json`, log);
  if (result.status !== "Accepted") throw new Error(`Apple notarization status: ${result.status}; inspect ${name}-notary-log.json`);
  return submitted.id;
}
run("codesign", ["--verify", "--deep", "--strict", metadata.app]);
if (metadata.notarized) {
  run("xcrun", ["stapler", "validate", metadata.app]); run("xcrun", ["stapler", "validate", metadata.dmg]);
  if (createHash("sha256").update(readFileSync(metadata.dmg)).digest("hex") !== metadata.dmgSha256) throw new Error("Final DMG checksum changed");
  console.log(JSON.stringify({ alreadyNotarized: true, dmg: metadata.dmg }));
} else {
  const zip = join(directory, "Anyvia-notary.zip");
  if (!existsSync(zip)) run("ditto", ["-c", "-k", "--keepParent", metadata.app, zip]);
  const appID = notarize(zip, "app");
  run("xcrun", ["stapler", "staple", metadata.app]);
  run("xcrun", ["stapler", "validate", metadata.app]);
  const dmg = join(directory, `Anyvia-0.1.0-notarized-${metadata.architecture}.dmg`);
  if (!existsSync(dmg)) {
    run("hdiutil", ["create", "-volname", "Anyvia", "-srcfolder", join(directory, "desktop"), "-format", "UDZO", dmg]);
    run("codesign", ["--force", "--timestamp", "--sign", metadata.signingIdentity, dmg]);
  }
  const dmgID = notarize(dmg, "dmg");
  run("xcrun", ["stapler", "staple", dmg]); run("xcrun", ["stapler", "validate", dmg]);
  const appAssessment = run("spctl", ["--assess", "--type", "execute", "--verbose=4", metadata.app]);
  const dmgAssessment = run("spctl", ["--assess", "--type", "open", "--context", "context:primary-signature", "--verbose=4", dmg]);
  const localPolicy = spawnSync("spctl", ["--status"], { encoding: "utf8", timeout: 10000 });
  const policyStatus = `${localPolicy.stdout}${localPolicy.stderr}`.trim();
  record("gatekeeper-assessment.json", { enforcementEnabled: policyStatus === "assessments enabled", policyStatus,
    app: { exitCode: 0, output: appAssessment }, dmg: { exitCode: 0, output: dmgAssessment },
    scope: "Local assessment only; disabled enforcement cannot establish default-policy clean-machine acceptance" });
  metadata.dmg = dmg; metadata.notarized = true; metadata.notarization = { app: appID, dmg: dmgID };
  metadata.dmgSha256 = createHash("sha256").update(readFileSync(dmg)).digest("hex");
  writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
  writeFileSync(join(directory, "SHA256SUMS-notarized.txt"), `${metadata.dmgSha256}  ${dmg.split("/").at(-1)}\n`);
  console.log(JSON.stringify({ notarized: true, dmg, sha256: metadata.dmgSha256, appID, dmgID }));
}
