import { createHash } from "node:crypto";

export type OpaqueKind = "sub" | "run" | "host";

export function opaqueId(kind: OpaqueKind, sourceId: string): string {
  const digest = createHash("sha256")
    .update(`watch-lite/v1/${kind}/${sourceId}`)
    .digest("hex");
  return `wl-${kind}-${digest.slice(0, 16)}`;
}
