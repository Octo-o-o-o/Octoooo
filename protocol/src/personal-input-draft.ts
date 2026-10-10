import type {PersonalWriteBoundary} from "./personal-node.js";
/** Local input content, not a grant, dispatch intent, or proof of remote acceptance. */
export interface PersonalInputOrigin {
 installationId:string;deviceId:string|null;entryPoint:"app"|"voice"|"camera"|"share"|"shortcut"|"watch_handoff";
}
export interface PersonalInputScope {nodeId:string;spaceId:string;deviceBindingId:string;deviceGeneration:number;expected:PersonalWriteBoundary}
export interface PersonalInputRouteIntent {
 hostId:string|null;connectionId:string|null;workspaceId:string|null;
 continuation:{caseId:string;caseRevision:number;nativeSessionId:string;sourceRevision:string}|null;
}
export interface PersonalInputBlob {
 localPartId:string;sha256:string;mime:string;byteLength:number;
 /** Server attachment identity appears only after actual complete upload verification. */
 uploaded:{attachmentId:string;sha256:string;nodeId:string;spaceId:string}|null;
 retention:"until_submitted"|"retain_local";
}
export type PersonalInputPart =
 | {id:string;kind:"text";text:string}
 | {id:string;kind:"image";blob:PersonalInputBlob;previewPartId:string;metadataPolicy:"strip_location";prepared:boolean}
 | {id:string;kind:"audio";blob:PersonalInputBlob;transcription:{state:"pending"|"processing"|"final"|"failed";text:string|null;processor:"on_device"|"remote"|null;processorReadGrantId:string|null;sourceSha256:string|null}};
export interface PersonalInputDraft {
 version:1;id:string;revision:number;createdAt:number;updatedAt:number;origin:PersonalInputOrigin;
 /** Unpaired local capture stays unbound; it cannot be submitted. */
 scope:PersonalInputScope|null;route:PersonalInputRouteIntent;parts:PersonalInputPart[];
 state:"editing"|"preparing"|"ready"|"submitting"|"unknown"|"accepted";
 /** Receipt is a real service result. A network timeout never fabricates one. */
 receipt:{dispatchId:string;nativeSessionId:string|null;nativeRequestId:string|null;observedAt:number}|null;
}
