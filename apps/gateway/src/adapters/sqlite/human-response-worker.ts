import type Database from "better-sqlite3";
import type {NativeHumanRef} from "@anyvia/connector-api";
import type {PersonalDispatch} from "./personal-dispatch.js";
import type {PersonalHumanRequests} from "./personal-human-requests.js";
import type {HumanChannelRegistry} from "./personal-human-decisions.js";
import {ClientError} from "../../modules/shared/client-error.js";
/** Narrow durable-outbox consumer: no planning, no new Grant, no retry of admitted/unknown. */
export class HumanResponseWorker {
 private timer:NodeJS.Timeout|undefined;private running:Promise<void>|undefined;private stopped=false;private after="";
 constructor(private db:Database.Database,private dispatch:PersonalDispatch,private requests:PersonalHumanRequests,private channels:HumanChannelRegistry){}
 start(){if(this.timer||this.stopped)return;this.timer=setInterval(()=>{if(this.running||this.stopped)return;this.running=this.tick().catch(()=>{/* Failure remains visible in durable outbox; no unhandled background rejection. */}).finally(()=>{this.running=undefined;});},500);this.timer.unref();}
 private async tick(){const rows=this.db.prepare("SELECT d.id,h.request_id,r.space_id FROM personal_dispatches d JOIN personal_human_attempts h ON h.dispatch_id=d.id JOIN personal_human_requests r ON r.id=h.request_id WHERE d.state='pending' AND r.erased=0 AND d.id>? ORDER BY d.id LIMIT 4").all(this.after) as Array<{id:string;request_id:string;space_id:string}>;if(rows.length===0){this.after="";return;}for(const row of rows){this.after=row.id;if(this.stopped)return;try{await this.deliver(row.space_id,row.request_id,row.id);}catch{/* No automatic replay of admitted/unknown. Pending stays visible until source reconnect or explicit cancellation. */}}}
 async dispose(){this.stopped=true;clearInterval(this.timer);await this.running;}
 async deliver(spaceId:string,requestId:string,dispatchId:string){
  const request=this.requests.get(spaceId,requestId);if(!request.attempts.some(a=>a.dispatchId===dispatchId))throw new ClientError("回应尝试不属于此请求",409);
  const channel=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch),host=this.channels.executionIdentity(request.sourceRegistrationId,request.native.ref);
  const admitted=this.dispatch.admit(dispatchId,host);if(!admitted.permit)return {state:admitted.view.state,sourceConsumption:"not_confirmed" as const};
  try{
   const consumed=this.dispatch.consumePermit(dispatchId,host,admitted.permit.token),payload=consumed.payload as {nativeRef:NativeHumanRef;result:unknown};
   if(!payload||JSON.stringify(payload.nativeRef)!==JSON.stringify(request.native.ref))throw new ClientError("最终回应原生身份不符",409);
   await channel.respond(payload.nativeRef,payload.result,write=>this.dispatch.withConsumedDelivery(dispatchId,host,consumed.binding,write));
   // A successful pipe write is not source acceptance. No automatic receipt or execution success is invented.
   if(this.dispatch.inspect(dispatchId).state==="admitted")this.dispatch.markUnknown(dispatchId,host);
   return {state:"unknown" as const,transport:"sent" as const,sourceConsumption:"not_confirmed" as const};
  }catch(error){if(this.dispatch.inspect(dispatchId).state==="admitted")this.dispatch.markUnknown(dispatchId,host);throw error;}
 }
}
