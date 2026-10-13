import type { ContextState, ContextMode, PublicDevice, EventEnvelope } from "@anyvia/contracts/types";
import type { NewEvent } from "../../activity/ports/journal.js";
import type { Provider, ProviderInventory } from "../domain/provider.js";
export interface RoutingRepository {
  getContext(): ContextState;
  setContext(context: ContextMode, updatedAt: string): ContextState;
  listDevices(): PublicDevice[];
  listEvents(correlationId: string): EventEnvelope[];
  runInTransaction<T>(operation: () => T): T;
}
export interface RoutingJournal { append(input: NewEvent): EventEnvelope }
export interface RoutingProviders {
  inventory: ProviderInventory;
  requireAllowlisted(id: string): Provider;
}
