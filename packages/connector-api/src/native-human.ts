export type { CodexNativeHumanMethod,CodexNativeHumanRef,AcpNativeHumanRef,ClaudeNativeHumanRef,OpenCodeNativeHumanRef,OpenClawNativeHumanRef,NativeHumanMethod,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
import type { NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
export interface NativeHumanSourceIdentity {readonly version:string;readonly schemaDigest:string;readonly binarySHA256:string;readonly capability:"user_input_only";readonly experimentalApi:true}
export interface NativeHumanChannel {
 readonly sourceIdentity?:NativeHumanSourceIdentity|null;
 readonly protocol?: "codex-app-server" | "acp-v1" | "claude-agent-sdk" | "opencode-server" | "openclaw-gateway" | undefined;
 snapshot():NativeHumanSnapshot;
 subscribe(listener:(request:NativeHumanRequest)=>void):()=>void;
 validateResponse(ref:NativeHumanRef,result:unknown):unknown;
 respond(ref:NativeHumanRef,result:unknown,authorizeWrite?:(write:()=>void)=>void):Promise<{state:"sent";execution:"unknown"}>;
}
