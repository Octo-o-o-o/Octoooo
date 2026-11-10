import {it,expect} from 'vitest';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import {describeIntegrationReceiptRecovery,recoverIntegrationReceipt} from '../apps/agent-host/src/integration-receipt-recovery.js';
import {IntegrationReceiptRecoveryWindow} from '../apps/agent-host/src/integration-receipt-recovery-window.js';
import {OctoDeskIntegrationConnector} from '../apps/agent-host/src/octodesk-connector.js';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {IntegrationHostTransport} from '../apps/agent-host/src/integration-transport.js';
import type {IntegrationHostSupervisor} from '../apps/agent-host/src/integration-supervisor.js';
import type {HostTransportConfiguration} from '../apps/agent-host/src/transport.js';
import Database from 'better-sqlite3';
import {receiptRecoveryFixture} from './helpers/integration-receipt-recovery-fixture.js';

it('describes only the original encrypted row without a writer, command export or network',async()=>{
  const f=await receiptRecoveryFixture();try{
    const before=readFileSync(f.dbPath),description=describeIntegrationReceiptRecovery({configurationFile:f.configurationFile,effectId:f.effectId});
    expect(description).toMatchObject({effectId:f.effectId,commandDigest:integrationDigest(f.command),payloadDigest:f.command.payloadDigest,operationId:f.command.operationId,connectionId:f.command.connectionId,phase:'handoff',originalRowPresent:true,executionStarted:false});
    expect(Object.keys(description)).not.toContain('command');expect(Object.keys(description)).not.toContain('signedTicket');
    expect(readFileSync(f.dbPath)).toEqual(before);expect(existsSync(join(f.root,'writer.lock'))).toBe(false);expect(f.state.requests).toEqual([]);expect(f.state.posts).toEqual([]);
    expect(()=>describeIntegrationReceiptRecovery({configurationFile:f.configurationFile,effectId:'missing'})).toThrow('DELIVERY_UNKNOWN');
  }finally{await f.close();}
});

it('queries one expired original operation and ACKs only its receipts through real mutual TLS, including idempotent terminal reconciliation',async()=>{
  const f=await receiptRecoveryFixture();try{
    const other=structuredClone(f.command);other.operationId=randomUUID();other.payloadDigest=integrationPayloadDigest(other);
    f.seed('PUBLIC-unrelated-effect',other,{...f.receipt,operationId:other.operationId,payloadDigest:other.payloadDigest});
    expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({state:'original_receipt_observed',deliveryState:'accepted',executionState:'running',billingFinal:false,nativeQueries:1,newExecutions:0,unrelatedReceiptsTouched:0,acknowledgedRows:1,unacknowledgedRows:0});
    f.state.reply={...f.receipt,revision:'2',executionState:'cancelled',reason:'PUBLIC authoritative original cancellation',operationUsage:{costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC final observed zero')}};
    expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({deliveryState:'accepted',executionState:'cancelled',billingFinal:true,acknowledgedRows:1});
    expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({acknowledgedRows:0,unacknowledgedRows:0,newExecutions:0});
    expect(f.state.requests.map(r=>r.method)).toEqual(['queryOperation','queryOperation','queryOperation']);
    expect(new Set(f.state.requests.map(r=>JSON.stringify(r.body))).size).toBe(1);
    expect(Object.keys(f.state.requests[0]!.body as object).sort()).toEqual(['actorId','connectionEpoch','connectionId','operationId','payloadDigest','tenantId']);
    expect(f.state.posts).toHaveLength(2);expect(f.state.posts.every(p=>p.effectId===f.effectId)).toBe(true);
    expect(f.read().acks).toEqual([{effect_id:'PUBLIC-unrelated-effect',acknowledged:0},{effect_id:f.effectId,acknowledged:1},{effect_id:f.effectId,acknowledged:1}]);
    expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
});

it('signed null, invalid signatures and conflicting accepted IDs never turn unknown into negative or a final receipt',async()=>{
  const f=await receiptRecoveryFixture();try{
    f.state.reply=null;expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({state:'original_query_pending',billingFinal:null,acknowledgedRows:0});
    f.state.reply=f.receipt;f.state.badSignature=true;await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');f.state.badSignature=false;
    for(const change of [{taskId:'PUBLIC-other-task'},{runId:'PUBLIC-other-run'},{taskId:null},{runId:null}]){
      f.state.reply={...f.receipt,nativeIds:{...f.receipt.nativeIds,...change}};await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('RECEIPT_CONFLICT');
    }
    expect(f.read()).toEqual({entry:{phase:'handoff',receipt:null},acks:[]});expect(f.state.posts).toEqual([]);
  }finally{await f.close();}
});

it('a stop arriving with the signed native response prevents journal recording and receipt publication',async()=>{
  const f=await receiptRecoveryFixture();try{
    f.state.beforeReply=()=>writeFileSync(f.windowFile+'.bounded-test-stop-latch.json','{}');
    await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');
    expect(f.state.requests).toHaveLength(1);expect(f.read()).toEqual({entry:{phase:'handoff',receipt:null},acks:[]});expect(f.state.posts).toEqual([]);
    await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');expect(f.state.requests).toHaveLength(1);
  }finally{await f.close();}
});

it('actively closes a streaming Native peer when stop appears, preserving the original unknown',async()=>{
  const f=await receiptRecoveryFixture();let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    f.state.stallReply=true;f.state.beforeReply=()=>{timer=setTimeout(()=>writeFileSync(f.windowFile+'.bounded-test-stop-latch.json','{}'),100);};
    const start=performance.now();await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');
    expect(performance.now()-start).toBeLessThan(2000);expect(existsSync(join(f.root,'writer.lock'))).toBe(false);expect(f.read()).toEqual({entry:{phase:'handoff',receipt:null},acks:[]});expect(f.state.posts).toEqual([]);
  }finally{clearTimeout(timer);await f.close();}
});

it('actively aborts a streaming TLS ACK at the absolute window cutoff and retains the pending receipt',async()=>{
  const f=await receiptRecoveryFixture();try{
    f.state.stallAck=true;f.rewriteSpec(v=>{v.startAtMs=Date.now()-1000;v.hardStopAtMs=Date.now()+6500;});
    const start=performance.now();await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');
    expect(performance.now()-start).toBeLessThan(3000);expect(f.state.posts).toHaveLength(1);expect(f.read().acks).toEqual([{effect_id:f.effectId,acknowledged:0}]);expect(existsSync(join(f.root,'writer.lock'))).toBe(false);
  }finally{await f.close();}
});

it('lost HTTP acknowledgement preserves the exact pending receipt and a later query never re-executes',async()=>{
  const f=await receiptRecoveryFixture();try{
    f.state.dropAck=true;await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow();
    expect(f.read().acks).toEqual([{effect_id:f.effectId,acknowledged:0}]);
    f.state.dropAck=false;expect(await recoverIntegrationReceipt(f.inputPath)).toMatchObject({acknowledgedRows:1,nativeQueries:1,newExecutions:0});
    expect(f.state.posts).toHaveLength(2);expect(f.state.posts[0]).toEqual(f.state.posts[1]);expect(f.state.requests.map(r=>r.method)).toEqual(['queryOperation','queryOperation']);
  }finally{await f.close();}
});

it('changed pinned configuration after remote durable ACK prevents a local ACK and preserves uncertainty',async()=>{
  const f=await receiptRecoveryFixture();try{
    f.state.beforeAck=()=>writeFileSync(f.configurationFile,readFileSync(f.configurationFile).toString('utf8')+' ');
    await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('FENCE_STALE');
    expect(f.state.posts).toHaveLength(1);expect(f.read().acks).toEqual([{effect_id:f.effectId,acknowledged:0}]);
  }finally{await f.close();}
});

it('a Native final-write guard rechecks after opening the socket, before any query bytes',async()=>{
  const f=await receiptRecoveryFixture();let calls=0;const connector=new OctoDeskIntegrationConnector(f.profile,Date.now,()=>{if(++calls>=2)throw Error('PUBLIC stop after connect');});
  try{await expect(connector.queryOperation(f.command)).rejects.toThrow('PUBLIC stop after connect');expect(calls).toBe(2);expect(f.state.requests).toEqual([]);}
  finally{await connector.close();await f.close();}
});

it('a TLS final-write guard blocks before HTTP bytes and rejects asynchronous callbacks',async()=>{
  const f=await receiptRecoveryFixture(),db=new Database(f.dbPath);let transport:IntegrationHostTransport|undefined;
  try{
    const journal=new IntegrationHostJournal(db,f.key);journal.record(f.effectId,f.receipt);
    transport=new IntegrationHostTransport({...f.config.transport,key:readFileSync(f.config.transport.key).toString('utf8'),cert:readFileSync(f.config.transport.cert).toString('utf8'),ca:readFileSync(f.config.transport.ca).toString('utf8')}as HostTransportConfiguration,{journal}as IntegrationHostSupervisor,()=> '0',f.command.schemaDigest);
    await expect(transport.flushEffect(f.effectId,async()=>{})).rejects.toThrow('AUTH_REVOKED');
    await expect(transport.flushEffect(f.effectId,()=>Promise.resolve())).rejects.toThrow('AUTH_REVOKED');
    let checks=0;await expect(transport.flushEffect(f.effectId,()=>{if(++checks===3)throw Error('PUBLIC stop at TLS final write');})).rejects.toThrow('PUBLIC stop at TLS final write');
    expect(checks).toBe(3);expect(f.state.posts).toEqual([]);expect(journal.pending(f.effectId)).toHaveLength(1);expect(f.state.requests).toEqual([]);
  }finally{await transport?.stop();db.close();await f.close();}
});

it('input/config byte drift and a competing writer fail before a query without removing the other writer',async()=>{
  const f=await receiptRecoveryFixture();try{
    const boundary=new IntegrationReceiptRecoveryWindow(f.inputPath);writeFileSync(f.inputPath,readFileSync(f.inputPath).toString('utf8')+' ');expect(()=>boundary.assertCurrent()).toThrow('FENCE_STALE');
    writeFileSync(f.inputPath,JSON.stringify(f.input));expect(()=>boundary.assertCurrent()).toThrow('AUTH_REVOKED');
    const lock=join(f.root,'writer.lock');writeFileSync(lock,'PUBLIC other writer');await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('EEXIST');expect(readFileSync(lock).toString('utf8')).toBe('PUBLIC other writer');
    expect(f.state.requests).toEqual([]);expect(f.state.posts).toEqual([]);
  }finally{await f.close();}
});

it('rejects execution-bearing, wrong-target, closed and expired inputs before Native I/O',async()=>{
  const f=await receiptRecoveryFixture();try{
    for(const field of ['maximumNewTasks','modelAttemptsAllowed']as const){f.rewriteSpec(v=>{v[field]=1;});await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');f.rewriteSpec(v=>{v[field]=0;});}
    f.rewriteSpec(v=>{v.ownerStartAuthorized=false;});await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');f.rewriteSpec(v=>{v.ownerStartAuthorized=true;});
    f.rewriteSpec(v=>{v.recovery.operationId='PUBLIC-other-operation';});await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('TARGET_CHANGED');f.rewriteSpec(v=>{v.recovery.operationId=f.command.operationId;});
    f.rewriteSpec(v=>{v.startAtMs=Date.now()-10000;v.hardStopAtMs=Date.now()+4999;});await expect(recoverIntegrationReceipt(f.inputPath)).rejects.toThrow('AUTH_REVOKED');
    expect(f.state.requests).toEqual([]);expect(f.state.posts).toEqual([]);expect(f.read()).toEqual({entry:{phase:'handoff',receipt:null},acks:[]});
  }finally{await f.close();}
});

it('one-shot deadline and clock rollback latch shut even if the wall clock later recovers',async()=>{
  const f=await receiptRecoveryFixture();try{
    let wall=Date.now(),mono=100;const boundary=new IntegrationReceiptRecoveryWindow(f.inputPath,()=>wall,()=>mono);mono+=30000;
    expect(()=>boundary.assertCurrent()).toThrow('AUTH_REVOKED');mono=100;expect(()=>boundary.assertCurrent()).toThrow('AUTH_REVOKED');
    const rollback=new IntegrationReceiptRecoveryWindow(f.inputPath,()=>wall,()=>mono);wall--;expect(()=>rollback.assertCurrent()).toThrow('AUTH_REVOKED');wall+=100;expect(()=>rollback.assertCurrent()).toThrow('AUTH_REVOKED');
    const backwards=new IntegrationReceiptRecoveryWindow(f.inputPath,()=>wall,()=>mono);mono--;expect(()=>backwards.assertCurrent()).toThrow('AUTH_REVOKED');
  }finally{await f.close();}
});
