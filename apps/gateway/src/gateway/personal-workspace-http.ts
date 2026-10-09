import type {PersonalWorkspace} from "../adapters/sqlite/personal-workspace.js";
import {HttpError,requireText} from "./validation.js";

/** Both HTTP stacks must call through the registered, authenticated personal router. */
export function personalWorkspaceHttp(method:string,url:URL,context:{owner():void;workspace:PersonalWorkspace|null;reply(status:number,body:unknown):void}):boolean {
  const history=url.pathname==="/v3/owner/personal/workspace-history",pending=url.pathname==="/v3/owner/personal/workspace-pending";
  if(!history&&!pending)return false;
  context.owner();
  if(method!=="GET")throw new HttpError(405,"工作空间投影只支持读取");
  if(!context.workspace)throw new HttpError(503,"工作空间读取服务尚未就绪");
  for(const key of url.searchParams.keys())if(!["spaceId","limit","cursor"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"工作空间查询字段无效");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),rawLimit=url.searchParams.get("limit");
  if(rawLimit!==null&&!/^(?:[1-9]|1[0-9]|20)$/.test(rawLimit))throw new HttpError(400,"分页数量需为1至20");
  const limit=rawLimit===null?20:Number(rawLimit),cursor=url.searchParams.has("cursor")?requireText(url.searchParams.get("cursor"),"cursor",4096):undefined;
  context.reply(200,history?context.workspace.history.list(spaceId,limit,cursor):context.workspace.pending.list(spaceId,limit,cursor));return true;
}
