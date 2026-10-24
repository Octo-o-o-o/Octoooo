import {randomUUID,randomBytes} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {decodeIntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivatePoll} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OctoDeskIntegrationConnector} from './octodesk-connector.js';
import type {IntegrationSourceJournal} from './integration-source-journal.js';

export type IntegrationSourcePost=(request:IntegrationMemoryPrivateRequest,finalCheck:()=>void)=>Promise<unknown>;
type NativeSourceCarrier=Pick<OctoDeskIntegrationConnector,'privateSourceIdentity'|'privateSourceRequests'|'privateSourceResponse'>;
function sharedFailure(error:unknown){return error instanceof HostError&&['TARGET_CHANGED','TENANT_MISMATCH','RESTORE_QUARANTINED','RECEIPT_CONFLICT','IDEMPOTENCY_CONFLICT'].includes(error.code)||error instanceof Error&&'code'in error&&typeof error.code==='string'&&error.code.startsWith('SQLITE_');}
/** Metadata relay only. Native owns its request journal/controller and final
 * use; Gateway owns Source permission/signing. A cached proof is never sent
 * without a NEW successful original Gateway check of the SAME request. */
export class IntegrationSourceRelay {
  constructor(private readonly journal:IntegrationSourceJournal,private readonly carriers:()=>NativeSourceCarrier[]){}
  async cycle(post:IntegrationSourcePost,assertTransport:()=>void){
    this.journal.expire();
    for(const carrier of this.carriers()){
      assertTransport();let identity:ReturnType<NativeSourceCarrier['privateSourceIdentity']>;
      try{identity=carrier.privateSourceIdentity();identity.assertCurrent();}catch(error){assertTransport();if(sharedFailure(error))throw error;continue;}
      const binding=identity.binding,check=()=>{assertTransport();identity.assertCurrent();};
      const poll:IntegrationMemoryPrivatePoll={format:'anyvia.integration.memory-source-poll/2',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:identity.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,pollId:randomUUID(),nonce:randomBytes(32).toString('base64url'),producer:{kind:'native_instance',instanceFingerprint:binding.instanceFingerprint},cursor:this.journal.cursor(binding),limit:8};
      let page:Awaited<ReturnType<NativeSourceCarrier['privateSourceRequests']>>;
      try{page=await carrier.privateSourceRequests(poll,check);check();}catch(error){assertTransport();if(sharedFailure(error))throw error;continue;}
      // Shared journal/cursor failures stay outside the per-carrier retry
      // boundary. An offline A must not prevent healthy B's same-ID recovery.
      this.journal.page(binding,poll,page);
      for(const request of this.journal.pending(binding)){
        try{
          const current=()=>{check();this.journal.assertCurrent(request);};current();
          // A timeout/non-200 does not establish a negative execution result.
          // Preserve the original ID; never send an old cached response here.
          const response=decodeIntegrationMemoryPrivateResponse(await post(request,current));current();
          this.journal.ready(request,response);
          const ack=await carrier.privateSourceResponse(response,()=>{current();this.journal.assertCurrent(request,response);});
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
