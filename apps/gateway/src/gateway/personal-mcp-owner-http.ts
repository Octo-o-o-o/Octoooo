import type {PersonalMcpIdentity} from "../adapters/sqlite/personal-mcp-identity.js";
import type {McpInstallationInput} from "../adapters/sqlite/mcp-identity-types.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,requireObject,requireText,HttpError} from "./validation.js";
/** Authentication and trusted Origin checks belong to the enclosing normal Owner entrypoint. */
export async function personalMcpOwnerHttp(method:string,url:URL,context:{identity:PersonalMcpIdentity;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 const path=url.pathname.split("/").at(-1);if(!path||!["mcp-installations","mcp-families","mcp-authorization-requests","mcp-authorization-actions"].includes(path))return false;
 if(method==="GET"){const allowed=path==="mcp-authorization-requests"?["id"]:["after","limit"];for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"安装授权查询无效");const after=url.searchParams.get("after")??"",limit=url.searchParams.has("limit")?Number(url.searchParams.get("limit")):20;let value;if(path==="mcp-installations")value=context.identity.listInstallations(after,limit);else if(path==="mcp-families")value=context.identity.listFamilies(after,limit);else if(path==="mcp-authorization-requests")value=context.identity.request(requireText(url.searchParams.get("id"),"id",200));else throw new HttpError(405,"授权决定需要POST");context.reply(200,value);return true;}
 if(method!=="POST"||url.search)throw new HttpError(405,"安装授权请求方法无效");const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
 if(path==="mcp-installations"&&body.action==="register"){assertOnlyKeys(body,["action","expected","input"]);context.reply(201,context.identity.register(requireObject(body.input) as unknown as McpInstallationInput,expected));}
 else if(path==="mcp-installations"&&body.action==="revoke"){assertOnlyKeys(body,["action","expected","id","revision"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"安装版本无效");context.reply(200,context.identity.revokeInstallation(requireText(body.id,"id",200),body.revision as number,expected));}
 else if(path==="mcp-families"&&body.action==="cleanup"){assertOnlyKeys(body,["action","expected"]);context.reply(200,context.identity.cleanup(expected));}
 else if(path==="mcp-families"&&body.action==="revoke"){assertOnlyKeys(body,["action","expected","id"]);context.reply(200,context.identity.revokeFamily(requireText(body.id,"id",200),expected));}
 else if(path==="mcp-authorization-actions"&&body.action==="decide"){assertOnlyKeys(body,["action","expected","id","revision","approve"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1||typeof body.approve!=="boolean")throw new HttpError(400,"安装授权决定无效");context.reply(200,context.identity.decide(requireText(body.id,"id",200),body.revision as number,body.approve,expected));}
 else throw new HttpError(400,"安装授权操作无效");return true;
}
