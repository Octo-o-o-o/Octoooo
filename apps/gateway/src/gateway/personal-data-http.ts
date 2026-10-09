import type { PersonalDataAccess } from "../adapters/sqlite/personal-data-access.js";
import type { DataGrantInput, DataCompileInput } from "../adapters/sqlite/data-access-types.js";
import type { PersonalDispatch } from "../adapters/sqlite/personal-dispatch.js";
import { parsePersonalWriteBoundary } from "./personal-write-boundary-http.js";
import { assertOnlyKeys, requireObject, requireText, HttpError } from "./validation.js";
/** Called only after normal Owner auth/origin enforcement. No processor principal from request headers. */
export async function personalDataHttp(method:string,url:URL,context:{data:PersonalDataAccess;dispatch:PersonalDispatch;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
  const path=url.pathname.split("/").at(-1);
  if(path!=="data-grants"&&path!=="data-contexts")return false;
  if(method==="GET"){
    if(path!=="data-grants")throw new HttpError(405,"资料正文只通过受权Dispatch交付");
    for(const key of url.searchParams.keys())if(!["spaceId","id"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"资料授权查询无效");
    context.reply(200,context.data.grant(requireText(url.searchParams.get("spaceId"),"spaceId",128),requireText(url.searchParams.get("id"),"id",128)));return true;
  }
  const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
  if(path==="data-grants"&&body.action==="create"){assertOnlyKeys(body,["action","expected","grant"]);context.reply(201,context.data.create(requireObject(body.grant) as unknown as DataGrantInput,expected));}
  else if(path==="data-grants"&&body.action==="revoke"){assertOnlyKeys(body,["action","expected","spaceId","id","revision"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"授权版本无效");context.reply(200,context.data.revoke(requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),body.revision as number,expected));}
  else if(path==="data-contexts"&&body.action==="compile"){assertOnlyKeys(body,["action","expected","input"]);context.reply(201,context.data.compile(requireObject(body.input) as unknown as DataCompileInput,expected));}
  else if(path==="data-contexts"&&body.action==="enqueue"){assertOnlyKeys(body,["action","expected","spaceId","id"]);context.reply(202,context.data.enqueue(context.dispatch,requireText(body.spaceId,"spaceId",128),requireText(body.id,"id",128),expected));}
  else throw new HttpError(400,"资料授权操作无效");return true;
}
