import type {DataAttachmentSubject} from "./personal-data-media.js";
import type {OpenCodePreparedMedia} from "./opencode-media-runtime.js";
import type {PersonalDeviceInputBinding} from "./personal-device-input-types.js";
import type {OpenCodeModelTarget} from './opencode-model-target.js';
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
/** Only a host-enforced port can issue this binding. Owner JSON is not attestation. */
export interface OpenCodeExecutionBinding {
 protocol:"opencode-server";connectionId:string;connectionRevision:number;connectionEpoch:number;
 hostId:string;instanceEpoch:string;profileDigest:string;
 modelTarget?:OpenCodeModelTarget|null;
 policy:{evidenceId:string;expiresAt:number;readOnly:true;networkDisabled:boolean;networkRecipientDigest?:string;builtInToolsDisabled:true};
}
export interface OpenCodeContinuation {previousInvocationId:string;sessionId:string;checkpoint:{cursor:number;terminalEventId:string;digest:string};artifact:{artifactId:string;versionId:string;sha256:string}}
export interface OpenCodeInvocationPayload {continuation?:OpenCodeContinuation;media?:{contextId:string;subjects:DataAttachmentSubject[];recipientId:string;instanceEpoch:string};operation:"opencode_prompt_v1";prompt:string;maxRequests:1;requestedSessionId:string;requestedMessageId:string}
export interface OpenCodeInvocationRecord {
 continuedBy?:string;
 deviceInputBinding?:PersonalDeviceInputBinding;
 id:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 expected:PersonalWriteBoundary;binding:OpenCodeExecutionBinding;payload:OpenCodeInvocationPayload;previewDigest:string;
 expiresAt:number;state:"preview"|"queued";consentDigest:string|null;
 cancellation?:{state:"requested"|"source_accepted"|"unknown";requestedAt:number};
 observation:{state:"native_admitted"|"unknown";sessionId:string|null;messageId:string|null;admittedSeq:number|null;execution:"unknown"}|null;
}
export interface OpenCodeInvocationRuntime {
 continuationCheckpoint?(binding:OpenCodeExecutionBinding,id:string,signal:AbortSignal):Promise<OpenCodeContinuation["checkpoint"]>;
 stopConnection(connectionId:string):void;
 binding(spaceId:string,connectionId:string):OpenCodeExecutionBinding;
 /** New native session and prompt writes must each invoke the same consumed Dispatch final guard.
  * Requested IDs are durable intent fields, never evidence of native acceptance. */
 begin(binding:OpenCodeExecutionBinding,dispatchId:string,payload:OpenCodeInvocationPayload,authorizeWrite:(write:()=>void)=>void,media?:OpenCodePreparedMedia):void;
 interrupt(binding:OpenCodeExecutionBinding,dispatchId:string,authorizeWrite:(write:()=>void)=>void):Promise<void>;
 history(binding:OpenCodeExecutionBinding,dispatchId:string,after:number,signal:AbortSignal):Promise<unknown>;
 inspect(binding:OpenCodeExecutionBinding,dispatchId:string):OpenCodeInvocationRecord["observation"];
}
