import type {IncomingMessage,ServerResponse} from "node:http";
import type {PersonalKeyRotationJournal} from "../adapters/sqlite/personal-key-rotation-journal.js";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";
/** Strong Owner only. Composition supplies the file root; request data cannot select it. */
export async function personalKeyRotationHttp(method:string,url:URL,context:{owner():void;rotation:PersonalKeyRotationJournal;attachmentRoot:string;request:IncomingMessage;response:ServerResponse;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();if([...url.searchParams].length)throw new HttpError(400,"密钥轮换接口不接受查询参数");
 if(method==="GET"){context.reply(200,{rotation:context.rotation.status()});return true;}
 if(method!=="POST")throw new HttpError(405,"密钥轮换仅接受显式POST操作");
 const body=requireObject(await context.readJson()),expected=parsePersonalWriteBoundary(body.expected);context.owner();
 const phrase=(value:unknown)=>{const text=requireText(value,"恢复口令",1024);if(Buffer.byteLength(text)<12||Buffer.byteLength(text)>1024)throw new HttpError(400,"恢复口令需为12–1024字节");return text;};
 const action=body.action;if(!["prepare","advance","activate","finish","cancel","repair"].includes(action as string))throw new HttpError(400,"未知密钥轮换操作");
 assertOnlyKeys(body,action==="prepare"?["action","expected","currentPhrase","newPhrase","confirmedNewPhrase"]:["action","expected","jobId","revision","newPhrase"]);
 const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!context.response.writableFinished)abort();};context.request.once("aborted",abort);context.response.once("close",closed);if(context.request.aborted||context.response.destroyed)abort();
 try{
  context.rotation.assertBoundary(expected);let result;
  if(action==="prepare")result=await context.rotation.prepare({expected,currentPhrase:phrase(body.currentPhrase),newPhrase:phrase(body.newPhrase),confirmedNewPhrase:phrase(body.confirmedNewPhrase)},controller.signal);
  else{const jobId=requireText(body.jobId,"jobId",36),revision=body.revision;if(!Number.isSafeInteger(revision)||(revision as number)<1)throw new HttpError(400,"轮换版本无效");const recovery=phrase(body.newPhrase);
   if(action==="advance")result=await context.rotation.advance(jobId,revision as number,recovery,expected,context.attachmentRoot,controller.signal);
   else if(action==="repair")result=await context.rotation.beginRepair(jobId,revision as number,recovery,expected,controller.signal);
   else if(action==="activate")result=await context.rotation.activate(jobId,revision as number,recovery,expected,controller.signal);
   else if(action==="finish")result=await context.rotation.finish(jobId,revision as number,recovery,expected,controller.signal);
   else result=await context.rotation.abortBeforeActivation(jobId,revision as number,recovery,controller.signal,context.attachmentRoot);
  }
  if(!controller.signal.aborted&&!context.response.destroyed)context.reply(200,{rotation:result});
 }catch(error){if(!controller.signal.aborted&&!context.response.destroyed){if(error instanceof HttpError)throw error;throw new HttpError(409,"轮换未完成。请重新读取真实进度，核对恢复口令、权限代次与当前阶段；不会自动重试或覆盖。");}}
 finally{context.request.removeListener("aborted",abort);context.response.removeListener("close",closed);}
 return true;
}
