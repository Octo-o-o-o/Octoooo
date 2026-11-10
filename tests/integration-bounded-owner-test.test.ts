import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET} from '../apps/gateway/src/modules/shared/bounded-owner-test.js';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {BoundedOwnerTestWindow,loadBoundedOwnerTestWindow} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {PersonalBoundedOwnerTestAuthority} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-test.js';
import type {ExecutionDatabase} from '../apps/gateway/src/modules/execution/ports/database.js';
import {HostError} from '@anyvia/contracts/host';

const draftFor=(f:Awaited<ReturnType<typeof boundedOwnerTestFixture>>,scope=f.anchor.scope):IntegrationDraft=>({operationId:randomUUID(),connectionId:scope.connectionId,workspaceId:scope.workspaces[0]!.id,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:f.now()+300000});
async function active(f:Awaited<ReturnType<typeof boundedOwnerTestFixture>>){const child=await f.setups.renew(f.actor,f.predecessor.id,f.request());await f.completion().import(f.actor,child.id,f.signed(child));await f.record(child);await f.completion().resume(f.actor,child.id);return child;}

it('automates only same-scope expired renewal with distinct test provenance and unchanged historical human authentication',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const sessions=f.ex.raw.prepare('SELECT * FROM collaboration_auth_sessions ORDER BY id').all(),old=integrationDigest(f.anchor),oldGrant=f.dispatch.inspectGrant(f.anchor.grantId!);
    await expect(f.identities.assert({...f.actor,boundedTestAuthorization:undefined}as never,true)).rejects.toThrow('AUTH_REVOKED');
    const child=await f.setups.renew(f.actor,f.predecessor.id,f.request());expect(child.scope.boundedTestAuthorization).toEqual(f.authority.reference);expect(child.scope.activatedStrongAuthAt).toBe(f.anchor.scope.activatedStrongAuthAt);expect(f.now()-child.scope.activatedStrongAuthAt).toBeGreaterThan(300000);
    const file=f.signed(child);await f.completion().import(f.actor,child.id,file);await f.record(child);const active=await f.completion().resume(f.actor,child.id);expect(active.state).toBe('active');
    expect(f.application.intents.connectionMetadata(child.scope.connectionId).originalScopeRef).toBe(child.grantId);expect(f.dispatch.inspectGrant(f.anchor.grantId!)).toEqual(oldGrant);expect(integrationDigest(await f.setups.get(f.actor,f.anchor.id))).toBe(old);expect(f.ex.raw.prepare('SELECT * FROM collaboration_auth_sessions ORDER BY id').all()).toEqual(sessions);
    const delegated=await f.identities.delegatedActor(child.grantId!,'PUBLIC-bounded-delegated');expect(delegated.boundedTestAuthorization).toEqual(f.authority.reference);await f.identities.assert(delegated,true);
    const draft:IntegrationDraft={operationId:randomUUID(),connectionId:child.scope.connectionId,workspaceId:child.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:child.scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:f.now()+300000};
    const staged=f.application.intents.stage(delegated,draft);expect(staged.command.operationId).toBe(draft.operationId);expect(f.authority.status().taskClaimed).toBe(true);expect(f.application.intents.stage(delegated,draft)).toEqual(staged);expect(()=>f.application.intents.stage(delegated,{...draft,operationId:randomUUID()})).toThrow('IDEMPOTENCY_CONFLICT');
    f.authority.close('PUBLIC isolated owner off');expect(f.authority.status().enabled).toBe(false);expect(()=>f.dispatch.assertBoundedOwnerTestScope(active.scope)).toThrow('AUTH_REVOKED');await expect(f.identities.assert(delegated,true)).rejects.toThrow('AUTH_REVOKED');
  }finally{await f.cleanup();}
});

it('defaults off and requires the exact immutable file and digest together',()=>{
  expect(loadBoundedOwnerTestWindow({})).toBeNull();
  expect(()=>loadBoundedOwnerTestWindow({OCTO_BOUNDED_OWNER_TEST_WINDOW_FILE:'PUBLIC-no-file'})).toThrow('AUTH_REVOKED');
  expect(()=>loadBoundedOwnerTestWindow({OCTO_BOUNDED_OWNER_TEST_WINDOW_SHA256:'0'.repeat(64)})).toThrow('AUTH_REVOKED');
});

it('rejects changed task text, budget, target, continuation and cancellation before any task or allowance is consumed',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const child=await active(f),actor=await f.identities.delegatedActor(child.grantId!,'PUBLIC-bounded-adversarial'),base=draftFor(f,child.scope),budget=f.dispatch.inspectBudget(child.grantId!),count=f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get();
    const mutate=(patch:Record<string,unknown>)=>({...base,payload:{...base.payload,...patch}})as IntegrationDraft;
    const invalid=[mutate({input:{text:BOUNDED_OWNER_TEST_TEXT+' changed',memoryPackets:[],artifactRefs:[]}}),mutate({budget:{...BOUNDED_OWNER_TEST_BUDGET,maxToolCalls:1}}),mutate({target:{...child.scope.workspaces[0],modelId:'PUBLIC-other'}}),mutate({continuationOf:'PUBLIC-old-task'}),{...base,operation:'task.cancel',objectId:'PUBLIC-unrelated',payload:{reason:'PUBLIC'}}as IntegrationDraft];
    for(const draft of invalid)expect(()=>f.application.intents.stage(actor,draft)).toThrow();
    expect(f.dispatch.inspectBudget(child.grantId!)).toEqual(budget);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual(count);expect(f.authority.status().taskClaimed).toBe(false);
    expect(()=>f.application.intents.stage({...actor,boundedTestAuthorization:{...actor.boundedTestAuthorization!,runtimeId:randomUUID()}},base)).toThrow('AUTH_REVOKED');
    expect(()=>f.application.intents.stage({...actor,boundedTestAuthorization:undefined}as never,base)).toThrow('AUTH_REVOKED');
  }finally{await f.cleanup();}
});

it('rechecks test shutdown at a queued reservation commit and preserves only the inert Original intent',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const before=f.grantCount().n,checkout=f.ex.raw.prepare('SELECT * FROM collaboration_checkouts ORDER BY id').all();let queued=false;
    const database:ExecutionDatabase={engine:'sqlite',close:async()=>{},readCurrent:f.ex.database.readCurrent!.bind(f.ex.database),transact:async(scope,plan)=>{
      if(!plan.readOnly&&plan.reads.some(r=>r.table==='checkouts')){queued=true;f.authority.close('PUBLIC off during queue');}
      return f.ex.database.transact(scope,plan);
    }};
    const placement=new PersonalIntegrationPairingPlacement(database,f.identities,'default',f.now);
    await expect(f.make(placement).renew(f.actor,f.predecessor.id,f.request())).rejects.toThrow('AUTH_REVOKED');expect(queued).toBe(true);expect(f.grantCount().n).toBe(before);expect(f.ex.raw.prepare('SELECT * FROM collaboration_checkouts ORDER BY id').all()).toEqual(checkout);
  }finally{await f.cleanup();}
});

it.each(['wall-expiry','monotonic-expiry','wall-rollback','file-changed']as const)('permanently denies test scopes after %s and denies them when restarted without the source',async reason=>{
  const f=await boundedOwnerTestFixture();try{
    const child=await active(f),restarted=new PersonalDispatch(f.db,f.vault,f.now);expect(()=>restarted.assertBoundedOwnerTestScope(child.scope)).toThrow('AUTH_REVOKED');
    const bytes=readFileSync(f.file);
    if(reason==='wall-expiry')f.advance(2700000);
    if(reason==='monotonic-expiry')f.monotonic(2701000);
    if(reason==='wall-rollback')f.advance(-1);
    if(reason==='file-changed')writeFileSync(f.file,Buffer.concat([bytes,Buffer.from(' ')]));
    expect(()=>f.dispatch.assertBoundedOwnerTestScope(child.scope)).toThrow();
    if(reason==='wall-expiry')f.advance(-2700000);
    if(reason==='monotonic-expiry')f.monotonic(1000);
    if(reason==='wall-rollback')f.advance(1);
    if(reason==='file-changed')writeFileSync(f.file,bytes);
    expect(()=>f.dispatch.assertBoundedOwnerTestScope(child.scope)).toThrow('AUTH_REVOKED');
  }finally{await f.cleanup();}
});

it('does not reset the permanently claimed goal under a new window or runtime',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const child=await active(f),delegated=await f.identities.delegatedActor(child.grantId!,'PUBLIC-original-goal'),draft=draftFor(f,child.scope);f.application.intents.stage(delegated,draft);f.authority.close('PUBLIC original window closed');
    const spec={...structuredClone(f.spec),windowId:randomUUID(),startAtMs:f.now(),hardStopAtMs:f.now()+2700000},file=join(f.folder,'window-two.json'),bytes=JSON.stringify(spec);writeFileSync(file,bytes,{flag:'wx',mode:0o600});
    const window=new BoundedOwnerTestWindow(file,createHash('sha256').update(bytes).digest('hex'),f.now,()=>1000),authority=new PersonalBoundedOwnerTestAuthority(f.db,f.vault,window,f.now),dispatch=new PersonalDispatch(f.db,f.vault,f.now),identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC operation auth Owner',f.now,dispatch);
    dispatch.attachBoundedOwnerTestAuthority(authority);identities.attachBoundedOwnerTestAuthority(authority);const actor=await identities.boundedTestActor(f.anchor,f.approved.approval,f.predecessorFile.invite);expect(authority.status().taskClaimed).toBe(true);
    expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>authority.claimTask(actor,{...draft,operationId:randomUUID()})).immediate(),f.now)).toThrow('IDEMPOTENCY_CONFLICT');expect(authority.status().claimedTaskOperationId).toBe(draft.operationId);
  }finally{await f.cleanup();}
});

it.each(['owner-stop.request.json','native-stop-result.json'])('checks %s synchronously before final Dispatch and stays closed after the file is removed',async name=>{
  const f=await boundedOwnerTestFixture();try{
    const child=await active(f),actor=await f.identities.delegatedActor(child.grantId!,'PUBLIC-stop-final'),draft=draftFor(f,child.scope),staged=f.application.intents.stage(actor,draft),host={hostId:child.scope.hostId,connectionId:child.scope.connectionId};
    const admitted=f.dispatch.admit(staged.key,host);expect(admitted.permit).not.toBeNull();const delivery=f.dispatch.consumePermit(staged.key,host,admitted.permit!.token);
    const dir=join(f.folder,'exchange',f.spec.windowId);mkdirSync(dir,{recursive:true,mode:0o700});const stop=join(dir,name);writeFileSync(stop,'{}',{flag:'wx',mode:0o600});let wrote=false;
    expect(()=>f.dispatch.withConsumedDelivery(staged.key,host,delivery.binding,()=>{wrote=true;})).toThrow('AUTH_REVOKED');expect(wrote).toBe(false);unlinkSync(stop);expect(()=>f.dispatch.assertBoundedOwnerTestScope(child.scope)).toThrow('AUTH_REVOKED');expect(()=>new BoundedOwnerTestWindow(f.file,f.sha,f.now,()=>1000)).toThrow('AUTH_REVOKED');
  }finally{await f.cleanup();}
});

it.each(['device-generation','node-generation','resource-fence','host-key','trust-profile']as const)('rejects queued %s changes before any reservation write',async change=>{
  const f=await boundedOwnerTestFixture();try{
    const before=f.grantCount().n,checkout=f.ex.raw.prepare('SELECT * FROM collaboration_checkouts ORDER BY id').all();let queued=false;
    const database:ExecutionDatabase={engine:'sqlite',close:async()=>{},readCurrent:f.ex.database.readCurrent!.bind(f.ex.database),transact:async(scope,plan)=>{
      if(!queued&&!plan.readOnly&&plan.reads.some(r=>r.table==='checkouts')){queued=true;const table=change==='device-generation'?'devices':'nodes',id=table==='devices'?f.actor.scope.device!:f.anchor.host.hostId;
        await f.ex.database.transact(f.actor.scope,{reads:[{name:'subject',table,where:{id}}],apply:rows=>{const old=rows.get('subject')![0]!,patch=change==='device-generation'?{credential_generation:String(BigInt(String(old.credential_generation))+1n)}:change==='node-generation'?{generation:String(BigInt(String(old.generation))+1n)}:change==='resource-fence'?{resource_fence:String(BigInt(String(old.resource_fence))+1n)}:change==='host-key'?{enrollment_key:'sha256:'+'0'.repeat(64)}:{trust_profile:'PUBLIC-other-trust'};return{result:null,writes:[{table,expectedRevision:old.revision,value:{...old,...patch,revision:String(BigInt(old.revision)+1n)}}]};}});
      }
      return f.ex.database.transact(scope,plan);
    }};
    await expect(f.make(new PersonalIntegrationPairingPlacement(database,f.identities,'default',f.now)).renew(f.actor,f.predecessor.id,f.request())).rejects.toThrow('AUTH_REVOKED');expect(queued).toBe(true);expect(f.grantCount().n).toBe(before);expect(f.ex.raw.prepare('SELECT * FROM collaboration_checkouts ORDER BY id').all()).toEqual(checkout);
  }finally{await f.cleanup();}
});

it('keeps a newly claimed goal staged when the independent Recovery acknowledgement is unknown',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const child=await active(f),actor=await f.identities.delegatedActor(child.grantId!,'PUBLIC-goal-ack'),draft=draftFor(f,child.scope),effects=f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get();
    f.freshHook(async()=>{if(f.authority.status().taskClaimed)throw new HostError('DELIVERY_UNKNOWN');});
    await expect(f.application.commands.submit(actor,draft)).rejects.toThrow('DELIVERY_UNKNOWN');
    const rows=f.db.prepare('SELECT state FROM personal_integration_operations WHERE operation_id=?').all(draft.operationId);expect(rows).toEqual([{state:'staged'}]);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual(effects);expect(f.dispatch.inspectBudget(child.grantId!)).toMatchObject({callsReserved:0,costReservedMicros:0});expect(f.authority.status().claimedTaskOperationId).toBe(draft.operationId);
    await expect(f.application.commands.submit(actor,{...draft,operationId:randomUUID()})).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.db.prepare('SELECT state FROM personal_integration_operations').all()).toEqual(rows);
  }finally{await f.cleanup();}
});
