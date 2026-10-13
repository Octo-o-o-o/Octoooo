import { QueryAuthorization as CoreQueryAuthorization } from "./modules/authorization/application/service.js";
import { SqliteAuthorizationRepository } from "./adapters/sqlite/authorization.js";
import type { Store } from "./store.js";
import type { AuthorizationRouting } from "./modules/authorization/ports/repository.js";
export { parseQueryGrant, type QueryGrant } from "./modules/authorization/domain/grant.js";
export class QueryAuthorization extends CoreQueryAuthorization {
  constructor(store: Store, routing: AuthorizationRouting) { super(new SqliteAuthorizationRepository(store), routing); }
}
