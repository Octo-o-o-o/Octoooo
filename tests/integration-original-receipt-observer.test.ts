import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {IntegrationReceipt} from '@anyvia/contracts/integration';
import {integrationHistoryReceiptDigest} from '@anyvia/contracts/integration-history';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Actual isolated Original/Execution SQLite and synthetic signed directory
 * facts/Native receipt. No live Native, physical authentication or model. */
async function received(){
 const f=await originalExecutionFixture(),draft=f.draft('PUBLIC-observer-original');
 try{
  const submitted=await f.commands.submit(f.actor,draft),offer=(await f.execution.offer(f.host,f.host.actor))[0]!;
  f.commands.finalOffer(offer,()=>{});const c=offer.command;
  const receipt:IntegrationReceipt={...golden.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,executionState:'succeeded',receivedAt:fixtureTime,reason:'PUBLIC synthetic receipt for durable projection',operationUsage:{costState:'observed',tokens:null,estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC synthetic final zero-cost receipt')}};
  await f.execution.receipt(f.host,f.host.actor,submitted.effectId,receipt);
  return{...f,draft,submitted,receipt};
 }catch(error){await f.close();throw error;}
}
it('keeps a failed projection in the durable receipt outbox and retries only its accounted receipt',async()=>{
 const f=await received(),enqueue=vi.spyOn(f.execution,'enqueue');let fail=true;
 const observed=vi.fn(async()=>{if(fail)throw Error('PUBLIC projection unavailable');});
 try{
  f.commands.attachReceiptObserver(observed);
  const first=await f.commands.reconcileReceipts(f.host,f.host.actor);
  expect(first).toMatchObject({confirmed:0,pending:1});
  const original=f.intents.inspect(f.actor,f.draft.connectionId,f.draft.operationId)!;
  expect(original.receipt).toMatchObject({digest:integrationHistoryReceiptDigest(f.receipt),accounting:'settled'});
  expect(await f.execution.personalReceipts(f.host,f.host.actor)).toHaveLength(1);
  fail=false;expect(await f.commands.reconcileReceipts(f.host,f.host.actor)).toMatchObject({confirmed:1,pending:0});
  expect(await f.execution.personalReceipts(f.host,f.host.actor)).toHaveLength(0);
  expect(enqueue).not.toHaveBeenCalled();expect(observed).toHaveBeenCalledTimes(2);
  expect(observed.mock.calls[0]).toEqual(observed.mock.calls[1]);
 }finally{enqueue.mockRestore();await f.close();}
});
it('each concurrent reconciler awaits its own projection instead of skipping an in-flight observer',async()=>{
 const f=await received();const gates:Array<{resolve:()=>void;reject:(error:Error)=>void}>=[];
 let finished=0;
 try{
  f.commands.attachReceiptObserver(async()=>new Promise<void>((resolve,reject)=>{gates.push({resolve,reject});}));
  const first=f.commands.reconcileReceipts(f.host,f.host.actor).then(value=>{finished++;return value;});
  const second=f.commands.reconcileReceipts(f.host,f.host.actor).then(value=>{finished++;return value;});
  await vi.waitFor(()=>expect(gates).toHaveLength(2));expect(finished).toBe(0);
  gates[0]!.reject(Error('PUBLIC first projection failed'));gates[1]!.reject(Error('PUBLIC second projection failed'));
  expect(await first).toMatchObject({confirmed:0,pending:1});expect(await second).toMatchObject({confirmed:0,pending:1});
  expect(await f.execution.personalReceipts(f.host,f.host.actor)).toHaveLength(1);
 }finally{for(const gate of gates)gate.resolve();await f.close();}
});
