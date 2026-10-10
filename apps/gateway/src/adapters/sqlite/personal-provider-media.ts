import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDataAccess} from './personal-data-access.js';
import type {PersonalDeviceMediaBytes} from './personal-device-media-bytes.js';
import type {DispatchGrantInput} from './personal-dispatch.js';
import {dispatchEffectDigest} from './personal-dispatch.js';
import {ownedProviderMediaBinding} from '../../modules/shared/owned-provider-media.js';
import {providerMediaWriter} from '../../modules/shared/provider-media-encoding.js';
import {publishOpenCodePreparedMedia,closeOpenCodePreparedMedia,type OpenCodePreparedMedia} from '../../modules/shared/opencode-media-runtime.js';
import {ClientError} from '../../modules/shared/client-error.js';
import type {OpenCodeInvocationRecord} from '../../modules/shared/opencode-invocation-types.js';

/** Decrypt only a context already consumed by the one Dispatch. Failure stays unknown/charged.
 * The caller must additionally retain Dispatch.withConsumedDelivery around every actual writer. */
export class PersonalProviderMedia {
 private active=new Set<OpenCodePreparedMedia>();private off:()=>void;
 constructor(private db:Database.Database,private vault:PersonalVault,private data:PersonalDataAccess,private bytes:PersonalDeviceMediaBytes){if(!vault.usesDatabase(db)||!data.usesDatabase(db))throw Error('Provider media database mismatch');this.off=vault.onLock(()=>this.clear());}
 async prepare(input:{contextId:string;grant:DispatchGrantInput;dispatchId:string;prompt:string;expected:PersonalWriteBoundary},signal?:AbortSignal):Promise<OpenCodePreparedMedia>{
  if(this.active.size>=2)throw new ClientError('Provider media capacity reached',429);
  const frozen=structuredClone(input);
  const current=()=>this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(frozen.expected);this.data.assertProviderMediaHandoff(frozen.contextId,frozen.grant,frozen.dispatchId,time);
   const row=this.db.prepare('SELECT object_id,erased,quarantined,queued FROM personal_opencode_invocations WHERE id=? AND space_id=?').get(frozen.dispatchId,frozen.grant.spaceId) as {object_id:string;erased:number;quarantined:number;queued:number}|undefined;
   const actual=row&&this.vault.readCaseObject<OpenCodeInvocationRecord>(frozen.grant.spaceId,row.object_id)?.value;
   if(!row||row.erased||row.quarantined||row.queued!==1||row.object_id!==`opencode-invocation:${frozen.dispatchId}`||!actual||actual.id!==frozen.dispatchId||actual.spaceId!==frozen.grant.spaceId||actual.state!=='queued'||actual.cancellation||actual.payload.prompt!==frozen.prompt||dispatchEffectDigest(actual.payload)!==frozen.grant.parameterDigest||dispatchEffectDigest(actual.expected)!==dispatchEffectDigest(frozen.expected)||actual.binding.instanceEpoch!==frozen.grant.connectionId)throw new ClientError('Original native media intent changed',409);
   return {context:this.data.validate(frozen.contextId,frozen.grant,time),payloadJson:JSON.stringify(actual.payload)};
  }).immediate());
  const captured=current(),context=captured.context,binding=ownedProviderMediaBinding(context.recipient.id);
  if(!binding.modelTarget||!context.attachmentSubjects||!frozen.prompt||Buffer.byteLength(frozen.prompt)>16384)throw new ClientError('Provider image effect missing',422);
  // The actual relay is limited to 1 MiB including JSON and base64. Leave a conservative
  // envelope allowance; reject rather than silently dropping or shrinking authorized images.
  if(context.attachmentSubjects.reduce((n,s)=>n+Math.ceil(s.byteLength/3)*4,0)+Buffer.byteLength(frozen.prompt)+32768>1048576)throw new ClientError('Exact images exceed the bounded native model request',422);
  const materialized=await this.bytes.prepare(context.spaceId,context.attachmentSubjects,frozen.expected,signal);
  let ticket:OpenCodePreparedMedia|undefined;
  try{
   current();if(signal?.aborted)throw new ClientError('Media preparation cancelled',409);
   const files=this.bytes.encode(materialized,parts=>parts.map(p=>({uri:`data:${p.subject.mimeType};base64,${p.bytes.toString('base64')}`})));
   const date=new Date().toDateString();
   const writer=providerMediaWriter({target:binding.modelTarget,prompt:frozen.prompt,images:context.attachmentSubjects,system:[{type:'text',text:'You are an AI coding agent. Help the user accomplish software engineering tasks by inspecting the workspace, making targeted changes, and using tools according to the configured permissions.'},{type:'text',text:"Here is some useful information about the environment you are running in:\n<env>\n  Working directory: /workspace\n  Workspace root folder: /\n  Is directory a git repo: no\n  Platform: linux\n</env>\n\nToday's date: "+date,cache_control:{type:'ephemeral'}}]},()=>{current();this.bytes.beforeWrite(materialized);});
   ticket=publishOpenCodePreparedMedia({invocationId:frozen.dispatchId,payloadJson:captured.payloadJson,instanceEpoch:binding.instanceEpoch,files,writer,assertCurrent:()=>{const now=current();this.bytes.assertCurrent(materialized);if(now.payloadJson!==captured.payloadJson||dispatchEffectDigest(now.context.attachmentSubjects)!==dispatchEffectDigest(context.attachmentSubjects))throw new ClientError('Original images changed',409);},close:()=>{this.bytes.close(materialized);if(ticket)this.active.delete(ticket);}});
   this.active.add(ticket);return ticket;
  }catch(error){this.bytes.close(materialized);throw error;}
 }
 private clear(){for(const ticket of this.active)closeOpenCodePreparedMedia(ticket);}
 dispose(){this.off();this.clear();this.bytes.dispose();}
}
