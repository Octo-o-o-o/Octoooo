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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function semanticError(
  instancePath: string,
  keyword: string,
  message: string,
  params: Record<string, unknown>,
): ErrorObject {
  return {
    instancePath,
    schemaPath: `#/semantic/${keyword}`,
    keyword,
    params,
    message,
  };
}

function duplicateKeyErrors(
  values: unknown[],
  key: string,
  path: string,
): ErrorObject[] {
  const seen = new Set<string>();
  const errors: ErrorObject[] = [];
  values.forEach((value, index) => {
    if (!isRecord(value) || typeof value[key] !== "string") return;
    const id = value[key];
    if (seen.has(id)) {
      errors.push(
        semanticError(
          `${path}/${index}/${key}`,
          "uniqueBy",
          `${key} 必须唯一`,
          { key, duplicate: id },
        ),
      );
    }
    seen.add(id);
  });
  return errors;
}

function semanticErrors(name: ContractName, value: unknown): ErrorObject[] {
  if (!isRecord(value)) return [];
  if (name === "provider-inventory" && Array.isArray(value.providers)) {
    return duplicateKeyErrors(value.providers, "id", "/providers");
  }
  if (name === "activity" && Array.isArray(value.deliveries)) {
    return duplicateKeyErrors(value.deliveries, "surface_id", "/deliveries");
  }
  if (name !== "event-envelope") return [];

  const subject = isRecord(value.subject) ? value.subject : null;
  const payload = isRecord(value.payload) ? value.payload : null;
  const data = payload !== null && isRecord(payload.data) ? payload.data : null;
  if (subject === null || data === null || typeof value.type !== "string") return [];

  let payloadSubject: unknown;
  if (value.type === "activity.created" || value.type === "activity.updated") {
    payloadSubject = data.id;
  } else if (value.type.startsWith("activity.") || value.type === "routing.decided") {
    payloadSubject = data.activity_id;
  } else if (value.type.startsWith("pairing.") || value.type.startsWith("device.")) {
    payloadSubject = data.device_id;
  } else if (value.type === "reply.received") {
    payloadSubject = data.reply_id;
  } else if (value.type === "system.context_changed") {
    payloadSubject = data.context;
  }

  const errors: ErrorObject[] = [];
  if (
    typeof payloadSubject === "string" &&
    typeof subject.id === "string" &&
    payloadSubject !== subject.id
  ) {
    errors.push(
      semanticError(
        "/subject/id",
        "subjectMatchesPayload",
        "subject.id 必须与 payload 资源 id 一致",
        { subject: subject.id, payloadSubject },
      ),
    );
  }
  if (
    typeof value.correlation_id === "string" &&
    typeof data.correlation_id === "string" &&
    value.correlation_id !== data.correlation_id
  ) {
    errors.push(
      semanticError(
        "/payload/data/correlation_id",
        "correlationMatchesEnvelope",
        "payload correlation_id 必须与事件信封一致",
        {
          envelopeCorrelation: value.correlation_id,
          payloadCorrelation: data.correlation_id,
        },
      ),
    );
  }
  return errors;
}

export function validateContract(
  name: ContractName,
  value: unknown,
): ContractValidationResult {
  const validator = validators[name];
  const schemaValid = validator(value);
  const errors = [
    ...(schemaValid ? [] : (validator.errors ?? [])),
    ...semanticErrors(name, value),
  ];

  return {
    valid: errors.length === 0,
    errors,
  };
}
