import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PersonalProductConnections} from '../adapters/sqlite/personal-product-connections.js';
import {productProfiles,type ProductProfileId} from '../modules/shared/product-connection-types.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
import {productBridgeAction} from './personal-product-bridge-http.js';
/** Only called after normal Owner authentication. No provider claims confer authority. */
export async function personalProductConnectionsHttp(method:string,url:URL,context:{products:PersonalProductConnections|null;owner():void;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}){
 if(url.pathname!=='/v3/owner/personal/product-connections')return false;
 context.owner();context.response.setHeader('Cache-Control','no-store');
 if(method==='GET'&&url.searchParams.get('catalog')==='1'){
  if([...url.searchParams].length!==1)throw new HttpError(400,'产品目录查询无效');
  context.reply(200,{profiles:productProfiles,identityConfigured:!!context.products});return true;
 }
 const service=context.products;if(!service)throw new HttpError(503,'本节点尚未配置真实 OAuth 身份服务');
 if(method==='GET'){
  for(const key of url.searchParams.keys())if(!['spaceId','limit','cursor'].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'产品连接查询无效');
  context.reply(200,service.list(requireText(url.searchParams.get('spaceId'),'spaceId',200),url.searchParams.has('limit')?Number(url.searchParams.get('limit')):20,url.searchParams.get('cursor')??undefined));return true;
 }
 if(method!=='POST'||url.search)throw new HttpError(405,'产品连接操作需要 POST');
 const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);
 if(context.request.aborted||context.response.destroyed)throw new HttpError(409,'产品连接请求已断开');
 let value:unknown,status=200;
 if(typeof body.action==='string'&&body.action.startsWith('bridge-')){
  const controller=new AbortController(),abort=()=>controller.abort();context.request.once('aborted',abort);context.response.once('close',abort);
  try{value=await productBridgeAction(service.bridge,body,expected,controller.signal);context.reply(200,value);return true;}
  finally{context.request.off('aborted',abort);context.response.off('close',abort);}
 }
 if(body.action==='link'){
  assertOnlyKeys(body,['action','input','expected']);const input=requireObject(body.input);assertOnlyKeys(input,['clientId','spaceId','profileId','familyId','label']);
  value=service.link({clientId:requireText(input.clientId,'clientId',100),spaceId:requireText(input.spaceId,'spaceId',200),profileId:requireText(input.profileId,'profileId',100) as ProductProfileId,familyId:requireText(input.familyId,'familyId',100),label:requireText(input.label,'label',100)},expected);status=201;
 }else if(body.action==='history'){
  assertOnlyKeys(body,['action','spaceId','id','expected','limit','cursor']);value=service.history(requireText(body.spaceId,'spaceId',200),requireText(body.id,'id',100),expected,body.limit===undefined?20:Number(body.limit),body.cursor===undefined?undefined:requireText(body.cursor,'cursor',4096));
 }else{
  assertOnlyKeys(body,['action','spaceId','id','revision','expected',...(body.action==='checkReceipt'?['contextId']:[])]);
  if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'产品连接版本无效');
  const spaceId=requireText(body.spaceId,'spaceId',200),id=requireText(body.id,'id',100),revision=body.revision as number;
  if(body.action==='pause'||body.action==='remove')value=service.restrict(spaceId,id,revision,body.action,expected);
  else if(body.action==='checkReceipt')value=service.checkReceipt(spaceId,id,revision,requireText(body.contextId,'contextId',128),expected);
  else throw new HttpError(400,'产品连接操作无效');
 }
 context.reply(status,value);return true;
}
