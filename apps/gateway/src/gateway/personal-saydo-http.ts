import type {SaydoKeyCustody} from '../adapters/saydo/key-custody.js';
import type {SaydoPeerRegistry} from '../adapters/saydo/peer-registry.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';

/** 仅由已认证的 Owner 路由装配；登记描述不创建任务或对外披露资料。 */
export async function personalSaydoHttp(method:string,url:URL,context:{keys:SaydoKeyCustody;peers:SaydoPeerRegistry;owner():void;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 if(url.pathname!=='/v3/owner/personal/connections/saydo')return false;
 context.owner();if(method!=='POST'||url.search)throw new HttpError(405,'SayDo连接操作需要POST');
 try{
 const body=requireObject(await context.readJson());context.owner();
 const keys=['action','spaceId','id','revision','expected'];
 assertOnlyKeys(body,body.action==='register'?[...keys,'peerRevision','publicKey','descriptor']:keys);
 const expected=parsePersonalWriteBoundary(body.expected),spaceId=requireText(body.spaceId,'spaceId',200),id=requireText(body.id,'id',200);
 if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'连接版本无效');
 const revision=body.revision as number;let result:unknown;
 if(body.action==='prepare')result=context.keys.prepare(spaceId,id,revision,expected);
 else if(body.action==='erase')result=context.keys.erase(spaceId,id,revision,expected);
 else if(body.action==='register'){
  if(!Number.isSafeInteger(body.peerRevision)||(body.peerRevision as number)<0)throw new HttpError(400,'对端登记版本无效');
  result=context.peers.register(spaceId,id,revision,body.peerRevision as number,requireText(body.publicKey,'publicKey',1024),body.descriptor,expected);
 }else if(body.action==='state'){
  const peer=context.peers.read(spaceId,id,revision,expected);
  result={revision:peer.revision,descriptorDigest:peer.descriptorDigest,identity:peer.descriptor.identity,publicKeyDigest:peer.descriptor.saydoKeyDigest,state:'configured',taskCapability:'not_verified'};
 }else throw new HttpError(400,'SayDo连接操作无效');
 context.reply(200,result);return true;
 }catch(error){
  if(error instanceof Error&&/^saydo_(descriptor|peer|key|installation)_/.test(error.message)){
   if(/descriptor_|peer_(input|key_invalid|key_mismatch|local_binding)/.test(error.message))throw new HttpError(400,'对端登记信息无效，请重新核对公钥与监听信息');
   if(/not_registered|not_prepared/.test(error.message))throw new HttpError(409,'请先完成此连接的本机密钥与对端登记');
   if(/unavailable/.test(error.message))throw new HttpError(503,'本机密钥保护暂不可用');
   throw new HttpError(409,'连接或授权已变化，请返回连接详情重新核对');
  }
  throw error;
 }
}
