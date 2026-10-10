import {personalWebAuthnHttp} from "./personal-webauthn-http.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {TLSSocket} from "node:tls";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalHumanRuntime} from "./personal-human-runtime.js";
import type {PersonalDispatch} from "../adapters/sqlite/personal-dispatch.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";
export async function personalHumanHttp(method:string,url:URL,context:{owner():void;human:PersonalHumanRuntime|null;dispatch:PersonalDispatch|null;request:IncomingMessage;response:ServerResponse;readJson():Promise<unknown>;reply(status:number,body:unknown):void}):Promise<boolean>{
 context.owner();const human=context.human;if(!human||!context.dispatch)throw new HttpError(503,"本人回应服务尚未就绪");const path=url.pathname.slice("/v3/owner/personal/".length),integer=(value:unknown)=>{if(!Number.isSafeInteger(value)||(value as number)<1)throw new HttpError(400,"版本或数量无效");return value as number;};
 if(path==="decision-auth")return personalWebAuthnHttp(method,context);
 if(method==="GET"){
  for(const key of url.searchParams.keys())if(!["spaceId","caseId","id","limit","cursor","bindingsCursor","revision"].includes(key)||url.searchParams.getAll(key).length!==1)throw new HttpError(400,"回应查询字段无效");
  const spaceId=requireText(url.searchParams.get("spaceId"),"spaceId",200),id=url.searchParams.get("id"),limit=url.searchParams.has("limit")?integer(Number(url.searchParams.get("limit"))):20,cursor=url.searchParams.get("cursor")??undefined;
  if(path==="human-draft"){context.reply(200,human.requests.draft(spaceId,requireText(id,"id",128)));return true;}
  if(path==="human-sources"){context.reply(200,human.broker.listConnections(spaceId,requireText(url.searchParams.get("caseId"),"caseId",128),cursor,url.searchParams.get("bindingsCursor")??undefined));return true;}
  if(path==="human-requests")context.reply(200,id?human.requests.get(spaceId,requireText(id,"id",128)):human.requests.list(spaceId,requireText(url.searchParams.get("caseId"),"caseId",128),limit,cursor));
  else if(path==="human-history")context.reply(200,human.requests.history(spaceId,requireText(id,"id",128),limit,cursor));
  else if(path==="human-version")context.reply(200,human.requests.version(spaceId,requireText(id,"id",128),integer(Number(url.searchParams.get("revision")))));
  else throw new HttpError(404,"回应接口不存在");return true;
 }
 const body=requireObject(await context.readJson()),binding=requireObject(body.expected);assertOnlyKeys(binding,["nodeId","authorityEpoch","vaultGeneration","restrictionSequence"]);const expected:PersonalWriteBoundary={nodeId:requireText(binding.nodeId,"expected.nodeId",200),authorityEpoch:0,vaultGeneration:0,restrictionSequence:0};for(const key of ["authorityEpoch","vaultGeneration","restrictionSequence"] as const){if(!Number.isSafeInteger(binding[key])||(binding[key] as number)<0)throw new HttpError(400,"原始授权边界无效");expected[key]=binding[key] as number;}
 if(path==="decision-session"){
  assertOnlyKeys(body,["expected","action"]);const secure=(context.request.socket as TLSSocket).encrypted===true,peer=context.request.socket.remoteAddress;if(!secure&&!["127.0.0.1","::1","::ffff:127.0.0.1"].includes(peer??""))throw new HttpError(422,"远程决定会话需要直接TLS连接，不能信任自报转发头");
  // Loopback permits secure cookie transport fallback only; strong Owner bearer was already required above.
  if(body.action==="create"){const session=human.sessions.mint(expected);context.response.setHeader("Set-Cookie",`anyvia_decision=${session.secret}; Path=/v3/owner/personal; HttpOnly; SameSite=Strict; Max-Age=900${secure?"; Secure":""}`);context.reply(200,{expiresAt:session.expiresAt,stepUpAvailable:!!human.webAuthn});}
  else if(body.action==="revoke"){human.sessions.run(context.request.headers.cookie,()=>human.sessions.revokeCurrent(expected));context.response.setHeader("Set-Cookie",`anyvia_decision=; Path=/v3/owner/personal; HttpOnly; SameSite=Strict; Max-Age=0${secure?"; Secure":""}`);context.reply(200,{revoked:true});}else throw new HttpError(400,"未知决定会话操作");return true;
 }
 if(path==="human-sources"){
  if(body.action==="bind"){const openclaw=body.protocol==="openclaw-gateway",acp=body.protocol==="acp-v1"||body.protocol==="claude-agent-sdk"||body.protocol==="opencode-server";if(body.protocol!==undefined&&!acp&&!openclaw&&body.protocol!=="codex-app-server")throw new HttpError(400,"未知来源协议");assertOnlyKeys(body,["expected","action","projectId",openclaw?"nativeSessionKey":acp?"nativeSessionId":"threadId","protocol","spaceId","caseId","caseRevision"]);context.reply(200,human.broker.bind(requireText(body.projectId,"projectId",128),requireText(openclaw?body.nativeSessionKey:acp?body.nativeSessionId:body.threadId,openclaw?"nativeSessionKey":acp?"nativeSessionId":"threadId",256),requireText(body.spaceId,"spaceId",200),requireText(body.caseId,"caseId",128),integer(body.caseRevision),expected,openclaw?"openclaw-gateway":body.protocol==="opencode-server"?"opencode-server":body.protocol==="claude-agent-sdk"?"claude-agent-sdk":acp?"acp-v1":"codex-app-server"));}
  else if(body.action==="unbind"){assertOnlyKeys(body,["expected","action","id"]);context.reply(200,human.broker.unbind(requireText(body.id,"id",128),expected));}else throw new HttpError(400,"未知原生来源操作");return true;
 }
 if(path==="human-draft"){assertOnlyKeys(body,["expected","spaceId","id","requestRevision","revision","answers"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<0)throw new HttpError(400,"草稿版本无效");context.reply(200,human.requests.saveDraft(requireText(body.spaceId,"spaceId",200),requireText(body.id,"id",128),integer(body.requestRevision),body.revision as number,body.answers as Record<string,string[]>,expected));return true;}
 if(path!=="human-actions")throw new HttpError(404,"回应接口不存在");
 const spaceId=requireText(body.spaceId,"spaceId",200);
 if(body.action==="read"||body.action==="later"){assertOnlyKeys(body,["expected","action","spaceId","id","revision"]);context.reply(200,human.requests.attention(spaceId,requireText(body.id,"id",128),integer(body.revision),body.action,expected));}
 else if(body.action==="prepare"){assertOnlyKeys(body,["expected","action","spaceId","id","revision"]);context.reply(200,human.sessions.run(context.request.headers.cookie,()=>human.decisions.prepare(spaceId,requireText(body.id,"id",128),integer(body.revision),expected)));}
 else if(body.action==="respond"){assertOnlyKeys(body,["expected","action","spaceId","challengeId","response","proofRef"]);if(body.proofRef!==undefined&&typeof body.proofRef!=="string")throw new HttpError(400,"认证引用无效");context.reply(200,human.sessions.run(context.request.headers.cookie,()=>human.decisions.submit(context.dispatch!,spaceId,requireText(body.challengeId,"challengeId",128),body.response,(body.proofRef as string|undefined)??"",expected)));}
 else throw new HttpError(400,"未知本人回应操作");return true;
}

