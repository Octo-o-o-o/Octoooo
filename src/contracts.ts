import {
  Ajv2020,
  type ErrorObject,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

export const contractNames = [
  "provider-inventory",
  "activity",
  "event-envelope",
] as const;

export type ContractName = (typeof contractNames)[number];

const schemas = Object.fromEntries(
  contractNames.map((name) => [
    name,
    JSON.parse(
      readFileSync(
        new URL(`../docs/contracts/${name}.schema.json`, import.meta.url),
        "utf8",
      ),
    ) as object,
  ]),
) as Record<ContractName, object>;

const require = createRequire(import.meta.url);
const addFormats = require("ajv-formats") as FormatsPlugin;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);

const validators = Object.fromEntries(
  contractNames.map((name) => [name, ajv.compile(schemas[name])]),
) as Record<ContractName, ValidateFunction>;

export interface ContractValidationResult {
  valid: boolean;
  errors: ErrorObject[];
}

export function validateContract(
  name: ContractName,
  value: unknown,
): ContractValidationResult {
  const validator = validators[name];
  const valid = validator(value);

  return {
    valid,
    errors: valid ? [] : (validator.errors ?? []),
  };
}
