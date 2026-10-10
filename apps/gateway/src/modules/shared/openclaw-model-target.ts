import {createHash} from "node:crypto";
import type {PersonalOpenClawModelTarget} from "@anyvia/contracts/types";
export type OpenClawModelTarget=PersonalOpenClawModelTarget;
export function openClawRecipientDigest(value:Pick<OpenClawModelTarget,"provider"|"model"|"runtimeId"|"recipientOrigin"|"requestPath">):string{return createHash("sha256").update(JSON.stringify(["openclaw-model-recipient-v1",value.recipientOrigin,value.requestPath,value.provider,value.model,value.runtimeId])).digest("hex");}
/** Syntax/digest check only. A trusted host must still enforce the actual recipient/model/quote. */
export function validateOpenClawModelTarget(value:OpenClawModelTarget):void {
 if(!value||![value.provider,value.model,value.runtimeId,value.costUnit].every(x=>typeof x==="string"&&x.length>0&&Buffer.byteLength(x)<=256&&!/[\r\n\0]/.test(x))||!Number.isSafeInteger(value.maxCostMicros)||value.maxCostMicros<0||value.maxCostMicros>1e12||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<0||typeof value.requestPath!=="string"||!value.requestPath.startsWith("/")||value.requestPath.startsWith("//")||value.requestPath.length>512||/[?#\\\r\n\0]/.test(value.requestPath))throw Error("openclaw_target_invalid");
 const origin=new URL(value.recipientOrigin);if(origin.origin!==value.recipientOrigin||origin.username||origin.password||origin.protocol!=="https:"&&(origin.protocol!=="http:"||!["127.0.0.1","[::1]"].includes(origin.hostname))||value.recipientDigest!==openClawRecipientDigest(value))throw Error("openclaw_target_recipient_changed");
}
