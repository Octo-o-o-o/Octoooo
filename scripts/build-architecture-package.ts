import { apiDocuments } from "./api-index.js";
import { Ajv2020 } from "ajv/dist/2020.js";
import standaloneModule from "ajv/dist/standalone/index.js";
import formatsModule, { type FormatsPlugin } from "ajv-formats";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "esbuild";
import { compileTypeScript } from "./compile-typescript.js";

import { AVATAR_TIER_LIMITS } from "../protocol/src/resources.js";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "protocol/generated");
const decoderLimitsPath = join(root, "apps/gateway/src/avatars/avatar-limits.mjs");
const decoderLimits = `// Generated from protocol/src/resources.ts; regenerate with --sync-mirrors.\nexport const TIERS = ${JSON.stringify(AVATAR_TIER_LIMITS)};\n`;
if (process.argv.includes("--sync-mirrors")) writeFileSync(decoderLimitsPath, decoderLimits);
assert.equal(readFileSync(decoderLimitsPath, "utf8"), decoderLimits, "Avatar decoder limits mirror drift");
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
for (const file of files(join(root, "protocol/docs/contracts")).filter((file) => file.endsWith(".schema.json"))) {
  const name = relative(join(root, "protocol"), file);
  if (process.argv.includes("--sync-mirrors")) { mkdirSync(dirname(join(root, name)), { recursive: true }); cpSync(file, join(root, name)); }
  assert.equal(hash(file), hash(join(root, name)), `Generated schema mirror drift: ${name}`);
  copy(relative(root, file), name);
}
for (const [name, document] of Object.entries(apiDocuments(root))) {
  const source = `protocol/docs/api/${name}`;
  assert.equal(readFileSync(join(root, source), "utf8"), JSON.stringify(document, null, 2) + "\n", `API index drift: ${name}; run pnpm build:api-index`);
  copy(source, `docs/api/${name}`);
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
assert.equal(hash(join(root, "protocol/src/opencode-contract.json")), hash(join(root, "apps/gateway/src/adapters/opencode-contract.json")), "Pinned OpenCode contract mirror drift");
compileTypeScript([join(root, "protocol/src/host-runtime-policy.ts"), join(root, "protocol/src/opencode-control.ts"), join(root, "protocol/src/host-frames.ts"), join(root, "protocol/src/execution-routes.ts"), join(root, "protocol/src/host.ts"), join(root, "protocol/src/host-ticket.ts"), join(root, "protocol/src/source-delivery.ts"), join(root, "protocol/src/contracts.ts"), join(root, "protocol/src/contracts-r6.ts"), join(root, "protocol/src/owner-contracts.ts"), join(root, "protocol/src/sync-types.ts"), join(root, "protocol/src/types.ts"), join(root, "protocol/src/resources.ts")], join(root, "protocol/src"), join(output, "node"));
const schemaMap = Object.fromEntries(files(join(output, "docs/contracts")).map((file) =>
  [relative(join(output, "docs/contracts"), file).replaceAll("\\", "/"), readFileSync(file, "utf8")]));
const browserAjv = new Ajv2020({ strict: true, allErrors: true, inlineRefs: false, code: { source: true } });
(formatsModule as unknown as FormatsPlugin)(browserAjv);
for (const schema of Object.values(schemaMap)) browserAjv.addSchema(JSON.parse(schema) as object);
const standaloneCode = standaloneModule as unknown as (ajv: Ajv2020, refs?: Record<string, string>) => string;
mkdirSync(join(output, "browser"), { recursive: true });
const schemaRefs = (select: (name: string) => boolean) => Object.fromEntries(Object.entries(schemaMap).filter(([name]) => select(name)).map(([, schema]) => {
  const id = (JSON.parse(schema) as { $id: string }).$id; return [id, id];
}));
writeFileSync(join(output, "browser/schema-validators.cjs"), standaloneCode(browserAjv, schemaRefs(name => !name.startsWith("owner/") && !name.startsWith("host/"))));
// Node and browser execute the same precompiled schemas; neither compiles Ajv at process startup.
function nodeRuntime(name: string, include: (path: string) => boolean) {
  const selected = Object.fromEntries(Object.entries(schemaMap).filter(([path]) => include(path)));
  writeFileSync(join(output, `node/${name}-validators.cjs`), standaloneCode(browserAjv, schemaRefs(include)));
  writeFileSync(join(output, `node/${name}-runtime.js`), `import validators from './${name}-validators.cjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const schemas = ${JSON.stringify(Object.fromEntries(Object.entries(selected).map(([path, source]) => [path, createHash("sha256").update(source).digest("hex")])))};
for (const [path, expected] of Object.entries(schemas)) {
  const bytes = readFileSync(new URL('../docs/contracts/' + path, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Contract schema does not match compiled validator: ' + path);
}
export function schemaValidatorFor(id) { const validator=validators[id]; if (!validator) throw new Error('未加载契约 '+id); return validator; }
`);
}
nodeRuntime("schema", path => !path.startsWith("owner/"));
nodeRuntime("owner-schema", path => path.startsWith("owner/") || path === "activity.schema.json");
writeFileSync(join(output, "browser/schema-runtime.js"), `import * as validators from './schema-validators.cjs';
export function schemaValidatorFor(id) { const validator=validators[id]; if (!validator) throw new Error('未加载契约 '+id); return validator; }
`);
const browserBuild = await build({ absWorkingDir: root,
  metafile: true, entryPoints: [join(root, "protocol/browser.ts")], outfile: join(output, "browser/index.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022", legalComments: "eof",
  plugins: [{ name: "standalone-contract-validators", setup(builder) {
    builder.onResolve({ filter: /^\.\/schema-runtime\.js$/ }, () => ({ path: join(output, "browser/schema-runtime.js") }));
  } }],
});
const r6Schemas = Object.fromEntries(Object.entries(schemaMap).filter(([name]) => (name.startsWith("agent-input/") || name.startsWith("http/") || name.startsWith("1.2.0/") || name.startsWith("consumption/") || name.startsWith("assistant/") || name.startsWith("audio/") || name.startsWith("presentation/"))).map(([, schema]) => {
  const id = (JSON.parse(schema) as { $id: string }).$id; return [id, id];
}));
writeFileSync(join(output, "browser/r6-validators.cjs"), standaloneCode(browserAjv, r6Schemas));
writeFileSync(join(output, "browser/r6-runtime.js"), `import * as validators from './r6-validators.cjs';
export function schemaValidatorFor(id) { const validator=validators[id]; if (!validator) throw new Error('未加载契约 '+id); return validator; }
`);
await build({ absWorkingDir: root, entryPoints: [join(root, "protocol/src/contracts-r6.ts")], outfile: join(output, "browser/r6.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022", legalComments: "eof",
  plugins: [{ name: "standalone-r6-validators", setup(builder) {
    builder.onResolve({ filter: /^\.\/schema-runtime\.js$/ }, () => ({ path: join(output, "browser/r6-runtime.js") }));
  } }],
});
writeFileSync(join(output, "browser/owner-validators.cjs"), standaloneCode(browserAjv, schemaRefs(name => name.startsWith("owner/") && name !== "owner/common.schema.json")));
writeFileSync(join(output, "browser/owner-runtime.js"), `import * as validators from './owner-validators.cjs';
export function schemaValidatorFor(id) { const validator=validators[id]; if (!validator) throw new Error('未加载契约 '+id); return validator; }
`);
await build({ absWorkingDir: root, entryPoints: [join(root, "protocol/src/owner-contracts.ts")], outfile: join(output, "browser/owner.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022", legalComments: "eof",
  plugins: [{ name: "standalone-owner-validators", setup(builder) {
    builder.onResolve({ filter: /^\.\/owner-schema-runtime\.js$/ }, () => ({ path: join(output, "browser/owner-runtime.js") }));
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
await build({ absWorkingDir: root, entryPoints: [join(root, "examples/architecture/browser/app.ts")], outfile: join(output, "examples/browser/app.js"),
  bundle: true, platform: "browser", format: "esm", target: "es2022",
  alias: { "@anyvia/contracts/browser": "/contract/browser/index.js" }, external: ["/contract/browser/index.js"], });
copy("examples/architecture/browser/index.html", "examples/browser/index.html");
for (const name of ["consumer.mjs", "node-check.mjs", "dependencies-lock.json"]) copy(`examples/architecture/${name}`, `examples/${name}`);
const packageMetadata = JSON.parse(readFileSync(join(root, "protocol/package.json"), "utf8"));
packageMetadata.exports = Object.fromEntries(Object.entries(packageMetadata.exports as Record<string, string | Record<string, string>>).map(([key, value]) => [key,
  typeof value === "string" ? value.replace("./generated/", "./") : Object.fromEntries(Object.entries(value).map(([condition, path]) => [condition, path.replace("./generated/", "./")]))]));
packageMetadata.files = ["node", "browser", "docs/contracts", "docs/api", "fixtures", "c", "examples", "manifest.json", "README.md", "third-party"];
delete packageMetadata.scripts;
writeFileSync(join(output, "package.json"), JSON.stringify(packageMetadata, null, 2) + "\n");
copy("protocol/README.md", "README.md");
const outputs = Object.fromEntries(files(output).map((file) => [relative(output, file).replaceAll("\\", "/"), hash(file)]));
writeFileSync(join(output, "manifest.json"), JSON.stringify({ format: 1, origins,
  typeSources: Object.fromEntries(["protocol/src/types.ts", "protocol/src/sync-types.ts", "protocol/src/resources.ts"].map((file) => [file, hash(join(root, file))])),
  validatorSources: Object.fromEntries(["protocol/src/contracts.ts", "protocol/src/contracts-r6.ts", "protocol/src/owner-contracts.ts"].map((file) => [file, hash(join(root, file))])), outputs }, null, 2) + "\n");
console.log(JSON.stringify({ output, schemas: Object.keys(schemaMap).length, files: Object.keys(outputs).length, mirrors: "matched", sharedFixtures: "matched" }));
