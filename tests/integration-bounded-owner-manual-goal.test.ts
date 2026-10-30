import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {PersonalIntegrationPairingSetups} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import {readBoundedOwnerGoal,declareBoundedOwnerGoal} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-goal.js';
import {HostError} from '@anyvia/contracts/host';
import type {IntegrationPayloads} from '@anyvia/contracts/integration';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET} from '../apps/gateway/src/modules/shared/bounded-owner-test.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';

async function manualFixture(priorClaim:boolean,failGoalAcknowledgement=false){
  const f=await boundedOwnerTestFixture();try{
    const child=await f.setups.renew(f.actor,f.predecessor.id,f.request());await f.completion().import(f.actor,child.id,f.signed(child));await f.record(child);const old=await f.completion().resume(f.actor,child.id);
    let manualDeadline:number|null=null;
    const draft=():IntegrationDraft=>({operationId:randomUUID(),connectionId:old.scope.connectionId,workspaceId:old.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:old.scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:manualDeadline??f.now()+300000});
    const first=draft();if(priorClaim)f.vault.withObservedTime(()=>f.db.transaction(()=>f.authority.claimTask(f.actor,first)).immediate(),f.now);
    // A consumed claim without a result stays a negative fence. The test
    // intentionally models that isolated orphan; no native Task is asserted.
    f.authority.close('fixture test mode disabled');f.advance(f.spec.hardStopAtMs-f.now()+1);
    await f.ex.database.transact(f.actor.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:f.now()}}]};}});
    const dispatch=new PersonalDispatch(f.db,f.vault,f.now),identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC operation auth Owner',f.now,dispatch,async()=>{if(failGoalAcknowledgement&&readBoundedOwnerGoal(f.db,f.vault,old.scope.connectionId))throw new HostError('DELIVERY_UNKNOWN');}),session={tenant:f.actor.scope.tenant,actor:f.actor.scope.actor,device:f.actor.scope.device!,csrf:'PUBLIC synthetic normal UV',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:f.now()},actor=await identities.actor(session,f.actor.ownerBoundary,'PUBLIC-normal-owner-after-mode-off');
    const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey}),placement=new PersonalIntegrationPairingPlacement(f.ex.database,identities,'default',f.now),setups=new PersonalIntegrationPairingSetups(f.db,f.vault,dispatch,application.permissions,identities,placement,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now,application.intents),completion=new PersonalIntegrationPairingCompletion(setups,identities,application.permissions,application.intents,new PersonalIntegrationPairingCompletionPlacement(f.ex.database,identities,placement,(a,v)=>setups.assertOriginalCurrent(a,v),f.now),f.now);
    const approved=old.completion!.file.approval,context={connectionId:old.scope.connectionId,previousApprovalDigest:integrationDigest(approved),previousInviteId:approved.inviteId,previousGrantRef:old.grantId!,publicManifest:JSON.stringify(old.input.manifest),expiresAt:f.now()+600000};
    const proposed=await setups.renew(actor,old.id,{operationId:randomUUID(),grantExpiresAt:f.now()+60000,approvalDigest:integrationDigest(approved),context});await completion.import(actor,proposed.id,f.signed(proposed));await f.record(proposed);const manual=await completion.resume(actor,proposed.id);expect(manual.scope.boundedTestAuthorization).toBeUndefined();manualDeadline=manual.input.grantExpiresAt;
    return{...f,old,manual,first,draft,dispatch,identities,application,actor};
  }catch(error){await f.cleanup();throw error;}
}

it('keeps the same goal blocked through a real ordinary renewal and default-off runtime while unrelated ordinary tasks remain usable',async()=>{
  const f=await manualFixture(true);try{
    const claim=readBoundedOwnerGoal(f.db,f.vault,f.manual.scope.connectionId),budget=f.dispatch.inspectBudget(f.manual.grantId!),before=f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get();
    expect(()=>f.application.intents.stage(f.actor,f.draft())).toThrow('IDEMPOTENCY_CONFLICT');expect(f.dispatch.inspectBudget(f.manual.grantId!)).toEqual(budget);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual(before);expect(readBoundedOwnerGoal(f.db,f.vault,f.manual.scope.connectionId)).toEqual(claim);
    const other=f.draft();other.payload={...(other.payload as IntegrationPayloads['task.create']),input:{text:'PUBLIC unrelated ordinary goal',memoryPackets:[],artifactRefs:[]}};expect(f.application.intents.stage(f.actor,other).command.operationId).toBe(other.operationId);expect(readBoundedOwnerGoal(f.db,f.vault,f.manual.scope.connectionId)).toEqual(claim);
    expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>declareBoundedOwnerGoal(f.db,f.vault,{connectionId:f.manual.scope.connectionId,validationCampaignId:'PUBLIC-new-env-name',bindingsDigest:integrationDigest(f.spec.boundedTestAuthorization.bindings),approvalDigest:integrationDigest(f.approved.approval)},f.actor.ownerBoundary,f.now())).immediate(),f.now)).toThrow('TARGET_CHANGED');
    const id='integration-owner-test-goal:'+claim!.goalDigest.slice(7);f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(id);expect(()=>f.application.intents.stage(f.actor,f.draft())).toThrow('RESTORE_QUARANTINED');
  }finally{await f.cleanup();}
});

it('waits for the new normal goal claim Recovery watermark before any cross-store attempt',async()=>{
  const f=await manualFixture(false,true);try{
    const draft=f.draft(),effects=f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get();await expect(f.application.commands.submit(f.actor,draft)).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.db.prepare('SELECT state FROM personal_integration_operations WHERE operation_id=?').all(draft.operationId)).toEqual([{state:'staged'}]);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual(effects);expect(readBoundedOwnerGoal(f.db,f.vault,draft.connectionId)).toMatchObject({operationId:draft.operationId,reference:null});
  }finally{await f.cleanup();}
});

it('a low-level dispatcher without the goal port preserves negative metadata when both encrypted goal objects disappear',async()=>{
  const f=await manualFixture(false);try{
    const draft=f.draft(),staged=f.application.intents.stage(f.actor,draft),host={hostId:f.manual.scope.hostId,connectionId:f.manual.scope.connectionId},admitted=f.dispatch.admit(staged.key,host);expect(admitted.permit).not.toBeNull();const delivered=f.dispatch.consumePermit(staged.key,host,admitted.permit!.token),before=f.dispatch.inspectBudget(f.manual.grantId!);
    // Isolated loss/restore simulation only. No Original owner database is used.
    f.db.prepare("DELETE FROM personal_objects WHERE id GLOB 'integration-owner-test-goal:*' OR id GLOB 'integration-owner-test-definition:*'").run();
    const restarted=new PersonalDispatch(f.db,f.vault,f.now);let bytesWritten=false;
    expect(()=>restarted.withConsumedDelivery(staged.key,host,delivered.binding,()=>{bytesWritten=true;})).toThrow('AUTH_REVOKED');expect(bytesWritten).toBe(false);expect(f.dispatch.inspectBudget(f.manual.grantId!)).toEqual(before);
  }finally{await f.cleanup();}
});

it('atomically claims the first normal same-goal task without test configuration and refuses the next UUID',async()=>{
  const f=await manualFixture(false);try{
    const draft=f.draft(),staged=f.application.intents.stage(f.actor,draft),claim=readBoundedOwnerGoal(f.db,f.vault,draft.connectionId);expect(staged.command.operationId).toBe(draft.operationId);expect(claim).toMatchObject({format:'anyvia.original.bounded-test-goal/2',reference:null,operationId:draft.operationId});expect(()=>f.application.intents.stage(f.actor,{...draft,operationId:randomUUID()})).toThrow('IDEMPOTENCY_CONFLICT');expect(f.application.intents.stage(f.actor,draft)).toEqual(staged);
    const objectId='integration-owner-test-definition:'+integrationDigest(draft.connectionId).slice(7);f.db.prepare('DELETE FROM personal_objects WHERE id=?').run(objectId);expect(()=>f.application.intents.stage(f.actor,f.draft())).toThrow('RESTORE_QUARANTINED');
  }finally{await f.cleanup();}
});
