import { schemaValidatorFor } from "./owner-schema-runtime.js";
export const ownerHttpContractNames = ["activity-detail", "activity-page", "approval", "authorization", "avatar-granted", "avatar-published", "avatar-staged", "context", "context-update", "devices", "feishu", "granted", "hitl", "management", "pairings", "preferences", "profile-revoked", "profile-saved", "profiles", "replies", "revoke", "rotate", "routing", "secret-stored", "updated"] as const;
export type OwnerHttpContract = typeof ownerHttpContractNames[number];
export function validOwnerHttpContract(kind: OwnerHttpContract, value: unknown): boolean { return schemaValidatorFor(`urn:octoooo:schema:owner-${kind}:1`)(value); }
