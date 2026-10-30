import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {PersonalVault} from './personal-vault.js';

export interface RenewalRequest {operationId:string;grantExpiresAt:number;approvalDigest:string;context:unknown;dispositionDigest?:string}
interface RequestRecord {format:'anyvia.original.integration-renewal-request/1';setupId:string;operationId:string;tenantId:string;actorId:string;deviceId:string;observations:Array<{requestDigest:string;observedAt:number;disposition:'expired_before_original_intent'}>}
/** Denial facts only. This journal never authorizes a grant or makes a claim
 * about a remote Task. A saved pairing intent must always be queried instead. */
export class PersonalIntegrationRenewalRequests {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault){}
  private read(actor:IntegrationActor,setupId:string,request:RenewalRequest){
    if(!this.db.inTransaction||actor.originalScopeGrantId||!actor.scope.device)throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
    const id='integration-renewal-request:'+integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,setupId,request.operationId]).slice(7),stored=this.vault.readServiceObject<RequestRecord>('integration',id);
    if(stored){const v=stored.value;this.vault.assertIntegrationMemoryMetadata(id,stored.revision,v);if(v.format!=='anyvia.original.integration-renewal-request/1'||v.setupId!==setupId||v.operationId!==request.operationId||v.tenantId!==actor.scope.tenant||v.actorId!==actor.scope.actor||v.deviceId!==actor.scope.device||!Array.isArray(v.observations))throw new HostError('RESTORE_QUARANTINED');}
    return{id,stored};
  }
  assertNotFenced(actor:IntegrationActor,setupId:string,request:RenewalRequest):void{
    if(this.read(actor,setupId,request).stored?.value.observations.some(x=>x.requestDigest===integrationDigest(request)))throw new HostError('AUTH_REVOKED');
  }
  fenceUnpublished(actor:IntegrationActor,setupId:string,request:RenewalRequest,time:number):void{
    const{id,stored}=this.read(actor,setupId,request),requestDigest=integrationDigest(request),v:RequestRecord=stored?.value??{format:'anyvia.original.integration-renewal-request/1',setupId,operationId:request.operationId,tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,observations:[]};
    if(v.observations.some(x=>x.requestDigest===requestDigest))return;if(v.observations.length>=16)throw new HostError('CAPACITY_EXHAUSTED');
    v.observations.push({requestDigest,observedAt:time,disposition:'expired_before_original_intent'});this.vault.writeServiceObject('integration',id,(stored?.revision??0)+1,v);this.vault.recordIntegrationMemoryMetadata(id,actor.ownerBoundary);
  }
}
