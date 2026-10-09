import type { PersonalDataAccess } from "../adapters/sqlite/personal-data-access.js";
import type { DataGrantInput, DataCompileInput } from "../adapters/sqlite/data-access-types.js";
import type { PersonalDispatch } from "../adapters/sqlite/personal-dispatch.js";
import type {CandidatePermissionInput} from "../adapters/sqlite/personal-candidate-permissions.js";
import { parsePersonalWriteBoundary } from "./personal-write-boundary-http.js";
import { assertOnlyKeys, requireObject, requireText, HttpError } from "./validation.js";
/** Called only after normal Owner auth/origin enforcement. No processor principal from request headers. */
export async function personalDataHttp(method:string,url:URL,context:{data:PersonalDataAccess;dispatch:PersonalDispatch;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
  const path=url.pathname.split("/").at(-1);
  if(path==="candidate-permissions"){
    const service=context.data.candidatePermissions();
    if(method==="GET"){for(const key of url.searchParams.keys())if(!["spaceId","limit","cursor"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"候选权限查询无效");context.reply(200,service.list(requireText(url.searchParams.get("spaceId"),"spaceId",128),url.searchParams.has("limit")?Number(url.searchParams.get("limit")):20,url.searchParams.get("cursor")??undefined));return true;}
    if(method!=="POST")throw new HttpError(405,"候选权限操作方法无效");
    const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
    if(body.action==="create"){assertOnlyKeys(body,["action","expected","input"]);context.reply(201,service.create(requireObject(body.input) as unknown as CandidatePermissionInput,expected));}
    else if(body.action==="revoke"){assertOnlyKeys(body,["action","expected","spaceId","id","revision"]);if(!Number.isSafeInteger(body.revision))throw new HttpError(400,"候选权限版本无效");context.reply(200,service.revoke(requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),body.revision as number,expected));}
    else throw new HttpError(400,"候选权限操作无效");return true;
  }
  if(!path||!["data-grants", "data-contexts", "data-record-options", "data-grant-list", "data-grant-budget", "data-grant-history", "data-grant-version", "data-context-list", "data-context-receipt", "data-principals"].includes(path))return false;
  if(method==="GET"){
    const keys:Record<string,string[]>={"data-record-options":["spaceId","query","limit","cursor"],"data-grants":["spaceId","id"],"data-grant-list":["spaceId","kind","limit","cursor"],"data-grant-budget":["spaceId","id"],"data-grant-history":["spaceId","id","limit","cursor"],"data-grant-version":["spaceId","id","revision"],"data-context-list":["spaceId","limit","cursor"],"data-context-receipt":["spaceId","id"],"data-principals":["spaceId","after"]};
    if(!keys[path])throw new HttpError(405,"资料正文只通过受权Dispatch交付");for(const key of url.searchParams.keys())if(!keys[path]!.includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"资料授权查询无效");
    const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",128),id=()=>requireText(url.searchParams.get("id"),"id",128),limit=url.searchParams.has("limit")?Number(url.searchParams.get("limit")):20,cursor=url.searchParams.get("cursor")??undefined,reader=context.data.ownerReads();
    const value=path==="data-record-options"?context.data.ownerRecordOptions(spaceId,url.searchParams.get("query")??"",limit,cursor):path==="data-grants"?context.data.grant(spaceId,id()):path==="data-grant-list"?reader.list(spaceId,requireText(url.searchParams.get("kind"),"kind",40) as "processor_read"|"recipient_disclosure",limit,cursor):path==="data-grant-budget"?reader.budget(spaceId,id()):path==="data-grant-history"?reader.history(spaceId,id(),limit,cursor):path==="data-grant-version"?reader.version(spaceId,id(),Number(url.searchParams.get("revision"))):path==="data-context-list"?reader.contexts(spaceId,limit,cursor):path==="data-context-receipt"?reader.context(spaceId,id()):context.data.ownerPrincipals(spaceId,url.searchParams.get("after")??"");context.reply(200,value);return true;
  }
  if(!["data-grants","data-contexts"].includes(path))throw new HttpError(405,"只读资料授权接口");
  const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
  if(path==="data-grants"&&body.action==="create"){assertOnlyKeys(body,["action","expected","grant"]);context.reply(201,context.data.create(requireObject(body.grant) as unknown as DataGrantInput,expected));}
  else if(path==="data-grants"&&body.action==="revoke"){assertOnlyKeys(body,["action","expected","spaceId","id","revision"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"授权版本无效");context.reply(200,context.data.revoke(requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),body.revision as number,expected));}
  else if(path==="data-contexts"&&body.action==="compile"){assertOnlyKeys(body,["action","expected","input"]);context.reply(201,context.data.compile(requireObject(body.input) as unknown as DataCompileInput,expected));}
  else if(path==="data-contexts"&&body.action==="enqueue"){assertOnlyKeys(body,["action","expected","spaceId","id"]);context.reply(202,context.data.enqueue(context.dispatch,requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),expected));}
  else throw new HttpError(400,"资料授权操作无效");return true;
}
