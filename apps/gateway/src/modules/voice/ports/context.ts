import type { Activity, EventEnvelope, ReplyRecord } from "@anyvia/contracts/types";
import type { Device } from "../../identity/domain/device.js";
import type { SttEngine, SttError } from "../domain/transcription.js";
export interface VoicePorts<Connection> {
  ready(): boolean;
  configured(): boolean;
  transcribe(pcm: Buffer, options: { sampleRate: number; channels: number; signal: AbortSignal }): Promise<{ text: string; engine: SttEngine; primaryError: SttError | null }>;
  device(id: string): Device | null;
  fingerprint(id: string): string;
  active(id: string): boolean;
  hasAssistantQuery(device: Device): boolean;
  activity(id: string): Activity | null;
  visible(device: string, activity: Activity): boolean;
  requireActivity(device: Device, id: string): Activity;
  recordReply(input: { correlationId: string; deviceId: string; text: string; activityId?: string; requestId?: string }): { reply: ReplyRecord; event: EventEnvelope | null };
  assistant(connection: Connection, device: Device, input: { conversationId: string; turnId: string; text: string }): Promise<void>;
  send(connection: Connection, message: unknown): void;
  socketDevice(connection: Connection): string | undefined;
  log(entry: Record<string, unknown>): void;
  error(error: unknown): void;
  clientError(error: unknown): { message: string } | null;
}
