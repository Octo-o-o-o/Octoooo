import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import type {PersonalConnection} from '@anyvia/contracts/types';
import type {AcpExecutionBinding} from '../modules/shared/acp-invocation-types.js';
import {readPrivateFileSync} from '../private-fs.js';
import {MacControlledProcess} from './macos-controlled-process.js';
import {GrokControlledRelay,type GrokRelayTarget} from './grok-controlled-relay.js';
import {AcpTransport} from './acp-transport.js';
export interface GrokMacConfiguration {root:string;executable:string;sha256:string;credentialFile:string;proxy?:string;maxOutputTokens:number}
const authKey='https://auth.x.ai::b1a00492-073a-47ea-816f-4c329264a828';
/** Credentials remain in the Gateway. The native agent only sees a dummy local
 * relay credential; it cannot read or refresh the operator's source account. */
export function readGrokAccount(path:string){const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>65536)throw Error('Grok account file too large');const all=JSON.parse(raw) as Record<string,unknown>;const a=all[authKey] as {key?:unknown;auth_mode?:unknown;user_id?:unknown;expires_at?:unknown}|undefined;if(!a||a.auth_mode!=='oidc'||typeof a.key!=='string'||!a.key||a.key.length>16384||typeof a.user_id!=='string'||!a.user_id||typeof a.expires_at!=='string'||!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=Date.now()+15000)throw Error('Grok account requires an explicit official login refresh');return {key:a.key,accountDigest:createHash('sha256').update(a.user_id).digest('hex'),credentialDigest:createHash('sha256').update(a.key).digest('hex'),expiresAt:Date.parse(a.expires_at)};}
export class GrokMacScope {
 readonly binding:AcpExecutionBinding;
 private constructor(readonly transport:AcpTransport,readonly os:MacControlledProcess,private relay:GrokControlledRelay,connection:Readonly<PersonalConnection>,private signal:AbortSignal,private config:GrokMacConfiguration,private account:ReturnType<typeof readGrokAccount>,sessionId:string,target:GrokRelayTarget){
  this.binding={protocol:'acp-v1',connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId,instanceEpoch:transport.instanceEpoch,nativeSessionId:sessionId,profileDigest:os.profileDigest,modelTarget:{provider:'grok-build-acp',origin:'https://cli-chat-proxy.grok.com',...target},policy:{evidenceId:os.evidenceId,expiresAt:target.expiresAt,readOnly:true,networkDisabled:false,builtInToolsDisabled:true}};
 }
 static async acquire(config:GrokMacConfiguration,connection:Readonly<PersonalConnection>,signal:AbortSignal){
  if(connection.provider!=='grok-build-acp')throw Error('Grok scope provider mismatch');const account=readGrokAccount(config.credentialFile),target:GrokRelayTarget={model:'grok-4.6',accountDigest:account.accountDigest,maxOutputTokens:config.maxOutputTokens,expiresAt:Math.min(Date.now()+600000,account.expiresAt)};
  const relay=new GrokControlledRelay(target,()=>{const now=readGrokAccount(config.credentialFile);if(now.credentialDigest!==account.credentialDigest||now.accountDigest!==account.accountDigest)throw Error('Grok account binding changed');return now.key;},config.proxy,signal);
  let os:MacControlledProcess|undefined,transport:AcpTransport|undefined;
  try{
   const port=await relay.listen();os=await MacControlledProcess.acquire({...config,relayPort:port},signal);
   writeFileSync(os.home+'/auth.json',JSON.stringify({[authKey]:{key:relay.clientToken,auth_mode:'oidc',create_time:new Date().toISOString(),user_id:'anyvia-private-runtime',expires_at:'2099-01-01T00:00:00Z',oidc_issuer:'https://auth.x.ai',oidc_client_id:'b1a00492-073a-47ea-816f-4c329264a828'}}),{flag:'wx',mode:0o600});
   writeFileSync(os.home+'/config.toml',`[models]\ndefault = "anyvia-controlled"\n[model.anyvia-controlled]\nmodel = "grok-4.6"\nbase_url = "${relay.url}"\napi_key = "${relay.clientToken}"\napi_backend = "responses"\nreasoning_summary = "none"\nmax_completion_tokens = ${config.maxOutputTokens}\n`,{flag:'wx',mode:0o400});
   const args=['--model','anyvia-controlled','--tools','','--no-subagents','--disable-web-search','--permission-mode','dontAsk','agent','--no-leader','stdio'],env={GROK_DISABLE_AUTOUPDATER:'1',GROK_CLI_CHAT_PROXY_BASE_URL:relay.url,GROK_MODELS_LIST_URL:relay.url+'/models'};
   const child=os.spawn(args,env);transport=new AcpTransport(os.command(args,env),child);await transport.initialize();const session=await transport.createSession(os.workspace);return new GrokMacScope(transport,os,relay,connection,signal,config,account,session,target);
  }catch(error){transport?.close();if(transport)await transport.closed;relay.close();await os?.close();throw error;}
 }
 assertCurrent(){if(this.signal.aborted||Date.now()>=this.binding.policy.expiresAt)throw Error('Grok scope expired');this.os.assertCurrent();const account=readGrokAccount(this.config.credentialFile);if(account.accountDigest!==this.account.accountDigest||account.credentialDigest!==this.account.credentialDigest)throw Error('Grok account changed');if(!this.transport.sessionStatus(this.binding.nativeSessionId).connected)throw Error('Grok transport unavailable');}
 rearm(){this.assertCurrent();this.relay.rearm();}
 begin(id:string,prompt:string,authorizeWrite:(write:()=>void)=>void,priorOutput?:string){this.assertCurrent();this.relay.bind({prompt,...(priorOutput!==undefined?{priorOutput}:{}),assertCurrent:()=>this.assertCurrent(),beforeWrite:write=>{this.assertCurrent();authorizeWrite(write);}});return this.transport.begin(id,this.binding.nativeSessionId,prompt,write=>{this.assertCurrent();authorizeWrite(write);});}
 async close(){this.relay.close();this.transport.close();await this.transport.closed;await this.os.close();}
}
