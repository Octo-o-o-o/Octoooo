import type {PersonalHumanRuntime} from "./personal-human-runtime.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";
export async function personalNativeStatusHttp(method:string,url:URL,context:{owner():void;human:PersonalHumanRuntime|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 context.owner();const service=context.human?.nativeStatus;if(!service)throw new HttpError(503,"受管原生状态服务尚未就绪");
 const uuid=(v:unknown,key:string)=>{const s=requireText(v,key,36);if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s))throw new HttpError(400,key+"标识无效");return s;},integer=(v:unknown)=>{if(!Number.isSafeInteger(v)||(v as number)<1)throw new HttpError(400,"版本或期限无效");return v as number;};
 if(method==="GET"){for(const k of url.searchParams.keys())if(!["spaceId","id"].includes(k)||url.searchParams.getAll(k).length!==1)throw new HttpError(400,"查询字段无效");context.reply(200,service.get(requireText(url.searchParams.get("spaceId"),"spaceId",128),uuid(url.searchParams.get("id"),"id")));return true;}
 const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
 if(url.pathname.endsWith("/native-status-reconcile")){assertOnlyKeys(body,["spaceId","id","expected"]);context.reply(200,service.reconcileSaved(requireText(body.spaceId,"spaceId",128),uuid(body.id,"id"),expected));return true;}
 if(url.pathname.endsWith("/native-status-compile")){assertOnlyKeys(body,["clientId","spaceId","caseId","caseRevision","registrationId","expiresAt","expected"]);context.reply(200,service.compile({clientId:uuid(body.clientId,"clientId"),spaceId:requireText(body.spaceId,"spaceId",128),caseId:uuid(body.caseId,"caseId"),caseRevision:integer(body.caseRevision),registrationId:uuid(body.registrationId,"registrationId"),expiresAt:integer(body.expiresAt),expected}));}
 else{assertOnlyKeys(body,["compilerRef","spaceId","mandateId","mandateRevision","actionId","expected"]);context.reply(200,service.submit({compilerRef:uuid(body.compilerRef,"compilerRef"),spaceId:requireText(body.spaceId,"spaceId",128),mandateId:uuid(body.mandateId,"mandateId"),mandateRevision:integer(body.mandateRevision),actionId:requireText(body.actionId,"actionId",128),expected}));}
 return true;
}
