import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PersonalDeviceAccess} from '../adapters/sqlite/personal-device-access.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
interface Context {service:PersonalDeviceAccess;owner():void;device():string;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}
export async function personalDeviceHttp(method:string,url:URL,c:Context){
 const owner=url.pathname==='/v3/owner/personal/device-access',device=['/v3/device/personal/catalog','/v3/device/personal/summary'].includes(url.pathname);if(!owner&&!device)return false;
 c.response.setHeader('Cache-Control','no-store');c.response.setHeader('Pragma','no-cache');c.response.setHeader('Vary','Authorization, x-octo-device-id');
 if(device){const id=c.device();if(method!=='GET')throw new HttpError(405,'设备摘要仅允许读取');let result:{payload:unknown;ticket:object};if(url.pathname.endsWith('/catalog')){if(url.search)throw new HttpError(400,'设备目录不接受查询参数');result=c.service.catalog(id);}else{if([...url.searchParams].length!==1||url.searchParams.getAll('grantId').length!==1)throw new HttpError(400,'摘要授权标识无效');result=c.service.prepare(id,requireText(url.searchParams.get('grantId'),'grantId',100));}if(c.request.aborted||c.response.destroyed||c.device()!==id)throw new HttpError(409,'设备连接已失效');c.service.beforeWrite(result.ticket);c.reply(200,result.payload);return true;}
 c.owner();if(method!=='POST'||url.search)throw new HttpError(405,'本人设备授权需要POST');const body=requireObject(await c.readJson()),expected=parsePersonalWriteBoundary(body.expected);if(c.request.aborted||c.response.destroyed)throw new HttpError(409,'请求已取消');c.owner();
 if(body.action==='list'){assertOnlyKeys(body,['action','deviceId','expected']);c.reply(200,c.service.ownerList(requireText(body.deviceId,'deviceId',128),expected));}
 else if(body.action==='grant'){assertOnlyKeys(body,['action','input','expected']);const input=requireObject(body.input);assertOnlyKeys(input,['clientId','spaceId','deviceId','cases','expiresAt','notifyUpdates']);c.reply(201,c.service.grant(input as unknown as Parameters<PersonalDeviceAccess['grant']>[0],expected));}
 else if(body.action==='revoke'){assertOnlyKeys(body,['action','id','revision','expected']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'授权版本无效');c.reply(200,c.service.revoke(requireText(body.id,'id',100),body.revision as number,expected));}
 else throw new HttpError(400,'设备授权操作无效');return true;
}
