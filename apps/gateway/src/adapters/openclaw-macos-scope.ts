import {createHash,generateKeyPairSync,randomUUID,randomBytes} from 'node:crypto';
import type {PersonalConnection} from '@anyvia/contracts/types';
import {readPrivateFileSync} from '../private-fs.js';
import {compileOpenCodeModelTarget,openCodeTargetDigest,type OpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';
import {openClawRecipientDigest,type OpenClawModelTarget} from '../modules/shared/openclaw-model-target.js';
import type {OpenClawExecutionBinding} from '../modules/shared/openclaw-invocation-types.js';
import {OpenCodeModelRelay} from './opencode-model-relay.js';
import {OpenClawTaskTransport} from './openclaw-task-transport.js';
import {MacOpenClawProcess,type OpenClawMacDeployment} from './openclaw-macos-process.js';
import {OpenClawScopeClock} from './openclaw-scope-clock.js';
import {openClawNativeConfiguration} from './openclaw-linux-scope.js';
export interface OpenClawMacConfiguration {deployment:OpenClawMacDeployment;hostId:string;model:{credentialFile:string;recipientId:string;maxOutputTokens:number;maxCostMicros:number}}
type Hooks={event(event:Record<string,unknown>):void;gap():void;closed():void};
/** Original OpenClaw protocol4 Gateway in a macOS OS boundary. Only the fixed
 * model relay can write after the consumed per-invocation Dispatch guard. */
export class MacOpenClawScope {
 protected static createModelRelay(target:OpenCodeModelTarget,credential:()=>string,write:(effect:()=>void)=>void,current:()=>void,signal:AbortSignal){return new OpenCodeModelRelay(target,credential,write,current,signal);}
 static async acquire(configuration:OpenClawMacConfiguration,connection:Readonly<PersonalConnection>,signal:AbortSignal,hooks:Hooks){
 const config=structuredClone(configuration);
 if(connection.provider!=='openclaw-gateway'||connection.hostId!==config.hostId||connection.profileId!=='openclaw-owned-macos-anthropic'||!connection.hostId)throw Error('OpenClaw Mac owned profile mismatch');
 let credential=readPrivateFileSync(config.model.credentialFile).trim();if(!credential||credential.length>4096||/[\r\n\0]/.test(credential))throw Error('OpenClaw deployment credential invalid');
 const compiled=compileOpenCodeModelTarget({recipientId:config.model.recipientId,credentialReferenceDigest:createHash('sha256').update(credential).digest('hex'),maxOutputTokens:config.model.maxOutputTokens,maxCostMicros:config.model.maxCostMicros},Date.now());
 const partial={provider:'anyviarelay',model:compiled.modelId,runtimeId:'openclaw',recipientOrigin:compiled.origin,requestPath:compiled.path};
 const target:OpenClawModelTarget={...partial,recipientDigest:openClawRecipientDigest(partial),maxCostMicros:compiled.billing.maxCostMicros,costUnit:'USD_MICRO',expiresAt:compiled.billing.expiresAt};
 let host:MacOpenClawProcess|undefined,transport:OpenClawTaskTransport|undefined,relay:OpenCodeModelRelay|undefined,modelWrite:((write:()=>void)=>void)|undefined;
 let stopped=false,closing:Promise<void>|undefined,timer:ReturnType<typeof setTimeout>|undefined;const clock=new OpenClawScopeClock(target.expiresAt);
 const assertCurrent=(authorityTime?:number)=>{clock.observe(authorityTime);if(stopped||signal.aborted)throw Error('OpenClaw Mac scope revoked');host?.assertCurrent();};
 const close=()=>{if(closing)return closing;stopped=true;clearTimeout(timer);signal.removeEventListener('abort',abort);relay?.close();modelWrite=undefined;credential='';closing=Promise.resolve().then(async()=>{const results=await Promise.allSettled([transport?.close(),host?.close()]);const failures=results.filter(r=>r.status==='rejected');if(failures.length)throw new AggregateError(failures.map(r=>(r as PromiseRejectedResult).reason),'OpenClaw Mac scope cleanup incomplete');});return closing;};
 const abort=()=>{void close().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 try{
  relay=this.createModelRelay(compiled,()=>credential,write=>{assertCurrent();if(!modelWrite)throw Error('OpenClaw model Dispatch not attached');modelWrite(()=>{assertCurrent();write();});},()=>{assertCurrent();if(!modelWrite)throw Error('OpenClaw model Dispatch not attached');},signal);
  const relaySecret=randomBytes(32).toString('hex');relay.bindLocalCredential(relaySecret);const relayPort=await relay.listenTcp();
  host=await MacOpenClawProcess.acquire(config.deployment,relayPort,(port,workspace)=>{const native=openClawNativeConfiguration(compiled.modelId,compiled.billing.maxOutputTokens);native.gateway.port=port;native.agents.defaults.workspace=workspace;native.models.providers.anyviarelay.baseUrl=`http://127.0.0.1:${relayPort}`;native.models.providers.anyviarelay.apiKey=relaySecret;return native;},signal,hooks.closed);
  const pair=generateKeyPairSync('ed25519'),pub=pair.publicKey.export({type:'spki',format:'der'}),deviceId=createHash('sha256').update(pub.subarray(-32)).digest('hex');
  transport=new OpenClawTaskTransport({url:`ws://127.0.0.1:${host.port}/`,token:host.token,identity:{deviceId,publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}).toString(),privateKeyPem:pair.privateKey.export({type:'pkcs8',format:'pem'}).toString()},scopes:['operator.read','operator.write'],expectedVersion:'2026.9.9',assertProfileCurrent:()=>assertCurrent(),event:hooks.event,gap:hooks.gap,closed:hooks.closed});
  await transport.connect(signal);const expiresAt=clock.startLease(90000);assertCurrent();const identity=transport.metadata();timer=setTimeout(abort,Math.max(1,expiresAt-Date.now()));timer.unref();
  const binding:OpenClawExecutionBinding={protocol:'openclaw-gateway',spaceId:connection.spaceId,connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId,instanceEpoch:randomUUID(),profileDigest:createHash('sha256').update(JSON.stringify(['openclaw-macos-v1',host.profileDigest,config.deployment.closureDigest,openCodeTargetDigest(compiled),'deny-all-tools','empty-public-ro-workspace'])).digest('hex'),bootId:identity.bootId,socketConnectionId:identity.connectionId,deviceId:identity.deviceId,agentId:'main',target,policy:{evidenceId:host.evidenceId,expiresAt}};
  return{binding,transport,textCommandsDenied:true as const,assertCurrent,close,bindModelDispatch(guard:(write:()=>void)=>void){assertCurrent();if(modelWrite)throw Error('OpenClaw model Dispatch already bound');modelWrite=guard;},bindContinuationModelDispatch(guard:(write:()=>void)=>void,prompt:string){assertCurrent();if(!modelWrite||!relay)throw Error('Original model dispatch unavailable');relay.rearm(prompt);modelWrite=guard;}};
 }catch(error){await close();throw error;}
 }
}
export function macOpenClawScopes(configuration:OpenClawMacConfiguration){const config=structuredClone(configuration);return {acquire:(connection:Readonly<PersonalConnection>,signal:AbortSignal,hooks:Hooks)=>MacOpenClawScope.acquire(config,connection,signal,hooks)};}
