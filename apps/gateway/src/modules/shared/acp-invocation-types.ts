import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
/** Internal attestations are produced by a controlled runtime, never accepted from Owner JSON. */
export interface AcpExecutionBinding {
 protocol:"acp-v1";connectionId:string;connectionRevision:number;connectionEpoch:number;
 hostId:string;instanceEpoch:string;nativeSessionId:string;profileDigest:string;
 modelTarget?:{provider:"grok-build-acp";origin:"https://cli-chat-proxy.grok.com";model:"grok-4.6";accountDigest:string;maxOutputTokens:number;expiresAt:number};
 policy:{evidenceId:string;expiresAt:number;readOnly:true;networkDisabled:boolean;builtInToolsDisabled:true};
}
export interface AcpInvocationPayload {operation:"acp_prompt_v1";prompt:string;maxRequests:1;artifactRevision?:{artifactId:string;versionId:string;sha256:string};continuation?:{priorInvocationId:string;outputDigest:string}}
export interface AcpInvocationRecord {
 id:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 expected:PersonalWriteBoundary;binding:AcpExecutionBinding;payload:AcpInvocationPayload;previewDigest:string;
 representative?:{kind:"mandate_followup_v1";compilerRef:string;mandateId:string;mandateRevision:number;actionId:string};
 expiresAt:number;state:"preview"|"queued";consentDigest:string|null;
 output?:{text:string;truncated:boolean;sha256:string};
 observation:{state:"local_started"|"terminal"|"unknown";stopReason:string|null;remoteAcceptance:"unknown"}|null;
}
export interface AcpInvocationRuntime {
 /** Must recheck current host/session/policy, and reject all presently unverified built-in tool profiles. */
 binding(spaceId:string,connectionId:string,nativeSessionId:string):AcpExecutionBinding;
 continuation?(binding:AcpExecutionBinding):AcpInvocationPayload["continuation"]|null;
 begin(binding:AcpExecutionBinding,dispatchId:string,payload:AcpInvocationPayload,authorizeWrite:(write:()=>void)=>void):void;
 inspect(binding:AcpExecutionBinding,dispatchId:string):AcpInvocationRecord["observation"];
}

export function validAcpExecutionPolicy(binding:AcpExecutionBinding,time:number):boolean {const p=binding.policy,t=binding.modelTarget;return p.readOnly===true&&p.builtInToolsDisabled===true&&!!p.evidenceId&&p.expiresAt>time&&(p.networkDisabled===true&&!t||p.networkDisabled===false&&!!t&&t.provider==="grok-build-acp"&&t.origin==="https://cli-chat-proxy.grok.com"&&t.model==="grok-4.6"&&/^[a-f0-9]{64}$/.test(t.accountDigest)&&Number.isSafeInteger(t.maxOutputTokens)&&t.maxOutputTokens>0&&t.maxOutputTokens<=4096&&t.expiresAt===p.expiresAt);}
