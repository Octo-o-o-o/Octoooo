import type {IncomingMessage} from "node:http";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {RegistrationResponseJSON,AuthenticationResponseJSON} from "@simplewebauthn/server";
import type {PersonalHumanRuntime} from "./personal-human-runtime.js";
import {assertOnlyKeys,HttpError,requireObject,requireText} from "./validation.js";
export async function personalWebAuthnHttp(method:string,context:{owner():void;human:PersonalHumanRuntime|null;request:IncomingMessage;readJson():Promise<unknown>;reply(status:number,body:unknown):void}){
 context.owner();const human=context.human;if(!human)throw new HttpError(503,"本人回应服务未就绪");const service=human.webAuthn;
 if(method==="GET"){context.reply(200,service?{available:true,...service.list()}:{available:false,reason:"node_not_configured"});return true;}
 if(!service)throw new HttpError(422,"本节点未配置可信 WebAuthn origin/RP ID");if(context.request.headers.origin!==service.config.origin)throw new HttpError(403,"加强认证请求必须来自节点配置的同源页面");
 const body=requireObject(await context.readJson()),b=requireObject(body.expected);assertOnlyKeys(b,["nodeId","authorityEpoch","vaultGeneration","restrictionSequence"]);const expected:PersonalWriteBoundary={nodeId:requireText(b.nodeId,"nodeId",200),authorityEpoch:0,vaultGeneration:0,restrictionSequence:0};for(const k of ["authorityEpoch","vaultGeneration","restrictionSequence"] as const){if(!Number.isSafeInteger(b[k])||(b[k] as number)<0)throw new HttpError(400,"原始权限边界无效");expected[k]=b[k] as number;}
 const result=await human.sessions.run(context.request.headers.cookie,async()=>{
  if(body.action==='beginIntegrationEnrollment'){assertOnlyKeys(body,['action','expected','id']);return service.beginIntegrationEnrollment(requireText(body.id,'id',128),expected);}
  if(body.action==='finishIntegrationEnrollment'){assertOnlyKeys(body,['action','expected','ceremonyId','response','recoveryPhrase']);return service.finishIntegrationEnrollment(requireText(body.ceremonyId,'ceremonyId',128),body.response as AuthenticationResponseJSON,requireText(body.recoveryPhrase,'recoveryPhrase',1024),expected);}
  if(body.action==="beginRegistration"){assertOnlyKeys(body,["action","expected","label"]);return service.beginRegistration(requireText(body.label,"label",128),expected);}
  if(body.action==="finishRegistration"){assertOnlyKeys(body,["action","expected","ceremonyId","response","recoveryPhrase"]);return service.finishRegistration(requireText(body.ceremonyId,"ceremonyId",128),body.response as RegistrationResponseJSON,requireText(body.recoveryPhrase,"recoveryPhrase",1024),expected);}
  if(body.action==="beginDecision"){assertOnlyKeys(body,["action","expected","spaceId","challengeId","response"]);return service.beginDecision(requireText(body.spaceId,"spaceId",200),requireText(body.challengeId,"challengeId",128),body.response,expected);}
  if(body.action==="finishDecision"){assertOnlyKeys(body,["action","expected","ceremonyId","response"]);return service.finishDecision(requireText(body.ceremonyId,"ceremonyId",128),body.response as AuthenticationResponseJSON,expected);}
  if(body.action==="beginOperation"){assertOnlyKeys(body,["action","expected","kind","spaceId","challengeId"]);if(body.kind!=="mandate_activation"&&body.kind!=="human_response"&&body.kind!=='integration_command')throw new HttpError(400,"未知操作类型");return service.beginOperation(body.kind,requireText(body.spaceId,"spaceId",200),requireText(body.challengeId,"challengeId",128),expected);}
  if(body.action==="finishOperation"){assertOnlyKeys(body,["action","expected","ceremonyId","response"]);return service.finishOperation(requireText(body.ceremonyId,"ceremonyId",128),body.response as AuthenticationResponseJSON,expected);}
  if(body.action==="revoke"){assertOnlyKeys(body,["action","expected","id"]);return service.revoke(requireText(body.id,"id",128),expected);}
  throw new HttpError(400,"未知加强认证操作");
 });context.reply(200,result);return true;
}
