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
  "quota",
] as const;

export type ContractName = (typeof contractNames)[number];

export const contractVersions = ["1.0.0", "1.1.0"] as const;

export type ContractVersion = (typeof contractVersions)[number];

const schemaLoadOrder = [
  "activity",
  "event-envelope",
  "provider-inventory",
] as const satisfies readonly ContractName[];

// quota 只有 1.1.0，无 1.0.0 历史 schema
const schema11Only = ["quota"] as const satisfies readonly ContractName[];

const require = createRequire(import.meta.url);
const addFormats = require("ajv-formats") as FormatsPlugin;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);

function schemaFileUrl(name: ContractName, version: ContractVersion): URL {
  if (version === "1.0.0") {
    return new URL(`../docs/contracts/history/${name}.1.0.0.schema.json`, import.meta.url);
  }
  return new URL(`../docs/contracts/${name}.schema.json`, import.meta.url);
}

function loadSchema(name: ContractName, version: ContractVersion): object {
  return JSON.parse(readFileSync(schemaFileUrl(name, version), "utf8")) as object;
}

for (const version of contractVersions) {
  for (const name of schemaLoadOrder) {
    ajv.addSchema(loadSchema(name, version));
  }
}
for (const name of schema11Only) {
  ajv.addSchema(loadSchema(name, "1.1.0"));
}

function validatorFor(name: ContractName, version: ContractVersion): ValidateFunction {
  const schemaId = `urn:octoooo:schema:${name}:${version}`;
  const validator = ajv.getSchema(schemaId);
  if (validator === undefined) {
    throw new Error(`未加载契约 ${schemaId}`);
  }
  return validator;
}

export interface ContractValidationResult {
  valid: boolean;
  errors: ErrorObject[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isContractVersion(value: unknown): value is ContractVersion {
  return value === "1.0.0" || value === "1.1.0";
}

function fieldMissing(value: Record<string, unknown>, key: string): boolean {
  return !Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined;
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

function keysetEqualsTargetsErrors(
  targets: unknown,
  table: unknown,
  path: string,
): ErrorObject[] {
  if (!Array.isArray(targets) || !isRecord(table)) return [];
  if (!targets.every((item): item is string => typeof item === "string")) return [];
  const targetSet = new Set(targets);
  const keys = Object.keys(table);
  const extra = keys.filter((key) => !targetSet.has(key));
  const missing = [...targetSet].filter((target) => !keys.includes(target));
  if (extra.length === 0 && missing.length === 0) return [];
  return [
    semanticError(path, "keysetEqualsTargets", "键集必须等于 targets", {
      missing,
      extra,
    }),
  ];
}

function unknownVersionResult(version: unknown): ContractValidationResult {
  return {
    valid: false,
    errors: [
      semanticError(
        "/schema_version",
        "schemaVersion",
        "schema_version 必须是 1.0.0 或 1.1.0",
        { schemaVersion: version },
      ),
    ],
  };
}

function semanticErrors(name: ContractName, value: unknown): ErrorObject[] {
  if (!isRecord(value)) return [];
  if (name === "provider-inventory") {
    return Array.isArray(value.providers)
      ? duplicateKeyErrors(value.providers, "id", "/providers")
      : [];
  }
  if (name === "activity") {
    return [
      ...(Array.isArray(value.deliveries)
        ? duplicateKeyErrors(value.deliveries, "surface_id", "/deliveries")
        : []),
      ...(Array.isArray(value.actions)
        ? duplicateKeyErrors(value.actions, "id", "/actions")
        : []),
    ];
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
  } else if (value.type === "decision.drafted") {
    payloadSubject = data.activity_id;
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
  if (value.type === "routing.decided" && value.schema_version === "1.1.0") {
    errors.push(
      ...keysetEqualsTargetsErrors(
        data.targets,
        data.presentation_by_target,
        "/payload/data/presentation_by_target",
      ),
      ...keysetEqualsTargetsErrors(
        data.targets,
        data.action_policy_by_target,
        "/payload/data/action_policy_by_target",
      ),
    );
  }
  return errors;
}

function schemaResult(
  name: ContractName,
  version: ContractVersion,
  value: unknown,
): ContractValidationResult {
  const validator = validatorFor(name, version);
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

export function validateContractAtVersion(
  name: ContractName,
  version: ContractVersion,
  value: unknown,
): ContractValidationResult {
  if (
    !isContractVersion(version) ||
    ((schema11Only as readonly string[]).includes(name) && version !== "1.1.0")
  ) {
    return unknownVersionResult(version);
  }
  return schemaResult(name, version, value);
}

export function validateContract(
  name: ContractName,
  value: unknown,
): ContractValidationResult {
  const version = isRecord(value) ? value.schema_version : undefined;
  if (!isContractVersion(version)) {
    return unknownVersionResult(version);
  }
  return validateContractAtVersion(name, version, value);
}

export function normalizeActivity11(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = { ...value };
  if (fieldMissing(next, "urgency")) next.urgency = "normal";
  if (fieldMissing(next, "sensitivity")) next.sensitivity = "high";
  if (fieldMissing(next, "presentation_request")) next.presentation_request = "full";
  if (fieldMissing(next, "actions")) next.actions = [];
  return next;
}

function allowlistedProviderIds(inventory: unknown): Set<string> | null {
  if (!isRecord(inventory) || !Array.isArray(inventory.providers)) return null;
  const ids = new Set<string>();
  for (const provider of inventory.providers) {
    if (
      isRecord(provider) &&
      provider.allowlisted === true &&
      typeof provider.id === "string"
    ) {
      ids.add(provider.id);
    }
  }
  return ids;
}

export function validateActivityAgainstInventory(
  activity: unknown,
  inventory: unknown,
): ContractValidationResult {
  const normalized = normalizeActivity11(activity);
  const schema = validateContractAtVersion("activity", "1.1.0", normalized);
  if (!schema.valid) return schema;
  const allowlisted = allowlistedProviderIds(inventory);
  const sourceId =
    isRecord(normalized) && isRecord(normalized.source) && typeof normalized.source.id === "string"
      ? normalized.source.id
      : null;
  if (allowlisted === null || sourceId === null || !allowlisted.has(sourceId)) {
    return {
      valid: false,
      errors: [
        semanticError(
          "/source/id",
          "sourceNotAllowlisted",
          "source.id 必须是当前 inventory 中 allowlisted 的 Provider",
          { sourceId },
        ),
      ],
    };
  }
  return schema;
}

const ACTIVITY_11_KEYS = [
  "source",
  "urgency",
  "sensitivity",
  "presentation_request",
  "actions",
] as const;

function projectDeliveryTo10(delivery: unknown): unknown {
  if (!isRecord(delivery)) return delivery;
  const status = delivery.status;
  if (status !== "read" && status !== "dismissed") return delivery;
  return {
    ...delivery,
    status: delivery.acknowledged_at == null ? "delivered" : "acknowledged",
  };
}

export function projectActivityTo10(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const rest: Record<string, unknown> = { ...value };
  for (const key of ACTIVITY_11_KEYS) {
    delete rest[key];
  }
  rest.schema_version = "1.0.0";
  if (rest.status === "acknowledged") {
    rest.status = "unread";
  }
  if (Array.isArray(rest.deliveries)) {
    rest.deliveries = rest.deliveries.map(projectDeliveryTo10);
  }
  return rest;
}

export function projectEventTo10(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = { ...value, schema_version: "1.0.0" };
  const payload = isRecord(next.payload) ? { ...next.payload } : null;
  if (payload === null || payload.kind !== "inline") return next;
  const data = payload.data;
  if (isRecord(data) && Array.isArray(data.scopes)) {
    payload.data = { ...data, scopes: data.scopes.filter((scope) => scope !== "quota:view" && scope !== "consumption:view" && scope !== "consumption:glance") };
  }
  if (next.type === "activity.created" || next.type === "activity.updated") {
    payload.data = projectActivityTo10(data);
  } else if (
    isRecord(data) &&
    typeof data.surface_id === "string" &&
    (data.status === "read" || data.status === "dismissed")
  ) {
    payload.data = projectDeliveryTo10(data);
  }
  next.payload = payload;
  return next;
}
