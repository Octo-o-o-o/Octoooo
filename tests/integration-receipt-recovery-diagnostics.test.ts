import {it,expect,vi} from 'vitest';
import {writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {recoverIntegrationReceipt} from '../apps/agent-host/src/integration-receipt-recovery.js';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {receiptRecoveryDiagnostic,type ReceiptRecoveryDiagnostic} from '../apps/agent-host/src/integration-receipt-recovery-diagnostics.js';
import {receiptRecoveryFixture} from './helpers/integration-receipt-recovery-fixture.js';

it('adds detached phase metadata without an extra native query or changed successful return',async()=>{
  const f=await receiptRecoveryFixture(),events:ReceiptRecoveryDiagnostic[]=[];
  try{
    const result=await recoverIntegrationReceipt(f.inputPath,e=>{events.push(e);});
    expect(result).toMatchObject({nativeQueries:1,newExecutions:0,acknowledgedRows:1});
    expect(f.state.requests.map(r=>r.method)).toEqual(['queryOperation']);
    expect(events.map(e=>e.phase)).toEqual(['before_journal_read','before_receipt_check','retained_receipt_checked','before_initial_flush','after_initial_flush','before_native_query','native_query_returned','native_target_check_passed','after_reconcile','before_final_flush','completed']);
    expect(events.map(e=>e.sequence)).toEqual(events.map((_,i)=>i+1));
    const e=events.find(e=>e.phase==='native_query_returned')!;
    expect(e.observed).toMatchObject({available:true,deliveryState:'accepted',taskIdRelation:'matches',runIdRelation:'matches'});
    expect(Object.isFrozen(e)).toBe(true);expect(Object.isFrozen(e.observed)).toBe(true);expect(Object.isFrozen(e.observed!.knownNativeIdFields)).toBe(true);
    const text=JSON.stringify(events);expect(text).not.toContain(f.taskId);expect(text).not.toContain(f.runId);
    for(const name of ['signedTicket','configurationFile','reason','result'])expect(Object.keys(e)).not.toContain(name);
  }finally{await f.close();}
});

it('witnesses an unknown/null-ID regression while the original journal refusal and old receipt remain intact',async()=>{
  const f=await receiptRecoveryFixture(),events:ReceiptRecoveryDiagnostic[]=[];
  try{
    const db=new Database(f.dbPath);try{new IntegrationHostJournal(db,f.key).record(f.effectId,f.receipt);}finally{db.close();}
    const before=(f.read().entry as {receipt:string}).receipt;
    f.state.reply={...f.receipt,revision:'2',deliveryState:'unknown',executionState:null,result:null,resultDigest:null,
      nativeIds:Object.fromEntries(Object.keys(f.receipt.nativeIds).map(k=>[k,null]))as typeof f.receipt.nativeIds};
    await expect(recoverIntegrationReceipt(f.inputPath,e=>{events.push(e);})).rejects.toThrow('RECEIPT_CONFLICT');
    expect(events.at(-1)).toMatchObject({phase:'failed',lastCheckpoint:'native_target_check_passed'});
    const e=events.find(e=>e.phase==='native_query_returned')!;
    expect(e.retained).toMatchObject({deliveryState:'accepted',taskIdRelation:'matches'});
    expect(e.observed).toMatchObject({deliveryState:'unknown',taskIdRelation:'missing',runIdRelation:'missing'});
    expect(e.comparison!.changedKnownNativeIdFields).toEqual(expect.arrayContaining(['taskId','runId']));
    expect((f.read().entry as {receipt:string}).receipt).toBe(before);
    expect(f.state.requests).toHaveLength(1);expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
});

it('a failing failure-observer cannot replace an already captured business error or retry the query',async()=>{
  const f=await receiptRecoveryFixture(),original=new HostError('RECEIPT_CONFLICT');
  const spy=vi.spyOn(IntegrationHostJournal.prototype,'record').mockImplementation(()=>{throw original;});let failures=0;
  try{
    await expect(recoverIntegrationReceipt(f.inputPath,e=>{if(e.phase==='failed'){failures++;throw Error('PRIVATE sink message');}})).rejects.toBe(original);
    expect(failures).toBe(1);expect(f.state.requests).toHaveLength(1);expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{spy.mockRestore();await f.close();}
});

for(const phase of ['before_native_query','native_query_returned']as const)it('a stop/file change during '+phase+' is checked after the observer',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    await expect(recoverIntegrationReceipt(f.inputPath,e=>{if(e.phase===phase)writeFileSync(f.windowFile,'PUBLIC changed window');})).rejects.toThrow('FENCE_STALE');
    expect(f.state.requests).toHaveLength(phase==='before_native_query'?0:1);
    expect(f.state.posts).toEqual([]);expect((f.read().entry as {receipt:string|null}).receipt).toBeNull();
    expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
});

it('rejects async callbacks before touching input, and observes genuine cross-realm Promise rejection without getters',async()=>{
  await expect(recoverIntegrationReceipt('/PUBLIC_INPUT_NEVER_OPENED',async()=>{})).rejects.toThrow('INVALID_REQUEST');
  const f=await receiptRecoveryFixture();let callbacks=0,getters=0;
  try{
    await expect(recoverIntegrationReceipt(f.inputPath,(()=>{
      callbacks++;const promise=runInNewContext('Promise.reject(new Error("PUBLIC rejected sink"))')as Promise<never>;
      Object.defineProperty(promise,'then',{get(){getters++;throw Error('PRIVATE then');}});
      Object.defineProperty(promise,'catch',{get(){getters++;throw Error('PRIVATE catch');}});return promise;
    })as unknown as (e:ReceiptRecoveryDiagnostic)=>void)).rejects.toThrow('AUTH_REVOKED');
    expect(callbacks).toBe(1);expect(getters).toBe(0);expect(f.state.requests).toEqual([]);
    expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
});

it('never reads or serializes receipt bodies, reasons or raw IDs; projection hash is not full receipt identity',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    let bodyReads=0;const a=structuredClone(f.receipt),b=structuredClone(f.receipt);
    for(const r of [a,b])for(const name of ['result','reason'])Object.defineProperty(r,name,{get(){bodyReads++;throw Error('PRIVATE_BODY');}});
    b.receivedAt++;
    const e=receiptRecoveryDiagnostic(f.spec.recovery,'native_query_returned',1,a,b);
    expect(bodyReads).toBe(0);expect(e.comparison).toMatchObject({sameMetadata:true,sameReceivedAt:false});
    const text=JSON.stringify(e);expect(text).not.toContain('PRIVATE_BODY');expect(text).not.toContain(f.taskId);expect(text).not.toContain(f.runId);
    const invalid={...f.receipt,deliveryState:'PRIVATE_ENUM'}as unknown as typeof f.receipt;
    const unavailable=receiptRecoveryDiagnostic(f.spec.recovery,'before_receipt_check',1,invalid,null);
    expect(unavailable.retained).toEqual(expect.objectContaining({available:false,metadataDigest:null}));
    expect(JSON.stringify(unavailable)).not.toContain('PRIVATE_ENUM');
  }finally{await f.close();}
});

it('the three-field query identity is distinct from Task/Run and never stands for the complete binding',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    const different={...f.receipt,nativeIds:{...f.receipt.nativeIds,taskId:'PUBLIC-other-task',runId:'PUBLIC-other-run'}};
    const e=receiptRecoveryDiagnostic(f.spec.recovery,'native_query_returned',1,f.receipt,different);
    expect(e.observed).toMatchObject({queryIdentityMatches:true,taskIdRelation:'different',runIdRelation:'different'});
    expect(e.comparison!.changedKnownNativeIdFields).toEqual(expect.arrayContaining(['taskId','runId']));
  }finally{await f.close();}
});

it('without an observer, the initial entry is not read for diagnostic receipt metadata',async()=>{
  const f=await receiptRecoveryFixture(),get=IntegrationHostJournal.prototype.get;let first=true,extraReads=0;
  const spy=vi.spyOn(IntegrationHostJournal.prototype,'get').mockImplementation(function(this:IntegrationHostJournal,id:string){
    const entry=get.call(this,id);
    if(first&&entry&&id===f.effectId){first=false;return new Proxy(entry,{get(target,key,receiver){
      if(key==='receipt'){extraReads++;throw Error('PUBLIC diagnostic-only receipt must not be read');}
      return Reflect.get(target,key,receiver);
    }});}
    return entry;
  });
  try{
    expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({nativeQueries:1,newExecutions:0});
    expect(extraReads).toBe(0);expect(f.state.requests).toHaveLength(1);
  }finally{spy.mockRestore();await f.close();}
});

it('rejects an ordinary thenable without inspecting its then getter or retrying the sink',async()=>{
  const f=await receiptRecoveryFixture();let getters=0,calls=0;
  try{
    await expect(recoverIntegrationReceipt(f.inputPath,(()=>{calls++;return Object.defineProperty({},'then',{get(){getters++;throw Error('PRIVATE thenable');}});})as unknown as (e:ReceiptRecoveryDiagnostic)=>void)).rejects.toThrow('AUTH_REVOKED');
    expect(getters).toBe(0);expect(calls).toBe(1);expect(f.state.requests).toEqual([]);
  }finally{await f.close();}
});
