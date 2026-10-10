import type {PersonalWriteBoundary,PersonalCaseState} from '@anyvia/contracts/types';
/** Obtained from current authenticated device repository, never JSON or native output. */
export interface PersonalDeviceIdentityPort {
 usesDatabase(db:unknown):boolean;
 current(deviceId:string):{fingerprint:string;bindingId:string;generation:number;formFactor:string};
}
export interface PersonalDeviceGrant {
 id:string;spaceId:string;deviceId:string;deviceFingerprint:string;bindingId:string;deviceGeneration:number;
 revision:number;state:'active'|'revoked';expected:PersonalWriteBoundary;createdAt:number;expiresAt:number;
 cases:Array<{caseId:string;label:string}>;
 fields:readonly ['label','state','revision'];
 /** Explicit opt-in; missing legacy field is false. Only a generic update notice. */
 notifyUpdates?:boolean;
}
export interface PersonalDeviceSummary {
 version:1;nodeId:string;grantId:string;grantRevision:number;expiresAt:number;
 cases:Array<{caseId:string;label:string;state:PersonalCaseState;revision:number}>;
 actions:readonly []; disclosure:'owner_shared_summary';
 handoff:{kind:'trusted_device_required';credentialsIncluded:false};
}
