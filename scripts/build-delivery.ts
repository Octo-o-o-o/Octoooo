import { pathToFileURL } from "node:url";
import ts from "typescript";
import { build } from "esbuild";
import { cpSync, existsSync, lstatSync, readlinkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
export async function buildDelivery(parent = resolve("artifacts")): Promise<string> {
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "architecture-delivery-"));
  const gateway = join(root, "gateway"); const web = join(root, "web"); const sdk = join(root, "client");
  mkdirSync(join(gateway, "runtime"), { recursive: true }); mkdirSync(sdk);
  const bundle = await build({ metafile: true, entryPoints: { gateway: "src/gateway.ts", config: "src/config.ts", installer: "src/installer.ts", cli: "src/cli.ts", "source-connectors": "src/adapters/source-connectors.ts" }, outdir: join(gateway, "runtime"), bundle: true,
    plugins: [{ name: "bundle-contract-formats", setup(builder) {
      // A bundle shares import.meta.url; do not run the source-only env:init entry inside the installed CLI.
      builder.onLoad({ filter: /local-env\.ts$/ }, (args) => ({ loader: "ts", resolveDir: resolve("src"),
        contents: readFileSync(args.path, "utf8").replace(/\nif \(\n {2}process\.argv\[1\][\s\S]*$/u, "\n") }));
      builder.onLoad({ filter: /contracts(-r6)?\.ts$/ }, (args) => ({ loader: "ts", resolveDir: resolve("src"),
        contents: readFileSync(args.path, "utf8").replace('import { createRequire } from "node:module";', '')
          .replace('const require = createRequire(import.meta.url);', '')
          .replace('const addFormats = require("ajv-formats") as FormatsPlugin;', 'import addFormats from "ajv-formats";') }));
    } }],
    platform: "node", format: "esm", outExtension: { ".js": ".mjs" }, external: ["better-sqlite3"], target: "node20",
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' } });
  for (const name of ["decode-pack.mjs", "inspect-pack.mjs"]) cpSync(join("src/avatars", name), join(gateway, "runtime", name));
  if (process.platform === "win32") for (const name of ["anyvia-private-fs.node", "anyvia-decoder.exe"]) cpSync(`artifacts/windows-native/${name}`, join(gateway, "runtime", name));
  cpSync("docs/contracts", join(gateway, "docs/contracts"), { recursive: true });
  cpSync("devices.yaml", join(gateway, "devices.yaml"));
  const connector = join(root, "connector");
  mkdirSync(join(connector, "runtime"), { recursive: true }); mkdirSync(join(connector, "examples"));
  cpSync(join(gateway, "runtime/source-connectors.mjs"), join(connector, "runtime/source-connectors.mjs"));
  cpSync("docs/contracts", join(connector, "docs/contracts"), { recursive: true });
  cpSync("examples/architecture/connector.mjs", join(connector, "examples/connector.mjs"));
  for (const name of ["better-sqlite3", "bindings", "file-uri-to-path"]) {
    const path = name === "better-sqlite3" ? require.resolve(`${name}/package.json`) : createRequire(require.resolve("better-sqlite3" )).resolve(`${name}/package.json`);
    cpSync(realpathSync(join(path, "..")), join(gateway, "node_modules", name), { recursive: true });
  }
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
  cpSync("web", web, { recursive: true, filter: (p) => !p.includes("design-demos") });
  await build({ entryPoints: ["src/client/client.ts"], outfile: join(web, "client.js"), bundle: true, platform: "browser", format: "esm", target: "es2022" });
  cpSync(join(web, "client.js"), join(sdk, "index.js"));
  const types = ts.createProgram(["src/client/client.ts"], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, skipLibCheck: true, declaration: true,
    rootDir: resolve("src/client"), outDir: sdk });
  if (ts.getPreEmitDiagnostics(types).length || types.emit().emitSkipped) throw new Error("Client declaration generation failed");
  writeFileSync(join(sdk, "index.d.ts"), 'export * from "./client.js";\n');
  writeFileSync(join(sdk, "package.json"), JSON.stringify({ name: "@anyvia/client", version: "0.1.0-local.1", private: true, type: "module", exports: { ".": { types: "./index.d.ts", import: "./index.js" } } }, null, 2));
  cpSync("scripts/serve-web.mjs", join(web, "serve.mjs"));
  const notices = new Map<string, string>();
  for (const input of Object.keys(bundle.metafile!.inputs)) {
    if (!input.includes("node_modules/")) continue;
    let dir = resolve(input, "..");
    while (dir !== resolve(dir, "..") && !existsSync(join(dir, "package.json"))) dir = resolve(dir, "..");
    if (!existsSync(join(dir, "package.json"))) continue;
    const metadata = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string; version: string; license?: string };
    const texts = readdirSync(dir).filter((name) => /^(license|licence|notice)(?:\.|$)/iu.test(name))
      .map((name) => `${name}\n${readFileSync(join(dir, name), "utf8")}`).join("\n");
    notices.set(`${metadata.name}@${metadata.version}`, `${metadata.name}@${metadata.version} (${metadata.license ?? "see package"})\n${texts}`);
  }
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
