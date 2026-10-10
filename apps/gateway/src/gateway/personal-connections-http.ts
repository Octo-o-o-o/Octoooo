import type {PersonalConnectionTrials} from "../adapters/sqlite/personal-connection-trials.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {PersonalConnections} from "../adapters/sqlite/personal-connections.js";
import type {ConnectionCreate} from "../modules/shared/connection-types.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,requireObject,requireText,HttpError} from "./validation.js";
/** Called only through normal authenticated Owner routing; never a public pairing endpoint. */
export async function personalConnectionsHttp(method:string,url:URL,context:{connectionTrials?:PersonalConnectionTrials|null;connections:PersonalConnections;owner():void;readJson():Promise<unknown>;reply(status:number,body:unknown):void;request:IncomingMessage;response:ServerResponse}){
 if(url.pathname!=="/v3/owner/personal/connections")return false;context.owner();context.response.setHeader('Cache-Control','no-store');
 if(method==='GET'){for(const key of url.searchParams.keys())if(!['spaceId','limit','cursor'].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,'连接查询无效');context.reply(200,context.connections.list(requireText(url.searchParams.get('spaceId'),'spaceId',200),url.searchParams.has('limit')?Number(url.searchParams.get('limit')):20,url.searchParams.get('cursor')??undefined));return true;}
 if(method!=='POST'||url.search)throw new HttpError(405,'连接操作需要POST');
 const abort=new AbortController(),cancel=()=>abort.abort();context.request.once('aborted',cancel);context.response.once('close',cancel);
 try{const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);let value:unknown,status=200;
 if(body.action==='profiles'){assertOnlyKeys(body,['action','expected']);value=context.connections.profiles(expected);}
 else if(body.action==='authenticate'){assertOnlyKeys(body,['action','spaceId','id','revision','methodId','expected']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'Connection revision invalid');value=await context.connections.authenticate(requireText(body.spaceId,'spaceId',200),requireText(body.id,'id',128),body.revision as number,requireText(body.methodId,'methodId',256),expected,abort.signal);}
 else if(body.action==='history'){assertOnlyKeys(body,['action','spaceId','id','limit','cursor','expected']);value=context.connections.history(requireText(body.spaceId,'spaceId',200),requireText(body.id,'id',200),expected,body.limit===undefined?20:Number(body.limit),body.cursor===undefined?undefined:requireText(body.cursor,'cursor',4096));}
 else if(['trialModels','trialPreview','trialSubmit','trialObserve','trialRead'].includes(String(body.action))){const trials=context.connectionTrials;if(!trials)throw new HttpError(503,'试运行编译和唯一派发未接通');const spaceId=requireText(body.spaceId,'spaceId',200);
 if(body.action==='trialModels'){assertOnlyKeys(body,['action','spaceId','id','revision','expected']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'连接版本无效');value=await trials.models(spaceId,requireText(body.id,'id',200),body.revision as number,expected,abort.signal);}
 else if(body.action==='trialPreview'){assertOnlyKeys(body,['action','spaceId','id','revision','clientId','modelId','hardCurrencyAmount','expected','humanCase']);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1||body.hardCurrencyAmount!==null)throw new HttpError(400,'试运行不支持无法强制的金额硬上限');value=await trials.preview({clientId:requireText(body.clientId,'clientId',200),spaceId,connectionId:requireText(body.id,'id',200),connectionRevision:body.revision as number,modelId:requireText(body.modelId,'modelId',200),hardCurrencyAmount:null,expected,...(body.humanCase!==undefined?{humanCase:requireObject(body.humanCase) as unknown as {id:string;revision:number}}:{})},abort.signal);}
 else if(body.action==='trialSubmit'){assertOnlyKeys(body,['action','spaceId','trialId','previewDigest','usageConsent','expected']);if(body.usageConsent!==true)throw new HttpError(400,'需要明确同意本次可能发生的用量和费用');const id=requireText(body.trialId,'trialId',200);trials.submit(spaceId,id,requireText(body.previewDigest,'previewDigest',64),true,expected);await trials.deliver(spaceId,id,abort.signal);value=trials.get(spaceId,id);}
 else if(body.action==='trialObserve'){assertOnlyKeys(body,['action','spaceId','trialId','expected']);value=await trials.observe(spaceId,requireText(body.trialId,'trialId',200),expected);}
 else{assertOnlyKeys(body,['action','spaceId','trialId','expected']);value=trials.get(spaceId,requireText(body.trialId,'trialId',200),expected);}}
 else if(body.action==='create'){assertOnlyKeys(body,['action','input','expected']);value=context.connections.create(requireObject(body.input) as unknown as ConnectionCreate,expected);status=201;}
 else if(body.action==='pairCheck'||body.action==='pairCancel'){assertOnlyKeys(body,['action','spaceId','ticketId','expected']);const spaceId=requireText(body.spaceId,'spaceId',200),ticketId=requireText(body.ticketId,'ticketId',200);value=body.action==='pairCheck'?await context.connections.pairCheck(spaceId,ticketId,expected):await context.connections.pairCancel(spaceId,ticketId,expected);}
 else{assertOnlyKeys(body,['action','spaceId','id','revision','expected','label']);const spaceId=requireText(body.spaceId,'spaceId',200),id=requireText(body.id,'id',200);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<1)throw new HttpError(400,'连接版本无效');const revision=body.revision as number;
 if(body.action==='diagnose')value=await context.connections.diagnose(spaceId,id,revision,expected,abort.signal);
 else if(body.action==='pairStart')value=await context.connections.pairStart(spaceId,id,revision,expected,abort.signal);
 else if(body.action==='rename'||body.action==='pause'||body.action==='remove'||body.action==='readd')value=context.connections.change(spaceId,id,revision,body.action,expected,body.label===undefined?undefined:requireText(body.label,'label',100));
 else throw new HttpError(400,'连接操作无效');}
 if(abort.signal.aborted)throw new HttpError(409,'连接请求已断开');context.reply(status,value);return true;
 }finally{context.request.removeListener('aborted',cancel);context.response.removeListener('close',cancel);}
}
