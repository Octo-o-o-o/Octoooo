import type Database from "better-sqlite3";
import { PresentationService as PresentationApplication } from "../modules/presentation/application/service.js";
import type { PresentationContext } from "../modules/presentation/ports/context.js";
import { createPresentationMedia, type PresentationMediaOptions } from "../adapters/media/presentation.js";
import { SqlitePresentationRepository } from "../adapters/sqlite/presentation.js";
import { SqliteAvatarRepository } from "../adapters/sqlite/avatar.js";
import { presentationHttp, presentationAudio, type HandleInput } from "../gateway/presentation-http.js";
import { ApplicationError } from "../modules/shared/error.js";
import { ClientError } from "../client-error.js";
export type { DeviceActor, AgentSpeech } from "../modules/presentation/domain/records.js";
export type { SpeechTransportResult } from "../modules/presentation/ports/context.js";
export type { HandleInput } from "../gateway/presentation-http.js";
export type PresentationDeps = PresentationContext & PresentationMediaOptions;
/** Transitional constructor/API compatibility; production composes the application directly. */
export class PresentationService extends PresentationApplication {
  constructor(db: Database.Database, deps: PresentationDeps) { super(new SqlitePresentationRepository(db), new SqliteAvatarRepository(db), createPresentationMedia(deps), deps); }
  handle(input: HandleInput) { return presentationHttp(this, input); }
  audio(deviceId: string, jobId: string, range?: string) { return presentationAudio(this, deviceId, jobId, range); }
  override async importAvatar(bytes: Buffer) {
    try { return await super.importAvatar(bytes); }
    catch (error) {
      if (error instanceof ApplicationError && !(error instanceof ClientError)) throw new ClientError(error.message, error.code === "too_large" ? 413 : error.code === "unavailable" ? 503 : 400);
      throw error;
    }
  }
}
