import type {IncomingMessage,ServerResponse} from "node:http";
import type {PersonalDeviceMedia} from "../adapters/sqlite/personal-device-media.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,requireObject,requireText,HttpError} from "./validation.js";
interface Context {service:PersonalDeviceMedia;owner():void;device():string;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}
/** Identity is rechecked after parsing, per incoming chunk and before returning. */
export async function personalDeviceMediaHttp(method:string,url:URL,c:Context):Promise<boolean>{
 const owner=url.pathname==="/v3/owner/personal/device-media",device=url.pathname==="/v3/device/personal/media";
 if(!owner&&!device)return false;
 c.response.setHeader("Cache-Control","no-store");c.response.setHeader("Pragma","no-cache");c.response.setHeader("Vary","Authorization, x-octo-device-id");
 const deviceId=device?c.device():null;if(owner)c.owner();
 const current=()=>{if(c.request.aborted||c.response.destroyed)throw new HttpError(409,"媒体请求已取消");if(owner)c.owner();else if(c.device()!==deviceId)throw new HttpError(409,"原设备身份已变化");};
 if(method==="POST"&&!url.search){
  const body=requireObject(await c.readJson());current();const expected=parsePersonalWriteBoundary(body.expected);
  if(owner){
   if(body.action==="list"){assertOnlyKeys(body,["action","spaceId","cursor","expected"]);const result=c.service.list(requireText(body.spaceId,"spaceId",100),expected,body.cursor===undefined||body.cursor===null?null:requireObject(body.cursor) as unknown as {after:string;snapshot:string});current();c.reply(200,result);}
   else if(body.action==="history"){assertOnlyKeys(body,["action","id","beforeRevision","expected"]);if(body.beforeRevision!==undefined&&!Number.isSafeInteger(body.beforeRevision))throw new HttpError(400,"历史页标无效");const result=c.service.history(requireText(body.id,"id",100),expected,body.beforeRevision as number|undefined);current();c.reply(200,result);}
   else if(body.action==="grant"){assertOnlyKeys(body,["action","input","expected"]);const result=c.service.grant(requireObject(body.input) as unknown as Parameters<PersonalDeviceMedia["grant"]>[0],expected);current();c.reply(201,{policy:result});}
   else if(body.action==="revoke"){assertOnlyKeys(body,["action","id","revision","expected"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,"版本无效");const result=c.service.revoke(requireText(body.id,"id",100),body.revision as number,expected);current();c.reply(200,{policy:result});}
   else throw new HttpError(400,"媒体上传许可操作无效");return true;
  }
  if(body.action==="policies"){assertOnlyKeys(body,["action","permissionId","expected"]);const policies=c.service.devicePolicies(deviceId!,requireText(body.permissionId,"permissionId",100),expected);current();c.reply(200,policies);return true;}
  let result:ReturnType<PersonalDeviceMedia["status"]>;
  if(body.action==="prepare"){assertOnlyKeys(body,["action","input","expected"]);result=c.service.prepare(deviceId!,requireObject(body.input) as unknown as Parameters<PersonalDeviceMedia["prepare"]>[1],expected);}
  else if(body.action==="status"){if(body.requestId!==undefined){assertOnlyKeys(body,["action","requestId","expected"]);result=c.service.statusByRequest(deviceId!,requireText(body.requestId,"requestId",100),expected);}else{assertOnlyKeys(body,["action","id","expected"]);result=c.service.status(deviceId!,requireText(body.id,"id",100),expected);}}
  else throw new HttpError(400,"媒体上传操作无效");
  current();c.reply(200,c.service.status(deviceId!,result.id,expected));return true;
 }
 if(!device||method!=="PUT")throw new HttpError(405,"媒体仅支持明确POST或设备PUT上传");
 if([...url.searchParams.keys()].some(k=>k!=="id"&&k!=="revision")||url.searchParams.getAll("id").length!==1||url.searchParams.getAll("revision").length!==1)throw new HttpError(400,"上传参数无效");
 const id=requireText(url.searchParams.get("id"),"id",100),revisionText=url.searchParams.get("revision")!;
 if(!/^[1-9][0-9]{0,15}$/.test(revisionText)||!Number.isSafeInteger(Number(revisionText)))throw new HttpError(400,"上传版本无效");
 if(c.request.headers["content-type"]!=="application/octet-stream"||(c.request.headers["content-encoding"]&&c.request.headers["content-encoding"]!=="identity"))throw new HttpError(415,"仅接受未压缩原始媒体流");
 let count=0;for(let i=0;i<c.request.rawHeaders.length;i+=2)if(c.request.rawHeaders[i]?.toLowerCase()==="x-anyvia-personal-boundary")count++;
 const header=c.request.headers["x-anyvia-personal-boundary"];if(count!==1||typeof header!=="string"||header.length>1024)throw new HttpError(400,"缺少唯一原上传边界");
 let value:unknown;try{value=JSON.parse(header);}catch{throw new HttpError(400,"上传边界格式无效");}const expected=parsePersonalWriteBoundary(value);
 const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!c.response.writableFinished)abort();};
 const deadline=setTimeout(abort,120000).unref();c.request.once("aborted",abort);c.response.once("close",closed);
 async function* chunks(){for await(const chunk of c.request.iterator({destroyOnReturn:false})){current();if(controller.signal.aborted)throw new HttpError(409,"上传已取消");yield chunk as Uint8Array;}}
 try{await c.service.upload(deviceId!,id,Number(revisionText),expected,chunks(),controller.signal);current();c.reply(200,c.service.status(deviceId!,id,expected));return true;}
 catch(error){if(!c.request.readableEnded){const cleanup=()=>{clearTimeout(timer);c.request.removeListener("end",cleanup);c.request.removeListener("close",cleanup);};const timer=setTimeout(()=>{cleanup();c.request.destroy();},2000).unref();c.request.once("end",cleanup);c.request.once("close",cleanup);c.request.resume();}throw error;}
 finally{clearTimeout(deadline);c.request.removeListener("aborted",abort);c.response.removeListener("close",closed);}
}
