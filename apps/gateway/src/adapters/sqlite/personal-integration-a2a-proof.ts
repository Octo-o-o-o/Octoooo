import {randomBytes} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {PersonalVault} from './personal-vault.js';
import type {A2ADpopClaims} from '../host-transport/integration-a2a-dpop.js';
import {assertPersonalIntegrationA2A} from './personal-integration-a2a-schema.js';

export interface A2AProofCredential {id:string;revision:number;jkt:string;expiresAt:number}
interface Journal {format:'anyvia.original.a2a-proof/1';revision:number;nodeId:string;credential:A2AProofCredential;nonce:string;expiresAt:number;consumed:Array<{jtiDigest:string;expiresAt:number}>}
const idFor=(nodeId:string,id:string)=>'integration-a2a-proof:'+integrationDigest([nodeId,id]).slice(7);
const same=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
/** This journal only fences cryptographically verified transport proofs. The
 * caller must synchronously recheck the actual credential and Original scope
 * in its surrounding transaction before calling consume. No model/Native
 * command or response disclosure is authorized by a successful proof. */
export class PersonalIntegrationA2AProofs {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');}
 /** Nonce challenges must be returned from (and committed by) the surrounding
  * transaction before the HTTP adapter emits 401. Throwing the challenge from
  * inside that transaction would silently roll back its durable nonce. */
 consume(actor:IntegrationActor,credential:A2AProofCredential,claims:A2ADpopClaims,now:number):{kind:'accepted'}|{kind:'nonce';nonce:string}{
  if(!this.db.inTransaction||!Number.isSafeInteger(now)||now<0||credential.expiresAt<=now)throw new HostError('AUTH_REVOKED');
  this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertPersonalIntegrationA2A(this.db);
  const id=idFor(actor.ownerBoundary.nodeId,credential.id),stored=this.vault.readServiceObject<Journal>('integration',id);
  let journal=stored?.value;
  if(stored){
   if(!journal||journal.format!=='anyvia.original.a2a-proof/1'||journal.revision!==stored.revision||journal.nodeId!==actor.ownerBoundary.nodeId||journal.credential.id!==credential.id||!Array.isArray(journal.consumed)||journal.consumed.length>512)throw new HostError('RESTORE_QUARANTINED');
   this.vault.assertIntegrationMemoryMetadata(id,stored.revision,journal);
   if(!same(journal.credential,credential))throw new HostError('AUTH_REVOKED');
  }
  const save=(value:Journal)=>{this.vault.writeServiceObject('integration',id,value.revision,value);this.vault.recordIntegrationMemoryMetadata(id,actor.ownerBoundary);};
  if(!journal||journal.expiresAt<=now){
   journal={format:'anyvia.original.a2a-proof/1',revision:(stored?.revision??0)+1,nodeId:actor.ownerBoundary.nodeId,credential:structuredClone(credential),nonce:randomBytes(32).toString('base64url'),expiresAt:Math.min(now+30000,credential.expiresAt),consumed:(journal?.consumed??[]).filter(v=>v.expiresAt>now)};
   save(journal);return{kind:'nonce',nonce:journal.nonce};
  }
  if(claims.nonce!==journal.nonce)return{kind:'nonce',nonce:journal.nonce};
  const consumed=journal.consumed.filter(v=>v.expiresAt>now),jtiDigest=integrationDigest([credential.jkt,claims.jti]);
  if(consumed.some(v=>v.jtiDigest===jtiDigest))throw new HostError('AUTH_REVOKED');
  if(consumed.length>=512)throw new HostError('CAPACITY_EXHAUSTED');
  // Verification accepts the exact iat+30s millisecond, so retain its replay
  // fence through that inclusive boundary as well.
  consumed.push({jtiDigest,expiresAt:Math.max(now+1,claims.iat*1000+30001)});
  save({...journal,revision:journal.revision+1,consumed});
  return{kind:'accepted'};
 }
}
