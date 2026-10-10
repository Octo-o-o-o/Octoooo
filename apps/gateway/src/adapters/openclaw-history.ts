import {createHash} from "node:crypto";
import type {PersonalOpenClawHistoryPage} from "@anyvia/contracts/types";
export type OpenClawHistoryPage=PersonalOpenClawHistoryPage;
/** A bounded official history page is an observation, not a lossless global journal.
 * The native numeric offset is only a next-read hint, never a durable replay cursor. */
export function validateOpenClawHistory(sessionKey:string,sessionId:string,agentId:string,raw:unknown):OpenClawHistoryPage {
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("openclaw_history_invalid");
 const p=raw as Record<string,unknown>,info=p.sessionInfo as Record<string,unknown>|undefined;
 if(p.sessionKey!==sessionKey||p.sessionId!==sessionId||!info||info.sessionId!==sessionId||info.agentId!==agentId||!Array.isArray(p.messages)||p.messages.length>50||typeof p.hasMore!=="boolean"||!Number.isSafeInteger(p.totalMessages)||(p.totalMessages as number)<0||Buffer.byteLength(JSON.stringify(raw))>65536)throw Error("openclaw_history_identity_or_limit");
 if(p.hasMore&&(!Number.isSafeInteger(p.nextOffset)||(p.nextOffset as number)<1))throw Error("openclaw_history_continuation_invalid");
 if(!Number.isSafeInteger(info.updatedAt)||(info.updatedAt as number)<0||info.activeLeafEntryId!==null&&(typeof info.activeLeafEntryId!=="string"||!info.activeLeafEntryId))throw Error("openclaw_history_head_unavailable");
 return {sessionKey,sessionId,agentId,messages:structuredClone(p.messages),hasMore:p.hasMore,nextOffset:p.hasMore?p.nextOffset as number:null,totalMessages:p.totalMessages as number,headDigest:createHash("sha256").update(JSON.stringify([sessionId,info.updatedAt,info.activeLeafEntryId,p.totalMessages])).digest("hex"),coverage:"observed_page",execution:"unknown"};
}
