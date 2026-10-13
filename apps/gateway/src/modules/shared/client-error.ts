import { ApplicationError } from "./error.js";

export class ClientError extends ApplicationError {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message, status >= 500 ? "unavailable" : "rejected");
    this.name = "ClientError";
    this.status = status;
  }
}
