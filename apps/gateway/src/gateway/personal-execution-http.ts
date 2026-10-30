import type {IncomingMessage,ServerResponse} from 'node:http';
import type {RegistrationResponseJSON,AuthenticationResponseJSON} from '@simplewebauthn/server';
import {HostError,type ResourceVector} from '@anyvia/contracts/host';
import type {PersonalExecutionRuntime} from './personal-execution.js';
import {HttpError,assertOnlyKeys,requireObject,requireText} from './validation.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {personalIntegrationOwnerHttp} from './personal-integration-owner-http.js';

// The Owner imports a bounded 256 KiB public file inside an authenticated
// request envelope. The former 64 KiB reader rejected legal signed scopes.
export const PERSONAL_EXECUTION_BODY_BYTES=320*1024;

function bearer(request:IncomingMessage):string{const values=String(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('anyvia-execution-session='));if(values.length!==1)throw new HostError('AUTH_REVOKED');return values[0]!.slice('anyvia-execution-session='.length);}
/** Same-origin BFF. Owner authenticates this surface; original Passkey UV and an
 * explicit identity link independently authenticate execution. No token in JSON. */
export async function personalExecutionHttp(method:string,url:URL,context:{service:PersonalExecutionRuntime|null;owner():void;request:IncomingMessage;response:ServerResponse;readJson():Promise<unknown>;reply(status:number,value:unknown):void}):Promise<boolean>{
  if(url.pathname!=='/v3/owner/personal/execution')return false;
  try{
  context.owner();const service=context.service;if(!service)throw new HttpError(503,'执行服务尚未就绪');
  if(url.search)throw new HttpError(400,'执行设置不接受查询字段');
  context.response.setHeader('cache-control','no-store');
  if(method==='GET'){context.reply(200,await service.status());return true;}
  if(method!=='POST')throw new HttpError(405,'方法不支持');
  const origin=String(context.request.headers.origin??''),expectedOrigin=new URL(service.identity.origin),scheme=(context.request.socket as {encrypted?:boolean}).encrypted?'https:':'http:';
  if(origin!==service.identity.origin||String(context.request.headers.host)!==expectedOrigin.host||scheme!==expectedOrigin.protocol)throw new HostError('AUTH_REVOKED');
  const body=requireObject(await context.readJson()),action=body.action;
  // Body reads can outlive an Owner credential rotation. Reauthenticate this
  // same request before invoking any service or setting a session cookie.
  context.owner();
  if(typeof action==='string'&&action.startsWith('integration.')&&await personalIntegrationOwnerHttp(body,{service,request:context.request,bearer:bearer(context.request),origin,owner:context.owner,reply:context.reply}))return true;
  if(action==='test.stop'){assertOnlyKeys(body,['action','expected','windowId']);const result=await service.stopBoundedOwnerTest(parsePersonalWriteBoundary(body.expected),requireText(body.windowId,'windowId',128));context.owner();context.reply(200,result);}
  else if(action==='registration.options'){assertOnlyKeys(body,['action','expected']);context.reply(200,await service.registrationOptions(parsePersonalWriteBoundary(body.expected)));}
  else if(action==='registration.finish'){assertOnlyKeys(body,['action','expected','id','response']);context.reply(200,await service.registrationFinish(parsePersonalWriteBoundary(body.expected),requireText(body.id,'id',128),requireObject(body.response) as unknown as RegistrationResponseJSON));}
  else if(action==='login.options'){assertOnlyKeys(body,['action']);context.reply(200,await service.loginOptions());}
  else if(action==='login.finish'){
    assertOnlyKeys(body,['action','id','response']);const result=await service.loginFinish(requireText(body.id,'id',128),requireObject(body.response) as unknown as AuthenticationResponseJSON);
    context.owner();
    context.response.setHeader('set-cookie',`anyvia-execution-session=${result.cookie}; HttpOnly; SameSite=Strict; Path=/v3/owner/personal/; Max-Age=900${expectedOrigin.protocol==='https:'?'; Secure':''}`);
    context.reply(200,{authenticated:true,actorId:result.session.actor,deviceId:result.session.device,tenantId:result.session.tenant,csrf:result.session.csrf,strongAuthAt:result.session.strongAuthAt});
  }else if(action==='session'){
    assertOnlyKeys(body,['action']);const session=await service.setupSession(bearer(context.request));context.reply(200,{authenticated:true,actorId:session.actor,deviceId:session.device,tenantId:session.tenant,csrf:session.csrf,strongAuthAt:session.strongAuthAt});
  }else if(action==='session.logout'||action==='session.rotate'){
    assertOnlyKeys(body,['action','csrf']);const token=bearer(context.request),csrf=requireText(body.csrf,'csrf',128);
    if(action==='session.logout'){const result=await service.logout(token,csrf,origin);context.response.setHeader('set-cookie',`anyvia-execution-session=; HttpOnly; SameSite=Strict; Path=/v3/owner/personal/; Max-Age=0${expectedOrigin.protocol==='https:'?'; Secure':''}`);context.reply(200,result);}
    else{const replacement=await service.rotate(token,csrf,origin);context.owner();context.response.setHeader('set-cookie',`anyvia-execution-session=${replacement}; HttpOnly; SameSite=Strict; Path=/v3/owner/personal/; Max-Age=900${expectedOrigin.protocol==='https:'?'; Secure':''}`);context.reply(200,{rotated:true});}
  }else if(action==='recovery.request'){
    assertOnlyKeys(body,['action','expected','csrf']);context.reply(200,await service.recoveryRequest(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected)));
  }else if(action==='recovery.connect'){
    assertOnlyKeys(body,['action','expected','csrf','bundle','authorityFingerprint']);context.reply(200,await service.recoveryConnect(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),body.bundle,requireText(body.authorityFingerprint,'authorityFingerprint',64)));
  }else if(action==='identity.link'){
    assertOnlyKeys(body,['action','expected','confirmed','csrf']);const confirmed=requireObject(body.confirmed);assertOnlyKeys(confirmed,['tenantId','actorId','deviceId','expectedRevision']);
    if(!Number.isSafeInteger(confirmed.expectedRevision)||Number(confirmed.expectedRevision)<0)throw new HttpError(400,'链接版本无效');
    context.reply(200,await service.link(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),{tenantId:requireText(confirmed.tenantId,'tenantId',128),actorId:requireText(confirmed.actorId,'actorId',128),deviceId:requireText(confirmed.deviceId,'deviceId',128),expectedRevision:Number(confirmed.expectedRevision)}));
  }else if(action==='hosts.status'||action==='hosts.list'){
    assertOnlyKeys(body,['action','expected','csrf']);const args=[bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected)] as const;
    context.reply(200,action==='hosts.status'?await service.hostStatus(...args):await service.hostList(...args));
  }else if(action==='hosts.start'){
    assertOnlyKeys(body,['action','expected','csrf','network']);const network=requireObject(body.network);assertOnlyKeys(network,['bind','port']);
    if(!Number.isInteger(network.port)||Number(network.port)<0||Number(network.port)>65535)throw new HttpError(400,'监听端口无效');
    context.reply(200,await service.startHosts(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),{bind:requireText(network.bind,'bind',128),port:Number(network.port)}));
  }else if(action==='hosts.restore'){
    assertOnlyKeys(body,['action','expected','csrf']);context.reply(200,await service.resumeHosts(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected)));
  }else if(action==='hosts.bootstrap'){
    assertOnlyKeys(body,['action','expected','csrf']);context.reply(200,await service.hostBootstrap(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected)));
  }else if(action==='hosts.pairing.approve'){
    assertOnlyKeys(body,['action','expected','csrf','userCode','keyThumbprint','capacity']);const capacity=requireObject(body.capacity),keys=['cpu_millis','memory_bytes','gpu_slots','processes','disk_bytes','bandwidth_bytes'];assertOnlyKeys(capacity,keys);
    const vector=Object.fromEntries(keys.map(key=>[key,requireText(capacity[key],key,32)])) as unknown as ResourceVector;
    context.reply(200,await service.hostPairingApprove(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),{userCode:requireText(body.userCode,'userCode',32),keyThumbprint:requireText(body.keyThumbprint,'keyThumbprint',128),capacity:vector}));
  }else if(action==='hosts.certificate.recover'){
    assertOnlyKeys(body,['action','expected','csrf','request']);context.reply(200,await service.hostCertificateRecover(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),body.request));
  }else if(action==='hosts.manage'){
    assertOnlyKeys(body,['action','expected','csrf','nodeId','operation','expectedRevision']);if(body.operation!=='drain'&&body.operation!=='resume'&&body.operation!=='revoke')throw new HttpError(400,'Host 操作无效');
    context.reply(200,await service.hostManage(bearer(context.request),requireText(body.csrf,'csrf',128),origin,parsePersonalWriteBoundary(body.expected),requireText(body.nodeId,'nodeId',256),body.operation,requireText(body.expectedRevision,'expectedRevision',64)));
  }else throw new HttpError(400,'执行设置操作无效');
  return true;
  }catch(error){if(error instanceof HostError)throw new HttpError(error.code==='AUTH_REVOKED'?401:error.code==='INVALID_REQUEST'?400:409,'执行设置未完成：'+error.code,{code:error.code});throw error;}
}
