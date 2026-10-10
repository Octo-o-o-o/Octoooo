import type {PersonalOpenCodeModelTarget} from "@anyvia/contracts/types";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
/** Owner-created local-input allowance. It is not a provider grant and never authorizes high-impact approvals. */
export interface PersonalDeviceInputPermission {
 id:string;revision:number;state:"active"|"revoked";spaceId:string;label:string;
 deviceId:string;deviceFingerprint:string;bindingId:string;deviceGeneration:number;
 expected:PersonalWriteBoundary;createdAt:number;expiresAt:number;
 target:{hostId:string;connectionId:string;connectionRevision:number;connectionEpoch:number;provider:"codex"|"claude"|"opencode";modelTarget?:PersonalOpenCodeModelTarget};
 caseScope:{caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number};
 allowedParts:readonly ("text"|"transcription"|"image")[];
 maxSubmissions:number;
 /** Cost authority remains solely in each actual Dispatch grant and its reservation. */
 perSubmission:{maxRequests:1;maxCostMicros:number;costUnit:"subscription-request"|"prompt-request"|"USD-micro"};
}
export interface PersonalDeviceInputBinding {
 permissionId:string;permissionRevision:number;submissionId:string;
 draftId:string;draftRevision:number;requestId:string;payloadDigest:string;routeDigest:string;attachmentHashes:readonly string[];
}
declare const deviceInputTicket:unique symbol;
/** Created only after real device authentication + same-DB permission validation; cannot arrive in HTTP JSON. */
export interface PersonalDeviceInputAdmission {readonly [deviceInputTicket]:true}
export interface PersonalDeviceInputCompiled {
 hostId:string;connectionId:string;sessionId:string;nativeRequestId:null;spaceId:string;purpose:string;parameterDigest:string;expiresAt:number;maxCalls:1;maxCostMicros:number;costUnit:"prompt-request"|"subscription-request"|"USD-micro";caseBinding:{caseId:string;spaceId:string;controlGeneration:number;hardConstraintsRevision:number};
}
export interface PersonalDeviceInputAdmissionPort {
 usesDatabase(db:unknown):boolean;
 expiresAt(admission:PersonalDeviceInputAdmission):number;
 /** Must execute inside the provider compiler's original transaction. It binds the actual compiled payload digest. */
 bind(admission:PersonalDeviceInputAdmission,input:{spaceId:string;caseId:string;connectionId:string;invocationId:string;payloadDigest:string;payload:unknown;compiled:PersonalDeviceInputCompiled}):PersonalDeviceInputBinding;
}
/** This interface is internal composition, not a generic client-selected backend/action bypass. */
export interface PersonalDeviceTaskCompiler {
 usesDatabase(db:unknown):boolean;
 preview(input:{submissionId:string;spaceId:string;caseId:string;caseRevision:number;connectionId:string;text:string;expected:PersonalWriteBoundary},admission:PersonalDeviceInputAdmission):{id:string;previewDigest:string;expiresAt:number};
 enqueue(spaceId:string,id:string,previewDigest:string,expected:PersonalWriteBoundary,admission:PersonalDeviceInputAdmission):{id:string;state:string;revision:number};
 /** Reads original durable intent only; never resumes or replays the provider request. */
 inspect(spaceId:string,id:string,expected:PersonalWriteBoundary):{id:string;state:string;revision:number};
}
