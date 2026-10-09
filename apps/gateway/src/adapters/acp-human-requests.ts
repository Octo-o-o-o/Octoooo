import type { NativeHumanChannel, NativeHumanRef, NativeHumanRequest, NativeHumanSnapshot } from "@anyvia/connector-api";
import type { AcpPermission, AcpTransport } from "./acp-transport.js";

/** Same HumanRequest authority and response worker as Codex; only wire representation differs. */
export class AcpHumanRequests implements NativeHumanChannel {
  readonly protocol = "acp-v1" as const;
  constructor(private readonly transport: AcpTransport) {}
  private request(permission: AcpPermission): NativeHumanRequest {
    return {
      ref: structuredClone(permission.ref), method: "session/request_permission",
      params: structuredClone(permission.params), item: structuredClone(permission.params.toolCall),
      contextComplete: permission.contextComplete, state: permission.state, outcome: permission.outcome,
      sequence: permission.sequence, observedAt: permission.observedAt,
    };
  }
  snapshot(): NativeHumanSnapshot {
    const requests = this.transport.snapshot().map((value) => this.request(value));
    return { instanceEpoch: this.transport.instanceEpoch, sequence: Math.max(0, ...requests.map((item) => item.sequence)), coverage: "connection_only", requests };
  }
  subscribe(listener: (request: NativeHumanRequest) => void): () => void {
    return this.transport.subscribe((value) => listener(this.request(value)));
  }
  validateResponse(ref: NativeHumanRef, result: unknown): unknown {
    if (ref.protocol !== "acp-v1") throw new Error("Native response protocol mismatch");
    const response = this.transport.validateResponse(ref, result);
    if (response.outcome.outcome === "selected") {
      const current = this.transport.snapshot().find((item) => JSON.stringify(item.ref) === JSON.stringify(ref));
      const option = current?.params.options.find((item) => response.outcome.outcome === "selected" && item.optionId === response.outcome.optionId);
      if (!option) throw new Error("Native permission option changed");
      if ((option.kind === "allow_once" || option.kind === "allow_always") && !current?.contextComplete) throw new Error("Original native operation context is incomplete");
      // allow_always remains the source's broader policy choice. Human decisions require
      // explicit Owner + operation-bound UV; no representative compiler may consume it.
    }
    return response;
  }
  async respond(ref: NativeHumanRef, result: unknown, authorizeWrite?:(write:()=>void)=>void): Promise<{ state: "sent"; execution: "unknown" }> {
    const response = this.validateResponse(ref, result);
    if (ref.protocol !== "acp-v1") throw new Error("Native response protocol mismatch");
    return this.transport.respond(ref, response,authorizeWrite);
  }
}
