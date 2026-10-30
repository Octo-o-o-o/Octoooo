import { HostError } from '@anyvia/contracts/host';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt as IntegrationReceipt} from '@anyvia/contracts/integration-history';
import type { OriginalIntegrationIntents, IntegrationActor, IntegrationDraft } from '../ports/integration.js';
import type { IntegrationExecutionTransactions, IntegrationOffer } from '../../execution/application/integration-transactions.js';
import type {TxScope} from '../../execution/ports/database.js';
import {integrationNeedsStrongAuthentication} from '../ports/integration-strong-auth.js';
import {integrationHistoryReceiptDigest} from '@anyvia/contracts/integration-history';
export interface IntegrationActorAuthority { assert(actor: IntegrationActor, mutation: boolean): Promise<void>;assertCurrent(actor:IntegrationActor,mutation?:boolean):void;claimBoundedTestTask?(actor:IntegrationActor,draft:IntegrationDraft):void }
/** In-process ORIGINAL identity check. A Promise cannot protect a later
 * synchronous dispatch/write boundary and is never an execution credential. */
export function assertIntegrationActorCurrent(authority:IntegrationActorAuthority,actor:IntegrationActor,mutation=false):void{
  const check=authority.assertCurrent;if(typeof check!=='function'||check.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
  if(check.call(authority,structuredClone(actor),mutation)!==undefined)throw new HostError('AUTH_REVOKED');
}
export interface IntegrationOutboxResult { confirmedMappings:number; pending:number; failures:Array<{operationId:string;code:string}> }
export interface IntegrationReceiptObservation {dispatchId:string;effectId:string;receiptRevision:string;receiptDigest:string;receipt:IntegrationReceipt}
/** UI, A2A and MCP share this service. Only Execution can create the native effect. */
export class IntegrationCommands {
  private receiptObserver:((value:IntegrationReceiptObservation)=>Promise<void>)|null=null;
  constructor(private readonly original: OriginalIntegrationIntents, private readonly execution: IntegrationExecutionTransactions, private readonly identities: IntegrationActorAuthority) {}
  /** Ordinary-runtime composition only. This observes an accounted Original
   * receipt and cannot install an authority or replace an existing observer. */
  attachReceiptObserver(observer:(value:IntegrationReceiptObservation)=>Promise<void>):void{
    if(this.receiptObserver||typeof observer!=='function')throw new HostError('CAPABILITY_UNVERIFIED');this.receiptObserver=observer;
  }
  private async observed(dispatchId:string,effectId:string,receipt:IntegrationReceipt):Promise<void>{
    if(!this.receiptObserver)return;
    // The observer projects this ALREADY accounted receipt. It must not query
    // operation() recursively. Every concurrent caller awaits its own durable
    // projection: a recursion flag must never acknowledge somebody else's
    // still-pending projection in the cross-database receipt outbox.
    await this.receiptObserver({dispatchId,effectId,receiptRevision:receipt.revision,receiptDigest:integrationHistoryReceiptDigest(receipt),receipt:structuredClone(receipt)});
  }
  async submit(actor: IntegrationActor, draft: IntegrationDraft): Promise<{ operationId: string; effectId: string; receipt: IntegrationReceipt | null }> {
    actor=structuredClone(actor);draft=structuredClone(draft);
    await this.identities.assert(actor, true);
    assertIntegrationActorCurrent(this.identities,actor,true);
    const staged = this.original.stage(actor, draft);
    const {observed:_observed,...result}=await this.advance(actor,staged);void _observed;assertIntegrationActorCurrent(this.identities,actor,true);return result;
  }
  /** Owner journal joins Original staging; no external call occurs before both commit. */
  async submitWithOriginalCommit(actor:IntegrationActor,draft:IntegrationDraft,commit:()=>void){
    actor=structuredClone(actor);draft=structuredClone(draft);await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    if(!this.original.stageWithCommit)throw new HostError('CAPABILITY_UNVERIFIED');
    const record=this.original.stageWithCommit(actor,draft,commit),{observed:_observed,...result}=await this.advance(actor,record);void _observed;assertIntegrationActorCurrent(this.identities,actor,true);return result;
  }
  /** Prepare-only phase for durable workers. Dispatch owns the sole outer
   * Original transaction; commit must join it synchronously. */
  async prepareWithOriginalCommit(actor:IntegrationActor,draft:IntegrationDraft,commit:()=>void){
    actor=structuredClone(actor);draft=structuredClone(draft);await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    if(!this.original.stageWithCommit)throw new HostError('CAPABILITY_UNVERIFIED');
    const record=this.original.stageWithCommit(actor,draft,commit);
    assertIntegrationActorCurrent(this.identities,actor,true);return structuredClone(record);
  }
  /** Resume only a durably known original operation. A missing or attempted
   * operation is never restaged or replayed under a replacement identity. */
  async continueStaged(actor:IntegrationActor,connectionId:string,operationId:string){
    actor=structuredClone(actor);await this.identities.assert(actor,false);assertIntegrationActorCurrent(this.identities,actor);
    const record=this.original.inspect(actor,connectionId,operationId);if(!record)throw new HostError('DELIVERY_UNKNOWN');
    if(record.state==='staged')await this.identities.assert(actor,true);
    const {observed:_observed,...result}=await this.advance(actor,record);void _observed;
    assertIntegrationActorCurrent(this.identities,actor);return result;
  }
  private async advance(actor:IntegrationActor,record:ReturnType<OriginalIntegrationIntents['stage']>){
    assertIntegrationActorCurrent(this.identities,actor,record.state==='staged'&&!record.effectId);
    if(record.preExecutionEnd)throw new HostError('AUTH_REVOKED');
    if(!record.effectId&&record.state==='staged'&&record.command.contractVersion===INTEGRATION_CONTRACT_VERSION){
      // UV once-consumption committed with Original staging. Confirm its new
      // antirollback watermark BEFORE marking an external attempt; an unknown
      // Recovery ACK leaves this exact operation safely staged for inquiry.
      if(integrationNeedsStrongAuthentication(record.command.operation)||record.command.operation==='task.create'){await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);}
      if(this.original.beginExecution(actor,record.key)){
      // The source marks this boundary durably before the external call. Even
      // a successful return is read back before confirming the source mapping.
      await this.execution.enqueue(actor.scope,decodeIntegrationCommand(record.command),record.refs);
      assertIntegrationActorCurrent(this.identities,actor);
      }
    }
    const found=await this.execution.existing(actor.scope,record.command);
    assertIntegrationActorCurrent(this.identities,actor);
    if(!found){if(record.effectId)return{operationId:record.command.operationId,effectId:record.effectId,receipt:null,observed:false};throw new HostError('DELIVERY_UNKNOWN');}
    if(record.effectId&&record.effectId!==found.effectId)throw new HostError('RECEIPT_CONFLICT');
    if(record.effectId!==found.effectId)this.original.recordEffect(record.key,found.effectId);
    return{operationId:record.command.operationId,effectId:found.effectId,receipt:found.receipt,observed:true};
  }
  async operation(actor: IntegrationActor, connectionId: string, operationId: string): Promise<IntegrationReceipt | null> {
    actor=structuredClone(actor);
    await this.identities.assert(actor, false);
    assertIntegrationActorCurrent(this.identities,actor);
    const original = this.original.inspect(actor, connectionId, operationId); if (!original) throw new HostError('DELIVERY_UNKNOWN');
    const found=await this.execution.existing(actor.scope,original.command);
    assertIntegrationActorCurrent(this.identities,actor);
    if(found){if(original.effectId&&original.effectId!==found.effectId)throw new HostError('RECEIPT_CONFLICT');if(original.effectId!==found.effectId)this.original.recordEffect(original.key,found.effectId);}
    if(found?.receipt){this.original.recordReceipt(original.key,found.effectId,found.receipt);await this.observed(original.key,found.effectId,found.receipt);assertIntegrationActorCurrent(this.identities,actor);}
    return found?.receipt??null;
  }
  async expirePreparedWithOriginalCommit(actor:IntegrationActor,connectionId:string,operationId:string,commit:()=>void){
    actor=structuredClone(actor);await this.identities.assert(actor,false);assertIntegrationActorCurrent(this.identities,actor);
    if(!this.original.expirePreparedWithCommit)throw new HostError('CAPABILITY_UNVERIFIED');
    const record=this.original.expirePreparedWithCommit(actor,connectionId,operationId,commit);
    assertIntegrationActorCurrent(this.identities,actor);return structuredClone(record);
  }
  async outbox(actor: IntegrationActor,connectionId:string): Promise<IntegrationOutboxResult> {
    actor=structuredClone(actor);
    await this.identities.assert(actor, false);
    assertIntegrationActorCurrent(this.identities,actor);
    const result:IntegrationOutboxResult={confirmedMappings:0,pending:0,failures:[]};
    for (const record of this.original.pending(actor,connectionId,100)) {
      try{
        if(record.state==='staged'&&record.command.contractVersion===INTEGRATION_CONTRACT_VERSION)await this.identities.assert(actor,true);
        if((await this.advance(actor,record)).observed)result.confirmedMappings++;
        else{result.pending++;result.failures.push({operationId:record.command.operationId,code:'DELIVERY_UNKNOWN'});}
      }catch(error){result.pending++;result.failures.push({operationId:record.command.operationId,code:error instanceof HostError?error.code:error instanceof Error?error.name:'UNKNOWN'});}
    }
    assertIntegrationActorCurrent(this.identities,actor);
    return result;
  }
  /** Durable receipt outbox: a crash between either database commit only repeats
   * accounting of the same effect/revision, never the native command. */
  async reconcileReceipts(scope:TxScope,nodeId:string):Promise<{confirmed:number;pending:number;failures:Array<{effectId:string;code:string}>}>{
    scope=structuredClone(scope);
    let confirmed=0,pending=0;const failures:Array<{effectId:string;code:string}>=[];
    for(const item of await this.execution.personalReceipts(scope,nodeId)){
      try{this.original.recordReceipt(item.dispatchId,item.effectId,item.receipt);await this.observed(item.dispatchId,item.effectId,item.receipt);await this.execution.confirmPersonalReceipt(scope,nodeId,item.effectId,item.receipt.revision);confirmed++;}
      catch(error){pending++;failures.push({effectId:item.effectId,code:error instanceof HostError?error.code:error instanceof Error?error.name:'UNKNOWN'});}
    }
    return{confirmed,pending,failures};
  }
  finalOffer(offer: IntegrationOffer, writer: () => void): void {
    this.original.beforeOffer(offer); this.original.withFinalDelivery(offer, writer);
  }
}
