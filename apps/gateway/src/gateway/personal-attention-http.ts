import type {PersonalAttention} from '../adapters/sqlite/personal-attention.js';
import {assertOnlyKeys,HttpError,requireObject,requireText} from './validation.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
export async function personalAttentionHttp(method:string,url:URL,context:{owner():void;attention:PersonalAttention|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();if(!context.attention)throw new HttpError(503,'提醒服务尚未就绪');
 if(method==='GET'){
  const allowed=url.pathname.endsWith('/attention-policy')?['spaceId']:url.pathname.endsWith('/attention-review')?['spaceId','after','limit']:url.pathname.endsWith('/attention-return')?['spaceId','caseId','since']:['spaceId','limit','cursor'];
  for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'提醒查询字段无效');
  const space=requireText(url.searchParams.get('spaceId'),'spaceId',128);
  if(url.pathname.endsWith('/attention-policy'))context.reply(200,context.attention.policy(space));
  else if(url.pathname.endsWith('/attention-return')){const since=url.searchParams.get('since')??'0';if(!/^[0-9]+$/.test(since))throw new HttpError(400,'回归时间无效');context.reply(200,context.attention.returnCard(space,requireText(url.searchParams.get('caseId'),'caseId',128),Number(since)));}
  else if(url.pathname.endsWith('/attention-review')){const limit=url.searchParams.get('limit')??'20';if(!/^[1-9][0-9]*$/.test(limit))throw new HttpError(400,'分页无效');context.reply(200,context.attention.review(space,url.searchParams.get('after')??'',Number(limit)));}
  else{const limit=url.searchParams.get('limit')??'20';if(!/^[1-9][0-9]*$/.test(limit))throw new HttpError(400,'分页无效');context.reply(200,context.attention.list(space,Number(limit),url.searchParams.get('cursor')??undefined));}
  return true;
 }
 const body=requireObject(await context.readJson());context.owner();assertOnlyKeys(body,['spaceId','revision','rule','expected']);
 if(!Number.isSafeInteger(body.revision)||(body.revision as number)<0)throw new HttpError(400,'提醒规则版本无效');
 context.reply(200,context.attention.savePolicy(requireText(body.spaceId,'spaceId',128),body.revision as number,body.rule,parsePersonalWriteBoundary(body.expected)));return true;
}
