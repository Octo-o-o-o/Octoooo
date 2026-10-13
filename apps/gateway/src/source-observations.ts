import { SourceObservations as SourceApplication } from "./modules/sources/application/service.js";
import type { ObservationTitleResolver, ObservationSessionIndex } from "./modules/sources/application/service.js";
import { SqliteSourceRepository } from "./adapters/sqlite/sources.js";
import type { Store } from "./store.js";
import type { QueryAuthorization } from "./authorization.js";
export type { SourceStatus, SourceHealth, SourceObservation, ObservationInput } from "@anyvia/contracts/resources";
export type { ObservationTitleResolver, ObservationSessionIndex } from "./modules/sources/application/service.js";
export { sourceIdentityKey, attentionTransitionKey, sourceInstanceKey, type SourceIdentity } from "./modules/sources/domain/identity.js";
export { SOURCE_HISTORY_MS, sourceTaskRank, sourceFreshMs, genericObservationTitle, identityText, observationInput } from "./modules/sources/domain/observation.js";
export class SourceObservations extends SourceApplication {
  constructor(store: Store, authorization: QueryAuthorization, titleResolver?: ObservationTitleResolver, sessionIndex?: ObservationSessionIndex,
    acceptHook: ConstructorParameters<typeof SourceApplication>[4] = null) {
    super(new SqliteSourceRepository(store), authorization, titleResolver, sessionIndex, acceptHook);
  }
}
