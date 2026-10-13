export const ownerActivityStatusFilters = [
  "unread",
  "read",
  "dismissed",
  "all",
] as const;
export type OwnerActivityStatusFilter = (typeof ownerActivityStatusFilters)[number];
