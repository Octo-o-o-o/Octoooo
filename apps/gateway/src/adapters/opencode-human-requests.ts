import {createHash} from "node:crypto";
import type {NativeHumanChannel,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot,OpenCodeNativeHumanRef} from "@anyvia/connector-api";
import type {OpenCodeOwnedHttp} from "./opencode-owned-http.js";
import {validateOpenCodeNative} from "./opencode-contract.js";
type Response={action:"reject"}|{action:"permission";reply:"once"}|{action:"answer";answers:string[][]};
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** Live pending reconciliation only; durable history never certifies this channel's coverage.
 * Only a single-owner authenticated runtime may construct it. Existing shared servers are not eligible. */
export class OpenCodeHumanRequests implements NativeHumanChannel {
 readonly protocol="opencode-server" as const;private sequence=0;private stopped=false;
 private readonly requests=new Map<string,NativeHumanRequest>();private readonly listeners=new Set<(v:NativeHumanRequest)=>void>();
 constructor(readonly instanceEpoch:string,readonly sessionId:string,private readonly http:OpenCodeOwnedHttp,private readonly assertCurrent:()=>void){if(!instanceEpoch||!/^ses[a-zA-Z0-9_-]{1,196}$/.test(sessionId))throw Error("Invalid owned OpenCode source");}
 private emit(v:NativeHumanRequest){v.sequence=++this.sequence;v.observedAt=Date.now();for(const listener of this.listeners)listener(structuredClone(v));}
 get active(){return !this.stopped;}
 snapshot():NativeHumanSnapshot{return{instanceEpoch:this.instanceEpoch,sequence:this.sequence,coverage:"connection_only",requests:[...this.requests.values()].map(v=>structuredClone(v))};}
 subscribe(listener:(v:NativeHumanRequest)=>void){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
 private refreshing:Promise<NativeHumanSnapshot>|undefined;
 async refresh(signal:AbortSignal):Promise<NativeHumanSnapshot>{while(this.refreshing){try{await this.refreshing;}catch{/* A later caller must re-read the source after an earlier failed refresh. */}if(signal.aborted)throw Error("OpenCode refresh cancelled");}const pending=this.refreshNow(signal);this.refreshing=pending;try{return await pending;}finally{if(this.refreshing===pending)this.refreshing=undefined;}}
 private async refreshNow(signal:AbortSignal){this.assertCurrent();if(this.stopped)throw Error("OpenCode Human source stopped");const [permissions,questions]=await Promise.all([this.http.read("v2.session.permission.list",{sessionID:this.sessionId},signal),this.http.read("v2.session.question.list",{sessionID:this.sessionId},signal)]);this.assertCurrent();if(signal.aborted||this.stopped||!permissions.ok||!questions.ok)throw Error("OpenCode pending coverage unavailable");
  const all:Array<{kind:"permission"|"question";body:Record<string,unknown>}>=[];for(const [kind,result] of [["permission",permissions],["question",questions]] as const){const data=(result.value as {data:Array<Record<string,unknown>>}).data;for(const body of data)all.push({kind,body});}
  if(all.length>128||Buffer.byteLength(JSON.stringify(all))>1048576)throw Error("OpenCode live pending scope exceeds bounded capacity");const seen=new Set<string>();
  // Validate the whole snapshot before publishing any mutation.
  for(const {kind,body} of all){validateOpenCodeNative(kind==="permission"?"PermissionV2Request":"QuestionV2Request",body);if(body.sessionID!==this.sessionId)throw Error("Cross-session native request");const key=kind+":"+body.id;if(seen.has(key))throw Error("Duplicate native request");seen.add(key);const old=this.requests.get(key);if(old&&old.state!=="pending")throw Error("Native request identity reused after terminal observation");}
  const additions=all.filter(({kind,body})=>!this.requests.has(kind+":"+body.id)).length;if(this.requests.size+additions>256)throw Error("OpenCode request history capacity reached; rebind required");
  for(const {kind,body} of all){const key=kind+":"+body.id,old=this.requests.get(key);if(old&&digest(old.params)===digest(body))continue;
   const ref:OpenCodeNativeHumanRef={protocol:"opencode-server",instanceEpoch:this.instanceEpoch,sessionId:this.sessionId,requestId:String(body.id),kind,revision:(old?.ref.revision??0)+1};
   const value:NativeHumanRequest={ref,method:kind==="permission"?"permission.v2.asked":"question.v2.asked",params:structuredClone(body),item:null,contextComplete:kind==="question"||!!body.source,state:"pending",outcome:"unknown",sequence:0,observedAt:0};this.requests.set(key,value);this.emit(value);
  }
  for(const [key,value]of this.requests)if(value.state==="pending"&&!seen.has(key)){value.state="cleared";this.emit(value);}return this.snapshot();
 }
 private current(ref:NativeHumanRef){this.assertCurrent();if(this.stopped||ref.protocol!=="opencode-server"||ref.instanceEpoch!==this.instanceEpoch||ref.sessionId!==this.sessionId)throw Error("OpenCode source no longer current");const value=this.requests.get(ref.kind+":"+ref.requestId);if(!value||value.state!=="pending"||JSON.stringify(value.ref)!==JSON.stringify(ref))throw Error("OpenCode request changed or was withdrawn");return value;}
 validateResponse(ref:NativeHumanRef,result:unknown):Response{const current=this.current(ref);if(!result||typeof result!=="object"||Array.isArray(result))throw Error("Native response invalid");const r=result as Record<string,unknown>;if(r.action==="reject"&&Object.keys(r).length===1)return{action:"reject"};
  if(ref.protocol!=="opencode-server")throw Error("Native protocol mismatch");
  if(ref.kind==="permission"){if(Object.keys(r).length!==2||r.action!=="permission"||r.reply!=="once"||!current.contextComplete)throw Error("Only exact complete one-time permission is supported; persistent permission is not compiled");return{action:"permission",reply:"once"};}
  const questions=current.params.questions as Array<{options:Array<{label:string}>;multiple?:boolean;custom?:boolean}>;
  if(r.action!=="answer"||Object.keys(r).length!==2||!Array.isArray(r.answers)||r.answers.length!==questions.length||questions.length>32)throw Error("Exact answers to original questions required");
  const answers=r.answers.map((answer:unknown,i:number)=>{const q=questions[i]!;if(!Array.isArray(answer)||answer.length>32||q.multiple!==true&&answer.length>1||answer.some(a=>typeof a!=="string"||!a.trim()||Buffer.byteLength(a)>8192)||new Set(answer).size!==answer.length)throw Error("Native answer invalid");if(q.custom===false&&answer.some(a=>!q.options.some(o=>o.label===a)))throw Error("Source forbids custom answer");return [...answer] as string[];});if(Buffer.byteLength(JSON.stringify(answers))>65536)throw Error("Answer exceeds bound");return{action:"answer",answers};
 }
 async respond(ref:NativeHumanRef,result:unknown,authorizeWrite?:(write:()=>void)=>void):Promise<{state:"sent";execution:"unknown"}>{if(!authorizeWrite)throw Error("Final authority required");const response=this.validateResponse(ref,result),signal=AbortSignal.timeout(10000);await this.refresh(signal);const current=this.current(ref);this.validateResponse(ref,response);if(ref.protocol!=="opencode-server")throw Error("Native protocol mismatch");const parameters={sessionID:ref.sessionId,requestID:ref.requestId};
  const command=ref.kind==="permission"?this.http.prepare("v2.session.permission.reply",parameters,{reply:response.action==="reject"?"reject":"once"}):response.action==="reject"?this.http.prepare("v2.session.question.reject",parameters,undefined):this.http.prepare("v2.session.question.reply",parameters,{answers:(response as Extract<Response,{action:"answer"}>).answers});
  try{const result=await this.http.sendAuthorized(command,signal,write=>authorizeWrite(()=>{this.current(ref);this.validateResponse(ref,response);write();}));if(!result.ok)throw Error("Native request no longer accepted");current.state="sent";this.emit(current);return{state:"sent",execution:"unknown"};}catch(error){current.state="unknown";this.emit(current);throw error;}
 }
 close(){if(this.stopped)return;this.stopped=true;for(const value of this.requests.values())if(value.state==="pending"){value.state="unknown";this.emit(value);}this.requests.clear();this.listeners.clear();}
}
