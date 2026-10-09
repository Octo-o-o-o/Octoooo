import { personalObligationHttp } from "./personal-obligation-http.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { PersonalCaseConclusionInput } from "@anyvia/contracts/types";
import type { PersonalCaseInput, PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { PersonalCases } from "../adapters/sqlite/personal-cases.js";
import { assertOnlyKeys, HttpError, requireObject, requireText } from "./validation.js";
/** Called only through matched personal Owner routes; authenticate again before any body read. */
export async function personalCaseHttp(method:string,url:URL,context:{owner():void;cases:PersonalCases|null;request:IncomingMessage;response:ServerResponse;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();const cases=context.cases;if(!cases)throw new HttpError(503,"事项服务尚未就绪");
 const path=url.pathname.slice("/v3/owner/personal/".length);
 if(path==="case-obligations"||path==="case-obligation-actions"||path==="case-obligation-history"||path==="case-obligation-version")return personalObligationHttp(method,url,context);
 const integer=(value:unknown,name:string)=>{if(!Number.isSafeInteger(value)||(value as number)<1)throw new HttpError(400,`${name} 无效`);return value as number;};
 if(method==="GET"){
  for(const key of url.searchParams.keys())if(!["spaceId","id","limit","cursor","revision"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"事项查询字段无效");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),id=url.searchParams.get("id");
  const limit=url.searchParams.has("limit")?integer(Number(url.searchParams.get("limit")),"limit"):20,cursor=url.searchParams.get("cursor")??undefined;
  if(path==="cases")context.reply(200,id?cases.get(spaceId,requireText(id,"id",128)):cases.list(spaceId,limit,cursor));
  else if(path==="case-history")context.reply(200,cases.history(spaceId,requireText(id,"id",128),limit,cursor));
  else if(path==="case-version")context.reply(200,cases.version(spaceId,requireText(id,"id",128),integer(Number(url.searchParams.get("revision")),"revision")));
  else throw new HttpError(404,"事项接口不存在");return true;
 }
 const body=requireObject(await context.readJson());
 const binding=requireObject(body.expected);assertOnlyKeys(binding,["nodeId","authorityEpoch","vaultGeneration","restrictionSequence"]);
 const expected:PersonalWriteBoundary={nodeId:requireText(binding.nodeId,"expected.nodeId",200),authorityEpoch:0,vaultGeneration:0,restrictionSequence:0};
 for(const key of ["authorityEpoch","vaultGeneration","restrictionSequence"] as const){
  const value=binding[key];if(!Number.isSafeInteger(value)||(value as number)<0)throw new HttpError(400,`expected.${key} 无效`);expected[key]=value as number;
 }
 if(path==="cases"){
  assertOnlyKeys(body,["expected","clientId","spaceId","rawStatement","interpretation","expectations","hardConstraints"]);
  const input={...body};delete input.expected;
  context.reply(200,cases.create(input as unknown as PersonalCaseInput,"owner",expected));return true;
 }
 assertOnlyKeys(body,["expected","action","spaceId","id","revision","input","reason","acceptanceText","acceptedExceptions","obligationSequence","witnessId","opaqueTarget"]);
 const spaceId=requireText(body.spaceId,"spaceId",200),id=requireText(body.id,"id",128),revision=integer(body.revision,"revision");
 if(body.action==="prepareClose"||body.action==="close"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","reason","acceptanceText","acceptedExceptions","obligationSequence",...(body.action==="close"?["witnessId"]:[])]);
  const input={caseId:id,spaceId,revision,reason:requireText(body.reason,"reason",2048),acceptanceText:requireText(body.acceptanceText,"acceptanceText",4096),acceptedExceptions:body.acceptedExceptions as PersonalCaseConclusionInput["acceptedExceptions"],obligationSequence:body.obligationSequence as number};
  if(body.action==="prepareClose"){
   const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!context.response.writableFinished)abort();};
   context.request.once("aborted",abort);context.response.once("close",closed);
   if(context.request.aborted||context.response.destroyed)abort();
   try{context.reply(200,await cases.obligations().prepareClosure(input,"owner",expected,controller.signal));}
   catch(error){if(!controller.signal.aborted&&!context.response.destroyed)throw error;}
   finally{context.request.removeListener("aborted",abort);context.response.removeListener("close",closed);}
  }else context.reply(200,cases.conclude(input,requireText(body.witnessId,"witnessId",36),"owner",expected));
 }else if(body.action==="reopen"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","reason"]);context.reply(200,cases.reopen(spaceId,id,revision,requireText(body.reason,"reason",2048),"owner",expected));
 }else if(body.action==="prepareHandoff"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","reason"]);context.reply(200,cases.prepareHostHandoff(spaceId,id,revision,requireText(body.reason,"reason",512),"owner",expected));
 }else if(body.action==="handoff"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","reason","opaqueTarget"]);context.reply(200,cases.handoffHost(spaceId,id,revision,requireText(body.opaqueTarget,"opaqueTarget",128),requireText(body.reason,"reason",512),"owner",expected));
 }else if(body.action==="completeHandoff"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision"]);context.reply(200,cases.completeHandoff(spaceId,id,revision,"owner",expected));
 }else if(body.action==="amend"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","input"]);
  const input=requireObject(body.input);assertOnlyKeys(input,["statement","expectations","hardConstraints"]);
  context.reply(200,cases.amend(spaceId,id,revision,input as unknown as Parameters<PersonalCases["amend"]>[3],"owner",expected));
 }else if(body.action==="delete"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision"]);context.reply(200,cases.delete(spaceId,id,revision,"owner",expected));
 }else if(body.action==="pause"||body.action==="takeover"||body.action==="resume"){
  assertOnlyKeys(body,["expected","action","spaceId","id","revision","reason"]);context.reply(200,cases.control(spaceId,id,revision,body.action,requireText(body.reason,"reason",2048),"owner",expected));
 }else throw new HttpError(400,"未知事项操作");return true;
}
