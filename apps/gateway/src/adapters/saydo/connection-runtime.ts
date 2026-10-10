import type {PersonalSaydoBusiness} from '../sqlite/personal-saydo-business.js';
import type {PersonalSaydoEvents} from '../sqlite/personal-saydo-events.js';
import {createPublicKey,randomBytes} from 'node:crypto';
import type {ConnectionDiagnostic,ConnectionRuntimePort,PersonalConnection,TrustedConnectionProfile} from '../../modules/shared/connection-types.js';
import {localProtectionAvailable} from '../../windows-private-fs.js';
import type {SaydoKeyCustody} from './key-custody.js';
import type {SaydoPeerRegistry} from './peer-registry.js';
import {openWin32PersonalPipe,type Win32PersonalPipe} from './windows-pipe.js';
import type {PersonalContextWindowsTransport} from './windows-transport.js';
import {PERSONAL_CONTEXT_PROTOCOL,PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST,jcsSerialize} from './transport-contracts.js';

interface Attempt {instanceId:string;stopped:boolean;cancelled:boolean;pipe?:Win32PersonalPipe;transport?:PersonalContextWindowsTransport;done:Promise<void>;resolve():void}
export interface SaydoLocalServices {business?:PersonalSaydoBusiness;events?:PersonalSaydoEvents;keys:SaydoKeyCustody;peers:SaydoPeerRegistry;runtime:SaydoConnectionRuntime}
/** 诊断只做本人已登记对端的真实握手，绝不自动发业务效果或把整个源端称为沙箱。 */
export class SaydoConnectionRuntime implements ConnectionRuntimePort {
 private attempts=new Map<string,Attempt>();
 private cleanupFailures=new Map<string,{instanceId:string;error:unknown}>();
 private disposed=false;
 constructor(private readonly services:()=>{keys:SaydoKeyCustody;peers:SaydoPeerRegistry}){}
 profiles():Readonly<TrustedConnectionProfile>[]{return process.platform==='win32'&&localProtectionAvailable()?[this.profile('saydo-local-pipe')]:[];}
 profile(id:string):Readonly<TrustedConnectionProfile>{
  if(id!=='saydo-local-pipe'||process.platform!=='win32'||!localProtectionAvailable()||this.disposed)throw Error('saydo_profile_unavailable');
  return{id,provider:'saydo-local-pipe',hostId:'local-windows',mode:'local_personal',experimental:true,binaryVersion:PERSONAL_CONTEXT_PROTOCOL,binarySHA256:null,schemaDigest:PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST.slice(7)};
 }
 observe(connection:Readonly<PersonalConnection>){return{state:this.attempts.has(connection.id)?'running' as const:'stopped' as const,credentials:'ephemeral' as const};}
 async diagnose(connection:Readonly<PersonalConnection>,signal:AbortSignal):Promise<ConnectionDiagnostic>{
  this.profile(connection.profileId);if(this.attempts.has(connection.id))throw Error('saydo_diagnostic_busy');
  if(this.cleanupFailures.has(connection.id))throw Error('saydo_diagnostic_previous_cleanup_unconfirmed');
  const {keys,peers}=this.services();
  let resolve!:()=>void;const done=new Promise<void>(r=>{resolve=r;}),entry:Attempt={instanceId:connection.instanceId,stopped:false,cancelled:false,done,resolve};this.attempts.set(connection.id,entry);
  let original:ReturnType<SaydoPeerRegistry['read']>|undefined;
  const guard=()=>{if(this.disposed||entry.stopped||signal.aborted)throw Error('saydo_diagnostic_cancelled');const current=peers.read(connection.spaceId,connection.id,connection.revision,connection.expected);if(original&&(current.revision!==original.revision||current.descriptorDigest!==original.descriptorDigest))throw Error('saydo_diagnostic_peer_changed');return current;};
  const abort=()=>{entry.stopped=true;entry.cancelled=true;void entry.transport?.close().catch(()=>{});void entry.pipe?.close().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
  let result:ConnectionDiagnostic|undefined,failure:unknown,opening=false;
  try{
   original=guard();const d=original.descriptor;
   opening=true;entry.pipe=await openWin32PersonalPipe(d.endpoint);opening=false;guard();
   if(jcsSerialize(entry.pipe.assertCurrent().peer)!==jcsSerialize(d.local))throw Error('saydo_diagnostic_process_changed');
   entry.transport=await keys.establishSession(connection.spaceId,connection.id,connection.revision,connection.expected,entry.pipe,{identity:d.identity,bootEpoch:randomBytes(32).toString('base64url'),expectedPeerBootEpoch:d.bootEpoch,peerKey:createPublicKey(original.publicKey)});guard();
   result={binaryVersion:PERSONAL_CONTEXT_PROTOCOL,binarySHA256:null,schemaDigest:PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST.slice(7),experimental:true,account:{state:'unknown',mode:'local_registered_peer',vendorAccountId:null,label:null},policy:{readOnly:null,toolsDisabled:null,networkDisabled:null},evidence:[{operation:'transport_handshake',state:'passed',observedAt:Date.now(),detail:'Authenticated registered Windows pipe peer; no task, source sandbox or account capability asserted'}]};
  }catch(error){failure=error;if(opening&&!entry.pipe)this.cleanupFailures.set(connection.id,{instanceId:entry.instanceId,error});}
  finally{
   signal.removeEventListener('abort',abort);entry.stopped=true;
   try{if(entry.transport)await entry.transport.close();else await entry.pipe?.close();}catch(cleanup){this.cleanupFailures.set(connection.id,{instanceId:entry.instanceId,error:cleanup});failure=failure?new AggregateError([failure,cleanup],'saydo_diagnostic_cleanup'):cleanup;}
   if(this.attempts.get(connection.id)===entry)this.attempts.delete(connection.id);entry.resolve();
  }
  if(failure)throw failure;if(!result||!original)throw Error('saydo_diagnostic_no_result');
  if(this.disposed||entry.cancelled||signal.aborted)throw Error('saydo_diagnostic_cancelled');
  const final=peers.read(connection.spaceId,connection.id,connection.revision,connection.expected);
  if(final.revision!==original.revision||final.descriptorDigest!==original.descriptorDigest)throw Error('saydo_diagnostic_peer_changed');
  return result;
 }
 async stop(id:string,instanceId?:string):Promise<void>{
  const entry=this.attempts.get(id);
  if(entry&&(!instanceId||entry.instanceId===instanceId)){
   entry.stopped=true;entry.cancelled=true;
   try{if(entry.transport)await entry.transport.close();else await entry.pipe?.close();}catch(error){this.cleanupFailures.set(id,{instanceId:entry.instanceId,error});}
   await entry.done;
  }
  const failed=this.cleanupFailures.get(id);if(failed&&(!instanceId||failed.instanceId===instanceId))throw failed.error;
 }
 async dispose():Promise<void>{this.disposed=true;const results=await Promise.allSettled([...new Set([...this.attempts.keys(),...this.cleanupFailures.keys()])].map(id=>this.stop(id)));const errors=results.flatMap(r=>r.status==='rejected'?[r.reason]:[]);if(errors.length)throw new AggregateError(errors,'saydo_runtime_cleanup');}
}
