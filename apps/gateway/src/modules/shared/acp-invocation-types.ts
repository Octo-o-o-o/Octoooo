import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
/** Internal attestations are produced by a controlled runtime, never accepted from Owner JSON. */
export interface AcpExecutionBinding {
 protocol:"acp-v1";connectionId:string;connectionRevision:number;connectionEpoch:number;
 hostId:string;instanceEpoch:string;nativeSessionId:string;profileDigest:string;
 policy:{evidenceId:string;expiresAt:number;readOnly:true;networkDisabled:true;builtInToolsDisabled:true};
}
export interface AcpInvocationPayload {operation:"acp_prompt_v1";prompt:string;maxRequests:1}
export interface AcpInvocationRecord {
 id:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 expected:PersonalWriteBoundary;binding:AcpExecutionBinding;payload:AcpInvocationPayload;previewDigest:string;
 expiresAt:number;state:"preview"|"queued";consentDigest:string|null;
 observation:{state:"local_started"|"terminal"|"unknown";stopReason:string|null;remoteAcceptance:"unknown"}|null;
}
export interface AcpInvocationRuntime {
 /** Must recheck current host/session/policy, and reject all presently unverified built-in tool profiles. */
 binding(spaceId:string,connectionId:string,nativeSessionId:string):AcpExecutionBinding;
 begin(binding:AcpExecutionBinding,dispatchId:string,payload:AcpInvocationPayload,authorizeWrite:(write:()=>void)=>void):void;
 inspect(binding:AcpExecutionBinding,dispatchId:string):AcpInvocationRecord["observation"];
}
