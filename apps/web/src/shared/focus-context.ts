import type { PersonalInputPermission } from "@anyvia/client";

/** Navigation context only: never a credential, grant, or instruction to submit. */
export interface FocusTarget { nodeId: string; spaceId: string; caseId: string; caseRevision: number }
export function matchesFocusTarget(permission: PersonalInputPermission, target?: FocusTarget): boolean {
  return !target || (permission.expected.nodeId === target.nodeId && permission.spaceId === target.spaceId &&
    permission.caseScope.caseId === target.caseId && permission.caseScope.caseRevision === target.caseRevision);
}
