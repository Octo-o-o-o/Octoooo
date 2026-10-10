import {createServer,type AddressInfo} from 'node:net';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {join} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';
import type {PersonalConnection} from '@anyvia/contracts/types';
import type {OpenCodeExecutionBinding} from '../modules/shared/opencode-invocation-types.js';
import type {ProviderMediaWriter} from '../modules/shared/provider-media-encoding.js';
import {publishOwnedProviderMedia} from '../modules/shared/owned-provider-media.js';
import {compileOpenCodeModelTarget,openCodeTargetDigest,type OpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';
import {readPrivateFileSync} from '../private-fs.js';
import {MacControlledProcess} from './macos-controlled-process.js';
import {OpenCodeModelRelay} from './opencode-model-relay.js';
import {OpenCodeOwnedHttp} from './opencode-owned-http.js';
export interface MacOpenCodeConfiguration {root:string;executable:string;hostId:string;profileId:string;model?:{credentialFile:string;recipientId:string;maxOutputTokens:number;maxCostMicros:number}}
const binarySHA256='8c3c351b138cfe35905ab11846a1373f1beea590aee7eda412fb765b72c79d82';
async function reservePort(){const server=createServer();await new Promise<void>((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});const port=(server.address() as AddressInfo).port;await new Promise<void>((done,reject)=>server.close(error=>error?reject(error):done()));return port;}
/** Single owned native listener with an independent random auth secret. OS denies
 * arbitrary egress, files, executable children and every unlisted listener. */
export class MacOpenCodeScope {
 readonly binding:OpenCodeExecutionBinding;readonly workspace:string;readonly http:OpenCodeOwnedHttp;
 private closed=false;private closing:Promise<void>|undefined;private modelWrite:((write:()=>void)=>void)|undefined;
 private removeMediaRecipient:(()=>void)|undefined;private readonly timer:ReturnType<typeof setTimeout>;
 private readonly abort=()=>{void this.close().catch(()=>{});};
 protected constructor(private process:MacControlledProcess,connection:Readonly<PersonalConnection>,private signal:AbortSignal,port:number,secret:string,private relay:OpenCodeModelRelay|undefined,target:OpenCodeExecutionBinding['modelTarget']){
  this.workspace=process.workspace;this.binding={protocol:'opencode-server',modelTarget:target??null,connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId!,instanceEpoch:randomUUID(),profileDigest:createHash('sha256').update(process.profileDigest).update(JSON.stringify(target??null)).digest('hex'),policy:{evidenceId:process.evidenceId,expiresAt:Date.now()+110000,readOnly:true,networkDisabled:!target,builtInToolsDisabled:true,...(target?{networkRecipientDigest:openCodeTargetDigest(target)}:{})}};
  this.http=new OpenCodeOwnedHttp({port,authorization:()=> 'Basic '+Buffer.from('opencode:'+secret).toString('base64'),assertCurrent:()=>this.assertCurrent()});this.timer=setTimeout(this.abort,110000);this.timer.unref();signal.addEventListener('abort',this.abort,{once:true});
 }
 static async acquire(config:MacOpenCodeConfiguration,connection:Readonly<PersonalConnection>,signal:AbortSignal){
  if(connection.provider!=='opencode-server'||connection.hostId!==config.hostId||connection.profileId!==config.profileId||signal.aborted)throw Error('Mac OpenCode scope binding invalid');
  const credential=config.model?readPrivateFileSync(config.model.credentialFile).trim():null;
  if(credential!==null&&(!credential||credential.length>4096||/[\r\n]/.test(credential)))throw Error('Invalid model credential');
  const target=config.model?compileOpenCodeModelTarget({recipientId:config.model.recipientId,credentialReferenceDigest:createHash('sha256').update(credential!).digest('hex'),maxOutputTokens:config.model.maxOutputTokens,maxCostMicros:config.model.maxCostMicros},Date.now()):null;
  let scope:MacOpenCodeScope|undefined,process:MacControlledProcess|undefined,relay:OpenCodeModelRelay|undefined;
  try{
   if(target)relay=this.createModelRelay(target,()=>credential!,write=>{scope!.assertCurrent();if(!scope!.modelWrite)throw Error('Model Dispatch not attached');scope!.modelWrite(write);},()=>scope!.assertCurrent(),signal);
   const relaySecret=randomBytes(32).toString('hex');relay?.bindLocalCredential(relaySecret);const relayPort=relay?await relay.listenTcp():null,port=await reservePort(),secret=randomBytes(32).toString('hex');
   process=await MacControlledProcess.acquire({root:config.root,executable:config.executable,sha256:binarySHA256,relayPort,listenPort:port},signal);
   const nativeConfig={permission:{'*':'deny'},share:'disabled',autoupdate:false,mcp:{},plugin:[],...(target?{model:'anthropic/'+target.modelId,provider:{anthropic:{npm:'@ai-sdk/anthropic',options:{baseURL:`http://127.0.0.1:${relayPort}/v1`},models:{[target.modelId]:{limit:{context:200000,output:target.billing.maxOutputTokens}}}}}}:{})};
   mkdirSync(join(process.home,'opencode'),{mode:0o700});writeFileSync(join(process.home,'opencode','opencode.json'),JSON.stringify(nativeConfig),{flag:'wx',mode:0o400});const path=join(process.root,'opencode.json');writeFileSync(path,JSON.stringify(nativeConfig),{flag:'wx',mode:0o400});
   scope=new MacOpenCodeScope(process,connection,signal,port,secret,relay,target);
   const child=process.spawn(['serve','--hostname','127.0.0.1','--port',String(port)],{OPENCODE_CONFIG:path,OPENCODE_CONFIG_CONTENT:JSON.stringify(nativeConfig),OPENCODE_CONFIG_DIR:process.home,XDG_CONFIG_HOME:process.home,XDG_DATA_HOME:join(process.home,'data'),XDG_CACHE_HOME:join(process.home,'cache'),XDG_STATE_HOME:join(process.home,'state'),OPENCODE_DISABLE_PROJECT_CONFIG:'true',OPENCODE_DISABLE_AUTOUPDATE:'true',OPENCODE_DISABLE_MODELS_FETCH:'true',OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER:'true',OPENCODE_PURE:'true',OPENCODE_SERVER_PASSWORD:secret,...(target?{ANTHROPIC_API_KEY:relaySecret}:{})});child.stdout.resume();child.stderr.resume();child.once('exit',scope.abort);
   const deadline=Date.now()+20000;let lastError:unknown;
   while(Date.now()<deadline){scope.assertCurrent();try{const result=await scope.http.read('v2.agent.list',{},AbortSignal.any([signal,AbortSignal.timeout(1000)])),agents=(result.value as {data?:Array<{permissions?:Array<{action?:string;resource?:string;effect?:string}>}>}).data;if(result.ok&&agents?.length&&agents.every(a=>{const last=a.permissions?.at(-1);return last?.action==='*'&&last.resource==='*'&&last.effect==='deny';})){if(target)scope.removeMediaRecipient=publishOwnedProviderMedia(scope.binding,()=>scope!.assertCurrent());return scope;}}catch(error){lastError=error;scope.assertCurrent();}await new Promise(done=>setTimeout(done,100));}
   throw new Error('Native Mac OpenCode deny policy not verified',{cause:lastError});
  }catch(error){relay?.close();if(scope)await scope.close();else await process?.close();throw error;}
 }
 protected static createModelRelay(target:OpenCodeModelTarget,credential:()=>string,write:(effect:()=>void)=>void,current:()=>void,signal:AbortSignal){return new OpenCodeModelRelay(target,credential,write,current,signal);}
 stop(){this.abort();}
 bindModelDispatch(write:(effect:()=>void)=>void,media?:ProviderMediaWriter){this.assertCurrent();if(!this.relay||this.modelWrite)throw Error('Model Dispatch unavailable');if(media)this.relay.bindMedia(media);this.modelWrite=write;}
 bindContinuationModelDispatch(write:(effect:()=>void)=>void,prompt:string){this.assertCurrent();if(!this.relay||!this.modelWrite)throw Error('Original model Dispatch unavailable');this.relay.rearm(prompt);this.modelWrite=write;}
 assertCurrent(){if(this.closed||this.signal.aborted||Date.now()>=this.binding.policy.expiresAt)throw Error('Mac OpenCode scope expired');this.process.assertCurrent();}
 close():Promise<void>{if(this.closing)return this.closing;this.closed=true;clearTimeout(this.timer);this.signal.removeEventListener('abort',this.abort);this.removeMediaRecipient?.();this.relay?.close();this.modelWrite=undefined;return this.closing=this.process.close();}
}
export function macOpenCodeScopes(configuration:MacOpenCodeConfiguration){const config=Object.freeze(structuredClone(configuration));return {acquire:(connection:Readonly<PersonalConnection>,signal:AbortSignal)=>MacOpenCodeScope.acquire(config,connection,signal)};}
