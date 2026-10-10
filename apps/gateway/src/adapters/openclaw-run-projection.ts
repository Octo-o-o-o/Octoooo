import {createHash} from "node:crypto";
import {Ajv} from "ajv";
import {ChatEventSchema} from "@openclaw/gateway-protocol/schema";
const valid=new Ajv({strict:false}).compile(ChatEventSchema);
import type {OpenClawRunSource,OpenClawRunProjection} from "../modules/shared/openclaw-run-types.js";
export type {OpenClawRunSource,OpenClawRunProjection} from "../modules/shared/openclaw-run-types.js";
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** Applied only inside the invocation's existing encrypted transaction, after current
 * Case/connection checks. A terminal chat event is output status, never tool-effect settlement. */
export function projectOpenClawRun(previous:OpenClawRunProjection,source:OpenClawRunSource,event:unknown,connectionGap=false):OpenClawRunProjection {
 if(digest(previous.source)!==digest(source))throw Error("openclaw_event_source_changed");
 if(!valid(event))throw Error("openclaw_chat_event_invalid");
 const value=event as unknown as Record<string,unknown>;
 if(value.sessionKey!==source.sessionKey||value.runId!==source.runId||value.agentId!==undefined&&value.agentId!==source.agentId)throw Error("openclaw_chat_identity_changed");
 if(Buffer.byteLength(JSON.stringify(value))>65536)throw Error("openclaw_event_limit");
 const sequence=value.seq as number;if(!Number.isSafeInteger(sequence)||sequence<0)throw Error("openclaw_chat_sequence_invalid");
 const hash=digest(value),next=structuredClone(previous);if(connectionGap)next.coverage="gap";
 if(previous.lastSequence!==null&&sequence<=previous.lastSequence){
  if(sequence===previous.lastSequence&&hash!==previous.lastDigest)throw Error("openclaw_chat_sequence_collision");
  return next;
 }
 if(previous.lastSequence!==null&&sequence!==previous.lastSequence+1)next.coverage="gap";
 // First observed sequence does not assert a complete transcript.
 if(["output_final","aborted","error"].includes(previous.state))throw Error("openclaw_chat_terminal_regression");
 const state=value.state;
 next.state=state==="final"?(value.yielded===true?"output_yielded":"output_final"):state==="aborted"?"aborted":state==="error"?"error":"active";
 next.lastSequence=sequence;next.lastDigest=hash;next.event=structuredClone(value);
 return next;
}
