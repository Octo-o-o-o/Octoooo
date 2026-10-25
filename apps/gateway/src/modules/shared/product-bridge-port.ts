import type {PersonalWriteBoundary, PersonalProductBridgeView, PersonalProductRouteView, PersonalProductQuestionView} from '@anyvia/contracts/types';

/** Owner-facing port; the registry does not depend on its SQLite bridge implementation. */
export interface ProductBridgeOwnerPort {
  configure(input: {id: string; spaceId: string; connectionId: string; target: string; url?: string; key?: string}, expected: PersonalWriteBoundary): PersonalProductRouteView;
  list(spaceId: string, expected: PersonalWriteBoundary): PersonalProductBridgeView;
  ask(input: {id: string; spaceId: string; routeId: string; question: string; expiresAt: number}, expected: PersonalWriteBoundary, signal: AbortSignal): Promise<PersonalProductQuestionView>;
  inspect(spaceId: string, id: string, expected: PersonalWriteBoundary): PersonalProductQuestionView;
  stop(spaceId: string, id: string, expected: PersonalWriteBoundary): PersonalProductQuestionView;
  disableRoute(spaceId: string, id: string, expected: PersonalWriteBoundary): PersonalProductRouteView;
}
