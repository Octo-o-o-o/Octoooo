import {createHash} from "node:crypto";
export interface OpenClawApprovalSource {
 bootId:string;connectionId:string;deviceId:string;sessionKey:string;sessionId:string;agentId:string;runId:string;
}
export interface OpenClawApprovalSnapshot {
 id:string;source:OpenClawApprovalSource;nativeSessionId:string|null;toolCallId:string|null;
 createdAtMs:number;expiresAtMs:number;request:Record<string,unknown>;digest:string;
 choices:Array<"deny"|"allow-once">;unsupportedChoices:string[];
}
const object=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=="object"||Array.isArray(x))throw Error("openclaw_approval_shape");return x as Record<string,unknown>;};
const identifier=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&Buffer.byteLength(x)<=256&&!/[\r\n\0]/.test(x);
/** Input is an authenticated exec.approval.requested event, NOT a label, Owner
 * payload, or exec.approval.get (which omits the run/session binding).
 * This parser grants no authority. Human/UV/Dispatch must bind its full digest. */
export function openClawApprovalSnapshot(source:OpenClawApprovalSource,payload:unknown,time:number):OpenClawApprovalSnapshot {
 if(Object.values(source).some(x=>!identifier(x))||!Number.isSafeInteger(time)||time<0)throw Error("openclaw_approval_source");
 const p=object(payload),request=object(p.request);
 if(Buffer.byteLength(JSON.stringify(payload))>65536||!identifier(p.id)||!Number.isSafeInteger(p.createdAtMs)||!Number.isSafeInteger(p.expiresAtMs)||(p.createdAtMs as number)<0||(p.expiresAtMs as number)<=(p.createdAtMs as number)||(p.expiresAtMs as number)<=time)throw Error("openclaw_approval_expired_or_invalid");
 if(request.sessionKey!==source.sessionKey||request.agentId!==source.agentId||request.runId!==source.runId||request.sessionId!==null&&request.sessionId!==source.sessionId||request.toolCallId!==null&&!identifier(request.toolCallId))throw Error("openclaw_approval_source_changed");
 if(typeof request.command!=="string"||!request.command.trim()||!Array.isArray(request.allowedDecisions)||request.allowedDecisions.length>8||request.allowedDecisions.some(x=>!identifier(x)))throw Error("openclaw_approval_context_incomplete");
 const offered=[...new Set(request.allowedDecisions as string[])],choices=offered.filter((x):x is "deny"|"allow-once"=>x==="deny"||x==="allow-once");
 if(!choices.includes("deny"))throw Error("openclaw_approval_rejection_unavailable");
 // Never reinterpret standing approval as a one-shot local Grant. Preserve it
 // visibly as unsupported until a separate bounded authority compiler exists.
 return {id:p.id,source:structuredClone(source),nativeSessionId:request.sessionId as string|null,toolCallId:request.toolCallId as string|null,createdAtMs:p.createdAtMs as number,expiresAtMs:p.expiresAtMs as number,request:structuredClone(request),digest:createHash("sha256").update(JSON.stringify(["openclaw-exec-approval-v1",source,payload])).digest("hex"),choices,unsupportedChoices:offered.filter(x=>!choices.includes(x as "deny"|"allow-once"))};
}
