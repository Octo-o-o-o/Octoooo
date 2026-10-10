import type {PersonalOpenClawInvocations} from "../adapters/sqlite/personal-openclaw-invocations.js";
import type {ManagedOpenClawInvocations} from "./personal-openclaw-managed.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";

/** Owner authority precedes all body reads. A missing controlled host never gets
 * replaced by an unconfined remote connection. Composition supplies this port. */
export async function personalOpenClawHttp(method:string,url:URL,context:{
 owner():void;invocations:PersonalOpenClawInvocations|null;managed?:ManagedOpenClawInvocations|null;
 readJson():Promise<unknown>;reply(status:number,body:unknown):void;
}){
 context.owner();
 if(method!=="POST"&&method!=="GET")throw new HttpError(405,"OpenClaw method invalid");
 const service=context.invocations;if(!service)throw new HttpError(503,"OpenClaw controlled lifecycle unavailable");
 if(method==="GET"){
  for(const key of url.searchParams.keys())if(!["spaceId","connectionId","id","view","limit","cursor"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"OpenClaw query invalid");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),view=url.searchParams.get("view")??"detail";if(view==="list"){if(url.searchParams.has("id"))throw new HttpError(400,"List does not accept invocation id");context.reply(200,service.list(spaceId,requireText(url.searchParams.get("connectionId"),"connectionId",128),url.searchParams.has("limit")?Number(url.searchParams.get("limit")):20,url.searchParams.get("cursor")??undefined));return true;}if(url.searchParams.has("connectionId"))throw new HttpError(400,"Detail does not accept connection filter");const id=requireText(url.searchParams.get("id"),"id",36);
  if(view==="history")context.reply(200,{kind:"history",...service.history(spaceId,id,url.searchParams.has("limit")?Number(url.searchParams.get("limit")):20,url.searchParams.get("cursor")??undefined)});
  else if(view==="detail"){
   if(url.searchParams.has("limit")||url.searchParams.has("cursor"))throw new HttpError(400,"Detail does not accept history cursor");
   const p=service.get(spaceId,id);context.reply(200,{kind:"detail",id:p.id,caseId:p.caseId,prompt:p.payload.prompt,state:p.state,quarantined:p.quarantined,observation:p.observation,cancellation:p.cancellation??null,projection:p.runProjection??null,dispatch:p.dispatch?{id:p.dispatch.id,state:p.dispatch.state,revision:p.dispatch.revision}:null,modelTarget:p.binding.target});
  }else throw new HttpError(400,"OpenClaw view invalid");
  return true;
 }
 if(url.search)throw new HttpError(400,"OpenClaw POST query invalid");
 const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected),spaceId=requireText(body.spaceId,"spaceId",200);
 if(body.action==="prepare"){
  assertOnlyKeys(body,["action","spaceId","connectionId","connectionRevision","expected"]);
  if(!Number.isSafeInteger(body.connectionRevision)||(body.connectionRevision as number)<1)throw new HttpError(400,"Connection revision invalid");
  if(!context.managed)throw new HttpError(503,"OpenClaw controlled lifecycle unavailable");
  context.reply(200,{kind:"prepared",...await context.managed.prepare(spaceId,requireText(body.connectionId,"connectionId",128),body.connectionRevision as number,expected)});
 }else if(body.action==="preview"){
  assertOnlyKeys(body,["action","clientId","spaceId","caseId","caseRevision","connectionId","prompt","expected"]);
  if(!Number.isSafeInteger(body.caseRevision)||(body.caseRevision as number)<1)throw new HttpError(400,"Case revision invalid");
  const p=service.preview({clientId:requireText(body.clientId,"clientId",36),spaceId,caseId:requireText(body.caseId,"caseId",36),caseRevision:body.caseRevision as number,connectionId:requireText(body.connectionId,"connectionId",128),prompt:requireText(body.prompt,"prompt",16384),expected});
  context.reply(200,{kind:"preview",id:p.id,caseId:p.caseId,connectionId:p.binding.connectionId,prompt:p.payload.prompt,previewDigest:p.previewDigest,expiresAt:p.expiresAt,modelTarget:p.binding.target,maxRequests:1});
 }else if(body.action==="submit"){
  assertOnlyKeys(body,["action","spaceId","id","previewDigest","usageConsent","expected"]);
  if(body.usageConsent!==true)throw new HttpError(400,"Explicit per-invocation usage consent required");
  const id=requireText(body.id,"id",36);service.enqueue(spaceId,id,requireText(body.previewDigest,"previewDigest",64),expected);
  context.reply(200,{kind:"delivery",id,state:service.deliver(spaceId,id,expected).state,execution:"unknown"});
 }else if(body.action==="refreshHistory"){
  assertOnlyKeys(body,["action","spaceId","id","offset","expected"]);
  if(!Number.isSafeInteger(body.offset)||(body.offset as number)<0)throw new HttpError(400,"History offset invalid");
  context.reply(200,{kind:"history_refreshed",...await service.refreshHistory(spaceId,requireText(body.id,"id",36),body.offset as number,expected,AbortSignal.timeout(15000))});
 }else if(body.action==="cancel"){
  assertOnlyKeys(body,["action","spaceId","id","expected"]);const id=requireText(body.id,"id",36);
  context.reply(200,{kind:"cancellation",id,...await service.cancel(spaceId,id,expected),execution:"unknown"});
 }else throw new HttpError(400,"OpenClaw action invalid");
 return true;
}
