import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const addFormats = require("ajv-formats") as FormatsPlugin;
const ajv = new Ajv2020({ strict: true, allErrors: true });
addFormats(ajv);
const names = ["source-observation", "source-observation-input", "usage-view", "sync-item", "snapshot-page", "delta-page"] as const;
export type R6ContractName = typeof names[number];
ajv.addSchema(JSON.parse(readFileSync(new URL("../docs/contracts/activity.schema.json", import.meta.url), "utf8")) as object);
for (const name of names) ajv.addSchema(JSON.parse(readFileSync(new URL(`../docs/contracts/1.2.0/${name}.schema.json`, import.meta.url), "utf8")) as object);
export function validR6Contract(name: R6ContractName, value: unknown): boolean {
  return ajv.validate(`urn:octoooo:schema:${name}:1.2.0`, value);
}
