export type { NativeHumanMethod,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
import type { NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/contracts/types";
export interface NativeHumanChannel {
 snapshot():NativeHumanSnapshot;
 subscribe(listener:(request:NativeHumanRequest)=>void):()=>void;
 validateResponse(ref:NativeHumanRef,result:unknown):unknown;
 respond(ref:NativeHumanRef,result:unknown):Promise<{state:"sent";execution:"unknown"}>;
}
