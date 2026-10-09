import type { PersonalLocalUnlockStatus } from "@anyvia/contracts/types";
export interface LocalUnlockService {
 status(): PersonalLocalUnlockStatus;
 enable(revision:number,generation:number,expectedNodeId:string,signal?:AbortSignal):unknown;
 use(revision:number,generation:number,expectedNodeId:string,signal?:AbortSignal):unknown;
 revoke(revision:number,generation:number,expectedNodeId:string,signal?:AbortSignal):unknown;
 dispose?():void;
}
