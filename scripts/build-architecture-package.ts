import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "esbuild";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "protocol/generated");
const hash = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
function files(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]).sort();
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const origins: Record<string, { source: string; sha256: string }> = {};
function copy(source: string, destination: string): void {
  const target = join(output, destination);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(root, source), target);
  origins[destination] = { source, sha256: hash(target) };
}
for (const file of files(join(root, "docs/contracts")).filter((file) => file.endsWith(".schema.json"))) {
  const name = relative(root, file); copy(name, name);
}
const sharedLink = join(root, "surfaces/mobile/shared/contracts");
const sharedContracts = process.platform === "win32" && lstatSync(sharedLink).isFile()
  ? (() => { assert.equal(readFileSync(sharedLink, "utf8"), "../../../docs/contracts/1.2.0"); return resolve(dirname(sharedLink), "../../../docs/contracts/1.2.0"); })()
  : sharedLink;
for (const file of files(join(root, "docs/contracts/1.2.0")).filter((file) => file.endsWith(".schema.json"))) {
  assert.equal(hash(file), hash(join(sharedContracts, relative(join(root, "docs/contracts/1.2.0"), file))));
}
const sharedHashes = JSON.parse(readFileSync(join(root, "surfaces/mobile/shared/fixtures/sha256.json"), "utf8")) as Record<string, string>;
for (const [name, expected] of Object.entries(sharedHashes)) {
  assert.equal(hash(join(root, "surfaces/mobile/shared/fixtures", name)), expected, `shared fixture drift: ${name}`);
}
for (const [source, destination] of [["tests/fixtures/contracts", "fixtures/contracts"],
  ["surfaces/mobile/shared/fixtures", "fixtures/shared"], ["tests/fixtures/architecture", "fixtures/architecture"]]) {
  for (const file of files(join(root, source!))) copy(relative(root, file), join(destination!, relative(join(root, source!), file)));
}
// Expand the compact catalogue once for language-neutral C consumption. The original golden bytes remain unchanged.
const sharedPages = JSON.parse(readFileSync(join(output,"fixtures/shared/snapshot-pages.json"),"utf8")) as Array<Record<string, unknown> & { items: unknown[] }>;
const allItems = sharedPages.flatMap((page) => page.items);
const boundedPages = [];
for (let offset = 0; offset < allItems.length; offset += 16) {
  const complete = offset + 16 >= allItems.length;
  boundedPages.push({ ...sharedPages[0], offset, items: allItems.slice(offset,offset+16), complete,
    cursor: complete ? sharedPages.at(-1)!.cursor : null, next_page: complete ? null : sharedPages[0]!.next_page });
}
const pageCases = JSON.parse(readFileSync(join(output,"fixtures/architecture/page-only-catalogue.json"),"utf8")) as Array<{steps:Array<{op:string;index?:number;patch?:Record<string,unknown>;overCapacity?:boolean;page?:unknown}>}>;
for (const scenario of pageCases) for (const step of scenario.steps) {
  if (step.op !== "page") continue;
  const page = structuredClone(boundedPages[step.index!]); assert(page);
  if (step.overCapacity) page.items.push(allItems[16]);
  step.page = Object.assign(page,step.patch ?? {});
}
writeFileSync(join(output,"fixtures/architecture/page-only.json"),JSON.stringify(pageCases)+"\n");
for (const name of ["octo_page.c", "octo_page.h"]) copy(`firmware/tab5/main/${name}`, `c/${name}`);
copy("tests/firmware/tab5-page.c", "c/tab5-page-test.c");
for (const file of files(join(root, "examples/architecture/c-host"))) copy(relative(root, file), `c/${relative(join(root, "examples/architecture/c-host"), file)}`);
const vendor = JSON.parse(readFileSync(join(output, "c/vendor/sources.json"), "utf8")) as { files: Record<string, { sha256: string }> };
for (const [name, expected] of Object.entries(vendor.files)) assert.equal(hash(join(output, "c/vendor", name)), expected.sha256);
const program = ts.createProgram([join(root, "src/contracts.ts"), join(root, "src/contracts-r6.ts")], {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  strict: true, skipLibCheck: true, declaration: true, rootDir: join(root, "src"), outDir: join(output, "node"),
});
const diagnostics = ts.getPreEmitDiagnostics(program);
assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCanonicalFileName: (name) => name, getCurrentDirectory: () => root, getNewLine: () => "\n",
}));
assert.equal(program.emit().emitSkipped, false);
const schemaMap = Object.fromEntries(files(join(output, "docs/contracts")).map((file) =>
  [relative(join(output, "docs/contracts"), file).replaceAll("\\", "/"), readFileSync(file, "utf8")]));
const browserBuild = await build({
  metafile: true, entryPoints: [join(root, "protocol/browser.ts")], outfile: join(output, "browser/index.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022", legalComments: "eof",
  plugins: [{ name: "embedded-contract-resources", setup(builder) {
    builder.onResolve({ filter: /^node:(fs|module)$/ }, (args) => ({ path: args.path, namespace: "contract-loader" }));
    builder.onLoad({ filter: /.*/, namespace: "contract-loader" }, (args) => ({
      contents: args.path === "node:fs"
        ? `const schemas=${JSON.stringify(schemaMap)}; export function readFileSync(url) { const key=url.pathname.split('/docs/contracts/')[1]; if (!(key in schemas)) throw new Error('Missing schema: '+key); return schemas[key]; }`
        : "import addFormats from 'ajv-formats'; export function createRequire() { return () => addFormats; }",
      resolveDir: root,
    }));
  } }],
});
const licensed = new Set<string>();
for (const input of Object.keys(browserBuild.metafile!.inputs).filter((name) => name.includes("node_modules/"))) {
  let directory = dirname(resolve(root,input));
  while (!readdirSync(directory).includes("package.json")) directory = dirname(directory);
  if (licensed.has(directory)) continue;
  licensed.add(directory);
  const metadata = JSON.parse(readFileSync(join(directory,"package.json"),"utf8")) as { name: string; version: string };
  const license = readdirSync(directory).find((name) => /^licen[cs]e(\.|$)/i.test(name));
  assert(license, `Missing bundled dependency license: ${metadata.name}`);
  const target = join(output,"third-party",`${metadata.name.replaceAll("/","-")}-${metadata.version}.txt`);
  mkdirSync(dirname(target),{recursive:true}); cpSync(join(directory,license),target);
}
writeFileSync(join(output, "browser/index.d.ts"), 'export * from "../node/contracts.js";\nexport * from "../node/contracts-r6.js";\nexport declare function assetUrl(path: string): URL;\n');
await build({ entryPoints: [join(root, "examples/architecture/browser/app.ts")], outfile: join(output, "examples/browser/app.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022",
  alias: { "@anyvia/contracts/browser": "/contract/browser/index.js" }, external: ["/contract/browser/index.js"], });
copy("examples/architecture/browser/index.html", "examples/browser/index.html");
for (const name of ["consumer.mjs", "node-check.mjs", "dependencies-lock.json"]) copy(`examples/architecture/${name}`, `examples/${name}`);
copy("protocol/package.json", "package.json"); copy("protocol/README.md", "README.md");
const outputs = Object.fromEntries(files(output).map((file) => [relative(output, file).replaceAll("\\", "/"), hash(file)]));
writeFileSync(join(output, "manifest.json"), JSON.stringify({ format: 1, origins,
  validatorSources: Object.fromEntries(["src/contracts.ts", "src/contracts-r6.ts"].map((file) => [file, hash(join(root, file))])), outputs }, null, 2) + "\n");
console.log(JSON.stringify({ output, schemas: Object.keys(schemaMap).length, files: Object.keys(outputs).length, mirrors: "matched", sharedFixtures: "matched" }));
