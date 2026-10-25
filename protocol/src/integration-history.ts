import {createHash} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION,type IntegrationBinding,type IntegrationPayloads,type MemoryRecordRef,type IntegrationOperation,type IntegrationReceipt} from './integration.js';
import {integrationHistoryValidator,integrationCurrentSchemaDigest,integrationArchivedVersionForSchema} from './integration-history-runtime.js';

/** The actual version remains in every stored command and receipt. Historical
 * records are deliberately not assignable to a current admission command. */
/** Original local proposal drafts could contain foreign references. Reading
 * their original values must not narrow those owners to the new local-only
 * write shape. The non-current version remains a separate admission barrier. */
type OriginalProposalPayload=Omit<IntegrationPayloads['memory.propose'],'sourceRecords'>&{sourceRecords:MemoryRecordRef[]};
export type IntegrationHistoryCommand=IntegrationBinding<string>&{operation:IntegrationOperation;payload:IntegrationPayloads[IntegrationOperation]|OriginalProposalPayload};
export type IntegrationHistoryReceipt=IntegrationReceipt<string>;
const digest=(value:unknown)=>'sha256:'+createHash('sha256').update(canonicalHost(value)).digest('hex');
/** Recover pre-upgrade metadata only from an exact frozen schema pin. An
 * unknown digest is never interpreted as the current version. */
export function integrationVersionForSchema(schemaDigest:string):string|null{
  return schemaDigest===integrationCurrentSchemaDigest()?INTEGRATION_CONTRACT_VERSION:integrationArchivedVersionForSchema(schemaDigest);
}
function historical(name:'command'|'receipt',value:unknown):void{
  const bytes=canonicalHost(value);if(Buffer.byteLength(bytes)>1048576)throw new HostError('CAPACITY_EXHAUSTED');
  const version=(value as {contractVersion?:unknown}|null)?.contractVersion;
  if(typeof version!=='string')throw new HostError('INVALID_REQUEST');
  const original=integrationHistoryValidator(version,name);
  if(!original)throw new HostError('PROTOCOL_INCOMPATIBLE');
  if(!original.validate(value))throw new HostError('INVALID_REQUEST');
  if((value as {schemaDigest:string}).schemaDigest!==original.schemaDigest)throw new HostError('PROTOCOL_INCOMPATIBLE');
}
/** Reading a historical command is solely for its existing identity/query and
 * drain. It cannot pass decodeIntegrationCommand or mint a new current ticket. */
export function decodeIntegrationHistoryCommand(value:unknown):IntegrationHistoryCommand{
  if((value as {contractVersion?:unknown}|null)?.contractVersion===INTEGRATION_CONTRACT_VERSION){
    if((value as {schemaDigest?:unknown}).schemaDigest!==integrationCurrentSchemaDigest())throw new HostError('PROTOCOL_INCOMPATIBLE');
    return decodeIntegrationCommand(value);
  }
  historical('command',value);
  // Retain the original decoder's namespace semantic check as well as its
  // original raw schema; neither labels nor opaque namespace IDs are rewritten.
  const expected:Record<string,string>={local:'local_user',account:'account_user',department:'department',org:'organization'};
  const walk=(item:unknown,depth=0):void=>{
    if(depth>24)throw new HostError('INVALID_REQUEST');
    if(item&&typeof item==='object'){
      const record=item as Record<string,unknown>;
      if(typeof record.scopeLabel==='string'&&record.ownerKind!==expected[record.scopeLabel])throw new HostError('INVALID_REQUEST');
      for(const child of Object.values(record))walk(child,depth+1);
    }
  };walk((value as IntegrationHistoryCommand).payload);
  return value as IntegrationHistoryCommand;
}
export function decodeIntegrationHistoryReceipt(value:unknown):IntegrationHistoryReceipt{
  if((value as {contractVersion?:unknown}|null)?.contractVersion===INTEGRATION_CONTRACT_VERSION){
    if((value as {schemaDigest?:unknown}).schemaDigest!==integrationCurrentSchemaDigest())throw new HostError('PROTOCOL_INCOMPATIBLE');
    return decodeIntegrationReceipt(value);
  }
  historical('receipt',value);
  return value as IntegrationHistoryReceipt;
}
/** The original schema-2 identity formula, without upgrading the wire version
 * or changing the result digest when authorized body material is erased. */
export function integrationHistoryReceiptDigest(receipt:IntegrationHistoryReceipt):string{
  decodeIntegrationHistoryReceipt(receipt);
  if(receipt.result!==null&&digest(receipt.result)!==receipt.resultDigest)throw new HostError('RECEIPT_CONFLICT');
  const {result:_result,reason:_reason,...identity}=receipt;void _result;void _reason;
  return digest(identity);
}
export function integrationHistoryMinimalReceipt(receipt:IntegrationHistoryReceipt):IntegrationHistoryReceipt{
  integrationHistoryReceiptDigest(receipt);return{...structuredClone(receipt),result:null,reason:''};
}
