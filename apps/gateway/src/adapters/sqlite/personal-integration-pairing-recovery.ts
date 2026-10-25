import type Database from 'better-sqlite3';
import {HostError,closedObject,identifier} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {HostIntegrationPairingDispositionFile} from '@anyvia/contracts/host-integration-pairing-disposition';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import {assertPersonalIntegrationPairingRecovery} from './personal-integration-pairing-recovery-schema.js';

export interface PairingRecoveryObservation {file:HostIntegrationPairingDispositionFile;fileDigest:string;observedAt:number}
export interface PairingRecoveryReplacement {setupId:string;operationKey:string;inputDigest:string;dispositionDigest:string;createdAt:number}
export interface PairingRecoveryRecord {
 format:'anyvia.original.integration-pairing-recovery/1';parentId:string;revision:number;
 parentInputDigest:string;parentProposalDigest:string;expected:PersonalWriteBoundary;
 observations:PairingRecoveryObservation[];replacement:PairingRecoveryReplacement|null;
}
const object=(id:string)=>'integration-pairing-recovery:'+integrationDigest(identifier(id)).slice(7);
/** Append-only negative facts and a single durable child intent. This record
 * grants nothing, and remains necessary after the old grant has expired. */
export class PersonalIntegrationPairingRecoveries {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationPairingRecovery(db);}
 read(parentId:string):PairingRecoveryRecord|null{
  const id=object(parentId),item=this.vault.readServiceObject<PairingRecoveryRecord>('integration',id);
  if(!item){if(this.db.prepare('SELECT 1 FROM personal_recovery_metadata_events WHERE object_id=? LIMIT 1').get(id))throw new HostError('RESTORE_QUARANTINED');return null;}
  const v=item.value;closedObject(v,['format','parentId','revision','parentInputDigest','parentProposalDigest','expected','observations','replacement']);
  if(v.format!=='anyvia.original.integration-pairing-recovery/1'||v.parentId!==parentId||v.revision!==item.revision||!Array.isArray(v.observations)||!v.observations.length||v.observations.length>16)throw new HostError('RESTORE_QUARANTINED');
  for(const x of v.observations){closedObject(x,['file','fileDigest','observedAt']);if(x.fileDigest!==integrationDigest(x.file)||!Number.isSafeInteger(x.observedAt)||x.observedAt<x.file.disposition.fencedAt-2000||x.file.invite.inviteId!==parentId)throw new HostError('RESTORE_QUARANTINED');}
  if(new Set(v.observations.map(x=>x.fileDigest)).size!==v.observations.length)throw new HostError('RESTORE_QUARANTINED');
  const immutable=(x:PairingRecoveryObservation)=>{const{nativeManifestDigest:_manifest,proof:_proof,...fixed}=x.file.disposition;void _manifest;void _proof;return fixed;};
  if(v.observations.some(x=>integrationDigest(immutable(x))!==integrationDigest(immutable(v.observations[0]!))))throw new HostError('RESTORE_QUARANTINED');
  if(v.replacement){const p=v.replacement;closedObject(p,['setupId','operationKey','inputDigest','dispositionDigest','createdAt']);identifier(p.setupId);if(p.setupId===parentId||!v.observations.some(x=>x.fileDigest===p.dispositionDigest)||!Number.isSafeInteger(p.createdAt))throw new HostError('RESTORE_QUARANTINED');}
  this.vault.assertIntegrationMemoryMetadata(id,item.revision,v);return structuredClone(v);
 }
 save(value:PairingRecoveryRecord,current:PersonalWriteBoundary):void{
  if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');const previous=this.read(value.parentId);
  if(value.revision!==(previous?.revision??0)+1)throw new HostError('FENCE_STALE');
  if(previous){
   const fixed=(v:PairingRecoveryRecord)=>{const{revision:_revision,observations:_observations,replacement:_replacement,...rest}=v;void _revision;void _observations;void _replacement;return rest;};
   if(integrationDigest(fixed(value))!==integrationDigest(fixed(previous))||value.observations.length<previous.observations.length||value.observations.slice(0,previous.observations.length).some((x,i)=>integrationDigest(x)!==integrationDigest(previous.observations[i]))||previous.replacement&&integrationDigest(value.replacement)!==integrationDigest(previous.replacement))throw new HostError('FENCE_STALE');
  }
  this.vault.writeServiceObject('integration',object(value.parentId),value.revision,value);
  // expected remains the immutable historical parent's boundary. The new
  // negative/child-link metadata is committed under the current Owner input.
  this.vault.recordIntegrationMemoryMetadata(object(value.parentId),current);
 }
}
