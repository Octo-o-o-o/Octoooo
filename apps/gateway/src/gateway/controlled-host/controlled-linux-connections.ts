import {CodexControl} from '../../adapters/codex-control.js';
import {ownedRuntime} from '../../adapters/codex-stdio.js';
import type {ConnectionRuntimePort,ConnectionDiagnostic,PersonalConnection,TrustedConnectionProfile} from '../../modules/shared/connection-types.js';
import {ControlledLinuxSession} from './controlled-linux-session.js';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import type {ConnectionTrialRuntime,ConnectionTrialPayload,ConnectionTrialAccepted,ConnectionTrialObservation} from '../../adapters/sqlite/connection-trial-types.js';
import type {ControlProject,Session} from '../../modules/agent-input/domain/records.js';
import type {PersonalDispatch} from '../../adapters/sqlite/personal-dispatch.js';
import {ControlledDispatchDelivery} from './controlled-dispatch-delivery.js';
import {claimConnectionDelivery,type ConsumedConnectionDelivery} from '../../modules/shared/connection-consumed-delivery.js';

const binarySHA256='628e35487d888a28f0427fc37501da529dd3d81fcbad7a2c3421c1e8670d92e1';
const schemaDigest='c258e7b56ef3880951a7fd8acf178d05774a34d0c79807d4aabea0d7bafc50fe';
type Entry={connectionId:string;instanceId:string;session:ControlledLinuxSession;endpoint:string;control:CodexControl};
/** Linux-only registered launcher. Pairing uses official native RPC and the
 * original persisted PairTicket; no copied OAuth implementation or credentials.
 * This lifecycle class does not, by itself, grant model execution. */
export class ControlledLinuxConnections implements ConnectionRuntimePort,ConnectionTrialRuntime {
 private readonly entries=new Map<string,Entry>();
 private readonly starting=new Map<string,{instanceId:string;promise:Promise<Entry>;token:object}>();
 private disposed=false;
 private readonly trusted:Readonly<TrustedConnectionProfile>;
 private delivery:ControlledDispatchDelivery|undefined;
 constructor(private readonly options:{root:string;codex:string;bridge:string;hostId:string},dispatch?:PersonalDispatch,private readonly sessions?:{register(value:unknown):ControlProject;adopt(value:unknown):Promise<Session>}){
  if(process.platform!=='linux'||process.arch!=='x64')throw Error('Controlled Linux profile unavailable on this platform');
  this.trusted=Object.freeze({id:'codex-owned-stdio-scoped-linux',provider:'codex',hostId:options.hostId,mode:'local_personal',experimental:true,binaryVersion:'codex-cli 0.162.1',binarySHA256,schemaDigest,executionScope:'linux_public_empty_v1' as const});
  this.delivery=dispatch?new ControlledDispatchDelivery(dispatch):undefined;
 }
 profiles(){return [this.trusted];}
 attachDispatch(dispatch:PersonalDispatch){if(this.delivery)throw Error('Controlled Dispatch already attached');this.delivery=new ControlledDispatchDelivery(dispatch);}
 profile(id:string){if(id!==this.trusted.id)throw Error('Unknown controlled profile');return this.trusted;}
 private async instance(c:Readonly<PersonalConnection>):Promise<Entry>{
  if(this.disposed||c.hostId!==this.options.hostId||c.profileId!==this.trusted.id||c.provider!=='codex'||!/^[-a-f0-9]{36}$/.test(c.instanceId))throw Error('Controlled connection identity rejected');
  const existing=this.entries.get(c.id);if(existing){if(existing.instanceId!==c.instanceId||!existing.control.connectionRuntimeAlive())throw Error('Original controlled instance unavailable');return existing;}
  if(this.starting.has(c.id))throw Error('Controlled instance startup already in progress');
  if(this.entries.size+this.starting.size>=4)throw Error('Controlled instance capacity reached');
  const token=Object.freeze({});const start:Promise<Entry>=(async()=>{
   const session=await ControlledLinuxSession.start({root:this.options.root,codex:this.options.codex,bridge:this.options.bridge,scope:{hostId:c.hostId,instanceEpoch:c.instanceId,binarySHA256,schemaDigest,workspace:'public_empty_read_only',network:'codex_https_scoped'}});
   try{
    if(this.disposed||this.starting.get(c.id)?.token!==token)throw Error('Controlled startup cancelled');
    const endpoint=session.registerStdio(),control=new CodexControl(endpoint,{lifecycleSchemas:true}),entry={connectionId:c.id,instanceId:c.instanceId,session,endpoint,control};
    this.entries.set(c.id,entry);void control.stopped.then(()=>{void session.close();if(this.entries.get(c.id)===entry)this.entries.delete(c.id);});return entry;
   }catch(error){await session.close();throw error;}
  })();
  this.starting.set(c.id,{instanceId:c.instanceId,promise:start,token});try{return await start;}finally{if(this.starting.get(c.id)?.token===token)this.starting.delete(c.id);}
 }
 private async diagnostic(c:Readonly<PersonalConnection>,signal:AbortSignal,retain:boolean):Promise<ConnectionDiagnostic>{
  if(signal.aborted)throw Error('Diagnostic cancelled');const entry=await this.instance(c),cancel=()=>entry.control.close();signal.addEventListener('abort',cancel,{once:true});
  try{
   if(signal.aborted)throw Error('Diagnostic cancelled');
   const value=await entry.control.connectionDiagnostic() as {initialize?:{userAgent?:string};account?:{account?:{type?:string;email?:string}|null;requiresOpenaiAuth?:boolean};preparation?:{config?:Record<string,unknown>;transport?:Record<string,unknown>}};
   const transport=value.preparation?.transport;
   if(signal.aborted||!entry.control.connectionRuntimeAlive()||!value.initialize?.userAgent?.startsWith('anyvia_control/0.162.1 ')||value.account?.requiresOpenaiAuth!==true||transport?.modelProvider!=='anyvia_scoped_codex'||transport.baseUrl!=='http://127.0.0.1:46123'||transport.wireApi!=='responses'||transport.requiresOpenaiAuth!==true||transport.supportsWebsockets!==false||transport.requestMaxRetries!==0||transport.streamMaxRetries!==0)throw Error('Actual controlled handshake/configuration mismatch');
   const account=value.account.account;if(account!==null&&(!account||typeof account.type!=='string'))throw Error('Invalid native account observation');
   const diagnostic={binaryVersion:this.trusted.binaryVersion,binarySHA256,schemaDigest,experimental:true as const,executionScope:'linux_public_empty_v1' as const,account:{state:account?'present' as const:'missing' as const,mode:account?.type??null,vendorAccountId:null,label:typeof account?.email==='string'?account.email.slice(0,320):null},policy:{readOnly:true,toolsDisabled:false,networkDisabled:false},evidence:[{operation:'handshake' as const,state:'passed' as const,observedAt:Date.now(),detail:'Pinned Linux Codex in private namespace; only public empty readonly workspace. Native tools are not claimed absent. Network is phase-scoped, not globally disabled.'},{operation:'task_roundtrip' as const,state:'not_run' as const,observedAt:Date.now(),detail:'No task executed; account/model acceptance remains unverified.'}]};return diagnostic;
  }finally{signal.removeEventListener('abort',cancel);if(!retain||signal.aborted)await this.stop(c.id,c.instanceId);}
 }
 diagnose(c:Readonly<PersonalConnection>,signal:AbortSignal){return this.diagnostic(c,signal,this.entries.get(c.id)?.instanceId===c.instanceId);}
 async beginPair(c:Readonly<PersonalConnection>,signal:AbortSignal,withPairCurrent?:(write:()=>void)=>void){
  if(!withPairCurrent||signal.aborted)throw Error('Original persisted pairing authority required');
  const entry=await this.instance(c);const cancel=()=>{void entry.session.close();};signal.addEventListener('abort',cancel,{once:true});
  try{if(signal.aborted)throw Error('Pairing cancelled');await entry.session.beginPair(withPairCurrent,signal);const result=await entry.control.beginConnectionLogin();withPairCurrent(()=>{});return {...result,expiresAt:Math.min(result.expiresAt,entry.session.expiresAt)};}
  catch(error){await this.stop(c.id,c.instanceId);throw error;}
  finally{signal.removeEventListener('abort',cancel);}
 }
 pairStatus(id:string,loginId:string){const entry=this.entries.get(id);if(!entry||!entry.control.connectionRuntimeAlive())throw Error('Pairing instance ended');const status=entry.control.connectionLoginStatus(loginId);return {...status,expiresAt:Math.min(status.expiresAt,entry.session.expiresAt)};}
 async completePair(c:Readonly<PersonalConnection>,loginId:string,signal:AbortSignal){
  const entry=this.entries.get(c.id);if(!entry||entry.instanceId!==c.instanceId||signal.aborted||this.pairStatus(c.id,loginId).state!=='succeeded')throw Error('Native pairing not complete');
  await entry.session.finishPair();return this.diagnostic(c,signal,true);
 }
 async cancelPair(id:string,loginId:string){const entry=this.entries.get(id);if(!entry)return;try{await entry.control.cancelConnectionLogin(loginId);}finally{await this.stop(id,entry.instanceId);}}
 observe(c:Readonly<PersonalConnection>){const entry=this.entries.get(c.id);return {state:entry?.instanceId===c.instanceId&&entry.control.connectionRuntimeAlive()?'running' as const:'stopped' as const,credentials:'ephemeral' as const};}
 controlFor(endpoint:string){for(const entry of this.entries.values())if(entry.endpoint===endpoint){if(!entry.control.connectionRuntimeAlive())throw Error('Owned instance ended');return entry.control;}return undefined;}
 observationBinding(c:Readonly<PersonalConnection>){const entry=this.entries.get(c.id),identity=entry&&ownedRuntime(entry.endpoint);if(!entry||entry.instanceId!==c.instanceId||!identity)throw Error('Original controlled instance ended');return {instanceId:c.instanceId,accountEpoch:entry.control.connectionAccountEpoch(),profileDigest:identity.profile_digest,processGeneration:identity.generation};}
 binding(c:Readonly<PersonalConnection>){return this.observationBinding(c);}
 async models(c:Readonly<PersonalConnection>,signal:AbortSignal){const binding=this.binding(c),guard=()=>{if(signal.aborted||JSON.stringify(binding)!==JSON.stringify(this.binding(c)))throw Error('Original model-catalog scope changed');};return this.entries.get(c.id)!.control.connectionModels(guard);}
 async execute(c:Readonly<PersonalConnection>,payload:ConnectionTrialPayload,guard:()=>void,signal:AbortSignal,capability?:ConsumedConnectionDelivery):Promise<ConnectionTrialAccepted>{
  if(!this.delivery||!this.sessions||!capability||payload.operation!=='codex_isolated_trial_v1')throw Error('Original consumed public-trial capability required; Human continuation not yet connected');
  const entry=this.entries.get(c.id),binding=this.binding(c);if(!entry||entry.instanceId!==c.instanceId)throw Error('Original instance ended');
  const original=claimConnectionDelivery(capability),check=()=>{guard();if(signal.aborted||this.entries.get(c.id)!==entry||JSON.stringify(binding)!==JSON.stringify(this.binding(c)))throw Error('Original controlled scope changed');};
  const ticket=this.delivery.bindConsumed({...original,payload,scope:entry.session.scope,guard:check,signal});
  const cancel=()=>entry.control.close();signal.addEventListener('abort',cancel,{once:true});
  try{
   check();await entry.session.beginInference(this.delivery,ticket,signal);check();
   const project=this.sessions.register({name:'Anyvia controlled public connection trial',cwd:this.cwd(c),endpoint:entry.endpoint,exclusive_runtime:true});
   const thread=await entry.control.createConnectionTrial(this.cwd(c),payload.modelId,check);check();entry.session.bindTrialThread(thread.id);
   const session=await this.sessions.adopt({project_id:project.id,native_id:thread.id,source_key:'owned-connection:'+c.nodeId+':'+c.instanceId+':'+thread.id,title:'Anyvia public connection trial'});check();
   const turnId=await entry.control.appendConnectionTrial(thread.id,payload.prompt,check);check();return {threadId:thread.id,turnId,projectId:project.id,sessionId:session.id,binding};
  }catch(error){this.delivery.close(ticket);await this.stop(c.id,c.instanceId);throw error;}
  finally{signal.removeEventListener('abort',cancel);}
 }
 async observeTrial(c:Readonly<PersonalConnection>,receipt:ConnectionTrialAccepted,guard:()=>void):Promise<ConnectionTrialObservation>{guard();if(JSON.stringify(this.observationBinding(c))!==JSON.stringify(receipt.binding))throw new Error("来源回执实例已变化");const entry=this.entries.get(c.id)!,turn=await entry.control.lookupTurn(receipt.threadId,receipt.turnId);guard();if(!turn)return {threadId:receipt.threadId,turnId:receipt.turnId,state:'unknown',outputDigest:null,messages:[],truncated:false,expectedMarker:false};const messages:Array<{itemId:string;text:string}>=[];let bytes=0,truncated=false;for(const item of turn.items){if(item.type!=='agentMessage')continue;const itemId=(item as {id?:unknown}).id;if(typeof itemId!=='string'||!itemId||itemId.length>1024||typeof item.text!=='string')throw new Error('来源消息缺少真实身份或文字');if(messages.length>=64){truncated=true;break;}const source=item.text??'',remaining=64000-bytes;let text=source;if(Buffer.byteLength(text)>remaining){let used=0;text='';for(const point of source){const size=Buffer.byteLength(point);if(used+size>remaining)break;text+=point;used+=size;}truncated=true;}bytes+=Buffer.byteLength(text);messages.push({itemId,text});if(truncated)break;}const text=messages.map(item=>item.text).join('\n');return {threadId:receipt.threadId,turnId:receipt.turnId,state:turn.status==='inProgress'?'running':['completed','failed','interrupted'].includes(turn.status)?turn.status as 'completed'|'failed'|'interrupted':'unknown',outputDigest:messages.length?createHash('sha256').update(JSON.stringify(messages)).digest('hex'):null,messages,truncated,expectedMarker:!truncated&&turn.status==='completed'&&text.trim()==='ANYVIA_CONNECTION_OK'};}
 cwd(c:Readonly<PersonalConnection>){const entry=this.entries.get(c.id);if(!entry||entry.instanceId!==c.instanceId)throw Error('Original controlled instance ended');return join(entry.session.root,'workspace');}
 async stop(id:string,instanceId?:string){
  const entry=this.entries.get(id);if(!entry){const pending=this.starting.get(id);if(pending&&(instanceId===undefined||pending.instanceId===instanceId)){this.starting.delete(id);await pending.promise.catch(()=>{});}return;}if(instanceId!==undefined&&entry.instanceId!==instanceId)return;
  entry.control.close();await entry.session.close();await entry.control.stopped;if(this.entries.get(id)===entry)this.entries.delete(id);
 }
 async dispose(){this.disposed=true;const pending=[...this.starting.values()].map(value=>value.promise);this.starting.clear();const results=await Promise.allSettled([...pending.map(async promise=>{try{await promise;}catch(error){if(!(error instanceof Error)||error.message!=='Controlled startup cancelled')throw error;}}),...([...this.entries.keys()].map(id=>this.stop(id)))]);const failed=results.find(value=>value.status==='rejected');if(failed?.status==='rejected')throw failed.reason;}
}
