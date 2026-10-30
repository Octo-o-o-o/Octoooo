import {expect,it} from 'vitest';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {receiptRecoveryFixture} from './helpers/integration-receipt-recovery-fixture.js';

const entry=fileURLToPath(new URL('../apps/agent-host/src/integration-receipt-recovery-cli.ts',import.meta.url));
function invoke(inputPath:string){
  return new Promise<{code:number|null;signal:string|null;stdout:string;stderr:string}>((resolve,reject)=>{
    const child=spawn(process.execPath,['--import','tsx',entry,inputPath],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='',stderr='';
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
    child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal,stdout,stderr}));
  });
}
const events=(stderr:string)=>stderr.trim().split('\n').filter(line=>line.startsWith('{')).map(line=>JSON.parse(line));

it('reports the actual signed target conflict once, preserves exit1 and omits receipt text and secrets',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    f.state.reply={...f.receipt,reason:'PRIVATE receipt body must not reach diagnostic output',nativeIds:{...f.receipt.nativeIds,runId:'PRIVATE-other-run'}};
    const result=await invoke(f.inputPath),failures=events(result.stderr).filter(e=>e.event==='host.receipt_recovery_failed');
    expect(result).toMatchObject({code:1,signal:null,stdout:''});
    expect(failures).toEqual([{event:'host.receipt_recovery_failed',stage:'recovery',category:'host',code:'RECEIPT_CONFLICT',conflictReason:'target_run_changed'}]);
    expect(result.stderr).not.toMatch(/PRIVATE|BEGIN PRIVATE KEY|stack/);
    expect(f.state.requests.map(r=>r.method)).toEqual(['queryOperation']);expect(f.state.posts).toEqual([]);
    expect(f.read().entry).toMatchObject({receipt:null});expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
},30000);

it('returns a pending reconciliation receipt without creating work or claiming settlement',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    f.state.reply={...f.receipt,executionState:'reconciling'};
    const result=await invoke(f.inputPath);
    expect(result).toMatchObject({code:0,signal:null});
    expect(JSON.parse(result.stdout)).toMatchObject({state:'original_receipt_observed',deliveryState:'accepted',executionState:'reconciling',billingFinal:false,nativeQueries:1,newExecutions:0,acknowledgedRows:1});
    expect(events(result.stderr).at(-1)).toMatchObject({event:'host.receipt_recovery_diagnostic',phase:'completed'});
    expect(f.state.requests.map(r=>r.method)).toEqual(['queryOperation']);expect(f.state.posts).toHaveLength(1);
  }finally{await f.close();}
},30000);

it('reports same revision divergence and retains the prior acknowledged journal row',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    const db=new Database(f.dbPath);
    try{const journal=new IntegrationHostJournal(db,f.key);journal.record(f.effectId,f.receipt);for(const row of journal.pending(f.effectId))journal.acknowledge(row.position);}finally{db.close();}
    const before=f.read();f.state.reply={...f.receipt,receivedAt:f.receipt.receivedAt+1};
    const result=await invoke(f.inputPath);
    expect(result.code).toBe(1);
    expect(events(result.stderr).at(-1)).toMatchObject({code:'RECEIPT_CONFLICT',conflictReason:'same_revision_changed'});
    expect(f.read()).toEqual(before);expect(f.state.posts).toEqual([]);expect(f.state.requests).toHaveLength(1);
  }finally{await f.close();}
},30000);

it('refuses a missing active authorization before opening the synthetic Native peer',async()=>{
  const f=await receiptRecoveryFixture();
  try{
    f.rewriteSpec(value=>{value.ownerStartAuthorized=false;});
    const result=await invoke(f.inputPath);
    expect(result).toMatchObject({code:1,signal:null,stdout:''});
    expect(events(result.stderr).at(-1)).toMatchObject({event:'host.receipt_recovery_failed',stage:'recovery',category:'host',conflictReason:null});
    expect(f.state.requests).toEqual([]);expect(f.state.posts).toEqual([]);expect(f.read().entry).toMatchObject({receipt:null});
  }finally{await f.close();}
},30000);

it('refuses relative input without exposing arbitrary argument text',async()=>{
  const result=await invoke('PRIVATE-invalid-relative-input');
  expect(result).toMatchObject({code:1,signal:null,stdout:''});
  expect(events(result.stderr)).toEqual([{event:'host.receipt_recovery_failed',stage:'argument_validation',category:'other',code:'RECOVERY_UNCLASSIFIED_FAILURE',conflictReason:null}]);
  expect(result.stderr).not.toContain('PRIVATE-invalid-relative-input');
},30000);
