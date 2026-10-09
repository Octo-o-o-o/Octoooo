import type { PersonalCases } from "../adapters/sqlite/personal-cases.js";
import type { PersonalObligationCreate } from "../adapters/sqlite/personal-obligations.js";
import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
import { assertOnlyKeys,HttpError,requireObject,requireText } from "./validation.js";
export async function personalObligationHttp(method:string,url:URL,context:{owner():void;cases:PersonalCases|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();if(!context.cases)throw new HttpError(503,"事项服务未就绪");const obligations=context.cases.obligations();
 if(method==="GET"){
  for(const key of url.searchParams.keys())if(!["spaceId","caseId","id","limit","cursor","revision"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"查询字段无效");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),caseId=requireText(url.searchParams.get("caseId"),"caseId",36),id=url.searchParams.get("id");
  const raw=url.searchParams.get("limit")??"20";if(!/^[1-9][0-9]*$/.test(raw))throw new HttpError(400,"分页无效");
  if(url.pathname.endsWith("/case-obligation-history")){context.reply(200,obligations.history(spaceId,caseId,requireText(id,"id",36),Number(raw),url.searchParams.get("cursor")??undefined));return true;}
  if(url.pathname.endsWith("/case-obligation-version")){const revision=url.searchParams.get("revision");if(!revision||!/^[1-9][0-9]*$/.test(revision))throw new HttpError(400,"历史版本无效");context.reply(200,obligations.version(spaceId,caseId,requireText(id,"id",36),Number(revision)));return true;}
  context.reply(200,id?obligations.get(spaceId,caseId,id):obligations.list(spaceId,caseId,Number(raw),url.searchParams.get("cursor")??undefined));return true;
 }
 const body=requireObject(await context.readJson()),binding=requireObject(body.expected);assertOnlyKeys(binding,["nodeId","authorityEpoch","vaultGeneration","restrictionSequence"]);
 const expected:PersonalWriteBoundary={nodeId:requireText(binding.nodeId,"expected.nodeId",200),authorityEpoch:0,vaultGeneration:0,restrictionSequence:0};
 for(const key of ["authorityEpoch","vaultGeneration","restrictionSequence"] as const){if(!Number.isSafeInteger(binding[key])||(binding[key] as number)<0)throw new HttpError(400,"请求代次无效");expected[key]=binding[key] as number;}
 if(url.pathname.endsWith("/case-obligations")){
  assertOnlyKeys(body,["expected","input"]);context.reply(200,obligations.create(requireObject(body.input) as unknown as PersonalObligationCreate,"owner",expected));
 }else{
  assertOnlyKeys(body,["expected","spaceId","caseId","id","revision","action"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"责任版本无效");
  context.reply(200,obligations.change(requireText(body.spaceId,"spaceId",200),requireText(body.caseId,"caseId",36),requireText(body.id,"id",36),body.revision as number,requireObject(body.action) as unknown as Parameters<typeof obligations.change>[4],"owner",expected));
 }return true;
}
