import type {PersonalSaydoEvents,SaydoEventMappingInput} from '../adapters/sqlite/personal-saydo-events.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
export async function personalSaydoEventHttp(method:string,url:URL,c:{events:PersonalSaydoEvents;vault:PersonalVault;owner():void;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}){
 if(url.pathname!=='/v3/owner/personal/saydo-events')return false;c.owner();
 if(method==='GET'){
  for(const key of url.searchParams.keys())if(!['spaceId','caseId','view','limit','cursor'].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'事件查询字段无效');
  const space=requireText(url.searchParams.get('spaceId'),'spaceId',200),caseId=requireText(url.searchParams.get('caseId'),'caseId',200),s=c.vault.status();if(!s.nodeId)throw new HttpError(409,'资料库尚未建立');const expected={nodeId:s.nodeId,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const view=url.searchParams.get('view');if(view==='mappings'){if(url.searchParams.has('cursor')||url.searchParams.has('limit'))throw new HttpError(400,'映射查询不接受分页字段');c.reply(200,{mappings:c.events.list(space,caseId,expected)});return true;}
  if(view!=='history')throw new HttpError(400,'事件读取视图无效');const raw=url.searchParams.get('limit');if(raw!==null&&!/^(?:[1-9]|[1-4][0-9]|50)$/.test(raw))throw new HttpError(400,'事件分页上限50');const cursor=url.searchParams.has('cursor')?requireText(url.searchParams.get('cursor'),'cursor',4096):undefined;c.reply(200,c.events.history(space,caseId,expected,raw===null?20:Number(raw),cursor));return true;
 }
 if(method!=='POST'||url.search)throw new HttpError(405,'事件写操作需要POST');const body=requireObject(await c.readJson());c.owner();const expected=parsePersonalWriteBoundary(body.expected);
 if(body.action==='register'){assertOnlyKeys(body,['action','mapping','expected']);const mapping=requireObject(body.mapping) as unknown as SaydoEventMappingInput;c.reply(200,{mapping:c.events.register(mapping,expected)});return true;}
 assertOnlyKeys(body,['action','spaceId','id','revision','expected']);const space=requireText(body.spaceId,'spaceId',200),id=requireText(body.id,'id',200);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'事件映射版本无效');const revision=body.revision as number;
 if(body.action==='revoke'){c.reply(200,{mapping:c.events.revoke(space,id,revision,expected)});return true;}
 if(body.action!=='sync'&&body.action!=='sync_window')throw new HttpError(400,'事件操作无效');const abort=new AbortController(),onAbort=()=>abort.abort(),onClose=()=>{if(!c.response.writableEnded)abort.abort();};c.request.once('aborted',onAbort);c.response.once('close',onClose);if(c.request.aborted||c.response.destroyed)abort.abort();
 try{const result=await c.events[body.action==='sync_window'?'syncWindow':'syncOne'](space,id,revision,expected,abort.signal,c.owner);c.owner();if(!abort.signal.aborted)c.reply(200,result);return true;}finally{c.request.removeListener('aborted',onAbort);c.response.removeListener('close',onClose);}
}
