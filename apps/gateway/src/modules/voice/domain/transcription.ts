const MAX_ERROR_MESSAGE_LENGTH = 200;
export type SttFailureCode = "stt_unconfigured" | "stt_invalid_command" | "stt_timeout" | "stt_cancelled" | "stt_failed" | "empty_transcript";
export type SttEngine = "primary" | "fallback";

export class SttError extends Error {
  /** 失败发生在主命令还是兜底命令；兜底也失败时 primaryCode 记下主命令的失败码。 */
  engine: SttEngine = "primary";
  primaryCode: SttFailureCode | null = null;

  constructor(readonly code: SttFailureCode, message: string, options?: ErrorOptions) {
    super(message.length > MAX_ERROR_MESSAGE_LENGTH ? message.slice(0, MAX_ERROR_MESSAGE_LENGTH) : message, options);
  }
}
