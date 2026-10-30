import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {successorFixture} from './integration-bounded-successor-fixture.js';
import {readBoundedOwnerSuccessor,declareBoundedOwnerSuccessor} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-successor.js';
import {OriginalBoundedOwnerGoals} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-goal.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';

it('renews with the explicit additional permit, atomically reserves its one task, and retains the old unknown byte-for-byte',async()=>{
  const f=await successorFixture();try{
    const before=integrationDigest(f.snapshot()),ciphertext=f.ciphertextSnapshot(),active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor'),draft=f.newDraft();
    const staged=f.application.intents.stage(actor,draft);
    expect(f.dispatch.inspectBudget(active.grantId!)).toMatchObject({callsReserved:1,costReservedMicros:20000});
    expect(readBoundedOwnerSuccessor(f.db,f.vault,draft.connectionId)?.state.claim?.operationId).toBe(draft.operationId);
    expect(f.application.intents.stage(actor,draft)).toEqual(staged);
    expect(()=>f.application.intents.stage(actor,{...draft,operationId:randomUUID()})).toThrow();
    const host={hostId:active.host.hostId,connectionId:active.scope.connectionId},admitted=f.dispatch.admit(staged.key,host);
    expect(admitted.permit).not.toBeNull();expect(f.dispatch.inspectBudget(active.grantId!)).toMatchObject({callsReserved:1,costReservedMicros:20000});
    f.dispatch.consumePermit(staged.key,host,admitted.permit!.token);f.dispatch.markUnknown(staged.key,host);
    expect(f.dispatch.admit(staged.key,host).permit).toBeNull();expect(integrationDigest(f.snapshot())).toBe(before);expect(f.ciphertextSnapshot()).toEqual(ciphertext);
    expect(()=>f.application.intents.beforeOffer(f.oldOffer)).toThrow();
  }finally{await f.cleanup();}
});

it('preserves the new occupied permit and budget after Recovery acknowledgement is unknown, without an Execution effect',async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-unknown'),draft=f.newDraft(),before=f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get(),old=integrationDigest(f.snapshot());
    f.freshHook(async()=>{if(f.authority.status().taskClaimed)throw new HostError('DELIVERY_UNKNOWN');});
    await expect(f.application.commands.submit(actor,draft)).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual(before);
    expect(f.dispatch.inspectBudget(active.grantId!)).toMatchObject({callsReserved:1,costReservedMicros:20000});
    f.authority.close('PUBLIC acknowledgement unknown');
    expect(()=>f.dispatch.admit('integration:'+integrationDigest([actor.scope.tenant,actor.scope.actor,draft.connectionId,draft.operationId]).slice(7),{hostId:active.host.hostId,connectionId:draft.connectionId})).toThrow();
    expect(integrationDigest(f.snapshot())).toBe(old);
  }finally{await f.cleanup();}
});

it('rolls back the permit, outbox and reservation together when Original staging fails before commit',async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-rollback'),draft=f.newDraft(),before=f.dispatch.inspectBudget(active.grantId!);
    expect(()=>f.application.intents.stageWithCommit(actor,draft,()=>{throw new Error('PUBLIC injected rollback');})).toThrow('PUBLIC injected rollback');
    expect(readBoundedOwnerSuccessor(f.db,f.vault,draft.connectionId)?.state.claim).toBeNull();expect(f.dispatch.inspectBudget(active.grantId!)).toEqual(before);
    expect(f.db.prepare('SELECT 1 FROM personal_integration_operations WHERE operation_id=?').get(draft.operationId)).toBeUndefined();
  }finally{await f.cleanup();}
});

it('keeps ordinary/default-off routes fenced for the old and new goal, including after stop',async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-stop'),draft=f.newDraft(),staged=f.application.intents.stage(actor,draft),fence=new OriginalBoundedOwnerGoals(f.db,f.vault);
    const {boundedTestAuthorization:_test,...ordinaryScope}=active.scope;void _test;
    expect(()=>fence.assert(ordinaryScope,draft)).toThrow();
    expect(()=>fence.assert(active.scope,f.old.command)).toThrow();f.authority.close('PUBLIC owner stop');
    expect(()=>fence.assert(active.scope,draft)).toThrow();
    expect(()=>new PersonalDispatch(f.db,f.vault,f.now).admit(staged.key,{hostId:active.host.hostId,connectionId:draft.connectionId})).toThrow();
    expect(f.dispatch.inspectBudget(active.grantId!)).toMatchObject({callsReserved:1,costReservedMicros:20000});
  }finally{await f.cleanup();}
});

it.each(['no-extra-budget','old-goal','old-claim','old-authorization','old-operation','old-effect','old-grant','bindings','approval-text']as const)('rejects invalid successor %s before staging',async kind=>{
  let originalPrepared=false;
  await expect(successorFixture(p=>{
    originalPrepared=true;
    if(kind==='no-extra-budget')p.approval.additionalCostMicros='0';
    if(kind==='old-goal')p.original.goalDigest=integrationDigest('wrong');
    if(kind==='old-claim')p.original.goalClaimDigest=integrationDigest('wrong');
    if(kind==='old-authorization')p.original.authorizationDigest=integrationDigest('wrong');
    if(kind==='old-operation')p.original.operationId=randomUUID();
    if(kind==='old-effect')p.original.effectId='PUBLIC-wrong';
    if(kind==='old-grant')p.original.scopeGrantId='PUBLIC-wrong';
    if(kind==='bindings')p.bindingsDigest=integrationDigest('wrong');
    if(kind==='approval-text')p.approval.text+=' changed';
  })).rejects.toThrow(kind==='no-extra-budget'?'CAPACITY_EXHAUSTED':kind==='old-grant'?'DELIVERY_UNKNOWN':['bindings','approval-text','old-authorization'].includes(kind)?'AUTH_REVOKED':'TARGET_CHANGED');
  expect(originalPrepared).toBe(true);
});

it('concurrent submissions share one Original intent, one Execution effect and one budget reservation',async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-concurrent'),draft=f.newDraft();
    const result=await Promise.allSettled([f.application.commands.submit(actor,draft),f.application.commands.submit(actor,draft)]);
    if(result.every(r=>r.status==='rejected'))throw(result[0] as PromiseRejectedResult).reason;
    expect(result.some(r=>r.status==='fulfilled')).toBe(true);
    expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations WHERE operation_id=?').get(draft.operationId)).toEqual({n:1});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    expect(f.dispatch.inspectBudget(active.grantId!)).toMatchObject({callsReserved:1,costReservedMicros:20000});
    expect(readBoundedOwnerSuccessor(f.db,f.vault,draft.connectionId)?.state.events.filter(e=>e.kind==='claimed')).toHaveLength(1);
  }finally{await f.cleanup();}
});

it('an occupied new scope budget rolls back the new claim and outbox without touching the old budget',async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-budget-full'),draft=f.newDraft(),before=integrationDigest(f.snapshot());
    f.vault.withObservedTime(()=>f.db.transaction(()=>{const id='budget:'+active.grantId,old=f.vault.readServiceObject('dispatch_budget',id)!;f.vault.writeServiceObject('dispatch_budget',id,old.revision+1,{callsReserved:1,costReservedMicros:20000,callsSettled:0,costSettledMicros:0});}).immediate(),f.now);
    expect(()=>f.application.intents.stage(actor,draft)).toThrow('额度不足');
    expect(readBoundedOwnerSuccessor(f.db,f.vault,draft.connectionId)?.state.claim).toBeNull();
    expect(f.db.prepare('SELECT 1 FROM personal_integration_operations WHERE operation_id=?').get(draft.operationId)).toBeUndefined();expect(integrationDigest(f.snapshot())).toBe(before);
  }finally{await f.cleanup();}
});

it.each(['expiry','changed-model','changed-old-record','missing-successor']as const)('refuses %s before a final send and preserves both reservations',async kind=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-successor-drift'),draft=f.newDraft(),staged=f.application.intents.stage(actor,draft),before=f.dispatch.inspectBudget(active.grantId!),old=f.ciphertextSnapshot();
    if(kind==='expiry')f.advance(2700001);
    if(kind==='changed-model'){const altered=structuredClone(draft);(altered.payload as {target:{modelId:string}}).target.modelId='PUBLIC-other';expect(()=>f.application.intents.stage(actor,altered)).toThrow();}
    if(kind==='changed-old-record')f.vault.withObservedTime(()=>f.db.transaction(()=>{const id='integration-intent:'+f.old.key.slice('integration:'.length),row=f.vault.readServiceObject('integration',id)!;f.vault.writeServiceObject('integration',id,row.revision+1,row.value);}).immediate(),f.now);
    if(kind==='missing-successor')f.db.prepare('DELETE FROM personal_objects WHERE id=?').run('integration-owner-test-successor:'+f.goal.goalDigest.slice(7));
    if(kind==='expiry')expect(f.dispatch.admit(staged.key,{hostId:active.host.hostId,connectionId:draft.connectionId}).permit).toBeNull();
    else if(kind!=='changed-model')expect(()=>f.dispatch.admit(staged.key,{hostId:active.host.hostId,connectionId:draft.connectionId})).toThrow();
    expect(f.dispatch.inspectBudget(active.grantId!)).toEqual(before);
    if(kind!=='changed-old-record')expect(f.ciphertextSnapshot()).toEqual(old);
  }finally{await f.cleanup();}
});

it('changing the permit or runtime UUID cannot reopen the one permanent successor slot',async()=>{
  const f=await successorFixture();try{
    const before=readBoundedOwnerSuccessor(f.db,f.vault,f.permit.connectionId),changed={...f.permit,permitId:randomUUID()};
    expect(()=>f.vault.withObservedTime(time=>f.db.transaction(()=>declareBoundedOwnerSuccessor(f.db,f.vault,changed,f.authority.reference,f.actor.ownerBoundary,time)).immediate(),f.now)).toThrow('IDEMPOTENCY_CONFLICT');
    f.authority.close('PUBLIC close before task');
    expect(()=>f.vault.withObservedTime(time=>f.db.transaction(()=>declareBoundedOwnerSuccessor(f.db,f.vault,f.permit,{...f.authority.reference,runtimeId:randomUUID()},f.actor.ownerBoundary,time)).immediate(),f.now)).toThrow('IDEMPOTENCY_CONFLICT');
    expect(readBoundedOwnerSuccessor(f.db,f.vault,f.permit.connectionId)?.intent).toEqual(before?.intent);
  }finally{await f.cleanup();}
});
