import {randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {approvedIncompleteFixture} from './integration-approved-incomplete-renewal-fixture.js';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET} from '../apps/gateway/src/modules/shared/bounded-owner-test.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {retainedApprovedIncomplete} from '../apps/gateway/src/adapters/sqlite/personal-integration-approved-incomplete.js';

it.each(['probe_requested','approval_requested']as const)('renews approved incomplete %s C through parent C and reservation C while the registered anchor remains A until D completes',async phase=>{
  const f=await approvedIncompleteFixture({phase});try{
    const history=integrationDigest([f.anchor,f.predecessor,f.parent]),grant=f.dispatch.inspectGrant(f.parent.grantId!),budget=f.dispatch.inspectBudget(f.parent.grantId!),actor=await f.activate(),request=f.request();
    const retained=f.setups.boundedTestOriginalConnection(f.anchor.scope.connectionId,f.spec.boundedTestAuthorization.previousApprovalDigest,f.predecessor.id);expect(retained.approvedIncomplete).toEqual(f.parent);
    const before=f.grantCount().n,d=await f.setups.continueApprovedIncomplete(actor,f.parent.id,request);
    expect(d.renewalOf?.setupId).toBe(f.anchor.id);expect(d.approvedIncompleteOf?.setupId).toBe(f.parent.id);expect(d.recoveryOf).toBeUndefined();expect(d.scope.boundedTestAuthorization).toEqual(f.authority.reference);expect(f.grantCount().n).toBe(before+1);expect(f.application.intents.connectionMetadata(d.scope.connectionId).originalScopeRef).toBe(f.anchor.grantId);
    expect(d.approvedIncompleteOf?.pendingProfileApproval).toEqual(phase==='approval_requested'?f.parent.completion!.approval:undefined);
    expect(await f.make().continueApprovedIncomplete(actor,f.parent.id,request)).toEqual(d);await expect(f.make().continueApprovedIncomplete(actor,f.parent.id,{...request,operationId:randomUUID()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const imported=await f.completion().import(actor,d.id,f.signed(d));expect(imported.completion!.phase).toBe('probe_requested');expect(imported.completion!.probe!.nonce).not.toBe(f.parent.completion!.probe!.nonce);
    await f.record(d);expect((await f.completion().resume(actor,d.id)).state).toBe('active');expect(f.application.intents.connectionMetadata(d.scope.connectionId).originalScopeRef).toBe(d.grantId);
    expect(integrationDigest([await f.setups.get(actor,f.anchor.id),await f.setups.get(actor,f.predecessor.id),await f.setups.get(actor,f.parent.id)])).toBe(history);expect(f.dispatch.inspectGrant(f.parent.grantId!)).toEqual(grant);expect(f.dispatch.inspectBudget(f.parent.grantId!)).toEqual(budget);
    await expect(f.completion().resume(actor,f.parent.id)).rejects.toThrow();
    const delegated=await f.identities.delegatedActor(d.grantId!,'PUBLIC-approved-incomplete-new-task'),draft:IntegrationDraft={operationId:randomUUID(),connectionId:d.scope.connectionId,workspaceId:d.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:d.scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:f.now()+300000};
    const staged=f.application.intents.stage(delegated,draft);expect(f.application.intents.stage(delegated,draft)).toEqual(staged);await f.identities.assert(delegated,true);expect(()=>f.application.intents.stage(delegated,{...draft,operationId:randomUUID()})).toThrow('IDEMPOTENCY_CONFLICT');
  }finally{await f.cleanup();}
});

it.each(['open-source','not-expired']as const)('rejects an approved incomplete predecessor with %s before a new test Source activates',async scenario=>{
  const f=await approvedIncompleteFixture({close:scenario!=='open-source',expire:scenario!=='not-expired'});try{const before=f.grantCount().n;await expect(f.activate()).rejects.toThrow();expect(f.grantCount().n).toBe(before);expect(f.authority.status().scopeGranted).toBe(false);}finally{await f.cleanup();}
});

it.each(['wrong-native-parent','wrong-approval','reserved-budget','expired-context','different-source','wrong-native-grant']as const)('rejects unsafe approved incomplete continuation %s without issuing a grant',async scenario=>{
  const f=await approvedIncompleteFixture();try{
    const actor=await f.activate(),request=f.request(),before=f.grantCount().n;
    if(scenario==='wrong-native-parent')request.context.previousInviteId=f.anchor.id;if(scenario==='wrong-approval')request.approvalDigest='sha256:'+'0'.repeat(64);if(scenario==='expired-context')request.context.expiresAt=f.now();if(scenario==='wrong-native-grant')request.context.previousGrantRef=f.anchor.grantId!;
    if(scenario==='different-source')actor.boundedTestAuthorization=structuredClone(f.parent.scope.boundedTestAuthorization!);
    const inspect=f.dispatch.inspectBudget.bind(f.dispatch);if(scenario==='reserved-budget')vi.spyOn(f.dispatch,'inspectBudget').mockImplementation(id=>({...inspect(id),...(id===f.parent.grantId?{callsReserved:1}:{})}));
    await expect(f.setups.continueApprovedIncomplete(actor,f.parent.id,request)).rejects.toThrow();expect(f.grantCount().n).toBe(before);
  }finally{vi.restoreAllMocks();await f.cleanup();}
});

it.each(['probe_requested','approval_requested']as const)('retains a unique D after lost reservation ACK from %s C and carries the smaller remaining C budget forward',async phase=>{
  const f=await approvedIncompleteFixture({phase});try{
    const inspect=f.dispatch.inspectBudget.bind(f.dispatch);vi.spyOn(f.dispatch,'inspectBudget').mockImplementation(id=>({...inspect(id),...(id===f.parent.grantId?{callsSettled:1}:{})}));
    const actor=await f.activate(),request=f.request(),before=f.grantCount().n;let lost=true;
    const port={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args:Parameters<typeof f.placement.reserve>)=>{await f.placement.reserve(...args);if(lost){lost=false;throw Error('PUBLIC D reservation ACK unknown');}}};
    await expect(f.make(port).continueApprovedIncomplete(actor,f.parent.id,request)).rejects.toThrow('PUBLIC D reservation ACK unknown');expect(f.grantCount().n).toBe(before);
    const d=await f.make().continueApprovedIncomplete(actor,f.parent.id,request);expect(d.input.maxCalls).toBe(f.parent.input.maxCalls-1);expect(f.grantCount().n).toBe(before+1);expect(await f.make().continueApprovedIncomplete(actor,f.parent.id,request)).toEqual(d);
  }finally{vi.restoreAllMocks();await f.cleanup();}
});

it.each(['approval-signature','wrong-invite','profile-intent','activation-intent','register-intent','scope-change']as const)('rejects retained C %s as historical continuation evidence',async scenario=>{
  const f=await approvedIncompleteFixture();try{
    const parent=structuredClone(f.parent),p=parent.completion!;
    if(scenario==='approval-signature')p.file.approval.proof='A'.repeat(p.file.approval.proof.length);
    if(scenario==='wrong-invite')p.file.invite.inviteId=randomUUID();
    if(scenario==='profile-intent')p.phase='approval_requested';if(scenario==='activation-intent')p.phase='activation_requested';if(scenario==='register-intent')p.phase='registering';if(scenario==='scope-change')parent.scope.operations=['task.get'];p.fileDigest=integrationDigest(p.file);
    expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>retainedApprovedIncomplete(f.db,f.vault,f.anchor,parent,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now())).immediate(),f.now)).toThrow();
    expect(f.application.intents.connectionMetadata(f.parent.scope.connectionId).originalScopeRef).toBe(f.anchor.grantId);
  }finally{await f.cleanup();}
});
