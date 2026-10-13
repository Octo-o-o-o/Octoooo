import type { SpriteVariant } from "../../avatar/domain/pack.js";
import type { SpeechAdapter } from "../domain/contract.js";
import type { JobRow, ProfileRow, EnergyEnvelope } from "../domain/records.js";
import type { SpeechTransportResult } from "./context.js";
export interface PreparedSpeech { endpoint: string; adapter: SpeechAdapter; allowLan: boolean; allowLoopback: boolean; headers: Record<string, string>; body: Buffer }
export interface PresentationMedia {
  secrets: { get(name: string): Buffer; put(name: string, bytes: Buffer): void };
  inspect(bytes: Buffer): Promise<{ variants: SpriteVariant[] }>;
  validateEndpoint(input: { adapter: SpeechAdapter; endpoint: string; allowLan: boolean; allowLoopback: boolean }): unknown;
  prepare(job: JobRow, profile: ProfileRow): PreparedSpeech;
  exchange(prepared: PreparedSpeech, signal: AbortSignal): Promise<SpeechTransportResult>;
  decode(profile: ProfileRow, response: SpeechTransportResult): { wav: Buffer; envelope: EnergyEnvelope; sampleRate: number; sampleRateSource: string };
}
