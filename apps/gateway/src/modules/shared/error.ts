export type ApplicationErrorCode = "internal" | "gone" | "too_large" | "invalid" | "unauthorized" | "conflict" | "forbidden" | "not_found" | "exhausted" | "unavailable" | "rejected";
export class ApplicationError extends Error {
  constructor(message: string, readonly code: ApplicationErrorCode = "invalid") { super(message); this.name = "ApplicationError"; }
}
