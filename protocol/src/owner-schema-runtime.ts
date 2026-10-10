import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import formatsModule, { type FormatsPlugin } from "ajv-formats";
import { readFileSync } from "node:fs";

const ajv = new Ajv2020({ strict: true, allErrors: true });
(formatsModule as unknown as FormatsPlugin)(ajv);
const schemas = ["activity", "owner/common", "owner/activity-detail", "owner/activity-page", "owner/approval", "owner/authorization", "owner/avatar-granted", "owner/avatar-published", "owner/avatar-staged", "owner/context", "owner/context-update", "owner/devices", "owner/feishu", "owner/granted", "owner/hitl", "owner/management", "owner/pairings", "owner/preferences", "owner/profile-revoked", "owner/profile-saved", "owner/profiles", "owner/replies", "owner/revoke", "owner/rotate", "owner/routing", "owner/secret-stored", "owner/updated"];
for (const name of ["onboarding","onboarding-trials","workspace-common","workspace-history","workspace-pending","candidate-permission","candidate-permissions","key-rotation","mcp-common","mcp-installations","mcp-families","mcp-authorization-request","mcp-authorization-result","native-status-compile","native-status","data-record-options","data-grant-list","data-grant-budget","data-grant-history","data-grant-version","data-context-list","data-context-receipt","data-principals","mandate-budget","mandate-preview","data-grant","data-context","decision-auth-status","decision-auth","human-draft","human-sources","human-request","human-requests","human-history","human-version","human-presentation","human-action","human-source","decision-session","mandate","mandates","mandate-history","mandate-version","closure-witness","obligation-history","obligation-version","obligation","obligations","case","cases","case-action","case-history","case-version","local-unlock", "attachment-links", "attachment", "attachments", "attachment-deletion", "record-search", "record-history", "record-version", "import", "dispatch", "dispatches", "dispatch-grant", "common", "vault", "space", "spaces", "record", "records", "action", "export", "context"]) schemas.push(`owner/personal-${name}`);
schemas.push("owner/personal-artifacts","owner/personal-attention-policy","owner/personal-attention-inbox","owner/personal-device-media", "owner/personal-saydo-events", "owner/personal-saydo-connection", "owner/personal-device-input", "owner/personal-device-access", "owner/personal-openclaw-invocations","owner/personal-opencode-invocations", "owner/personal-claude-invocations", "owner/personal-connections", "owner/personal-product-connections");
for (const path of schemas) ajv.addSchema(JSON.parse(readFileSync(new URL(`../docs/contracts/${path}.schema.json`, import.meta.url), "utf8")) as object);
export function schemaValidatorFor(id: string): ValidateFunction {
  const validator = ajv.getSchema(id);
  if (validator === undefined) throw new Error(`未加载契约 ${id}`);
  return validator;
}
