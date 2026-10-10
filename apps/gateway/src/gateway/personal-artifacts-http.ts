import type {PersonalArtifactFilter,PersonalArtifactImport} from "@anyvia/contracts/types";
import type {PersonalArtifacts} from "../adapters/sqlite/personal-artifacts.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";

export async function personalArtifactsHttp(method:string,url:URL,context:{artifacts:PersonalArtifacts|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void;signal?:AbortSignal}):Promise<boolean>{
  const service=context.artifacts;if(!service)throw new HttpError(503,"成果服务尚未就绪");
  const signal=context.signal??new AbortController().signal;
  if(method==="GET"&&url.searchParams.get("action")==="outputs"){
    for(const key of url.searchParams.keys())if(!["action","spaceId","caseId"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"来源成果查询无效");
    context.reply(200,{outputs:await service.outputs(requireText(url.searchParams.get("spaceId"),"spaceId",200),requireText(url.searchParams.get("caseId"),"caseId",200),signal)});return true;
  }
  if(method==="GET"){
    const filterKeys=["name","mimePrefix","producer","caseId","threadId","createdAfter","createdBefore"] as const;
    const allowed=["spaceId","id","versionId","before","limit","cursor",...filterKeys];
    for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"成果查询字段无效");
    const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),id=url.searchParams.get("id"),versionId=url.searchParams.get("versionId");
    if(id){
      if(url.searchParams.has("limit")||url.searchParams.has("cursor")||filterKeys.some(key=>url.searchParams.has(key)))throw new HttpError(400,"详情不接受列表游标或筛选条件");
      const artifact=service.get(spaceId,id);
      if(versionId){if(url.searchParams.has("before"))throw new HttpError(400,"版本详情不接受分页");context.reply(200,{artifact,version:service.version(spaceId,id,versionId)});}
      else{const before=url.searchParams.get("before");if(before!==null&&!/^[1-9][0-9]{0,15}$/.test(before))throw new HttpError(400,"版本分页无效");context.reply(200,{artifact,...service.versions(spaceId,id,before===null?undefined:Number(before))});}
    }else{
      if(versionId!==null||url.searchParams.has("before"))throw new HttpError(400,"缺少成果标识");
      const limit=url.searchParams.get("limit")??"20";if(!/^[1-9][0-9]?$/.test(limit))throw new HttpError(400,"分页数量无效");
      const filter:Record<string,string|number>={};
      for(const key of filterKeys){const value=url.searchParams.get(key);if(value===null)continue;if(key==="createdAfter"||key==="createdBefore"){if(!/^(0|[1-9][0-9]{0,15})$/.test(value))throw new HttpError(400,"成果时间范围无效");filter[key]=Number(value);}else filter[key]=value;}
      context.reply(200,service.list(spaceId,Number(limit),url.searchParams.get("cursor")??undefined,filter as PersonalArtifactFilter));
    }
    return true;
  }
  const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
  if(body.action==="import-agent"){
    assertOnlyKeys(body,["action","input","expected"]);const input=requireObject(body.input);assertOnlyKeys(input,["spaceId","caseId","outputId","artifactId","versionId","title","expectedRevision","parentVersionId"]);
    context.reply(201,await service.importAgent(input as unknown as Parameters<PersonalArtifacts["importAgent"]>[0],expected,signal));return true;
  }
  if(body.action==="request-revision"){
    assertOnlyKeys(body,["action","input","expected"]);const input=requireObject(body.input);assertOnlyKeys(input,["spaceId","artifactId","versionId","sha256","requestId","instruction"]);
    context.reply(202,await service.requestRevision(input as unknown as Parameters<PersonalArtifacts["requestRevision"]>[0],expected,signal));return true;
  }
  if(body.action==="import"){
    assertOnlyKeys(body,["action","input","expected"]);const input=requireObject(body.input);
    assertOnlyKeys(input,["artifactId","versionId","spaceId","title","expectedRevision","parentVersionId","attachmentId","attachmentRevision","sha256","source"]);
    context.reply(201,service.importOwner(input as unknown as PersonalArtifactImport,expected));return true;
  }
  assertOnlyKeys(body,body.action==="accept"?["action","spaceId","id","revision","versionId","sha256","expected"]:["action","spaceId","id","revision","expected"]);
  const spaceId=requireText(body.spaceId,"spaceId",200),id=requireText(body.id,"id",200);
  if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"成果版本无效");
  if(body.action==="accept")context.reply(200,{artifact:service.acceptOwner(spaceId,id,body.revision as number,requireText(body.versionId,"versionId",200),requireText(body.sha256,"sha256",64),expected)});
  else if(body.action==="delete")context.reply(200,service.deleteOwner(spaceId,id,body.revision as number,expected));
  else throw new HttpError(400,"未知成果操作");
  return true;
}
