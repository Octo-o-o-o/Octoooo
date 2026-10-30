/** Keep the default unlock/records flow synchronous; load other schemas by feature. */
export const ownerStartupContracts = ["devices", "pairings", "pairing-attention", "personal-vault", "personal-spaces", "personal-workspace-history"] as const;
export type OwnerContractGroup = "startup" | "device" | "documents" | "data" | "responsibility" | "connections";
export function ownerContractGroup(kind: string): OwnerContractGroup {
  if ((ownerStartupContracts as readonly string[]).includes(kind)) return "startup";
  if (!kind.startsWith("personal-")) return "device";
  if (/^personal-(backup|artifacts|device-artifacts)$/.test(kind)) return "documents";
  if (/^personal-(data-|record|attachment|space|vault|local-|import|export|context|key-|action$)/.test(kind)) return "data";
  if (/^personal-(case|obligation|mandate|human|decision|closure|followup|workspace-pending)/.test(kind)) return "responsibility";
  return "connections";
}
