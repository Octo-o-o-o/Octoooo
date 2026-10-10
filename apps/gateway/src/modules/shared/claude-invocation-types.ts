import type {OpenCodeModelTarget} from "./opencode-model-target.js";
import type {PersonalDeviceInputBinding} from "./personal-device-input-types.js";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
/** Internal attestations are produced by a controlled runtime, never accepted from Owner JSON. */
export interface ClaudeExecutionBinding {
 protocol:"claude-agent-sdk";connectionId:string;connectionRevision:number;connectionEpoch:number;
 hostId:string;instanceEpoch:string;profileDigest:string;
 modelTarget?:OpenCodeModelTarget|null;
 policy:{evidenceId:string;expiresAt:number;readOnly:true;networkDisabled:boolean;networkRecipientDigest?:string;builtInToolsDisabled:true};
}
export interface ClaudeInvocationPayload {operation:"claude_prompt_v1";prompt:string;maxRequests:1}
export interface ClaudeInvocationRecord {
 deviceInputBinding?:PersonalDeviceInputBinding;
 id:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 expected:PersonalWriteBoundary;binding:ClaudeExecutionBinding;payload:ClaudeInvocationPayload;previewDigest:string;
 expiresAt:number;state:"preview"|"queued";consentDigest:string|null;
 output?:{text:string;truncated:boolean;sha256:string;nativeSessionId:string};
 observation:{state:"local_started"|"terminal"|"unknown";stopReason:string|null;remoteAcceptance:"unknown"}|null;
}
export interface ClaudeInvocationRuntime {
 stopConnection(connectionId:string):void;
 /** Must recheck current host/session/policy, and reject all presently unverified built-in tool profiles. */
 binding(spaceId:string,connectionId:string):ClaudeExecutionBinding;
 begin(binding:ClaudeExecutionBinding,dispatchId:string,payload:ClaudeInvocationPayload,authorizeWrite:(write:()=>void)=>void):void;
 inspect(binding:ClaudeExecutionBinding,dispatchId:string):ClaudeInvocationRecord["observation"];
}
