import { randomUUID,createHash } from "node:crypto";
import { Ajv, type ValidateFunction } from "ajv";
import { ClientError } from "../client-error.js";
import type { NativeHumanChannel,CodexNativeHumanMethod,CodexNativeHumanRef,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot } from "@anyvia/connector-api";
import {codexHumanSchemas} from "./codex-human-schemas.js";
type CodexRequest = Omit<NativeHumanRequest,"ref"|"method"> & {ref:CodexNativeHumanRef;method:CodexNativeHumanMethod};
import {codexStableHumanIdentity,validateCodexStableHumanFrame,validateCodexStableSchema} from './codex-human-stable-validation.js';
const names={"item/commandExecution/requestApproval":"CommandExecutionRequestApproval","item/fileChange/requestApproval":"FileChangeRequestApproval","item/tool/requestUserInput":"ToolRequestUserInput"} as const;
const ajv=new Ajv({strict:false,allErrors:false,validateFormats:false});
// 只有固定方法映射可选择本地 schema，避免启动时编译所有未使用协议。
const validators=new Map<string,ValidateFunction>();
function validator(name:string):ValidateFunction{
 if(!Object.hasOwn(codexHumanSchemas,name))throw new ClientError("原生回应结构无效",422);
 let result=validators.get(name);
 if(!result){result=ajv.compile(codexHumanSchemas[name as keyof typeof codexHumanSchemas]);validators.set(name,result);}
 return result;
}
const key=(id:string|number)=>JSON.stringify([typeof id,id]);
const validId=(v:unknown):v is string|number=>typeof v==="string"&&v.length>0&&v.length<=256||typeof v==="number"&&Number.isSafeInteger(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** One exclusively owned transport epoch. No automatic reply, no model-derived actions, no replay after disconnect. */
export class CodexHumanRequests implements NativeHumanChannel {
 readonly instanceEpoch=randomUUID();private sequence=0;private closed=false;
 private pendingWrites=new Set<(error:Error)=>void>();
 private requests=new Map<string,CodexRequest>();private items=new Map<string,Record<string,unknown>>();private listeners=new Set<(request:NativeHumanRequest)=>void>();
 constructor(private write:(wire:string,callback:(error?:Error|null)=>void)=>void,private now:()=>number=Date.now,private stableUserInput=false){}
 get sourceIdentity(){return this.stableUserInput?codexStableHumanIdentity:null;}
 private emit(r:NativeHumanRequest){r.sequence=++this.sequence;let failure:unknown;for(const listener of this.listeners){try{listener(structuredClone(r));}catch(error){failure??=error;}}if(failure)throw failure;}
 snapshot():NativeHumanSnapshot{return {instanceEpoch:this.instanceEpoch,sequence:this.sequence,coverage:"connection_only",requests:[...this.requests.values()].map(r=>structuredClone(r))};}
 subscribe(listener:(r:NativeHumanRequest)=>void){if(this.closed)throw new ClientError("原生请求连接已失效",409);this.listeners.add(listener);return()=>this.listeners.delete(listener);}
 receive(frame:{id?:unknown;method?:string;params?:unknown}):boolean{
  if(this.closed)return false;
  if(this.stableUserInput){validateCodexStableHumanFrame(frame);if(frame.id!==undefined&&frame.method!=="item/tool/requestUserInput")return false;}
  if(frame.id!==undefined&&frame.method&&Object.hasOwn(names,frame.method)){
   if(!validId(frame.id)||!object(frame.params)||Buffer.byteLength(JSON.stringify(frame.params))>64*1024)throw new ClientError("原生请求身份或容量无效",422);
   const method=frame.method as CodexNativeHumanMethod,params=frame.params;
   if(this.stableUserInput)validateCodexStableSchema(names[method]+"Params",params);else if(!validator(names[method]+"Params")(params))throw new ClientError("原生请求不匹配锁定schema",422);
   const nativeKey=key(frame.id),prior=this.requests.get(nativeKey);
   if(prior){if(prior.state!=="pending")throw new ClientError("已终止原生请求ID被重放",409);if(prior.method===method&&digest(prior.params)===digest(params))return true;}
   if(!prior&&this.requests.size>=128)throw new ClientError("原生请求容量已满，需核对并重新连接",429);
   const item=this.items.get(JSON.stringify([params.threadId,params.turnId,params.itemId]))??null;
   const complete=method==="item/tool/requestUserInput"||method==="item/commandExecution/requestApproval"?(method==="item/tool/requestUserInput"||typeof params.command==="string"||object(params.networkApprovalContext)):!!item&&Array.isArray(item.changes);
   const request:CodexRequest={ref:{instanceEpoch:this.instanceEpoch,requestId:frame.id,threadId:String(params.threadId),turnId:String(params.turnId),itemId:String(params.itemId),revision:(prior?.ref.revision??0)+1},method,params:structuredClone(params),item:item?structuredClone(item):null,contextComplete:complete,state:"pending",outcome:"unknown",sequence:0,observedAt:this.now()};this.requests.set(nativeKey,request);this.emit(request);return true;
  }
  if(frame.id!==undefined||!object(frame.params))return false;const p=frame.params;
  if(frame.method==="item/started"&&object(p.item)&&typeof p.item.id==="string"){
   if(Buffer.byteLength(JSON.stringify(p.item))>128*1024||this.items.size>=256)throw new ClientError("原始请求上下文容量不足，拒绝省略",413);
   this.items.set(JSON.stringify([p.threadId,p.turnId,p.item.id]),structuredClone(p.item));return false;
  }
  if(frame.method==="serverRequest/resolved"&&validId(p.requestId)){
   const r=this.requests.get(key(p.requestId));if(r&&r.ref.threadId===p.threadId&&r.state!=="cleared"){r.state="cleared";this.emit(r);}return false;
  }
  if(frame.method==="item/completed"&&object(p.item)){
   const item=p.item;for(const r of this.requests.values())if(r.ref.threadId===p.threadId&&r.ref.turnId===p.turnId&&r.ref.itemId===item.id){r.state="cleared";r.outcome=["completed","failed","declined"].includes(String(item.status))?item.status as "completed"|"failed"|"declined":"unknown";this.emit(r);}
   this.items.delete(JSON.stringify([p.threadId,p.turnId,item.id]));return false;
  }
  if(["turn/completed","thread/closed"].includes(frame.method??""))for(const r of this.requests.values())if(r.ref.threadId===p.threadId&&(frame.method==="thread/closed"||object(p.turn)&&r.ref.turnId===p.turn.id)&&r.state==="pending"){r.state="cleared";this.emit(r);}
  return false;
 }
 validateResponse(ref:NativeHumanRef,result:unknown):unknown {
  const r=this.requests.get(key(ref.requestId));if(this.closed||!r||r.state!=="pending"||JSON.stringify(r.ref)!==JSON.stringify(ref))throw new ClientError("原生请求版本或连接已变化",409);
  if(!object(result)||Buffer.byteLength(JSON.stringify(result))>32*1024)throw new ClientError("原生回应结构无效",422);
  if(this.stableUserInput)validateCodexStableSchema(names[r.method]+"Response",result);else if(!validator(names[r.method]+"Response")(result))throw new ClientError("原生回应结构无效",422);
  if(r.method!=="item/tool/requestUserInput"){
   if(Object.keys(result).join(",")!=="decision"||!["accept","decline","cancel"].includes(String(result.decision)))throw new ClientError("只允许本次批准、拒绝或取消；不授予会话级权限",422);
   if(result.decision==="accept"&&!r.contextComplete)throw new ClientError("关键原始上下文缺失，不能批准",409);
   const available=r.params.availableDecisions;if(Array.isArray(available)&&!available.includes(result.decision))throw new ClientError("选项不在源端许可集合",409);
  }else{
   const questions=r.params.questions as Array<{id:string;isOther?:boolean;options?:Array<{label:string}>|null}>;const answers=result.answers as Record<string,{answers:string[]}>;
   if(Object.keys(result).join(",")!=="answers"||Object.keys(answers).sort().join("\0")!==questions.map(q=>q.id).sort().join("\0"))throw new ClientError("必须完整回应原始问题集合",422);
   for(const q of questions){const a=answers[q.id]!;if(Object.keys(a).join(",")!=="answers"||a.answers.length<1||a.answers.length>32||a.answers.some(v=>!v.trim()||Buffer.byteLength(v)>8192)||q.options?.length&&!q.isOther&&a.answers.some(v=>!q.options!.some(o=>o.label===v)))throw new ClientError("原生回答选项无效",422);}
  }
  return structuredClone(result);
 }
 async respond(ref:NativeHumanRef,result:unknown):Promise<{state:"sent";execution:"unknown"}>{
  result=this.validateResponse(ref,result);const r=this.requests.get(key(ref.requestId))!;
  r.state="sent";this.emit(r);
  await new Promise<void>((resolve,reject)=>{
   let done=false;const fail=(error:Error)=>finish(error),timer=setTimeout(()=>finish(new Error("native write timeout")),10000);
   const finish=(error?:Error|null)=>{if(done)return;done=true;clearTimeout(timer);this.pendingWrites.delete(fail);if(error){if(r.state!=="cleared"){r.state="unknown";if(!this.closed){try{this.emit(r);}catch{/* Transport result remains unknown even if durable ingestion fails. */}}}reject(new ClientError("原生回应投递结果未知，先对账",409));}else resolve();};
   this.pendingWrites.add(fail);try{this.write(JSON.stringify({id:r.ref.requestId,result}),finish);}catch{finish(new Error("native write failed"));}
  });
  return {state:"sent",execution:"unknown"};
 }
 close(){if(this.closed)return;this.closed=true;try{for(const fail of [...this.pendingWrites])fail(new Error("native connection closed"));for(const r of this.requests.values())if(r.state==="pending"||r.state==="sent"){r.state="unknown";try{this.emit(r);}catch{/* Closing must clear every sensitive request and transport waiter. */}}}finally{this.pendingWrites.clear();this.items.clear();this.listeners.clear();this.requests.clear();}}
}
