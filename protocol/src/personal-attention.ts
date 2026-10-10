/** Owner attention permission. It grants no data disclosure or native action. */
export interface PersonalAttentionRule {
 enabled:boolean;
 timeZone:string;
 quiet:null|{days:number[];startMinute:number;endMinute:number};
 urgentDeadline:null|{withinMinutes:number};
 maxPerHour:number;
 mergeMinutes:number;
}
export interface PersonalAttentionPolicy {
 spaceId:string;revision:number;rule:PersonalAttentionRule;updatedAt:number|null;
 quarantined:boolean;
}
export type PersonalAttentionReason="eligible"|"disabled"|"quiet"|"already_read"|"later"|"expired"|"resolved"|"budget"|"clock_uncertain"|"quarantined";
export type PersonalAttentionSourceKind="human"|"obligation";
/** A reference only: clients must reread the source to decide/respond. */
export interface PersonalAttentionItem {
 id:string;spaceId:string;caseId:string;sourceKind:PersonalAttentionSourceKind;sourceId:string;
 sourceRevision:number;reason:PersonalAttentionReason;urgent:boolean;
 deadline:number|null;observedAt:number;admittedAt:number|null;
 delivery:"not_admitted"|"available_in_app";
}
export interface PersonalAttentionList {spaceId:string;items:PersonalAttentionItem[];nextCursor:string|null;workerError:string|null;deliveryChannel:'app_local'}
