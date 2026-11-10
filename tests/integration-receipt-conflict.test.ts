import {afterEach,expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {HostError} from '@anyvia/contracts/host';
import type {IntegrationCommand,IntegrationReceipt,Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationDigest,integrationBindingDigest} from '@anyvia/contracts/integration-digest';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {integrationReceiptConflictReason,receiptConflict,withReceiptConflictReason,type IntegrationReceiptConflictReason} from '../apps/agent-host/src/integration-receipt-conflict.js';
import {recoverIntegrationReceipt} from '../apps/agent-host/src/integration-receipt-recovery.js';
import {receiptRecoveryFixture} from './helpers/integration-receipt-recovery-fixture.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const databases:Database.Database[]=[];
afterEach(()=>{for(const db of databases.splice(0))db.close();});
function journalFixture(){
  const db=new Database(':memory:');databases.push(db);
  const journal=new IntegrationHostJournal(db,randomBytes(32)),command=structuredClone(golden.requests.find((c:IntegrationCommand)=>c.operation==='task.create'))as IntegrationCommand;
  const effectId='PUBLIC-receipt-conflict',ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId,origin:{kind:'personal_dispatch',id:'PUBLIC-dispatch'},
    tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,connectionId:command.connectionId,
    connectionEpoch:command.connectionEpoch,octodeskInstanceId:command.octodeskInstanceId,workspaceId:command.workspaceId,operationId:command.operationId,
    grantRef:command.grantRef,authorityEpoch:command.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationBindingDigest(command),issuedAt:1,expiresAt:2};
  journal.receive({effectId,command,ticket,signedTicket:'PUBLIC not used for execution',bootId:'PUBLIC-boot'});
  const receipt={...structuredClone(golden.receipt),operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,
    deliveryState:'accepted',executionState:'running',revision:'2',result:null,resultDigest:null,
    nativeIds:{...golden.receipt.nativeIds,taskId:'PUBLIC-task',runId:'PUBLIC-run'},
    operationUsage:{costState:'pending_reconciliation',tokens:null,estimatedCostMicros:null,observedCostMicros:null,billingFinal:false,evidenceDigest:null}}as IntegrationReceipt;
  return{db,journal,effectId,command,receipt};
}
function rejected(action:()=>unknown,reason:IntegrationReceiptConflictReason){
  let thrown:unknown;try{action();}catch(error){thrown=error;}
  expect(thrown).toBeInstanceOf(HostError);expect((thrown as HostError).code).toBe('RECEIPT_CONFLICT');
  expect(integrationReceiptConflictReason(thrown)).toBe(reason);
}

it.each([
  ['delivery_state_regression',(r:IntegrationReceipt)=>{r.deliveryState='unknown';}],
  ['known_native_id_changed',(r:IntegrationReceipt)=>{r.nativeIds.runId=null;}],
  ['journal_binding_mismatch',(r:IntegrationReceipt)=>{r.operationId='PUBLIC-other';}],
  ['same_revision_changed',(r:IntegrationReceipt)=>{r.revision='2';r.receivedAt++;}],
]as const)('rejects %s without changing a retained accepted receipt or ACK', (reason,change)=>{
  const f=journalFixture();f.journal.record(f.effectId,f.receipt);const before=f.db.serialize();
  const next=structuredClone(f.receipt);next.revision='3';change(next);
  rejected(()=>f.journal.record(f.effectId,next),reason);expect(f.db.serialize()).toEqual(before);
  expect(f.journal.pending(f.effectId)).toHaveLength(1);
});

it('retains terminal and final billing constraints independently of a pending execution',()=>{
  const f=journalFixture();f.receipt.executionState='cancelled';f.journal.record(f.effectId,f.receipt);
  rejected(()=>f.journal.record(f.effectId,{...f.receipt,revision:'3',executionState:'running'}),'terminal_state_regression');
  const g=journalFixture();g.receipt.operationUsage={costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC final observed zero')};
  g.journal.record(g.effectId,g.receipt);
  rejected(()=>g.journal.record(g.effectId,{...g.receipt,revision:'3',operationUsage:{...g.receipt.operationUsage,billingFinal:false}}),'final_billing_regression');
});

it('accepts a higher revision that retains admission and IDs while execution and costs remain unresolved',()=>{
  const f=journalFixture();f.journal.record(f.effectId,f.receipt);
  const next={...f.receipt,revision:'3',executionState:'reconciling' as const};
  f.journal.record(f.effectId,next);expect(f.journal.get(f.effectId)!.receipt).toEqual(next);
  expect(f.journal.pending(f.effectId)).toHaveLength(2);
  f.journal.record(f.effectId,next);f.journal.record(f.effectId,f.receipt);
  expect(f.journal.pending(f.effectId)).toHaveLength(2);
  expect(f.journal.get(f.effectId)!.receipt!.operationUsage.billingFinal).toBe(false);
});

it('distinguishes a query binding, query identity, older revision and same-revision conflict',()=>{
  const f=journalFixture(),id='PUBLIC-query-only';
  rejected(()=>f.journal.recordQuery(id,f.command,{...f.receipt,operationId:'PUBLIC-other'}),'query_binding_mismatch');
  f.journal.recordQuery(id,f.command,f.receipt);
  rejected(()=>f.journal.recordQuery(id,{...f.command,deviceId:'PUBLIC-other-device'},f.receipt),'query_identity_changed');
  rejected(()=>f.journal.recordQuery(id,f.command,{...f.receipt,revision:'1'}),'query_revision_regression');
  rejected(()=>f.journal.recordQuery(id,f.command,{...f.receipt,receivedAt:f.receipt.receivedAt+1}),'same_revision_changed');
  expect(f.journal.pending(id)).toHaveLength(1);
});

it('keeps error identity, wire fields and non-conflict failures unchanged; lookup does not inspect thrown objects',()=>{
  const original=new HostError('RECEIPT_CONFLICT');
  expect(()=>withReceiptConflictReason('incoming_receipt_integrity',()=>{throw original;})).toThrow(original);
  expect(integrationReceiptConflictReason(original)).toBe('incoming_receipt_integrity');
  expect(JSON.stringify(original)).toBe(JSON.stringify(new HostError('RECEIPT_CONFLICT')));
  const tagged=receiptConflict('delivery_state_regression');
  expect(()=>withReceiptConflictReason('incoming_receipt_integrity',()=>{throw tagged;})).toThrow(tagged);
  expect(integrationReceiptConflictReason(tagged)).toBe('delivery_state_regression');
  const failure=new HostError('AUTH_REVOKED');expect(()=>withReceiptConflictReason('incoming_receipt_integrity',()=>{throw failure;})).toThrow(failure);
  expect(integrationReceiptConflictReason(failure)).toBeNull();
  const hostile=new Proxy({}, {get(){throw Error('must not inspect');}});expect(integrationReceiptConflictReason(hostile)).toBeNull();
});

it.each(['taskId','runId']as const)('diagnoses a signed Native %s target mismatch without storing or ACKing it',async field=>{
  const f=await receiptRecoveryFixture();
  try{
    f.state.reply={...f.receipt,nativeIds:{...f.receipt.nativeIds,[field]:'PUBLIC-other'}};
    let error:unknown;try{await recoverIntegrationReceipt(f.inputPath);}catch(value){error=value;}
    expect(integrationReceiptConflictReason(error)).toBe(field==='taskId'?'target_task_changed':'target_run_changed');
    expect(f.state.requests).toHaveLength(1);expect(f.state.posts).toEqual([]);expect(f.read().entry).toMatchObject({receipt:null});
  }finally{await f.close();}
});

it('diagnoses a signed native binding mismatch before the receipt-returned checkpoint',async()=>{
  const f=await receiptRecoveryFixture(),phases:string[]=[];
  try{
    f.state.reply={...f.receipt,actorId:'PUBLIC-other'};
    let error:unknown;try{await recoverIntegrationReceipt(f.inputPath,event=>{phases.push(event.phase);});}catch(value){error=value;}
    expect(integrationReceiptConflictReason(error)).toBe('native_binding_mismatch');
    expect(phases).not.toContain('native_query_returned');expect(f.state.requests).toHaveLength(1);expect(f.state.posts).toEqual([]);
  }finally{await f.close();}
});
