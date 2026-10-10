import type {PersonalFollowups} from '../adapters/sqlite/personal-followups.js';
import type {FollowupCompileInput} from '../adapters/sqlite/personal-followup-compiler.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
export async function personalFollowupHttp(method:string,url:URL,c:{owner():void;followups:PersonalFollowups|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 c.owner();if(method!=='POST'||url.search)throw new HttpError(405,'有限追问需要POST');const service=c.followups;if(!service)throw new HttpError(503,'受控有限追问尚未配置');const body=requireObject(await c.readJson());c.owner();const expected=parsePersonalWriteBoundary(body.expected),spaceId=requireText(body.spaceId,'spaceId',128);
 if(body.action==='prepare'){assertOnlyKeys(body,['action','spaceId','connectionId','revision','expected']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'连接版本无效');c.reply(200,await service.prepare(spaceId,requireText(body.connectionId,'connectionId',128),body.revision as number,expected));}
 else if(body.action==='compile'){assertOnlyKeys(body,['action','clientId','spaceId','caseId','caseRevision','connectionId','nativeSessionId','prompt','expected']);const input={...body};delete input.action;c.reply(201,service.compile({...input,expected} as unknown as FollowupCompileInput));}
 else if(body.action==='submit'){assertOnlyKeys(body,['action','spaceId','id','mandateId','mandateRevision','actionId','expected']);if(!Number.isSafeInteger(body.mandateRevision)||(body.mandateRevision as number)<1)throw new HttpError(400,'委托版本无效');const id=requireText(body.id,'id',128);service.submit({spaceId,id,mandateId:requireText(body.mandateId,'mandateId',128),mandateRevision:body.mandateRevision as number,actionId:requireText(body.actionId,'actionId',128),expected});service.deliver(spaceId,id,expected);c.reply(200,service.get(spaceId,id,expected));}
 else if(body.action==='inspect'){assertOnlyKeys(body,['action','spaceId','id','expected']);c.reply(200,service.observe(spaceId,requireText(body.id,'id',128),expected));}
 else throw new HttpError(400,'追问操作无效');return true;
}
