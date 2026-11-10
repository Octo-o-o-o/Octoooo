import {expect,it,vi} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {approvedIncompleteFixture} from './integration-approved-incomplete-renewal-fixture.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {retainedApprovedIncomplete} from '../apps/gateway/src/adapters/sqlite/personal-integration-approved-incomplete.js';
import {pendingIntegrationProfileAuditId,pendingIntegrationProfileApproval} from '../apps/gateway/src/modules/execution/domain/integration-pending-profile-approval.js';
import type {ExecutionDatabase} from '../apps/gateway/src/modules/execution/ports/database.js';
import type {IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';

type Fixture=Awaited<ReturnType<typeof approvedIncompleteFixture>>;
const storedParent=(f:Fixture)=>f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.readServiceObject<IntegrationPairingSetup>('integration','integration-pairing-setup:'+integrationDigest(f.parent.id).slice(7))!.value).immediate(),f.now);
async function changeExecution(f:Fixture,change:'receipt'|'instance'|'checkout'){
  const table=change==='instance'?'instances':'checkouts',id=change==='instance'?f.parent.scope.instanceId:f.parent.selection.checkoutId;
  await f.ex.database.transact({...f.previous.actor.scope,observedAt:f.now()},{reads:[{name:'row',table,where:{id}}],apply:rows=>{
    if(change==='receipt')return{result:null,writes:[{table:'audit',expectedRevision:null,value:{id:pendingIntegrationProfileAuditId(f.parent.scope.actorId,f.parent.host.hostId,pendingIntegrationProfileApproval(f.parent.completion!.approval)),revision:'1',actor_id:f.parent.scope.actorId,operation:'integration.profile_approved',object_id:f.parent.scope.instanceId,input:f.parent.completion!.approval,result:{checkoutId:f.parent.selection.checkoutId},at:f.now()}}]};
    const row=rows.get('row')![0]!;return{result:null,writes:[{table,expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n)}}]};
  }});
}

it.each(['receipt','instance','checkout']as const)('rejects retained C %s changes before a new Source activates',async change=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'});try{
    const before=f.grantCount().n,parent=integrationDigest(storedParent(f));await changeExecution(f,change);
    await expect(f.activate()).rejects.toThrow('FENCE_STALE');expect(f.grantCount().n).toBe(before);expect(f.authority.status().scopeGranted).toBe(false);expect(integrationDigest(storedParent(f))).toBe(parent);
    const audit=f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.readServiceObject('integration','integration-owner-test:'+integrationDigest(f.spec.windowId).slice(7))).immediate(),f.now);expect(audit).toBeNull();
  }finally{await f.cleanup();}
});

it.each(['receipt','instance','checkout']as const)('rechecks old C %s at the actual queued D reservation commit',async change=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'});try{
    const actor=await f.activate(),before=f.grantCount().n,parent=integrationDigest(storedParent(f));let queued=false;
    const database:ExecutionDatabase={engine:'sqlite',close:async()=>{},readCurrent:f.ex.database.readCurrent!.bind(f.ex.database),transact:async(scope,plan)=>{
      if(!queued&&!plan.readOnly&&plan.reads.some(r=>r.table==='checkouts')){queued=true;await changeExecution(f,change);}return f.ex.database.transact(scope,plan);
    }};
    const placement=new PersonalIntegrationPairingPlacement(database,f.identities,'default',f.now);
    const failure=await f.make(placement).continueApprovedIncomplete(actor,f.parent.id,f.request()).catch(error=>error);expect(queued,failure.stack).toBe(true);expect(failure.code,failure.stack).toBe('FENCE_STALE');expect(f.grantCount().n).toBe(before);expect(integrationDigest(storedParent(f))).toBe(parent);
    const checkout=await f.ex.database.transact(actor.scope,{readOnly:true,reads:[{name:'checkout',table:'checkouts',where:{id:f.parent.selection.checkoutId}}],apply:rows=>({result:rows.get('checkout')![0]!,writes:[]})});expect(checkout.integration_setup_id).toBe(f.parent.id);expect(f.authority.status().taskClaimed).toBe(false);
  }finally{await f.cleanup();}
});

it.each(['receipt','instance','checkout']as const)('rechecks C %s after D reservation and before the synchronous grant commit',async change=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'});try{
    const actor=await f.activate(),before=f.grantCount().n,parent=integrationDigest(storedParent(f));
    let reserved=false;const port={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args:Parameters<typeof f.placement.reserve>)=>{await f.placement.reserve(...args);reserved=true;await changeExecution(f,change);}};
    const failure=await f.make(port).continueApprovedIncomplete(actor,f.parent.id,f.request()).catch(error=>error);expect(reserved,failure.stack).toBe(true);expect(failure.code,failure.stack).toBe('FENCE_STALE');expect(f.grantCount().n).toBe(before);expect(integrationDigest(storedParent(f))).toBe(parent);expect(f.authority.status().taskClaimed).toBe(false);
  }finally{await f.cleanup();}
});

it.each(['digest','null-instance','null-checkout','extra-intent-field','manifest','unexpired-probe']as const)('rejects invalid retained profile intent %s without changing C',async change=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'});try{
    const parent=structuredClone(f.parent),p=parent.completion!;
    if(change==='digest')p.approval!.digest='sha256:'+'0'.repeat(64);if(change==='null-instance')p.approval!.expectedInstanceRevision=null;if(change==='null-checkout')p.approval!.expectedCheckoutRevision=null;if(change==='extra-intent-field')Object.assign(p.approval!,{replay:true});if(change==='manifest')p.manifest!.instanceId='PUBLIC-unrelated-native';if(change==='unexpired-probe')p.probe!.expiresAt=f.now()+1;
    expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>retainedApprovedIncomplete(f.db,f.vault,f.anchor,parent,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now())).immediate(),f.now)).toThrow();expect(storedParent(f)).toEqual(f.parent);expect(f.authority.status().scopeGranted).toBe(false);
  }finally{await f.cleanup();}
});

it('cannot treat an unavailable exact Execution lookup as proof that C was not applied',async()=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'});try{
    const original=f.ex.database.transact.bind(f.ex.database);vi.spyOn(f.ex.database,'transact').mockImplementation((scope,plan)=>{if(plan.reads.some(r=>r.name==='pendingApproval'))throw Error('PUBLIC exact C lookup unavailable');return original(scope,plan);});
    await expect(f.activate()).rejects.toThrow('PUBLIC exact C lookup unavailable');expect(f.authority.status().scopeGranted).toBe(false);expect(storedParent(f)).toEqual(f.parent);
  }finally{vi.restoreAllMocks();await f.cleanup();}
});
