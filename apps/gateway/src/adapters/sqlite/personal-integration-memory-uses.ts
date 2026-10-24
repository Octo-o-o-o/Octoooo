import type Database from 'better-sqlite3';
import {HostError,identifier,canonicalHost} from '@anyvia/contracts/host';
import {integrationDigest,integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationMemorySourceResponse,type IntegrationMemorySourceResponse} from '@anyvia/contracts/integration-memory-source-transport';
import {INTEGRATION_MEMORY_PRIVATE_PROFILE,decodeIntegrationMemoryPrivateRequest,decodeIntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {DataCompiledContext} from './data-access-types.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDataAccess} from './personal-data-access.js';
import {assertOriginalMemoryUseIntegrity} from './personal-integration-memory-use-integrity.js';
import {assertPersonalIntegrationMemoryUseSchema} from './personal-integration-memory-use-schema.js';
import {assertOriginalPrivateUseBinding,assertOriginalPrivateResponseBinding,assertOriginalMemoryUseWire} from './personal-integration-memory-private-binding.js';
import {assertOriginalPrivateJournal} from './personal-integration-memory-private-journal.js';
import {assertOriginalPrivateStatusBinding,assertOriginalPrivateStatusResponse,minimalOriginalMemoryStatus} from './personal-integration-memory-status-binding.js';

import type {OriginalMemoryUseIdentity,OriginalMemoryUseInput,OriginalMemoryUseRecord,ContextBinding} from './personal-integration-memory-use-types.js';
export type {OriginalMemoryUseIdentity,OriginalMemoryUseInput,OriginalMemoryUseRecord} from './personal-integration-memory-use-types.js';
type UseRecord=OriginalMemoryUseRecord;
interface UseRow {id:string;request_digest:string;object_id:string;revision:number}
const prefix='integration-memory-use:';
const key=(identity:OriginalMemoryUseIdentity)=>integrationDigest(identity).slice(7);
const binding=(c:DataCompiledContext):ContextBinding=>({id:c.id,digest:c.digest,byteLength:c.byteLength,processorGrantId:c.processorGrantId,processorGrantRevision:c.processorGrantRevision,disclosureGrantId:c.disclosureGrantId,disclosureGrantRevision:c.disclosureGrantRevision});

/** Durable business dedup/outbox attached to ORIGINAL DataAccess quotas. It
 * cannot authorize data or an action. The Native request/signature/root and
 * independent Recovery head are verified by their original service boundaries. */
export class PersonalIntegrationMemoryUses {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly data:PersonalDataAccess,private readonly now:()=>number=Date.now){if(!vault.usesDatabase(db)||!data.usesDatabase(db))throw new HostError('TENANT_MISMATCH');}
  usesDatabase(db:Database.Database){return this.db===db;}
  private get(id:string):UseRecord|null {
    assertOriginalMemoryUseIntegrity(this.db,this.vault);
    const row=this.db.prepare('SELECT * FROM personal_integration_memory_uses WHERE id=?').get(id) as UseRow|undefined;
    const item=this.vault.readServiceObject<UseRecord>('integration',prefix+id);
    if(!row&&!item)return null;
    const value=item?.value;
    if(!row||!item||!value||value.format!=='anyvia.personal.integration-memory-use/1'||row.object_id!==prefix+id||value.id!==id||key(value.input.identity)!==id||row.revision!==item.revision||value.revision!==row.revision||row.request_digest!==value.requestDigest||value.input.requestDigest!==value.requestDigest||value.inputDigest!==integrationDigest(value.input)||value.sourceRequestId!==value.input.sourceRequestId||!['reserved','released','revoked'].includes(value.state)||value.responseDigest!==null&&!/^sha256:[a-f0-9]{64}$/.test(value.responseDigest)||value.response!==null&&integrationDigest(value.response)!==value.responseDigest)throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(row.object_id,row.revision,value);
    assertOriginalMemoryUseWire(value.input,value.response);
    assertOriginalPrivateJournal(value);
    const rows=this.db.prepare('SELECT context_id,grant_id,byte_length FROM personal_integration_memory_reservations WHERE use_id=? ORDER BY context_id').all(id) as Array<{context_id:string;grant_id:string;byte_length:number}>;
    const expected=value.input.identity.kind==='preflight'?[]:value.contexts.map(c=>({context_id:c.id,grant_id:c.disclosureGrantId,byte_length:c.byteLength})).sort((a,b)=>a.context_id<b.context_id?-1:a.context_id>b.context_id?1:0);
    if(integrationDigest(rows)!==integrationDigest(expected)||value.contexts.length!==value.input.contextIds.length||new Set(value.contexts.map(c=>c.id)).size!==value.contexts.length||value.contexts.some(c=>!value.input.contextIds.includes(c.id)))throw new HostError('RESTORE_QUARANTINED');
    const links=this.db.prepare('SELECT context_id FROM personal_integration_memory_contexts WHERE use_id=? ORDER BY context_id').all(id) as Array<{context_id:string}>;
    if(integrationDigest(links.map(row=>row.context_id))!==integrationDigest([...value.input.contextIds].sort()))throw new HostError('RESTORE_QUARANTINED');
    return value;
  }
  private save(value:UseRecord,expected:PersonalWriteBoundary){
    this.vault.assertOwnerWriteBoundary(expected);
    this.vault.writeServiceObject('integration',prefix+value.id,value.revision,value);
    this.vault.recordIntegrationMemoryMetadata(prefix+value.id,expected);
  }
  private update(value:UseRecord){
    value.revision++;
    if(this.db.prepare('UPDATE personal_integration_memory_uses SET revision=? WHERE id=? AND revision=?').run(value.revision,value.id,value.revision-1).changes!==1)throw new HostError('FENCE_STALE');
    this.save(value,value.input.expected);
  }
  private assertRequestAvailable(identity:OriginalMemoryUseIdentity,sourceRequestId:string){
    for(const row of this.db.prepare('SELECT object_id FROM personal_integration_memory_uses').all() as Array<{object_id:string}>){
      const value=this.vault.readServiceObject<UseRecord>('integration',row.object_id)?.value;if(!value)throw new HostError('RESTORE_QUARANTINED');
      if(value.input.identity.connectionId===identity.connectionId&&value.input.identity.nativeInstanceId===identity.nativeInstanceId&&[value.sourceRequestId,...(value.privateStatuses??[]).map(status=>status.sourceRequestId)].includes(sourceRequestId))throw new HostError('IDEMPOTENCY_CONFLICT');
    }
  }
  private recheck(value:UseRecord,time:number):DataCompiledContext[]{
    if(value.state==='revoked')throw new HostError('AUTH_REVOKED');
    const i=value.input,contexts=i.contextIds.map(id=>this.data.integrationContextForCompiler(i.spaceId,id,i.use,i.recipient,i.expected,time));
    if(integrationDigest(contexts.map(binding))!==integrationDigest(value.contexts))throw new HostError('AUTH_REVOKED');
    return contexts;
  }
  reserve(input:OriginalMemoryUseInput){
    if(input.wireProfile!==undefined)throw new HostError('INVALID_REQUEST');
    return this.reserveOriginal(input);
  }
  private reserveOriginal(input:OriginalMemoryUseInput,privateRequest?:IntegrationMemoryPrivateRequest){
    input=structuredClone(input);
    assertOriginalMemoryUseWire(input,null);
    if(input.wireProfile!==undefined){if(input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||!privateRequest)throw new HostError('INVALID_REQUEST');assertPersonalIntegrationMemoryUseSchema(this.db,5);}
    for(const id of [input.identity.connectionId,input.spaceId])identifier(id);
    for(const id of [input.identity.nativeInstanceId,input.identity.useOperationId,input.sourceRequestId])integrationOpaqueToken(id);
    if(input.identity.sourceAuthorityId!==undefined)identifier(input.identity.sourceAuthorityId);
    if(!['preflight','use'].includes(input.identity.kind)||input.identity.kind==='preflight'&&input.use!=='capture'||input.recipient.connectionId!==input.identity.connectionId||input.recipient.installationId!==input.identity.nativeInstanceId||!Array.isArray(input.contextIds)||input.contextIds.length<1||input.contextIds.length>100||new Set(input.contextIds).size!==input.contextIds.length||!/^sha256:[a-f0-9]{64}$/.test(input.requestDigest))throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time)throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(input.expected);
      const id=key(input.identity),old=this.get(id);
      if(old){if(old.inputDigest!==integrationDigest(input)||old.requestDigest!==input.requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');this.recheck(old,time);return this.minimal(old);}
      this.assertRequestAvailable(input.identity,input.sourceRequestId);
      // Old unscoped identities are a retained barrier across wire profiles.
      // Distinct explicit authorities may each reserve their own projection;
      // neither can retag an old unknown use to obtain a second admission.
      const family=(identity:OriginalMemoryUseIdentity)=>integrationDigest(Object.fromEntries(Object.entries(identity).filter(([name])=>name!=='sourceAuthorityId'))),currentFamily=family(input.identity);
      // get() authenticated the complete original graph immediately above.
      // There is no await or mutation before these already-verified snapshots.
      for(const row of this.db.prepare('SELECT object_id FROM personal_integration_memory_uses').all() as Array<{object_id:string}>){
        const prior=this.vault.readServiceObject<UseRecord>('integration',row.object_id)?.value;
        if(!prior)throw new HostError('RESTORE_QUARANTINED');
        if(family(prior.input.identity)===currentFamily&&(input.identity.sourceAuthorityId===undefined||prior.input.identity.sourceAuthorityId===undefined||prior.input.identity.sourceAuthorityId===input.identity.sourceAuthorityId))throw new HostError('IDEMPOTENCY_CONFLICT');
      }
      if(input.wireProfile!==undefined&&input.contextIds.some(id=>this.data.integrationContextForCompiler(input.spaceId,id,input.use,input.recipient,input.expected,time).processingPurpose!==input.privatePurpose))throw new HostError('AUTH_REVOKED');
      const contexts=input.identity.kind==='preflight'?input.contextIds.map(id=>this.data.integrationContextForCompiler(input.spaceId,id,input.use,input.recipient,input.expected,time)):this.data.reserveIntegrationDisclosures(input.spaceId,input.contextIds,input.use,input.recipient,input.expected,time);
      const value:UseRecord={format:'anyvia.personal.integration-memory-use/1',id,revision:1,inputDigest:integrationDigest(input),requestDigest:input.requestDigest,sourceRequestId:input.sourceRequestId,state:'reserved',input,contexts:contexts.map(binding),createdAt:time,response:null,responseDigest:null,...(privateRequest?{privateRequest:structuredClone(privateRequest)}:{})};
      this.db.prepare('INSERT INTO personal_integration_memory_uses VALUES(?,?,?,1)').run(id,value.requestDigest,prefix+id);
      for(const c of contexts)this.db.prepare('INSERT INTO personal_integration_memory_contexts VALUES(?,?)').run(id,c.id);
      if(input.identity.kind==='use')for(const c of contexts)this.db.prepare('INSERT INTO personal_integration_memory_reservations VALUES(?,?,?,?)').run(id,c.id,c.disclosureGrantId,c.byteLength);
      this.save(value,input.expected);return this.minimal(value);
    }).immediate(),this.now);
  }
  /** Same original quota/accounting transaction and business identity. Raw
   * request bodies are not retained in the accounting input after forgetting. */
  reservePrivate(input:Omit<OriginalMemoryUseInput,'wireProfile'|'privatePurpose'>,requestInput:IntegrationMemoryPrivateRequest){
    const request=decodeIntegrationMemoryPrivateRequest(structuredClone(requestInput)),value={...structuredClone(input),wireProfile:INTEGRATION_MEMORY_PRIVATE_PROFILE,privatePurpose:request.payload.purpose};
    assertOriginalPrivateUseBinding(value,request);return this.reserveOriginal(value,request);
  }
  /** Trusted compiler input only. Rechecked after every Recovery/network await. */
  current(identity:OriginalMemoryUseIdentity,requestDigest:string){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
    const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
    return{receipt:this.minimal(value),contexts:this.recheck(value,time)};
  }).immediate(),this.now);}
  release(identity:OriginalMemoryUseIdentity,requestDigest:string,response:IntegrationMemorySourceResponse){
    identity=structuredClone(identity);response=structuredClone(decodeIntegrationMemorySourceResponse(response));
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest||response.requestDigest!==requestDigest||response.sourceRequestId!==value.sourceRequestId||response.connectionId!==value.input.identity.connectionId||response.octodeskInstanceId!==value.input.identity.nativeInstanceId)throw new HostError('IDEMPOTENCY_CONFLICT');
      if(value.input.wireProfile!==undefined)throw new HostError('PROTOCOL_INCOMPATIBLE');
      if(wall<time||response.expiresAt<=time)throw new HostError('AUTH_REVOKED');this.recheck(value,time);
      const digest=integrationDigest(response);
      if(value.responseDigest!==null){if(value.responseDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return this.minimal(value);}
      value.response=response;value.responseDigest=digest;value.state='released';value.revision++;
      if(this.db.prepare('UPDATE personal_integration_memory_uses SET revision=? WHERE id=? AND revision=?').run(value.revision,value.id,value.revision-1).changes!==1)throw new HostError('FENCE_STALE');
      this.save(value,value.input.expected);return this.minimal(value);
    }).immediate(),this.now);
  }
  releasePrivate(identity:OriginalMemoryUseIdentity,requestInput:IntegrationMemoryPrivateRequest,responseInput:IntegrationMemoryPrivateResponse){
    identity=structuredClone(identity);const request=structuredClone(requestInput),response=structuredClone(responseInput);
    assertPersonalIntegrationMemoryUseSchema(this.db,5);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.get(key(identity));if(!value)throw new HostError('IDEMPOTENCY_CONFLICT');
      assertOriginalPrivateResponseBinding(value.input,request,response);
      if(!value.privateRequest||integrationDigest(value.privateRequest)!==integrationDigest(request))throw new HostError('DELIVERY_UNKNOWN');
      if(wall<time||response.expiresAt<=time)throw new HostError('AUTH_REVOKED');this.recheck(value,time);
      const digest=integrationDigest(response);
      if(value.responseDigest!==null){if(value.responseDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return this.minimal(value);}
      value.response=response;value.responseDigest=digest;value.state='released';value.revision++;
      if(this.db.prepare('UPDATE personal_integration_memory_uses SET revision=? WHERE id=? AND revision=?').run(value.revision,value.id,value.revision-1).changes!==1)throw new HostError('FENCE_STALE');
      this.save(value,value.input.expected);return this.minimal(value);
    }).immediate(),this.now);
  }
  /** No TTL renewal, re-signing, budget refund or new business ID on retry. */
  response(identity:OriginalMemoryUseIdentity,requestDigest:string){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
    const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');this.recheck(value,time);
    if(value.input.wireProfile!==undefined)throw new HostError('PROTOCOL_INCOMPATIBLE');
    if(!value.response||value.response.expiresAt<=time)throw new HostError('DELIVERY_UNKNOWN');return structuredClone(decodeIntegrationMemorySourceResponse(value.response));
  }).immediate(),this.now);}
  privateResponse(identity:OriginalMemoryUseIdentity,requestDigest:string){
    assertPersonalIntegrationMemoryUseSchema(this.db,5);
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
      if(value.input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE)throw new HostError('PROTOCOL_INCOMPATIBLE');this.recheck(value,time);
      if(!value.response||value.response.expiresAt<=time)throw new HostError('DELIVERY_UNKNOWN');return structuredClone(decodeIntegrationMemoryPrivateResponse(value.response));
    }).immediate(),this.now);
  }
  /** Original accepted-exchange lookup for a fresh Native status challenge.
   * Status JSON cannot supply or reconstruct its own accepted request. */
  privateExchange(requestDigest:string){
    if(!/^sha256:[a-f0-9]{64}$/.test(requestDigest))throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const rows=this.db.prepare('SELECT id FROM personal_integration_memory_uses WHERE request_digest=? LIMIT 2').all(requestDigest) as Array<{id:string}>;
      if(rows.length!==1)throw new HostError('DELIVERY_UNKNOWN');
      const value=this.get(rows[0]!.id);if(!value||value.input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||!value.privateRequest||!value.response||value.response.expiresAt<=time)throw new HostError('DELIVERY_UNKNOWN');
      this.recheck(value,time);
      return{request:structuredClone(decodeIntegrationMemoryPrivateRequest(value.privateRequest)),response:structuredClone(decodeIntegrationMemoryPrivateResponse(value.response))};
    }).immediate(),this.now);
  }
  /** Raw incoming use was persisted before any Native policy query. */
  privateRequest(identity:OriginalMemoryUseIdentity,requestDigest:string){
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest||!value.privateRequest)throw new HostError('DELIVERY_UNKNOWN');
      this.recheck(value,time);const request=decodeIntegrationMemoryPrivateRequest(value.privateRequest);
      if(request.expiresAt<=time)throw new HostError('AUTH_REVOKED');return structuredClone(request);
    }).immediate(),this.now);
  }
  private statusUse(originalUseRequestDigest:string):UseRecord {
    const rows=this.db.prepare('SELECT id FROM personal_integration_memory_uses WHERE request_digest=? LIMIT 2').all(originalUseRequestDigest) as Array<{id:string}>;
    if(rows.length!==1)throw new HostError('DELIVERY_UNKNOWN');const value=this.get(rows[0]!.id);
    if(!value||!value.privateRequest||!value.response||value.input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE)throw new HostError('DELIVERY_UNKNOWN');return value;
  }
  /** Same Original use/context lineage; fresh statuses reserve no new data
   * quota and cannot become a second business effect or an accepted grant. */
  reservePrivateStatus(input:IntegrationMemoryPrivateRequest){
    const request=structuredClone(decodeIntegrationMemoryPrivateRequest(input));if(request.payload.kind!=='status')throw new HostError('INVALID_REQUEST');
    const originalDigest=request.payload.originalUseRequestDigest;
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.statusUse(originalDigest);this.recheck(value,time);assertOriginalPrivateStatusBinding(value,request);
      if(wall<time||request.expiresAt<=time||value.response!.expiresAt<=time)throw new HostError('AUTH_REVOKED');
      const old=value.privateStatuses?.find(status=>status.sourceRequestId===request.sourceRequestId);
      if(old){if(old.requestDigest!==request.payloadDigest)throw new HostError('IDEMPOTENCY_CONFLICT');if(!old.request||integrationDigest(old.request)!==integrationDigest(request))throw new HostError('DELIVERY_UNKNOWN');return minimalOriginalMemoryStatus(old);}
      this.assertRequestAvailable(value.input.identity,request.sourceRequestId);
      const statuses=value.privateStatuses??=[];
      const status={sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,state:'reserved' as const,createdAt:time,request,response:null,responseDigest:null};
      if(statuses.length>=128||Buffer.byteLength(canonicalHost([...statuses,status]))>4*1024*1024)throw new HostError('CAPACITY_EXHAUSTED');
      statuses.push(status);this.update(value);return minimalOriginalMemoryStatus(status);
    }).immediate(),this.now);
  }
  releasePrivateStatus(requestInput:IntegrationMemoryPrivateRequest,responseInput:IntegrationMemoryPrivateResponse){
    const request=structuredClone(decodeIntegrationMemoryPrivateRequest(requestInput)),response=structuredClone(decodeIntegrationMemoryPrivateResponse(responseInput));if(request.payload.kind!=='status')throw new HostError('INVALID_REQUEST');
    const originalDigest=request.payload.originalUseRequestDigest;
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.statusUse(originalDigest);this.recheck(value,time);assertOriginalPrivateStatusBinding(value,request);assertOriginalPrivateStatusResponse(request,response);
      const status=value.privateStatuses?.find(s=>s.sourceRequestId===request.sourceRequestId);
      if(!status||status.requestDigest!==request.payloadDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
      if(!status.request||integrationDigest(status.request)!==integrationDigest(request))throw new HostError('DELIVERY_UNKNOWN');
      if(wall<time||response.expiresAt<=time||value.response!.expiresAt<=time)throw new HostError('AUTH_REVOKED');
      const digest=integrationDigest(response);
      if(status.responseDigest!==null){if(status.responseDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return minimalOriginalMemoryStatus(status);}
      status.response=response;status.responseDigest=digest;status.state='released';
      if(Buffer.byteLength(canonicalHost(value.privateStatuses))>4*1024*1024)throw new HostError('CAPACITY_EXHAUSTED');
      this.update(value);return minimalOriginalMemoryStatus(status);
    }).immediate(),this.now);
  }
  currentPrivateStatus(requestInput:IntegrationMemoryPrivateRequest){
    const request=structuredClone(decodeIntegrationMemoryPrivateRequest(requestInput));if(request.payload.kind!=='status')throw new HostError('INVALID_REQUEST');
    const originalDigest=request.payload.originalUseRequestDigest;
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const value=this.statusUse(originalDigest);this.recheck(value,time);assertOriginalPrivateStatusBinding(value,request);
      const status=value.privateStatuses?.find(s=>s.sourceRequestId===request.sourceRequestId);
      if(!status||status.requestDigest!==request.payloadDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
      if(!status.request||integrationDigest(status.request)!==integrationDigest(request)||request.expiresAt<=time||value.response!.expiresAt<=time)throw new HostError('DELIVERY_UNKNOWN');
      return{receipt:minimalOriginalMemoryStatus(status),response:status.response&&status.response.expiresAt>time?structuredClone(decodeIntegrationMemoryPrivateResponse(status.response)):null,originalRequest:structuredClone(decodeIntegrationMemoryPrivateRequest(value.privateRequest))};
    }).immediate(),this.now);
  }
  private minimal(value:UseRecord){return{id:value.id,sourceRequestId:value.sourceRequestId,requestDigest:value.requestDigest,state:value.state,responseDigest:value.responseDigest,nativeUseEvidence:'not_observed' as const};}
  receipt(identity:OriginalMemoryUseIdentity,requestDigest:string){return this.vault.withObservedTime(()=>this.db.transaction(()=>{
    const value=this.get(key(identity));if(!value||value.requestDigest!==requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');return this.minimal(value);
  }).immediate(),this.now);}
}
