import { validOwnerHttpContract, type OwnerHttpContract } from "@anyvia/contracts/browser/owner";
import { validOwnerResponse as checkResponse } from "./response-policy.js";
export { ownerResponseContract } from "./response-policy.js";

/** Compatibility entry: callers that need synchronous validation keep the same API. */
export function validOwnerResponse(kind: OwnerHttpContract, path: string, value: unknown, input?: BodyInit | null): boolean | Promise<boolean> {
  return checkResponse(kind, path, value, input, body => validOwnerHttpContract(kind, body));
}
