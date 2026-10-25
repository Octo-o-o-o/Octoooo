import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {assertPersonalIntegrationMetadata} from './personal-recovery-metadata.js';
import {assertPersonalIntegrationMemoryUseSchema} from './personal-integration-memory-use-schema.js';
import type {OriginalMemoryUseRecord} from './personal-integration-memory-use-types.js';
import {assertOriginalMemoryUseWire} from './personal-integration-memory-private-binding.js';
import {assertOriginalPrivateJournal} from './personal-integration-memory-private-journal.js';

export interface OriginalMemoryAccountingVault {
  usesDatabase(db:Database.Database):boolean;
  readServiceObject<T>(kind:'integration',id:string):{revision:number;value:T}|null;
  readCaseObject<T>(spaceId:string,id:string):{revision:number;value:T}|null;
}
const prefix='integration-memory-use:';
function broken():never {throw new HostError('RESTORE_QUARANTINED');}
const equal=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
const positive=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>0;
const nonnegative=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;

/** Authenticate the COMPLETE retained accounting graph, including other use
 * identities and grants. A matching pair of rolled-back budget projections is
 * not enough. This reads original encrypted snapshots, never a permission DB.
 * Locked recovery with retained uses fails closed until original unlock. */
export function assertOriginalMemoryUseIntegrity(db:Database.Database,vault?:OriginalMemoryAccountingVault):void {
  try{check(db,vault);}catch(error){if(error instanceof HostError&&error.code==='RESTORE_QUARANTINED')throw error;broken();}
}
function check(db:Database.Database,vault?:OriginalMemoryAccountingVault):void {
  assertPersonalIntegrationMemoryUseSchema(db,5);
  const rows=db.prepare('SELECT * FROM personal_integration_memory_uses ORDER BY id').all() as Array<{id:string;request_digest:string;object_id:string;revision:number}>;
  const objects=db.prepare("SELECT id,revision,state FROM personal_objects WHERE kind='integration' AND id GLOB 'integration-memory-use:*' ORDER BY id").all() as Array<{id:string;revision:number;state:string}>;
  if(rows.length!==objects.length||objects.some((row,index)=>row.state!=='active'||row.id!==rows[index]!.object_id||row.revision!==rows[index]!.revision))broken();
  if(rows.length&&(!vault||!vault.usesDatabase(db)))broken();
  const reservations:Array<{use_id:string;context_id:string;grant_id:string;byte_length:number}>=[],links:Array<{use_id:string;context_id:string}>=[];
  const floors=new Map<string,{spaceId:string;uses:number;bytes:number}>();
  const sourceRequests=new Set<string>();
  for(const row of rows){
    const item=vault!.readServiceObject<OriginalMemoryUseRecord>('integration',row.object_id),value=item?.value;
    if(!value||value.format!=='anyvia.personal.integration-memory-use/1'||row.object_id!==prefix+row.id||value.id!==row.id||integrationDigest(value.input.identity).slice(7)!==row.id||!positive(row.revision)||item!.revision!==row.revision||value.revision!==row.revision||row.request_digest!==value.requestDigest||value.input.requestDigest!==value.requestDigest||value.inputDigest!==integrationDigest(value.input)||value.sourceRequestId!==value.input.sourceRequestId||!['reserved','released','revoked'].includes(value.state)||!['preflight','use'].includes(value.input.identity.kind)||value.input.identity.kind==='preflight'&&value.input.use!=='capture'||value.response!==null&&integrationDigest(value.response)!==value.responseDigest||value.state==='revoked'&&value.response!==null)broken();
    assertPersonalIntegrationMetadata(db,row.object_id,row.revision,value);
    assertOriginalMemoryUseWire(value.input,value.response);
    assertOriginalPrivateJournal(value);
    for(const request of [{sourceRequestId:value.sourceRequestId},...(value.privateStatuses??[])]){
      const requestKey=integrationDigest([value.input.identity.connectionId,value.input.identity.nativeInstanceId,request.sourceRequestId]);
      if(sourceRequests.has(requestKey))broken();sourceRequests.add(requestKey);
    }
    if(!Array.isArray(value.contexts)||!Array.isArray(value.input.contextIds)||!value.contexts.length||value.contexts.length>100||value.contexts.length!==value.input.contextIds.length||new Set(value.contexts.map(c=>c.id)).size!==value.contexts.length||value.contexts.some(c=>!value.input.contextIds.includes(c.id)))broken();
    for(const c of value.contexts){
      if(!positive(c.byteLength)||!positive(c.processorGrantRevision)||!positive(c.disclosureGrantRevision))broken();
      const context=db.prepare('SELECT space_id,object_id,processor_grant_id,disclosure_grant_id FROM personal_data_contexts WHERE id=?').get(c.id) as {space_id:string;object_id:string;processor_grant_id:string;disclosure_grant_id:string}|undefined;
      if(!context||context.space_id!==value.input.spaceId||context.object_id!=='data-context:'+c.id||context.processor_grant_id!==c.processorGrantId||context.disclosure_grant_id!==c.disclosureGrantId)broken();
      links.push({use_id:row.id,context_id:c.id});
      if(value.input.identity.kind==='preflight')continue;
      reservations.push({use_id:row.id,context_id:c.id,grant_id:c.disclosureGrantId,byte_length:c.byteLength});
      const floor=floors.get(c.disclosureGrantId)??{spaceId:value.input.spaceId,uses:0,bytes:0};
      if(floor.spaceId!==value.input.spaceId)broken();floor.uses++;floor.bytes+=c.byteLength;
      if(!positive(floor.uses)||!positive(floor.bytes))broken();floors.set(c.disclosureGrantId,floor);
    }
  }
  const compare=(a:{use_id:string;context_id:string},b:{use_id:string;context_id:string})=>a.use_id<b.use_id?-1:a.use_id>b.use_id?1:a.context_id<b.context_id?-1:a.context_id>b.context_id?1:0;
  if(!equal(reservations.sort(compare),db.prepare('SELECT use_id,context_id,grant_id,byte_length FROM personal_integration_memory_reservations ORDER BY use_id,context_id').all())||!equal(links.sort(compare),db.prepare('SELECT use_id,context_id FROM personal_integration_memory_contexts ORDER BY use_id,context_id').all()))broken();
  for(const [grantId,floor]of floors){
    const columns=['uses_reserved','bytes_reserved','uses_consumed','bytes_consumed'] as const;
    type Budget=Record<typeof columns[number],number>;
    const budget=db.prepare('SELECT uses_reserved,bytes_reserved,uses_consumed,bytes_consumed FROM personal_data_budget WHERE grant_id=?').get(grantId) as Budget|undefined;
    const grant=db.prepare('SELECT space_id FROM personal_data_grants WHERE id=?').get(grantId) as {space_id:string}|undefined;
    const item=vault!.readCaseObject<Budget&{grantId:string}>(floor.spaceId,'data-budget:'+grantId);
    if(!grant||grant.space_id!==floor.spaceId||!budget||!item||item.value.grantId!==grantId||columns.some(column=>!nonnegative(budget[column])||item.value[column]!==budget[column])||budget.uses_reserved+budget.uses_consumed<floor.uses||budget.bytes_reserved+budget.bytes_consumed<floor.bytes)broken();
  }
}
