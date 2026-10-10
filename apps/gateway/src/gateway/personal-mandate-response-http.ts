import type {PersonalMandateResponses} from '../adapters/sqlite/personal-mandate-responses.js';
import type {MandateResponseCompileInput} from '../adapters/sqlite/personal-mandate-response-compiler.js';
import {assertOnlyKeys,requireObject,requireText,HttpError} from './validation.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
export async function personalMandateResponseHttp(method:string,url:URL,context:{owner():void;mandateResponses:PersonalMandateResponses|null;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 context.owner();const service=context.mandateResponses;if(!service)throw new HttpError(503,'代表回应服务尚未就绪');
 if(method==='GET'){
  if(url.pathname.endsWith('/mandate-response-compile')||[...url.searchParams.keys()].some(k=>!['spaceId','id'].includes(k)||url.searchParams.getAll(k).length!==1))throw new HttpError(400,'代表回应查询无效');
  context.reply(200,service.get(requireText(url.searchParams.get('spaceId'),'spaceId',128),requireText(url.searchParams.get('id'),'id',128)));return true;
 }
 if(method!=='POST'||url.search)throw new HttpError(405,'代表回应需要POST');
 const body=requireObject(await context.readJson());context.owner();const expected=parsePersonalWriteBoundary(body.expected);
 if(url.pathname.endsWith('/mandate-response-compile')){assertOnlyKeys(body,['clientId','spaceId','caseId','caseRevision','requestId','requestRevision','kind','response','preferredDecisions','expiresAt','expected']);context.reply(201,service.compile({...body,expected} as unknown as MandateResponseCompileInput));}
 else {assertOnlyKeys(body,['compilerRef','spaceId','mandateId','mandateRevision','actionId','expected']);context.reply(201,service.submit({...body,expected} as unknown as Parameters<PersonalMandateResponses['submit']>[0]));}
 return true;
}
