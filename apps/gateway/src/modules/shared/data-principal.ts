/** Resolved from trusted installation identity, never transport-supplied claims. */
export interface DataPrincipal {
  id: string; revision: number; locality: "local" | "remote";
  providerId: string; installationId: string; hostKeyId: string;
  hostId: string; connectionId: string; sessionId: string; audience: string;
}
