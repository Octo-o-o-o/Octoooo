import {randomUUID,randomBytes} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {decodeIntegrationStrongResponse,type IntegrationStrongRequest,type IntegrationStrongPoll} from '@anyvia/contracts/integration-strong-auth';
import type {OctoDeskIntegrationConnector} from './octodesk-connector.js';
import type {IntegrationStrongJournal} from './integration-strong-journal.js';

export type IntegrationStrongPost=(request:IntegrationStrongRequest,finalCheck:()=>void)=>Promise<unknown>;
type NativeStrongCarrier=Pick<OctoDeskIntegrationConnector,'strongIdentity'|'strongRequests'|'strongResponse'>;
function sharedFailure(error:unknown){return error instanceof HostError&&['TARGET_CHANGED','TENANT_MISMATCH','RESTORE_QUARANTINED','RECEIPT_CONFLICT','IDEMPOTENCY_CONFLICT'].includes(error.code)||error instanceof Error&&'code'in error&&typeof error.code==='string'&&error.code.startsWith('SQLITE_');}
/** Metadata relay only. Native owns its request journal/controller and final
 * use; Gateway owns Original consumed UV proof/signing. A cached proof is never sent
 * without a NEW successful original Gateway check of the SAME request. */
export class IntegrationStrongRelay {
  constructor(private readonly journal:IntegrationStrongJournal,private readonly carriers:()=>NativeStrongCarrier[]){}
  async cycle(post:IntegrationStrongPost,assertTransport:()=>void){
    this.journal.expire();
    for(const carrier of this.carriers()){
      assertTransport();let identity:ReturnType<NativeStrongCarrier['strongIdentity']>;
      try{identity=carrier.strongIdentity();identity.assertCurrent();}catch(error){assertTransport();if(sharedFailure(error))throw error;continue;}
      const binding=identity.binding,check=()=>{assertTransport();identity.assertCurrent();};
      const poll:IntegrationStrongPoll={format:'octodesk.native.strong-poll/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:identity.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,pollId:randomUUID(),nonce:randomBytes(32).toString('base64url'),cursor:this.journal.cursor(binding),limit:8};
      let page:Awaited<ReturnType<NativeStrongCarrier['strongRequests']>>;
      try{page=await carrier.strongRequests(poll,check);check();}catch(error){assertTransport();if(sharedFailure(error))throw error;continue;}
      // Shared journal/cursor failures stay outside the per-carrier retry
      // boundary. An offline A must not prevent healthy B's same-ID recovery.
      this.journal.page(binding,poll,page);
      for(const request of this.journal.pending(binding)){
        try{
          const current=()=>{check();this.journal.assertCurrent(request);};current();
          // A timeout/non-200 does not establish a negative execution result.
          // Preserve the original ID; never send an old cached response here.
          const response=decodeIntegrationStrongResponse(await post(request,current));current();
          this.journal.ready(request,response);
          const ack=await carrier.strongResponse(response,()=>{current();this.journal.assertCurrent(request,response);});
          check();this.journal.acknowledge(request,response,ack);
        }catch(error){
          assertTransport();if(sharedFailure(error))throw error;
          // Unknown stays in the durable queue until same-ID reconciliation,
          // a signed Native tombstone, or payload expiry. No model retry.
        }
      }
    }
  }
}
