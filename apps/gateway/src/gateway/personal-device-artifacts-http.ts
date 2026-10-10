import type {IncomingMessage,ServerResponse} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {PersonalDeviceArtifacts} from '../adapters/sqlite/personal-device-artifacts.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
interface Context {service:PersonalDeviceArtifacts;owner():void;device():string;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}
export async function personalDeviceArtifactsHttp(method:string,url:URL,c:Context){
 const owner=url.pathname==='/v3/owner/personal/device-artifacts',device=url.pathname==='/v3/device/personal/artifacts';if(!owner&&!device)return false;
 const {request,response}=c;response.setHeader('Cache-Control','no-store');response.setHeader('Pragma','no-cache');response.setHeader('Vary','Authorization, x-octo-device-id');
 if(device){const id=c.device();if(method!=='GET')throw new HttpError(405,'设备成果仅允许读取');for(const key of url.searchParams.keys())if(!['grantId','content'].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'成果读取参数无效');const grantId=url.searchParams.get('grantId'),content=url.searchParams.get('content');if(content!==null&&content!=='1'||content&&!grantId)throw new HttpError(400,'成果读取参数无效');
  if(!content){const result=grantId?c.service.prepare(id,grantId):c.service.catalog(id);if(request.aborted||response.destroyed||c.device()!==id)throw new HttpError(409,'设备连接已失效');c.service.beforeWrite(result.ticket);c.reply(200,result.payload);return true;}
  const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!response.writableFinished)abort();};const timer=setTimeout(abort,120000).unref();request.once('aborted',abort);response.once('close',closed);
  try{const download=c.service.download(id,requireText(grantId,'grantId',100));const guard=()=>{if(request.aborted||response.destroyed||c.device()!==id)throw new HttpError(409,'设备连接已失效');download.guard();};guard();response.statusCode=200;response.setHeader('Content-Type','application/octet-stream');response.setHeader('Content-Length',download.info.byteLength);response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");response.setHeader('Content-Disposition','attachment; filename="artifact"');const body=(async function*(){for await(const chunk of download.body){guard();yield chunk;}})();await pipeline(Readable.from(body,{objectMode:false}),response,{signal:AbortSignal.any([controller.signal,download.signal])});return true;}
  catch(error){if(response.headersSent||response.destroyed){response.destroy();return true;}throw error;}
  finally{clearTimeout(timer);request.removeListener('aborted',abort);response.removeListener('close',closed);}
 }
 c.owner();if(method!=='POST'||url.search)throw new HttpError(405,'本人成果授权需要POST');const body=requireObject(await c.readJson()),expected=parsePersonalWriteBoundary(body.expected);if(request.aborted||response.destroyed)throw new HttpError(409,'请求已取消');c.owner();
 if(body.action==='list'){assertOnlyKeys(body,['action','deviceId','expected']);c.reply(200,c.service.ownerList(requireText(body.deviceId,'deviceId',128),expected));}
 else if(body.action==='grant'){assertOnlyKeys(body,['action','input','expected']);const input=requireObject(body.input);assertOnlyKeys(input,['clientId','spaceId','deviceId','artifactId','versionId','sha256','expiresAt']);c.reply(201,c.service.grant(input as unknown as Parameters<PersonalDeviceArtifacts['grant']>[0],expected));}
 else if(body.action==='revoke'){assertOnlyKeys(body,['action','id','revision','expected']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'授权版本无效');c.reply(200,c.service.revoke(requireText(body.id,'id',100),body.revision as number,expected));}
 else throw new HttpError(400,'成果授权操作无效');return true;
}
