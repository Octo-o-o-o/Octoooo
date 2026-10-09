import type {McpScope} from "./mcp-scopes.js";
import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { DataPrincipal } from "./data-principal.js";
declare const authenticated: unique symbol;
export interface McpAuthHandle { readonly [authenticated]: true }
export interface McpAuthenticated {
  readonly principal: Readonly<DataPrincipal>;
  readonly expected: Readonly<PersonalWriteBoundary>;
  readonly expiresAt: number;
  readonly installationId: string;
  readonly tokenId: string;
}
export interface McpIdentityPort {
  authenticateBearer(header: string | undefined, resource: string, requiredScope: "data:read"): { handle: McpAuthHandle; snapshot: McpAuthenticated };
  assertScope(handle: McpAuthHandle, scope: McpScope): McpAuthenticated;
  assertCurrent(handle: McpAuthHandle): McpAuthenticated;
  withAuthenticated<T>(handle: McpAuthHandle, action: (current: McpAuthenticated) => T): T;
  onInvalidated(listener: () => void): () => void;
}
