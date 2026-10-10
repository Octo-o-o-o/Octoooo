import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDeviceMedia} from './personal-device-media.js';
import type {PersonalDataAccess} from './personal-data-access.js';
import type {PersonalDeviceInputPermission} from '../../modules/shared/personal-device-input-types.js';
import {ownedProviderMediaBinding} from '../../modules/shared/owned-provider-media.js';
import {dispatchEffectDigest} from './personal-dispatch.js';
import {ClientError} from '../../modules/shared/client-error.js';

/** Resolves device-selected identifiers against three distinct existing authorities:
 * local input permission, upload provenance, and exact processor/disclosure grants. */
export class PersonalDeviceInputMedia {
 constructor(private db:Database.Database,private vault:PersonalVault,private media:PersonalDeviceMedia,private data:PersonalDataAccess){if(!vault.usesDatabase(db)||!media.usesDatabase(db)||!data.usesDatabase(db))throw Error('Device media compiler database mismatch');}
 usesDatabase(db:unknown){return db===this.db;}
 options(deviceId:string,permission:PersonalDeviceInputPermission,draftId:string,draftRevision:number,sessionIds:readonly string[],expected:PersonalWriteBoundary,after=""){
  if(!this.db.inTransaction)throw Error('Media option lookup requires compiler transaction');
  if(typeof after!=="string"||after.length>128)throw new ClientError('Media page invalid',400);
  return this.vault.withObservedTime(time=>{const subjects=this.media.resolveForSubmission(deviceId,permission.id,draftId,draftRevision,sessionIds,expected);const rows=this.db.prepare("SELECT id FROM personal_data_contexts WHERE space_id=? AND case_id=? AND state='ready' AND quarantined=0 AND id>? ORDER BY id LIMIT 17").all(permission.spaceId,permission.caseScope.caseId,after) as Array<{id:string}>;const options=[];
   for(const row of rows.slice(0,16)){const {context,quarantined}=this.data.readContextForOwner(permission.spaceId,row.id);if(quarantined||!context.attachmentSubjects||context.expiresAt<=time||dispatchEffectDigest(context.attachmentSubjects)!==dispatchEffectDigest(subjects)||dispatchEffectDigest(context.expected)!==dispatchEffectDigest(expected))continue;
    try{const resolved=this.resolve(deviceId,permission,draftId,draftRevision,{contextId:row.id,sessionIds},expected);options.push({id:context.id,digest:context.digest,expiresAt:resolved.expiresAt,recipientId:resolved.recipientId,instanceEpoch:resolved.instanceEpoch,processingPurpose:context.processingPurpose,byteLength:context.byteLength});}catch(error){if(error instanceof ClientError&&[403,409].includes(error.status))continue;throw error;}
   }return{version:1 as const,permissionId:permission.id,draftId,draftRevision,options,nextAfter:rows.length>16?rows[15]!.id:null};
  });
 }
 resolve(deviceId:string,permission:PersonalDeviceInputPermission,draftId:string,draftRevision:number,input:{contextId:string;sessionIds:readonly string[]},expected:PersonalWriteBoundary){
  if(!this.db.inTransaction)throw Error('Device media resolution requires compiler transaction');
  if(!input||Object.keys(input).sort().join(',')!=='contextId,sessionIds'||typeof input.contextId!=='string')throw new ClientError('Media selection invalid',400);
  return this.vault.withObservedTime(time=>{
   const subjects=this.media.resolveForSubmission(deviceId,permission.id,draftId,draftRevision,input.sessionIds,expected);
   const context=this.data.mediaContextForCompiler(permission.spaceId,input.contextId,permission.caseScope.caseId,subjects,expected,time),binding=ownedProviderMediaBinding(context.recipient.id);
   if(permission.target.provider!=='opencode'||!permission.target.modelTarget||binding.connectionId!==permission.target.connectionId||binding.connectionRevision!==permission.target.connectionRevision||binding.connectionEpoch!==permission.target.connectionEpoch||binding.hostId!==permission.target.hostId||dispatchEffectDigest(binding.modelTarget)!==dispatchEffectDigest(permission.target.modelTarget))throw new ClientError('Original media recipient is not the authorized device target',409);
   return{contextId:context.id,sessionIds:[...input.sessionIds],subjects,recipientId:context.recipient.id,instanceEpoch:binding.instanceEpoch,expiresAt:Math.min(context.expiresAt,binding.policy.expiresAt)};
  });
 }
}
