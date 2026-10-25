import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createHash, generateKeyPairSync, createPublicKey, sign, type KeyObject } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { canonicalHost } from "../protocol/src/host.js";
import { hostPrivatePublisher } from "../apps/agent-host/src/private-publisher.js";

export function buildAgentHost(output: string, versionOverride?: string, testSigningKey?: KeyObject): { output: string; manifest: string; trusted_test_key: string } {
  const root = resolve(import.meta.dirname, ".."); output = resolve(output); mkdirSync(output, { recursive: false, mode: 0o700 }); const packageRoot = join(output, "package"); mkdirSync(packageRoot);
  const host = join(root, "apps/agent-host"); if (!existsSync(join(host, "dist/main.js"))) throw new Error("Build agent-host before packaging"); cpSync(join(host, "dist"), join(packageRoot, "dist"), { recursive: true }); cpSync(join(host, "README.md"), join(packageRoot, "README.md"));
  if(process.platform==='win32'){const binding=join(root,'artifacts/windows-native/anyvia-private-fs.node');if(!existsSync(binding))throw new Error('Build the current-platform private filesystem binding before packaging Host');cpSync(binding,join(packageRoot,'dist/anyvia-private-fs.node'));}
  hostPrivatePublisher();
  for(const file of ['anyvia-private-publish.node','private-publish-manifest.json'])cpSync(join(root,'artifacts/host-native/private-publish-1',file),join(packageRoot,'dist',file));
  cpSync(join(host, "native"), join(packageRoot, "native"), { recursive: true });
  if (process.platform === "linux") execFileSync("cc", ["-O2", "-Wall", "-Wextra", "-Werror", join(packageRoot, "native/linux-worker.c"), "-o", join(packageRoot, "native/linux-worker")], { stdio: "pipe", timeout: 30000 });
  const sourceMetadata = JSON.parse(readFileSync(join(host, "package.json"), "utf8")) as { name: string; version: string; dependencies: Record<string, string> };
  if (versionOverride) { if (!/^0\.[0-9]+\.[0-9]+-local\.[0-9]+$/.test(versionOverride)) throw new Error("Only an explicit local candidate version override is permitted"); sourceMetadata.version = versionOverride; }
  const copied = new Set<string>(); const sbom: Array<{ name: string; version: string }> = [];
  function dependency(name: string, requester: string): void {
    const req = createRequire(join(requester, "package.json")); let directory: string;
    if (name === "@anyvia/contracts") directory = join(root, "protocol/generated");
    else if (name === "@anyvia/connector-api") directory = join(root, "packages/connector-api");
    else { try { directory = dirname(req.resolve(`${name}/package.json`)); } catch { let cursor = dirname(req.resolve(name)); while (!existsSync(join(cursor, "package.json"))) cursor = dirname(cursor); directory = cursor; } }
    directory = realpathSync(directory); const metadata = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { name: string; version: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
    if (copied.has(name)) { const previous = sbom.find(row => row.name === name)!; if (previous.version !== metadata.version) throw new Error("Conflicting runtime dependency versions"); return; } copied.add(name); sbom.push({ name, version: metadata.version }); const destination = join(packageRoot, "node_modules", name); mkdirSync(dirname(destination), { recursive: true });
    cpSync(directory, destination, { recursive: true, filter: source => !relative(directory, source).split(/[\\/]/).includes("node_modules") && !(name.startsWith("@anyvia/") && relative(directory, source).split(/[\\/]/).includes("src")) && !relative(directory, source).split(/[\\/]/).includes("tests") });
    for (const child of Object.keys(metadata.dependencies ?? {})) dependency(child, directory);
    for (const child of Object.keys(metadata.optionalDependencies ?? {})) { try { dependency(child, directory); } catch { /* optional architecture binding is not silently promoted to support */ } }
  }
  for (const name of Object.keys(sourceMetadata.dependencies)) dependency(name, host);
  writeFileSync(join(packageRoot, "package.json"), JSON.stringify({ name: sourceMetadata.name, version: sourceMetadata.version, type: "module", private: true, bin: { "anyvia-host": "dist/main.js" }, engines: { node: ">=22.13 <23" } }, null, 2) + "\n");
  cpSync(join(root, "apps/agent-host/service"), join(packageRoot, "service"), { recursive: true });
  writeFileSync(join(packageRoot, "sbom.json"), JSON.stringify({ format: "anyvia.runtime-sbom/1", packages: sbom }, null, 2) + "\n");
  const digest = (file: string) => `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;
  function files(directory: string): string[] { return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]).sort(); }
  const manifest = { format: "anyvia.host.release/1", version: sourceMetadata.version, minimum_secure_version: "0.1.0-0", os: process.platform, arch: process.arch, node_abi: process.versions.modules, node_digest: digest(process.execPath), schema_versions: [1], protocol: "anyvia.host/1", issued_at: Date.now(), expires_at: Date.now() + 7 * 86400000, signing: "local_test_key", platform_signing: "NOT_RUN", published: false, files: files(packageRoot).map(file => ({ path: relative(packageRoot, file).replaceAll("\\", "/"), digest: digest(file) })) };
  const privateKey = testSigningKey ?? generateKeyPairSync("ed25519").privateKey; const key = { privateKey, publicKey: createPublicKey(privateKey) }; const payload = canonicalHost(manifest); writeFileSync(join(output, "release-manifest.json"), JSON.stringify({ manifest, signature: sign(null, Buffer.from(payload), key.privateKey).toString("base64url") }, null, 2) + "\n");
  writeFileSync(join(output, "local-test-root.pub"), key.publicKey.export({ format: "pem", type: "spki" }));
  execFileSync("tar", ["-czf", join(output, `anyvia-host-${process.platform}-${process.arch}.tgz`), "-C", output, "package"], { stdio: "pipe", timeout: 60000 });
  return { output, manifest: join(output, "release-manifest.json"), trusted_test_key: join(output, "local-test-root.pub") };
}
if (process.argv.includes("--help")) process.stdout.write("tsx scripts/build-agent-host.ts <new-absolute-output-directory>\nBuilds a local current-OS/CPU/Node-ABI candidate, SBOM, hashes and a test-key signature. Does not publish or use platform signing identities.\n");
else if (process.argv[1]?.endsWith("build-agent-host.ts")) process.stdout.write(JSON.stringify(buildAgentHost(process.argv[2] ?? "", process.argv[3])) + "\n");
