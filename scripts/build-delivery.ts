import {pinnedPriceEvidence,assertPinnedPriceEvidence} from "../apps/gateway/src/modules/shared/model-price-evidence.js";
import { pnpmInvocation } from "../src/test-support/toolchain.js";
import { runtimePackages } from "./native-runtime.js";
import { copyRuntimeDependencies } from "./copy-runtime-dependencies.js";
import { compileTypeScript } from "./compile-typescript.js";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { cpSync, existsSync, lstatSync, readlinkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
export async function buildDelivery(parent = resolve("artifacts")): Promise<string> {
  assertPinnedPriceEvidence(pinnedPriceEvidence,Date.now(),8*86400000);
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "architecture-delivery-"));
  const gateway = join(root, "gateway"); const web = join(root, "web"); const sdk = join(root, "client");
  mkdirSync(join(gateway, "runtime"), { recursive: true }); mkdirSync(sdk);
  const bundle = await build({ metafile: true, entryPoints: { gateway: "apps/gateway/src/gateway.ts", config: "apps/gateway/src/config.ts", service: "apps/gateway/src/packaged-service.ts", installer: "apps/gateway/src/installer.ts", cli: "apps/gateway/src/cli.ts", "backup-worker": "apps/gateway/src/backup-cloud/maintenance-worker.ts", "source-connectors": "apps/gateway/src/adapters/source-connectors.ts" }, outdir: join(gateway, "runtime"), bundle: true,
    platform: "node", format: "esm", outExtension: { ".js": ".mjs" }, external: ["better-sqlite3"], target: "node20",
    plugins: [{ name: "desktop-host-singleton", setup(builder) {
      // Keep installer and the pre-import bootstrap on the same private-channel module instance.
      builder.onResolve({ filter: /^\.\/desktop\/managed-desktop-host\.mjs$/ }, () => ({ path: "./managed-desktop-host.mjs", external: true }));
    } }],
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' } });
  for (const name of ["desktop-bootstrap.mjs", "desktop-channel.mjs", "managed-desktop-host.mjs", "private-channel.mjs"]) cpSync(join("apps/gateway/src/desktop", name), join(gateway, "runtime", name));
  for (const name of ["decode-pack.mjs", "inspect-pack.mjs", "avatar-limits.mjs"]) cpSync(join("apps/gateway/src/avatars", name), join(gateway, "runtime", name));
  if (process.platform === "win32") for (const name of ["anyvia-private-fs.node", "anyvia-decoder.exe"]) cpSync(`artifacts/windows-native/${name}`, join(gateway, "runtime", name));
  if(process.platform==="darwin") {
    const helper=join(gateway,"runtime/anyvia-backup-keychain");
    execFileSync("xcrun",["swiftc","-O","surfaces/desktop/macos/native/BackupKeychain.swift","-framework","Security","-o",helper],{stdio:"pipe"});
    execFileSync("codesign",["--force","--sign",process.env.ANYVIA_SIGN_IDENTITY??"-","--identifier","org.anyvia.backup-keychain",helper],{stdio:"pipe"});
  }
  cpSync("docs/contracts", join(gateway, "docs/contracts"), { recursive: true });
  cpSync("devices.yaml", join(gateway, "devices.yaml"));
  const connector = join(root, "connector");
  mkdirSync(join(connector, "runtime"), { recursive: true }); mkdirSync(join(connector, "examples"));
  cpSync(join(gateway, "runtime/source-connectors.mjs"), join(connector, "runtime/source-connectors.mjs"));
  cpSync("docs/contracts", join(connector, "docs/contracts"), { recursive: true });
  cpSync("examples/architecture/connector.mjs", join(connector, "examples/connector.mjs"));
  const native = runtimePackages();
  for (const [name, path] of native) cpSync(realpathSync(path), join(gateway, "node_modules", name), { recursive: true });
  writeFileSync(join(gateway, "start.mjs"), `import { Gateway } from './runtime/gateway.mjs';
import { loadConfig } from './runtime/config.mjs';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
for (const name of ['OCTO_DB_PATH','OCTO_EVENT_LOG']) if (!process.env[name] || !isAbsolute(process.env[name])) throw new Error(name+' must be an explicit absolute runtime path');
const config=loadConfig({...process.env,OCTO_SESSION_SCAN:process.env.OCTO_SESSION_SCAN ?? "false"},fileURLToPath(new URL('.',import.meta.url)));
config.serveWeb=false;
const gateway=new Gateway(config); console.log(JSON.stringify(await gateway.start()));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{void gateway.stop().then(()=>process.exit(0));});
`);
  execFileSync(...pnpmInvocation(["--filter", "@anyvia/web", "build"]), { stdio: "inherit", timeout: 120000 });
  for (const product of ["device", "owner"]) cpSync(`apps/web/dist/${product}`, join(web, product), { recursive: true });
  cpSync("apps/web/legacy", join(web, "legacy"), { recursive: true, filter: (p) => !p.includes("design-demos") });
  const browserBundle = await build({ metafile: true, entryPoints: ["packages/client/src/client.ts"], outfile: join(web, "legacy/client.js"), bundle: true, platform: "browser", format: "esm", target: "es2022" });
  compileTypeScript(readdirSync("packages/client/src").filter(name => name.endsWith(".ts")).map(name => join("packages/client/src", name)), "packages/client/src", join(sdk, "dist"));
  const clientMetadata = JSON.parse(readFileSync("packages/client/package.json", "utf8"));
  const contractMetadata = JSON.parse(readFileSync("protocol/package.json", "utf8"));
  const contracts = join(sdk, "node_modules/@anyvia/contracts"); mkdirSync(contracts, { recursive: true });
  cpSync("protocol/generated", join(contracts, "generated"), { recursive: true });
  cpSync("protocol/README.md", join(contracts, "README.md"));
  writeFileSync(join(contracts, "package.json"), JSON.stringify(contractMetadata, null, 2));
  const sdkDependencies = copyRuntimeDependencies(resolve("protocol/package.json"), join(sdk, "node_modules"));
  writeFileSync(join(sdk, "package.json"), JSON.stringify({ ...clientMetadata, scripts: undefined,
    dependencies: { "@anyvia/contracts": contractMetadata.version }, bundledDependencies: ["@anyvia/contracts"] }, null, 2));
  cpSync("packages/client/README.md", join(sdk, "README.md"));
  writeFileSync(join(sdk, "index.js"), 'export * from "./dist/client.js";\n');
  cpSync("scripts/serve-web.mjs", join(web, "serve.mjs"));
  const notices = new Map<string, string>();
  const components = new Map<string, { type: string; name: string; version: string; licenses: Array<{ expression: string }> }>();
  const noticeInputs = [...Object.keys(bundle.metafile!.inputs), ...Object.keys(browserBundle.metafile!.inputs),
    ...sdkDependencies,
    ...["device", "owner"].flatMap(product => JSON.parse(readFileSync(`apps/web/dist/${product}-inputs.json`, "utf8")) as string[]),
    ...[...native.keys()].map(name => join(gateway, "node_modules", name, "package.json"))];
  for (const input of noticeInputs) {
    if (!input.replaceAll("\\", "/").includes("node_modules/")) continue;
    let dir = resolve(input, "..");
    let metadata: { name: string; version: string; license?: string } | undefined;
    while (dir !== resolve(dir, "..")) {
      if (existsSync(join(dir, "package.json"))) {
        const candidate = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string; version?: string; license?: string };
        if (typeof candidate.name === "string" && typeof candidate.version === "string") { metadata = candidate as typeof metadata; break; }
      }
      dir = resolve(dir, "..");
    }
    if (!metadata) throw new Error(`Missing bundled package metadata: ${input}`);
    let texts = readdirSync(dir).filter((name) => /^(license|licence|notice)(?:\.|$)/iu.test(name))
      .map((name) => `${name}\n${readFileSync(join(dir, name), "utf8")}`).join("\n");
    if (!texts && metadata.license === "MIT") {
      const readme = readdirSync(dir).find(name => /^readme(?:\.md)?$/iu.test(name));
      const text = readme ? readFileSync(join(dir, readme), "utf8") : "";
      if (/(?:^|\n)License\s*\n[-=]+/u.test(text) && text.includes("Permission is hereby granted, free of charge") && text.includes("THE SOFTWARE IS PROVIDED")) texts = `${readme} (contains the package's full MIT notice)\n${text}`;
    }
    if (!texts) {
      const supplied = JSON.parse(readFileSync("docs/third-party-licenses/index.json", "utf8")) as Record<string, { file: string; sha256: string; source: string }>;
      const notice = supplied[`${metadata.name}@${metadata.version}`];
      if (notice) {
        const bytes = readFileSync(join("docs/third-party-licenses", notice.file));
        if (createHash("sha256").update(bytes).digest("hex") !== notice.sha256) throw new Error("Third-party notice snapshot drift");
        texts = `Upstream license notice: ${notice.source}\n${bytes.toString("utf8")}`;
      }
    }
    if (!texts) throw new Error(`Missing third-party license text: ${metadata.name}@${metadata.version}`);
    components.set(`${metadata.name}@${metadata.version}`, { type: "library", name: metadata.name, version: metadata.version, licenses: [{ expression: metadata.license ?? "NOASSERTION" }] });
    notices.set(`${metadata.name}@${metadata.version}`, `${metadata.name}@${metadata.version} (${metadata.license ?? "see package"})\n${texts}`);
  }
  for (const file of readdirSync("protocol/generated/third-party")) notices.set(`contracts-browser/${file}`, readFileSync(join("protocol/generated/third-party", file), "utf8"));
  writeFileSync(join(root, "sbom.cdx.json"), JSON.stringify({ bomFormat: "CycloneDX", specVersion: "1.5", version: 1,
    metadata: { component: { type: "application", name: "anyvia-local-candidate", version: "0.1.0-local.1" } },
    components: [...components.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }, null, 2));
  writeFileSync(join(root, "THIRD_PARTY_NOTICES.txt"), [...notices.values()].sort().join("\n\n---\n\n"));
  const candidateFiles: Record<string, string> = {};
  const names = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  for (const name of [...new Set(names)].sort()) if (existsSync(name)) candidateFiles[name] = createHash("sha256").update(lstatSync(name).isSymbolicLink() ? readlinkSync(name) : readFileSync(name)).digest("hex");
  const files: Record<string, string> = {};
  function hashes(dir: string, prefix = "") { for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`; if (entry.isDirectory()) hashes(join(dir, entry.name), `${name}/`);
    else if (entry.isFile()) files[name] = createHash("sha256").update(readFileSync(join(dir, entry.name))).digest("hex");
  } }
  hashes(root);
  writeFileSync(join(root, "manifest.json"), JSON.stringify({ head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    candidateFingerprint: createHash("sha256").update(JSON.stringify(candidateFiles)).digest("hex"), candidateFiles,
    dirty: true, status: execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }), node: process.version, platform: process.platform,
    architecture: process.arch, nativeABI: process.versions.modules, signed: false, published: false,
    protocol: { http: ["v1", "v2"], handshake: ["1.0.0", "1.1.0"], resources: "1.2.0" }, files }, null, 2));
  return root;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await buildDelivery());
