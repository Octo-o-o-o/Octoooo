import type { SourceObservation, UsageFact } from "@anyvia/contracts/resources";
import type { SourceObservations } from "../modules/sources/application/service.js";
import type { UsageFacts } from "../modules/usage/application/service.js";
import { observationInput } from "../modules/sources/domain/observation.js";
export async function sourceWriteHttp(path: string, context: {
  source(): void;
  readJson(): Promise<unknown>;
  observations: SourceObservations;
  usage: UsageFacts;
  decodeUsage(input: unknown): UsageFact;
  attention(changed: boolean, observation: SourceObservation): Promise<{ activity_id: string } | null>;
  present(): void;
}): Promise<{ status: number; body: unknown }> {
  context.source();
  if (path === "/v2/aindle/usage") {
    context.usage.ingest(context.decodeUsage(await context.readJson()));
    return { status: 200, body: { accepted: true } };
  }
  const { changed, observation } = context.observations.ingestHook(observationInput(await context.readJson()));
  const attention = await context.attention(changed, observation);
  context.present();
  return { status: changed ? 201 : 200, body: { changed, observation, ...(attention === null ? {} : { attention }) } };
}
