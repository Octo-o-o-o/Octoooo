import type {NativeHumanChannel,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot,OpenClawNativeHumanRef} from "@anyvia/connector-api";
import {isDeepStrictEqual} from "node:util";
import {openClawApprovalSnapshot,type OpenClawApprovalSnapshot,type OpenClawApprovalSource} from "./openclaw-approval-snapshot.js";
import type {OpenClawTaskTransport} from "./openclaw-task-transport.js";
type Response={decision:"deny"|"allow-once"};
/** One exact owned run. Authenticated transport delivers events; gap/close retire
 * the channel. No global pending enumeration, reconnection, or automatic reply. */
export class OpenClawHumanRequests implements NativeHumanChannel {
 readonly protocol="openclaw-gateway" as const;
 private sequence=0;private retired=false;
 private readonly pending=new Map<string,{snapshot:OpenClawApprovalSnapshot;native:NativeHumanRequest}>();
 private readonly responding=new Set<string>();
 private readonly listeners=new Set<(request:NativeHumanRequest)=>void>();
 constructor(readonly instanceEpoch:string,private readonly source:OpenClawApprovalSource,private readonly transport:OpenClawTaskTransport,private readonly assertCurrent:()=>void,private readonly now=Date.now){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(instanceEpoch))throw Error("OpenClaw owned instance epoch invalid");}
 private sourceCurrent(){this.assertCurrent();const m=this.transport.metadata();if(this.retired||m.bootId!==this.source.bootId||m.connectionId!==this.source.connectionId||m.deviceId!==this.source.deviceId)throw Error("OpenClaw Human source changed");}
 private emit(v:NativeHumanRequest){v.sequence=++this.sequence;v.observedAt=this.now();for(const listener of this.listeners)listener(structuredClone(v));}
 snapshot():NativeHumanSnapshot{return{instanceEpoch:this.instanceEpoch,sequence:this.sequence,coverage:"connection_only",requests:[...this.pending.values()].map(v=>structuredClone(v.native))};}
 subscribe(listener:(request:NativeHumanRequest)=>void){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
 requested(payload:unknown){
  this.sourceCurrent();const snapshot=openClawApprovalSnapshot(this.source,payload,this.now()),old=this.pending.get(snapshot.id);
  if(old){if(old.native.state!=="pending"||old.snapshot.digest!==snapshot.digest)throw Error("OpenClaw native approval identity reused");return;}
  if(this.pending.size>=128)throw Error("OpenClaw Human bounded history capacity reached; explicit rebind required");
  const ref:OpenClawNativeHumanRef={protocol:this.protocol,instanceEpoch:this.instanceEpoch,bootId:this.source.bootId,socketConnectionId:this.source.connectionId,deviceId:this.source.deviceId,sessionKey:this.source.sessionKey,nativeSessionId:snapshot.nativeSessionId,runId:this.source.runId,requestId:snapshot.id,revision:1};
  const native:NativeHumanRequest={ref,method:"exec.approval.requested",params:{...structuredClone(snapshot.request),createdAtMs:snapshot.createdAtMs,expiresAtMs:snapshot.expiresAtMs,sourceDigest:snapshot.digest},item:null,contextComplete:true,state:"pending",outcome:"unknown",sequence:0,observedAt:0};this.pending.set(snapshot.id,{snapshot,native});this.emit(native);
 }
 resolved(payload:unknown){this.sourceCurrent();if(!payload||typeof payload!=="object"||!("id" in payload)||typeof payload.id!=="string")throw Error("OpenClaw terminal approval invalid");const item=this.pending.get(payload.id);if(!item)return;item.native.state="cleared";this.emit(item.native);}
 private current(ref:NativeHumanRef){this.sourceCurrent();if(ref.protocol!==this.protocol)throw Error("OpenClaw response protocol mismatch");const item=this.pending.get(ref.requestId);if(!item||item.native.state!=="pending"||!isDeepStrictEqual(item.native.ref,ref)||item.snapshot.expiresAtMs<=this.now())throw Error("OpenClaw request changed or expired");return item;}
 validateResponse(ref:NativeHumanRef,value:unknown):Response{const item=this.current(ref);if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==1||!("decision" in value)||!item.snapshot.choices.includes(value.decision as Response["decision"]))throw Error("Only offered one-time approval or denial is supported");return{decision:value.decision as Response["decision"]};}
 async respond(ref:NativeHumanRef,value:unknown,authorizeWrite?:(write:()=>void)=>void):Promise<{state:"sent";execution:"unknown"}>{
  if(!authorizeWrite)throw Error("OpenClaw final authority required");const response=this.validateResponse(ref,value),item=this.current(ref);if(this.responding.has(item.snapshot.id))throw Error("OpenClaw response already in progress");this.responding.add(item.snapshot.id);
  try{
  // get does not contain a full source identity. It cannot bootstrap a request;
  // only compare the already authenticated event's bounded current presentation.
  const fresh=await this.transport.request("exec.approval.get",{id:ref.requestId},write=>{this.current(ref);write();}) as Record<string,unknown>;
  this.current(ref);if(!fresh||fresh.id!==ref.requestId||fresh.expiresAtMs!==item.snapshot.expiresAtMs||fresh.agentId!==this.source.agentId||fresh.commandText!==item.snapshot.request.command||!Array.isArray(fresh.allowedDecisions)||!fresh.allowedDecisions.includes(response.decision))throw Error("OpenClaw approval presentation changed");
  try{
   await this.transport.request("exec.approval.resolve",{id:ref.requestId,decision:response.decision},write=>authorizeWrite(()=>{this.current(ref);this.validateResponse(ref,response);write();}));
   this.sourceCurrent();if(item.native.state==="pending"){item.native.state="sent";this.emit(item.native);}return{state:"sent",execution:"unknown"};
  }catch(error){if(item.native.state!=="cleared"){item.native.state="unknown";this.emit(item.native);}throw error;}
  }finally{this.responding.delete(item.snapshot.id);}
 }
 close(){if(this.retired)return;this.retired=true;const failures:unknown[]=[];try{for(const item of this.pending.values())if(item.native.state==="pending"){item.native.state="unknown";try{this.emit(item.native);}catch(error){failures.push(error);}}}finally{this.pending.clear();this.listeners.clear();this.responding.clear();}if(failures.length)throw new AggregateError(failures,"OpenClaw Human observer shutdown failed");}
}
