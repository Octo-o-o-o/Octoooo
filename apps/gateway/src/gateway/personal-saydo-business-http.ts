import type {PersonalSaydoBusiness,SaydoBusinessJobInput} from '../adapters/sqlite/personal-saydo-business.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
export async function personalSaydoBusinessHttp(method:string,url:URL,c:{business:PersonalSaydoBusiness;vault:PersonalVault;owner():void;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}){
 if(url.pathname!=='/v3/owner/personal/saydo-business')return false;c.owner();c.response.setHeader('Cache-Control','no-store');
 if(method==='GET'){
  for(const key of url.searchParams.keys())if(!['spaceId','caseId'].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'业务查询字段无效');
  const space=requireText(url.searchParams.get('spaceId'),'spaceId',200),caseId=requireText(url.searchParams.get('caseId'),'caseId',200),s=c.vault.status();if(!s.nodeId)throw new HttpError(409,'资料库尚未建立');const expected={nodeId:s.nodeId,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  c.reply(200,{jobs:c.business.list(space,caseId,expected)});return true;
 }
 if(method!=='POST'||url.search)throw new HttpError(405,'业务操作需要POST');const body=requireObject(await c.readJson());c.owner();const expected=parsePersonalWriteBoundary(body.expected);c.vault.assertOwnerWriteBoundary(expected);
 if(body.action==='model-info'){assertOnlyKeys(body,['action','expected']);const info=c.business.modelInfo();c.reply(200,{model:info?{recipientId:info.target.recipientId,providerId:info.target.providerId,modelId:info.target.modelId,origin:info.target.origin,path:info.target.path,billing:info.target.billing,digest:info.digest}:null});return true;}
 if(body.action==='register'){assertOnlyKeys(body,['action','input','expected']);const input=requireObject(body.input) as unknown as SaydoBusinessJobInput;c.reply(200,{job:c.business.register(input,expected)});return true;}
 assertOnlyKeys(body,['action','spaceId','id','revision','expected']);const space=requireText(body.spaceId,'spaceId',200),id=requireText(body.id,'id',200);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'业务版本无效');const revision=body.revision as number;
 if(body.action==='revoke'){c.reply(200,{job:c.business.revoke(space,id,revision,expected)});return true;}
 if(body.action!=='run'&&body.action!=='status')throw new HttpError(400,'业务操作无效');const abort=new AbortController(),onAbort=()=>abort.abort(),onClose=()=>{if(!c.response.writableEnded)abort.abort();};c.request.once('aborted',onAbort);c.response.once('close',onClose);if(c.request.aborted||c.response.destroyed)abort.abort();
 try{const result=await c.business[body.action](space,id,revision,expected,abort.signal,c.owner);c.owner();if(!abort.signal.aborted)c.reply(200,{result});return true;}finally{c.request.removeListener('aborted',onAbort);c.response.removeListener('close',onClose);}
}
