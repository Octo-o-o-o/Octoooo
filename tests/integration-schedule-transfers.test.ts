import {componentSchedulePreparation} from './integration-schedule-preparation-fixture.js';
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { executionFixture, fixtureScope, fixtureTime } from './multi-device-fixture.js';
import { ScopedPayloadEncryption } from '../apps/gateway/src/adapters/scoped-vault.js';
import { ExecutionScheduleRepository } from '../apps/gateway/src/modules/execution/application/integration-schedule-repository.js';
import { IntegrationSchedules } from '../apps/gateway/src/modules/execution/application/integration-schedules.js';
import { IntegrationScheduleTransfers, type ScheduleTransferNative } from '../apps/gateway/src/modules/execution/application/integration-schedule-transfers.js';
import { integrationDigest, integrationScheduleFenceDigest } from '../protocol/src/integration-digest.js';
import type { IntegrationSchedule, IntegrationResult, IntegrationScheduleFence } from '../protocol/src/integration.js';
type Transfer=Extract<NonNullable<IntegrationResult>,{kind:'transfer'}>;
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

it('drains, persists the fence and registry CAS, and queries a lost native commit without enabling two authorities',async()=>{
  const fixture=await executionFixture();let now=fixtureTime,occurrenceState='unknown' as 'unknown'|'succeeded',admissions=0,allowed=true;
  const repo=new ExecutionScheduleRepository(fixture.database,new ScopedPayloadEncryption(fixture.keys),integrationDigest,()=>fixtureScope('tenant-a','alice',now));
  const schedule:IntegrationSchedule={...f.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,scheduleId:'transfer-schedule',authority:'anyvia',authorityEpoch:'1',revision:'1',enabled:true,startsAt:now-86400000,endsAt:now+86400000,trigger:{kind:'cron5',expression:'* * * * *'},ttlMs:3600000,scopeGrantRef:'original-mandate'};
  const execution={prepareHandoff:componentSchedulePreparation(repo),assertCurrent:()=>{if(!allowed)throw Error('revoked');},assertReplay:()=>{},assertEvent:()=>{},submit:async()=>{admissions++;return'unknown' as const;},query:async()=>occurrenceState};
  const schedules=new IntegrationSchedules(repo,execution,integrationDigest,()=>now),results=new Map<string,Transfer>(),submits:string[]=[],queries:string[]=[];
  let fenceOperation='',sourceBoundary:unknown;
  const native:ScheduleTransferNative={assertCurrent:()=>{if(!allowed)throw Error('revoked');},submit:async(d,t,phase,operationId)=>{
    submits.push(phase);sourceBoundary=t.sourceBoundary;
    const fence:IntegrationScheduleFence=t.fence??{scheduleId:d.scheduleId,transferId:t.transferId,from:t.from,to:t.to,previousEpoch:t.epoch,nextEpoch:String(BigInt(t.epoch)+1n),scheduledThrough:t.sourceBoundary!.scheduledThrough,eventWatermark:t.sourceBoundary!.eventWatermark,watermark:'23',sourceRevision:d.revision,unresolvedOperationIds:[]};
    const value:Transfer={kind:'transfer',...fence,state:phase==='prepare'?'prepared':phase==='fence'?'reconciling':phase==='commit'?'committed':'active',fenceReceiptDigest:phase==='prepare'?null:integrationScheduleFenceDigest(fence),registryReceiptDigest:t.registryReceiptDigest};
    if(phase==='fence'){fenceOperation=operationId;value.unresolvedOperationIds=['native-unknown'];value.fenceReceiptDigest=null;}
    results.set(operationId,structuredClone(value));
    if(phase==='commit')throw Error('lost after durable native commit');return value;
  },query:async(_d,id)=>{queries.push(id);return structuredClone(results.get(id)??null);}};
  let transfers=new IntegrationScheduleTransfers(repo,native);
  try{
    await schedules.create(schedule);await schedules.runNow(schedule.scheduleId,'manual-original');await schedules.tick();expect(admissions).toBe(1);
    await transfers.begin(schedule.scheduleId,'transfer-1','octodesk','1','1');expect(await transfers.advance(schedule.scheduleId)).toBe('draining');expect(submits).toEqual([]);
    now+=180000;await schedules.tick();expect(admissions).toBe(1);
    occurrenceState='succeeded';await schedules.reconcile();expect(await transfers.advance(schedule.scheduleId)).toBe('draining');expect(submits).toEqual(['prepare','fence']);
    const before=await repo.transaction(r=>structuredClone(r.schedules[schedule.scheduleId]!));
    expect(sourceBoundary).toEqual({scheduledThrough:fixtureTime,eventWatermark:'0',sourceRevision:'1'});expect(before.definition.authority).toBe('anyvia');
    const fence=results.get(fenceOperation)!;fence.state='fenced';fence.unresolvedOperationIds=[];fence.fenceReceiptDigest=integrationScheduleFenceDigest(fence);
    expect(await transfers.advance(schedule.scheduleId)).toBe('unknown');expect(submits).toEqual(['prepare','fence','commit']);
    const fenced=await repo.transaction(r=>structuredClone(r.schedules[schedule.scheduleId]!));
    expect(fenced.definition.authority).toBe('octodesk');expect(fenced.definition.authorityEpoch).toBe('2');expect(fenced.state).toBe('fenced');
    now+=120000;await schedules.tick();expect(admissions).toBe(1);
    transfers=new IntegrationScheduleTransfers(repo,native);expect(await transfers.advance(schedule.scheduleId)).toBe('active');
    expect(submits).toEqual(['prepare','fence','commit','activate']);expect(queries).toContain(fenceOperation);
    await schedules.tick();expect(admissions).toBe(1);
    allowed=false;await expect(transfers.begin(schedule.scheduleId,'reverse-2','anyvia','1','2')).rejects.toThrow('revoked');
  }finally{await fixture.close();}
});

it('never activates a remote source with missing or altered drain evidence',async()=>{
  const fixture=await executionFixture();
  const repo=new ExecutionScheduleRepository(fixture.database,new ScopedPayloadEncryption(fixture.keys),integrationDigest,()=>fixtureScope());
  const schedule:IntegrationSchedule={...f.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,scheduleId:'remote-schedule',authority:'octodesk',authorityEpoch:'4',revision:'8',enabled:false,startsAt:fixtureTime-1000,endsAt:fixtureTime+86400000,trigger:{kind:'cron5',expression:'* * * * *'},scopeGrantRef:'original-mandate'};
  const schedules=new IntegrationSchedules(repo,{prepareHandoff:componentSchedulePreparation(repo),assertCurrent:()=>{},assertReplay:()=>{},assertEvent:()=>{},submit:async()=>{throw Error('must not execute');},query:async()=>null},integrationDigest,()=>fixtureTime);
  let altered=false;const calls:string[]=[];
  const native:ScheduleTransferNative={assertCurrent:()=>{},query:async()=>null,submit:async(d,t,phase)=>{
    calls.push(phase);expect(t.sourceBoundary).toBeNull();const fence:IntegrationScheduleFence={scheduleId:d.scheduleId,transferId:t.transferId,from:'octodesk',to:'anyvia',previousEpoch:'4',nextEpoch:'5',scheduledThrough:fixtureTime,eventWatermark:'17',watermark:'31',sourceRevision:altered?'9':'8',unresolvedOperationIds:[]};
    return{...fence,kind:'transfer',state:phase==='prepare'?'prepared':'fenced',fenceReceiptDigest:phase==='prepare'?null:integrationScheduleFenceDigest(fence),registryReceiptDigest:null};
  }};
  try{
    await schedules.create(schedule,true);const transfers=new IntegrationScheduleTransfers(repo,native);await transfers.begin(schedule.scheduleId,'reverse','anyvia','8','4');altered=true;
    await expect(transfers.advance(schedule.scheduleId)).rejects.toThrow('FENCE_STALE');
    const current=await repo.transaction(r=>structuredClone(r.schedules[schedule.scheduleId]!));expect(current.definition.authority).toBe('octodesk');expect(current.definition.authorityEpoch).toBe('4');expect(calls).toEqual(['prepare','fence']);
  }finally{await fixture.close();}
});

it('retains the original source revision when actual definition observations advance on commit and activation',async()=>{
  const fixture=await executionFixture();
  const repo=new ExecutionScheduleRepository(fixture.database,new ScopedPayloadEncryption(fixture.keys),integrationDigest,()=>fixtureScope());
  const schedule:IntegrationSchedule={...f.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,scheduleId:'observed-native-revisions',authority:'anyvia',authorityEpoch:'4',revision:'8',enabled:true,startsAt:fixtureTime-1000,endsAt:fixtureTime+86400000,trigger:{kind:'cron5',expression:'* * * * *'},scopeGrantRef:'original-mandate'};
  const schedules=new IntegrationSchedules(repo,{prepareHandoff:componentSchedulePreparation(repo),assertCurrent:()=>{},assertReplay:()=>{},assertEvent:()=>{},submit:async()=>{throw Error('must not execute');},query:async()=>null},integrationDigest,()=>fixtureTime);
  const revisions:string[]=[],phases:string[]=[];
  const native:ScheduleTransferNative={assertCurrent:()=>{},query:async()=>null,submit:async(d,t,phase)=>{
    phases.push(phase);revisions.push(d.revision);
    const fence:IntegrationScheduleFence=t.fence??{scheduleId:d.scheduleId,transferId:t.transferId,from:t.from,to:t.to,previousEpoch:t.epoch,nextEpoch:'5',scheduledThrough:t.sourceBoundary!.scheduledThrough,eventWatermark:t.sourceBoundary!.eventWatermark,watermark:'31',sourceRevision:'8',unresolvedOperationIds:[]};
    // Synthetic observation of the real documented Native transitions. The
    // component repository can mirror them; this is not a Native execution.
    if(phase==='commit'||phase==='activate')await repo.transaction(registry=>{
      const row=registry.schedules[d.scheduleId]!;
      row.definition={...row.definition,authority:'octodesk',authorityEpoch:'5',revision:phase==='commit'?'9':'10',enabled:phase==='activate'};
    });
    return{kind:'transfer',...fence,state:phase==='prepare'?'prepared':phase==='fence'?'fenced':phase==='commit'?'committed':'active',fenceReceiptDigest:phase==='prepare'?null:integrationScheduleFenceDigest(fence),registryReceiptDigest:t.registryReceiptDigest};
  }};
  try{
    await schedules.create(schedule);const transfers=new IntegrationScheduleTransfers(repo,native);
    await transfers.begin(schedule.scheduleId,'original-revision-transfer','octodesk','8','4');
    expect(await transfers.advance(schedule.scheduleId)).toBe('active');
    const row=await repo.transaction(registry=>structuredClone(registry.schedules[schedule.scheduleId]!));
    expect(phases).toEqual(['prepare','fence','commit','activate']);expect(revisions).toEqual(['8','8','8','9']);
    expect(row.definition.revision).toBe('10');expect(row.definition.enabled).toBe(true);
    expect(row.transfer?.fence?.sourceRevision).toBe('8');expect(row.transfer?.state).toBe('active');
  }finally{await fixture.close();}
});

it('rejects a signed-shape fence that skips an authority epoch',async()=>{
  const fixture=await executionFixture();
  const repo=new ExecutionScheduleRepository(fixture.database,new ScopedPayloadEncryption(fixture.keys),integrationDigest,()=>fixtureScope());
  const schedule:IntegrationSchedule={...f.requests.find((r:{operation:string})=>r.operation==='schedule.create').payload.schedule,scheduleId:'epoch-jump',authority:'anyvia',authorityEpoch:'4',revision:'8',enabled:false,startsAt:fixtureTime-1000,endsAt:fixtureTime+86400000,trigger:{kind:'cron5',expression:'* * * * *'},scopeGrantRef:'original-mandate'};
  const schedules=new IntegrationSchedules(repo,{prepareHandoff:componentSchedulePreparation(repo),assertCurrent:()=>{},assertReplay:()=>{},assertEvent:()=>{},submit:async()=>{throw Error('must not execute');},query:async()=>null},integrationDigest,()=>fixtureTime);
  const phases:string[]=[];
  const native:ScheduleTransferNative={assertCurrent:()=>{},query:async()=>null,submit:async(d,t,phase)=>{
    phases.push(phase);const fence:IntegrationScheduleFence={scheduleId:d.scheduleId,transferId:t.transferId,from:t.from,to:t.to,previousEpoch:t.epoch,nextEpoch:'6',scheduledThrough:t.sourceBoundary!.scheduledThrough,eventWatermark:t.sourceBoundary!.eventWatermark,watermark:'31',sourceRevision:'8',unresolvedOperationIds:[]};
    // Deliberately bypass the synthetic producer's semantic helper to test
    // rejection at the receiving boundary of an untrusted peer result.
    return{kind:'transfer',...fence,state:phase==='prepare'?'prepared':'fenced',fenceReceiptDigest:phase==='prepare'?null:integrationDigest(fence),registryReceiptDigest:null};
  }};
  try{
    await schedules.create(schedule);const transfers=new IntegrationScheduleTransfers(repo,native);await transfers.begin(schedule.scheduleId,'epoch-jump-transfer','octodesk','8','4');
    await expect(transfers.advance(schedule.scheduleId)).rejects.toThrow('FENCE_STALE');expect(phases).toEqual(['prepare','fence']);
    const row=await repo.transaction(registry=>registry.schedules[schedule.scheduleId]!);expect(row.definition.authorityEpoch).toBe('4');expect(row.transfer?.registryReceiptDigest).toBeNull();
  }finally{await fixture.close();}
});
