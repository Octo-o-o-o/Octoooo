import {OpenClawScopeClock} from './openclaw-scope-clock.js';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import type {PersonalConnection} from '@anyvia/contracts/types';
import {readPrivateFileSync} from '../private-fs.js';
import {compileOpenCodeModelTarget,openCodeTargetDigest} from '../modules/shared/opencode-model-target.js';
import {openClawRecipientDigest,type OpenClawModelTarget} from '../modules/shared/openclaw-model-target.js';
import type {OpenClawExecutionBinding} from '../modules/shared/openclaw-invocation-types.js';
import {OpenCodeModelRelay} from './opencode-model-relay.js';
import {OpenClawTaskTransport} from './openclaw-task-transport.js';
import {LinuxOpenClawProcess,type OpenClawLinuxDeployment} from './openclaw-linux-process.js';
export interface OpenClawLinuxConfiguration {deployment:OpenClawLinuxDeployment;hostId:string;model:{credentialFile:string;recipientId:string;maxOutputTokens:number;maxCostMicros:number}}
class OpenClawModelRelay extends OpenCodeModelRelay {protected override localAuthority(){return '127.0.0.1:46127';}}
type Hooks={event(event:Record<string,unknown>):void;gap():void;closed():void};
/** Reuses only the fixed Anthropic wire/price/recipient compiler. This is still
 * the real OpenClaw product runtime; it does not execute a model call itself. */
export function openClawNativeConfiguration(modelId:string,maxTokens:number){return {
 commands:{native:false,nativeSkills:false,text:false,bash:false,config:false,mcp:false,plugins:false,debug:false,restart:false,allowFrom:{'*':[]}},tools:{deny:['*'],elevated:{enabled:false}},models:{catalogRefresh:{enabled:false},providers:{anyviarelay:{baseUrl:'http://127.0.0.1:46127',api:'anthropic-messages',apiKey:'ANYVIA-RELAY-PUBLIC-NONCREDENTIAL',agentRuntime:{id:'openclaw'},models:[{id:modelId,name:'Anyvia fixed recipient',input:['text'],contextWindow:200000,maxTokens,cost:{input:2,output:5}}]}}},
 update:{checkOnStart:false,auto:{enabled:false}},gateway:{mode:'local',bind:'loopback',port:46126,auth:{mode:'token'},controlUi:{enabled:false,sessionObserver:false}},plugins:{enabled:false,slots:{memory:'none'}},discovery:{mdns:{mode:'off'}},browser:{enabled:false},cron:{enabled:false},agents:{defaults:{workspace:'/workspace',skipBootstrap:true,contextInjection:'never',skills:[],heartbeat:{every:'0m'},model:{primary:'anyviarelay/'+modelId}}}
};}
export function linuxOpenClawScopes(configuration:OpenClawLinuxConfiguration){const config=structuredClone(configuration);return {async acquire(connection:Readonly<PersonalConnection>,signal:AbortSignal,hooks:Hooks){
 if(connection.provider!=='openclaw-gateway'||connection.hostId!==config.hostId||connection.profileId!=='openclaw-owned-linux-anthropic'||!connection.hostId)throw Error('OpenClaw owned profile mismatch');
 let credential=readPrivateFileSync(config.model.credentialFile).trim();if(!credential||credential.length>4096||/[\r\n\0]/.test(credential))throw Error('OpenClaw deployment credential invalid');
 const compiled=compileOpenCodeModelTarget({recipientId:config.model.recipientId,credentialReferenceDigest:createHash('sha256').update(credential).digest('hex'),maxOutputTokens:config.model.maxOutputTokens,maxCostMicros:config.model.maxCostMicros},Date.now());
 const partial={provider:'anyviarelay',model:compiled.modelId,runtimeId:'openclaw',recipientOrigin:compiled.origin,requestPath:compiled.path};
 const target:OpenClawModelTarget={...partial,recipientDigest:openClawRecipientDigest(partial),maxCostMicros:compiled.billing.maxCostMicros,costUnit:'USD_MICRO',expiresAt:compiled.billing.expiresAt};
 let host:LinuxOpenClawProcess|undefined,transport:OpenClawTaskTransport|undefined,relay:OpenClawModelRelay|undefined,modelWrite:((write:()=>void)=>void)|undefined;
 let stopped=false,closing:Promise<void>|undefined;const clock=new OpenClawScopeClock(target.expiresAt);
 const assertCurrent=(authorityTime?:number)=>{clock.observe(authorityTime);if(stopped||signal.aborted)throw Error('OpenClaw scope revoked');host?.assertCurrent();};
 const close=()=>{if(closing)return closing;stopped=true;relay?.close();modelWrite=undefined;credential='';closing=Promise.resolve().then(async()=>{const results=await Promise.allSettled([transport?.close(),host?.close()]);const failures=results.filter(r=>r.status==='rejected');if(failures.length)throw new AggregateError(failures.map(r=>(r as PromiseRejectedResult).reason),'OpenClaw scope cleanup incomplete');});return closing;};
 try{
  host=await LinuxOpenClawProcess.acquire(config.deployment,openClawNativeConfiguration(compiled.modelId,compiled.billing.maxOutputTokens),signal,hooks.closed,async path=>{
   relay=new OpenClawModelRelay(compiled,()=>credential,write=>{assertCurrent();if(!modelWrite)throw Error('OpenClaw model Dispatch not attached');modelWrite(()=>{assertCurrent();write();});},()=>{assertCurrent();if(!modelWrite)throw Error('OpenClaw model Dispatch not attached');},signal);await relay.listen(path);
  });
  const pair=generateKeyPairSync('ed25519'),pub=pair.publicKey.export({type:'spki',format:'der'}),deviceId=createHash('sha256').update(pub.subarray(-32)).digest('hex');
  transport=new OpenClawTaskTransport({url:'ws://127.0.0.1:46126/',unixSocketPath:host.socketPath,token:host.token,identity:{deviceId,publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}).toString(),privateKeyPem:pair.privateKey.export({type:'pkcs8',format:'pem'}).toString()},scopes:['operator.read','operator.write'],expectedVersion:'2026.9.9',assertProfileCurrent:()=>assertCurrent(),event:hooks.event,gap:()=>hooks.gap(),closed:hooks.closed});
  await transport.connect(signal);const expiresAt=clock.startLease(90000);assertCurrent();const identity=transport.metadata();
  const binding:OpenClawExecutionBinding={protocol:'openclaw-gateway',spaceId:connection.spaceId,connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId,instanceEpoch:randomUUID(),profileDigest:createHash('sha256').update(JSON.stringify(['openclaw-linux-v1',config.deployment.closureDigest,openCodeTargetDigest(compiled),'deny-all-tools','empty-public-ro-workspace',openClawNativeConfiguration(compiled.modelId,compiled.billing.maxOutputTokens)])).digest('hex'),bootId:identity.bootId,socketConnectionId:identity.connectionId,deviceId:identity.deviceId,agentId:'main',target,policy:{evidenceId:randomUUID(),expiresAt}};
  return{binding,transport,textCommandsDenied:true as const,assertCurrent,close,bindModelDispatch(guard:(write:()=>void)=>void){assertCurrent();if(modelWrite)throw Error('OpenClaw model Dispatch already bound');modelWrite=guard;},bindContinuationModelDispatch(guard:(write:()=>void)=>void,prompt:string){assertCurrent();if(!modelWrite||!relay)throw Error("Original model dispatch unavailable");relay.rearm(prompt);modelWrite=guard;}};
 }catch(error){await close();throw error;}
}};}
