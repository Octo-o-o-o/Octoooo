import type {IncomingMessage} from "node:http";
import type {PersonalHumanRuntime} from "./personal-human-runtime.js";
import type { PersonalMandateProposal, PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { PersonalMandates } from "../adapters/sqlite/personal-mandates.js";
import { assertOnlyKeys,HttpError,requireObject,requireText } from "./validation.js";
export async function personalMandateHttp(method:string,url:URL,context:{request:IncomingMessage;human:PersonalHumanRuntime|null;owner():void;mandates:PersonalMandates|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();const service=context.mandates;if(!service)throw new HttpError(503,"委托服务尚未就绪");const path=url.pathname.slice("/v3/owner/personal/".length);
 const integer=(x:unknown,min=1)=>{if(!Number.isSafeInteger(x)||(x as number)<min)throw new HttpError(400,"版本或分页无效");return x as number;};
 if(method==="GET"){
  for(const k of url.searchParams.keys())if(!["spaceId","caseId","id","limit","cursor","revision"].includes(k)||url.searchParams.getAll(k).length!==1)throw new HttpError(400,"委托查询字段无效");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",128),id=url.searchParams.get("id"),limit=url.searchParams.has("limit")?integer(Number(url.searchParams.get("limit"))):20,cursor=url.searchParams.get("cursor")??undefined;
  if(path==="mandates")context.reply(200,id?service.get(spaceId,requireText(id,"id",128)):service.list(spaceId,requireText(url.searchParams.get("caseId"),"caseId",128),limit,cursor));
  else if(path==="mandate-history")context.reply(200,service.history(spaceId,requireText(id,"id",128),limit,cursor));
  else if(path==="mandate-budget")context.reply(200,service.budgetSnapshot(spaceId,requireText(id,"id",128)));
  else if(path==="mandate-version")context.reply(200,service.version(spaceId,requireText(id,"id",128),integer(Number(url.searchParams.get("revision")))));
  else throw new HttpError(404,"委托接口不存在");return true;
 }
 const body=requireObject(await context.readJson()),bound=requireObject(body.expected);assertOnlyKeys(bound,["nodeId","authorityEpoch","vaultGeneration","restrictionSequence"]);
 const expected:PersonalWriteBoundary={nodeId:requireText(bound.nodeId,"nodeId",200),authorityEpoch:integer(bound.authorityEpoch,0),vaultGeneration:integer(bound.vaultGeneration,0),restrictionSequence:integer(bound.restrictionSequence,0)};
 if(path==="mandate-preview"){assertOnlyKeys(body,["expected","spaceId","id","revision"]);if(!context.human)throw new HttpError(503,"本人认证会话未就绪");context.reply(200,context.human.sessions.run(context.request.headers.cookie,()=>service.previewActivation(requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),integer(body.revision),expected)));return true;}
 if(path==="mandates"){assertOnlyKeys(body,["expected","input"]);context.reply(200,service.propose(requireObject(body.input) as unknown as PersonalMandateProposal,"owner",expected));return true;}
 assertOnlyKeys(body,["expected","action","spaceId","id","revision",...(body.action==="revise"?["input"]:body.action==="activate"?["approval"]:[])]);
 const spaceId=requireText(body.spaceId,"spaceId",128),id=requireText(body.id,"id",128),revision=integer(body.revision);
 if(body.action==="activate"){const approval=requireObject(body.approval);assertOnlyKeys(approval,["challengeId","presentationDigest","proofRef"]);if(!context.human)throw new HttpError(503,"本人认证会话未就绪");context.reply(200,context.human.sessions.run(context.request.headers.cookie,()=>service.activate(spaceId,id,revision,"owner",expected,{challengeId:requireText(approval.challengeId,"challengeId",128),presentationDigest:requireText(approval.presentationDigest,"presentationDigest",64),proofRef:requireText(approval.proofRef,"proofRef",2048)})));}
 else if(body.action==="revoke")context.reply(200,service.revoke(spaceId,id,revision,"owner",expected));
 else if(body.action==="revise")context.reply(200,service.revise(spaceId,id,revision,requireObject(body.input) as unknown as PersonalMandateProposal,"owner",expected));
 else throw new HttpError(400,"未知委托操作");return true;
}
