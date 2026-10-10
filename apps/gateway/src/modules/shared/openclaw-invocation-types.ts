import type {OpenClawModelTarget} from "./openclaw-model-target.js";
import type {OpenClawRunProjection} from "./openclaw-run-types.js";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
export interface OpenClawExecutionBinding {
 protocol:"openclaw-gateway";spaceId:string;connectionId:string;connectionRevision:number;connectionEpoch:number;
 hostId:string;instanceEpoch:string;profileDigest:string;bootId:string;socketConnectionId:string;deviceId:string;agentId:string;
 target:OpenClawModelTarget;
 policy:{evidenceId:string;expiresAt:number};
}
export interface OpenClawContinuation {previousInvocationId:string;sessionId:string;sessionKey:string;checkpoint:{leafEntryId:string;headDigest:string;messageCount:number};artifact:{artifactId:string;versionId:string;sha256:string}}
export interface OpenClawInvocationPayload {continuation?:OpenClawContinuation;operation:"openclaw_prompt_v1";prompt:string;maxRequests:1;requestedSessionKey:string;idempotencyKey:string}
export interface OpenClawInvocationRecord {
 continuedBy?:string;
 id:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 expected:PersonalWriteBoundary;binding:OpenClawExecutionBinding;payload:OpenClawInvocationPayload;previewDigest:string;expiresAt:number;
 state:"preview"|"queued";consentDigest:string|null;
 observation:{sessionId:string|null;runId:string|null;admission:"unknown"|"native_started";execution:"unknown"}|null;
 runProjection?:OpenClawRunProjection;
 cancellation?:{state:"requested"|"source_accepted"|"not_active"|"unknown";requestedAt:number};
}
/** Authenticated owned runtime only. Implementer must recheck actual host scope,
 * not accept a JSON policy assertion. No production implementer means hard rejection. */
export interface OpenClawInvocationRuntime {
 artifacts?(binding:OpenClawExecutionBinding,id:string,authorizeRead:(write:()=>void)=>void,signal:AbortSignal):Promise<Array<{artifactId:string;fileName:string;mimeType:string;bytes:Uint8Array;runId:string}>>;
 continuationCheckpoint?(binding:OpenClawExecutionBinding,id:string,authorizeRead:(write:()=>void)=>void,signal:AbortSignal):Promise<OpenClawContinuation["checkpoint"]>;
 binding(spaceId:string,connectionId:string):OpenClawExecutionBinding;
 assertBinding(binding:OpenClawExecutionBinding,time:number):void;
 begin(binding:OpenClawExecutionBinding,id:string,payload:OpenClawInvocationPayload,authorizeWrite:(write:()=>void)=>void):void;
 history(binding:OpenClawExecutionBinding,id:string,offset:number,authorizeRead:(write:()=>void)=>void,signal:AbortSignal):Promise<unknown>;
 interrupt(binding:OpenClawExecutionBinding,id:string,authorizeWrite:(write:()=>void)=>void):Promise<"source_accepted"|"not_active">;
 stopConnection(connectionId:string):void;
}
