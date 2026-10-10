import {createHash,randomBytes} from 'node:crypto';
import {readPrivateFileSync} from '../private-fs.js';
import {compileOpenCodeModelTarget,openCodeTargetDigest,type OpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';
import {OpenCodeModelRelay} from './opencode-model-relay.js';
import {join} from 'node:path';
import type {PersonalConnection} from '@anyvia/contracts/types';
import type {ClaudeExecutionBinding} from '../modules/shared/claude-invocation-types.js';
import {MacControlledProcess} from './macos-controlled-process.js';
import {ClaudeSdkTransport} from './claude-sdk-transport.js';

export class ClaudeMacModelRelay extends OpenCodeModelRelay {protected override acceptsPath(path:string|undefined):boolean{return path==='/v1/messages?beta=true'||path==='/v1/messages';}}
export interface MacClaudeConfiguration {root:string;executable:string;hostId:string;profileId:string;model?:{credentialFile:string;recipientId:string;maxOutputTokens:number;maxCostMicros:number}}
const binarySHA256='0116ee2e0a513900b633d9951367f18747686478e2b462805b8c31609f047f70';
/** Native no-account startup with a real deny-all egress boundary. */
export class MacClaudeScope {
 readonly binding:ClaudeExecutionBinding;
 private modelWrite:((write:()=>void)=>void)|undefined;
 private closed=false;private closing:Promise<void>|undefined;private readonly timer:ReturnType<typeof setTimeout>;
 private readonly abort=()=>{void this.close().catch(()=>{});};
 protected constructor(private process:MacControlledProcess,readonly transport:ClaudeSdkTransport,connection:Readonly<PersonalConnection>,private signal:AbortSignal,private relay?:OpenCodeModelRelay,target?:OpenCodeModelTarget|null){
  this.binding={protocol:'claude-agent-sdk',modelTarget:target??null,connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId!,instanceEpoch:transport.instanceEpoch,profileDigest:createHash('sha256').update(process.profileDigest).update(JSON.stringify(target??null)).digest('hex'),policy:{evidenceId:process.evidenceId,expiresAt:Date.now()+110000,readOnly:true,networkDisabled:!target,builtInToolsDisabled:true,...(target?{networkRecipientDigest:openCodeTargetDigest(target)}:{})}};
  this.timer=setTimeout(this.abort,110000);this.timer.unref();signal.addEventListener('abort',this.abort,{once:true});
 }
 static async acquire(config:MacClaudeConfiguration,connection:Readonly<PersonalConnection>,signal:AbortSignal){
  if(connection.provider!=='claude-agent-sdk'||connection.hostId!==config.hostId||connection.profileId!==config.profileId||signal.aborted)throw Error('Mac Claude scope binding invalid');
  const credential=config.model?readPrivateFileSync(config.model.credentialFile).trim():null;
  if(credential!==null&&(!credential||credential.length>4096||/[\r\n]/.test(credential)))throw Error('Invalid model credential');
  const target=config.model?compileOpenCodeModelTarget({recipientId:config.model.recipientId,credentialReferenceDigest:createHash('sha256').update(credential!).digest('hex'),maxOutputTokens:config.model.maxOutputTokens,maxCostMicros:config.model.maxCostMicros},Date.now()):null;
  let scope:MacClaudeScope|undefined,process:MacControlledProcess|undefined,transport:ClaudeSdkTransport|undefined,relay:OpenCodeModelRelay|undefined;
  try{
   if(target)relay=this.createModelRelay(target,()=>credential!,write=>{scope!.assertCurrent();if(!scope!.modelWrite)throw Error('Claude model Dispatch unavailable');scope!.modelWrite(write);},()=>scope!.assertCurrent(),signal);
   const relaySecret=randomBytes(32).toString('hex');relay?.bindLocalCredential(relaySecret);const relayPort=relay?await relay.listenTcp():null;
   process=await MacControlledProcess.acquire({root:config.root,executable:config.executable,sha256:binarySHA256,relayPort},signal);
   const owned=process;
   transport=new ClaudeSdkTransport({binary:join(process.root,'agent'),prefixArgs:['--bare'],cwd:process.workspace,env:{HOME:process.home,TMPDIR:process.temp,CLAUDE_CODE_TMPDIR:process.temp,CLAUDE_TMPDIR:process.temp,CLAUDE_CONFIG_DIR:process.home,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',CI:'1',NO_COLOR:'1',...(target?{ANTHROPIC_BASE_URL:`http://127.0.0.1:${relayPort}`,ANTHROPIC_API_KEY:relaySecret,CLAUDE_CODE_MAX_OUTPUT_TOKENS:String(target.billing.maxOutputTokens),MAX_THINKING_TOKENS:'0'}:{})},...(target?{model:target.modelId,maxBudgetUsd:target.billing.maxCostMicros/1000000}:{}),ownedSpawn:(args,env)=>owned.spawn(args,env)});
   scope=new MacClaudeScope(process,transport,connection,signal,relay,target);
   await transport.initialize();scope.assertCurrent();return scope;
  }catch(error){relay?.close();if(scope)await scope.close();else{await transport?.dispose();await process?.close();}throw error;}
 }
 protected static createModelRelay(target:OpenCodeModelTarget,credential:()=>string,write:(effect:()=>void)=>void,current:()=>void,signal:AbortSignal){return new ClaudeMacModelRelay(target,credential,write,current,signal);}
 bindModelDispatch(write:(effect:()=>void)=>void){this.assertCurrent();if(!this.relay||this.modelWrite)throw Error('Claude model Dispatch unavailable');this.modelWrite=write;}

 assertCurrent(){if(this.closed||this.signal.aborted||Date.now()>=this.binding.policy.expiresAt)throw Error('Mac Claude scope expired');this.process.assertCurrent();}
 close():Promise<void>{if(this.closing)return this.closing;this.closed=true;this.relay?.close();this.modelWrite=undefined;clearTimeout(this.timer);this.signal.removeEventListener('abort',this.abort);return this.closing=(async()=>{await this.transport.dispose();await this.process.close();})();}
}
export function macClaudeScopes(configuration:MacClaudeConfiguration){const config=Object.freeze(structuredClone(configuration));return {acquire:(connection:Readonly<PersonalConnection>,signal:AbortSignal)=>MacClaudeScope.acquire(config,connection,signal)};}
