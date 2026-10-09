export type { CodexNativeHumanMethod,CodexNativeHumanRef,AcpNativeHumanRef,NativeHumanMethod,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
import type { NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
export interface NativeHumanChannel {
 readonly protocol?: "codex-app-server" | "acp-v1" | undefined;
 snapshot():NativeHumanSnapshot;
 subscribe(listener:(request:NativeHumanRequest)=>void):()=>void;
 validateResponse(ref:NativeHumanRef,result:unknown):unknown;
 respond(ref:NativeHumanRef,result:unknown,authorizeWrite?:(write:()=>void)=>void):Promise<{state:"sent";execution:"unknown"}>;
}
