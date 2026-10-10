import type {IncomingMessage,ServerResponse} from "node:http";
import type {PersonalDeviceInput} from "./personal-device-input.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,requireObject,requireText,HttpError} from "./validation.js";
interface Context {service:PersonalDeviceInput;owner():void;device():string;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}
export async function personalDeviceInputHttp(method:string,url:URL,c:Context){
 const owner=url.pathname==='/v3/owner/personal/device-input',device=url.pathname==='/v3/device/personal/input';if(!owner&&!device)return false;
 c.response.setHeader('Cache-Control','no-store');c.response.setHeader('Pragma','no-cache');c.response.setHeader('Vary','Authorization, x-octo-device-id');
 if(method!=='POST'||url.search)throw new HttpError(405,'设备输入使用明确POST操作');
 const deviceId=device?c.device():null;if(owner)c.owner();
 const body=requireObject(await c.readJson());if(c.request.aborted||c.response.destroyed)throw new HttpError(409,'请求已取消');
 if(owner){c.owner();const expected=parsePersonalWriteBoundary(body.expected);
  if(body.action==='preview'){assertOnlyKeys(body,['action','spaceId','connectionId','caseId','caseRevision','expected','allowedParts']);if(!Number.isSafeInteger(body.caseRevision))throw new HttpError(400,'版本无效');c.reply(200,c.service.permissions.preview(requireText(body.spaceId,'spaceId',128),requireText(body.connectionId,'connectionId',100),requireText(body.caseId,'caseId',100),body.caseRevision as number,expected,body.allowedParts as ("text"|"image")[]|undefined));}
  else if(body.action==='list'){assertOnlyKeys(body,['action','deviceId','expected']);c.reply(200,c.service.permissions.ownerList(requireText(body.deviceId,'deviceId',128),expected));}
  else if(body.action==='grant'){assertOnlyKeys(body,['action','input','expected']);c.reply(201,{permission:c.service.permissions.grant(requireObject(body.input) as unknown as Parameters<typeof c.service.permissions.grant>[0],expected)});}
  else if(body.action==='revoke'){assertOnlyKeys(body,['action','id','revision','expected']);if(!Number.isSafeInteger(body.revision))throw new HttpError(400,'版本无效');c.reply(200,{permission:c.service.permissions.revoke(requireText(body.id,'id',100),body.revision as number,expected)});}
  else throw new HttpError(400,'设备输入授权操作无效');return true;
 }
 if(c.device()!==deviceId)throw new HttpError(409,'设备身份已变化');
 if(body.action==='catalog'){assertOnlyKeys(body,['action']);const result=c.service.permissions.catalog(deviceId!);if(c.device()!==deviceId||JSON.stringify(c.service.permissions.catalog(deviceId!))!==JSON.stringify(result))throw new HttpError(409,'可用输入范围已变化');c.reply(200,result);return true;}
 if(body.action==='mediaContexts'){assertOnlyKeys(body,['action','input','expected']);const expected=parsePersonalWriteBoundary(body.expected),input=requireObject(body.input) as unknown as Parameters<PersonalDeviceInput['mediaOptions']>[1],result=c.service.mediaOptions(deviceId!,input,expected);if(c.request.aborted||c.response.destroyed||c.device()!==deviceId||JSON.stringify(c.service.mediaOptions(deviceId!,input,expected))!==JSON.stringify(result))throw new HttpError(409,'原媒体范围已变化');c.reply(200,result);return true;}
 const expected=parsePersonalWriteBoundary(body.expected);let requestId:string,result:ReturnType<PersonalDeviceInput['status']>;
 if(body.action==='submit'){assertOnlyKeys(body,['action','input','expected']);const input=requireObject(body.input) as unknown as Parameters<PersonalDeviceInput['submit']>[1];if(input.media){const controller=new AbortController(),abort=()=>controller.abort();c.request.once('aborted',abort);c.response.once('close',abort);try{if(c.request.aborted||c.response.destroyed)controller.abort();result=await c.service.submitMedia(deviceId!,input,expected,controller.signal);}finally{c.request.off('aborted',abort);c.response.off('close',abort);}}else result=c.service.submit(deviceId!,input,expected);requestId=result.requestId;}
 else if(body.action==='status'){assertOnlyKeys(body,['action','requestId','expected']);requestId=requireText(body.requestId,'requestId',100);result=c.service.status(deviceId!,requestId,expected);}
 else throw new HttpError(400,'设备输入操作无效');
 if(c.request.aborted||c.response.destroyed||c.device()!==deviceId)throw new HttpError(409,'设备响应已取消');c.service.beforeWrite(deviceId!,requestId,expected,result);c.reply(200,result);return true;
}
