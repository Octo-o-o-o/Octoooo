import type { Ajv2020 } from "ajv/dist/2020.js";
import standaloneModule from "ajv/dist/standalone/index.js";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { ownerContractGroup, type OwnerContractGroup } from "./owner-contract-groups.js";

/** Reuse the exact Ajv instance and schema graph used by the existing synchronous entry. */
export async function buildOwnerBrowserValidators(ajv: Ajv2020, kinds: readonly string[], browser: string, root: string) {
  const standaloneCode = standaloneModule as unknown as (ajv: Ajv2020, refs: Record<string, string>) => string;
  const groups = Object.fromEntries(kinds.map(kind => [kind, ownerContractGroup(kind)]));
  const names = [...new Set(Object.values(groups))];
  for (const group of names) {
    const refs = Object.fromEntries(kinds.filter(kind => groups[kind] === group).map(kind => {
      const id = `urn:octoooo:schema:owner-${kind}:1`; return [id, id];
    }));
    writeFileSync(join(browser, `owner-${group}-validators.cjs`), standaloneCode(ajv, refs));
  }
  const deferred = names.filter((name): name is Exclude<OwnerContractGroup, "startup"> => name !== "startup");
  writeFileSync(join(browser, "owner-groups.json"), JSON.stringify(groups, null, 2) + "\n");
  writeFileSync(join(browser, "owner-lazy-entry.js"), `import startup from './owner-startup-validators.cjs';
const groups = ${JSON.stringify(groups)};
const loaders = {${deferred.map(name => `${JSON.stringify(name)}: () => import('./owner-${name}-validators.cjs')`).join(",")}};
export async function loadOwnerHttpValidator(kind) {
  if (!Object.hasOwn(groups, kind)) throw new Error('未加载契约 ' + kind);
  const validators = groups[kind] === 'startup' ? startup : (await loaders[groups[kind]]()).default;
  const validator = validators['urn:octoooo:schema:owner-' + kind + ':1'];
  if (typeof validator !== 'function') throw new Error('未加载契约 ' + kind);
  return validator;
}
`);
  const result = await build({ absWorkingDir: root, entryPoints: { "owner-lazy": join(browser, "owner-lazy-entry.js") }, outdir: browser,
    bundle: true, splitting: true, platform: "browser", format: "esm", target: "es2022", legalComments: "eof", metafile: true,
    chunkNames: "owner-lazy-[name]-[hash]" });
  // The emitted ESM chunks are self-contained; do not ship duplicate intermediate validators.
  for (const group of names) rmSync(join(browser, `owner-${group}-validators.cjs`));
  rmSync(join(browser, "owner-lazy-entry.js"));
  writeFileSync(join(browser, "owner-lazy.d.ts"), `import type { OwnerHttpContract } from '../node/owner-contracts.js';
export declare function loadOwnerHttpValidator(kind: OwnerHttpContract): Promise<(value: unknown) => boolean>;
`);
  return result.metafile;
}
