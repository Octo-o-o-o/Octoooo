import type {PersonalSaydoEventObservation} from "./personal-saydo-events.js";
import type {PersonalCase,PersonalHumanRequest,PersonalMandate,PersonalObligation,PersonalRecord,PersonalWriteBoundary} from "./personal-node.js";

export interface PersonalWorkspaceScope extends PersonalWriteBoundary {
  ownerId:string;spaceId:string;sequence:number;
}
interface WorkspaceEventBase {
  id:string;objectId:string;caseId:string|null;revision:number;operation:string;observedAt:number;
  evidence:"observed_write"|"migrated_snapshot";
}
export type PersonalWorkspaceEvent=WorkspaceEventBase & (
  {domain:"record";body:PersonalRecord}|{domain:"case";body:PersonalCase}|
  {domain:"obligation";body:PersonalObligation}|{domain:"mandate";body:PersonalMandate}|
  {domain:"human";body:PersonalHumanRequest}|{domain:"saydo";body:{observation:PersonalSaydoEventObservation;quarantined:boolean}}
);
export interface PersonalWorkspaceHistoryPage {
  scope:PersonalWorkspaceScope;events:PersonalWorkspaceEvent[];nextCursor:string|null;scanned:number;
  coverage:"local_persisted_revisions";
}
export interface PersonalWorkspacePendingPage {
  scope:PersonalWorkspaceScope;requests:PersonalHumanRequest[];nextCursor:string|null;scanned:number;
  coverage:"observed_native_human_requests";
}
