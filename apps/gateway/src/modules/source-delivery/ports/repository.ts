import type { SourceDeliveryReceipt } from "@anyvia/contracts/source-delivery";
import type { EventEnvelope } from "@anyvia/contracts/types";
export interface DeliveryRow { receipt: SourceDeliveryReceipt; eventId: string; state: "pending" | "sending" | "published" | "unknown" }
export interface SourceDeliveryRepository {
  transaction<T>(f: () => T): T;
  epoch(): { epoch: string; available: boolean };
  find(sourceId: string, id: string): DeliveryRow | null;
  count(): number;
  insert(receipt: SourceDeliveryReceipt, eventId: string): void;
  pending(excludedSources?: readonly string[]): DeliveryRow[];
  claim(sourceId: string, id: string): boolean;
  finish(sourceId: string, id: string, state: "published" | "unknown"): void;
  event(id: string): EventEnvelope | null;
}
