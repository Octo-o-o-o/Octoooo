import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {approvedRenewalInput,assertApprovedRenewal,renewalContext} from '../apps/gateway/src/adapters/sqlite/personal-integration-renewal.js';
import {approvedRenewalFixture} from './integration-connection-renewal-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {readPersonalIntegrationMetadata} from '../apps/gateway/src/adapters/sqlite/personal-recovery-metadata.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

it('accepts only Native bare hex or the equivalent SDK-prefixed approval digest at the context boundary',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const c=f.context(),bare={...c,previousApprovalDigest:c.previousApprovalDigest.slice(7)};
    expect(renewalContext(c,f.parent,f.now()).publicManifest).toEqual(renewalContext(bare,f.parent,f.now()).publicManifest);expect(renewalContext(bare,f.parent,f.now()).previousApprovalDigest).toBe(bare.previousApprovalDigest);
    for(const digest of ['0'.repeat(64),bare.previousApprovalDigest.toUpperCase(),'SHA256:'+bare.previousApprovalDigest,' sha256:'+bare.previousApprovalDigest])expect(()=>renewalContext({...c,previousApprovalDigest:digest},f.parent,f.now())).toThrow('TARGET_CHANGED');
  }finally{await f.close();clock.mockRestore();}
});

it('renews the approved connection at the same epoch and exact Native-narrowed scope, preserving approval/grant and budget history',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const original=integrationDigest(f.parent),oldBudget=f.dispatch.inspectBudget(f.parent.grantId!);f.advance(2500);clock.mockImplementation(f.now);
    const req=f.request(),child=await f.setups.renew(f.actor,f.parent.id,req);
    expect(child.renewalOf).toMatchObject({setupId:f.parent.id,grantId:f.parent.grantId,approvalDigest:integrationDigest(f.originalFile.approval)});
    expect(child.scope.connectionId).toBe(f.parent.scope.connectionId);expect(child.scope.connectionEpoch).toBe(f.parent.scope.connectionEpoch);expect(child.selection).toEqual(f.parent.selection);expect(child.profileId).toBe(f.parent.profileId);expect(child.scope.purposes).toEqual([]);expect(child.input.operations).toEqual(f.originalFile.approval.operations);
    expect(child.grantId).not.toBe(f.parent.grantId);expect(integrationDigest(await f.setups.get(f.actor,f.parent.id))).toBe(original);expect(f.dispatch.inspectBudget(f.parent.grantId!)).toEqual(oldBudget);
    expect(await f.setups.renew(f.actor,f.parent.id,req)).toEqual(child);await expect(f.setups.renew(f.actor,f.parent.id,{...req,operationId:randomUUID()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const file=f.signed(child);await f.completion().import(f.actor,child.id,file);await f.record(child);const active=await f.completion().resume(f.actor,child.id);
    expect(active.state).toBe('active');expect(f.application.intents.connectionMetadata(child.scope.connectionId)).toMatchObject({originalScopeRef:child.grantId,connectionEpoch:f.parent.scope.connectionEpoch,approval:{credentialId:file.approval.credentialId}});
  }finally{await f.close();clock.mockRestore();}
});

it('blocks a new authorization while an original operation is staged or handoff-unknown, without minting another grant',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const draft={operationId:randomUUID(),connectionId:f.parent.scope.connectionId,workspaceId:f.parent.selection.workspaceId,operation:'task.get' as const,objectId:'PUBLIC-task',expectedRevision:null,payload:{},deadline:f.now()+1500};
    const record=f.application.intents.stage(f.actor,draft),before=f.grantCount();f.advance(2500);clock.mockImplementation(f.now);
    const status=await f.setups.renewalStatus(f.actor,f.parent.id);expect(status.blockedReason).toBe('DELIVERY_UNKNOWN');expect(status.inputTemplate).toBeNull();
    await expect(f.setups.renew(f.actor,f.parent.id,f.request())).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.grantCount()).toEqual(before);expect(f.application.intents.workerRecord(record.key).state).toBe('staged');
  }finally{await f.close();clock.mockRestore();}
});

it('blocks renewal while the old grant is still live and formally fences only an expired unpublished request, reusing its operation ID',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    expect((await f.setups.renewalStatus(f.actor,f.parent.id)).blockedReason).toBe('GRANT_NOT_EXPIRED');f.advance(2500);clock.mockImplementation(f.now);
    const req=f.request();req.context.expiresAt=f.now()+1;await expect(f.setups.reconcileRenewalRequest(f.actor,f.parent.id,req)).rejects.toThrow('DELIVERY_UNKNOWN');f.advance(2);
    const count=f.grantCount();await expect(f.setups.renew(f.actor,f.parent.id,req)).rejects.toThrow('TARGET_CHANGED');expect(f.grantCount()).toEqual(count);
    expect(await f.setups.reconcileRenewalRequest(f.actor,f.parent.id,req)).toMatchObject({operationId:req.operationId,disposition:'unpublished_expired',successorSetupId:null});await expect(f.setups.renew(f.actor,f.parent.id,req)).rejects.toThrow('AUTH_REVOKED');
    const replacement={...f.request(),operationId:req.operationId},child=await f.setups.renew(f.actor,f.parent.id,replacement);expect(child.input.operationId).toBe(req.operationId);expect(f.grantCount().n).toBe(count.n+1);
    expect(await f.setups.reconcileRenewalRequest(f.actor,f.parent.id,replacement)).toMatchObject({disposition:'existing',successorSetupId:child.id});
    expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-renewal-request:*'").get()).toEqual({n:1});
    expect(readPersonalIntegrationMetadata(f.db,f.actor.ownerBoundary.nodeId).some(x=>x.object_id.startsWith('integration-renewal-request:'))).toBe(true);
  }finally{await f.close();clock.mockRestore();}
});

it('never marks a saved but ungranted renewal intent unpublished after a lost cross-store response',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    f.advance(2500);clock.mockImplementation(f.now);const req=f.request(),port={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async()=>{throw Error('PUBLIC transport unknown');}};
    await expect(f.make(port).renew(f.actor,f.parent.id,req)).rejects.toThrow('PUBLIC transport unknown');const original=await f.setups.renewalStatus(f.actor,f.parent.id);f.advance(600001);
    expect(await f.setups.reconcileRenewalRequest(f.actor,f.parent.id,req)).toMatchObject({disposition:'existing',successorSetupId:original.successorSetupId});expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-renewal-request:*'").get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});

it.each(['connection','parent','grant','instance','workspace','model','expired-context']as const)('rejects changed renewal context %s before grant or target mutation',async scenario=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    f.advance(2500);clock.mockImplementation(f.now);const req=f.request(),manifest=structuredClone(f.input.manifest);
    if(scenario==='connection')req.context.connectionId=randomUUID();if(scenario==='parent')req.context.previousApprovalDigest='sha256:'+'0'.repeat(64);if(scenario==='grant')req.context.previousGrantRef=randomUUID();if(scenario==='instance')manifest.instanceId='PUBLIC-other-instance';if(scenario==='workspace')manifest.workspaces[0]!.canonicalIdentity='sha256:'+'0'.repeat(64);if(scenario==='model')manifest.workspaces[0]!.modelId='PUBLIC-other-model';if(scenario==='expired-context')req.context.expiresAt=f.now();req.context.publicManifest=JSON.stringify(manifest);
    const before=f.grantCount();await expect(f.setups.renew(f.actor,f.parent.id,req)).rejects.toThrow();expect(f.grantCount()).toEqual(before);expect((await f.setups.list(f.actor,null)).items).toHaveLength(1);
  }finally{await f.close();clock.mockRestore();}
});

it('does not reset used or reserved budget, and rejects a revoked or unexpired old scope',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const grant=f.dispatch.inspectGrant(f.parent.grantId!),zero={callsReserved:0,callsSettled:0,costReservedMicros:0,costSettledMicros:0};
    expect(approvedRenewalInput(f.parent,grant,{...zero,callsSettled:1}).maxCalls).toBe(grant.maxCalls-1);expect(()=>approvedRenewalInput(f.parent,grant,{...zero,callsReserved:1})).toThrow('DELIVERY_UNKNOWN');
    expect(()=>approvedRenewalInput(f.parent,grant,{...zero,callsSettled:grant.maxCalls})).toThrow('CAPACITY_EXHAUSTED');
    await expect(f.setups.renew(f.actor,f.parent.id,f.request())).rejects.toThrow('AUTH_REVOKED');f.advance(2500);clock.mockImplementation(f.now);f.dispatch.revokeOwnerGrant(grant.id,grant.revision,f.actor.ownerBoundary);
    await expect(f.setups.renew(f.actor,f.parent.id,f.request())).rejects.toThrow();expect(f.dispatch.inspectBudget(grant.id)).toEqual(zero);
  }finally{await f.close();clock.mockRestore();}
});

it('resumes the same intent after a lost Execution reservation ACK and rejects binding/scope changes',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    f.advance(2500);clock.mockImplementation(f.now);let lost=true;const port={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args:Parameters<typeof f.placement.reserve>)=>{await f.placement.reserve(...args);if(lost){lost=false;throw Error('PUBLIC ACK unknown');}}},setups=f.make(port),req=f.request();
    await expect(setups.renew(f.actor,f.parent.id,req)).rejects.toThrow('PUBLIC ACK unknown');const status=await f.setups.renewalStatus(f.actor,f.parent.id);expect(status.successorSetupId).not.toBeNull();
    const child=await f.make().renew(f.actor,f.parent.id,req);expect(child.id).toBe(status.successorSetupId);expect(f.grantCount().n).toBe(3);
    for(const patch of [{hostId:'PUBLIC-other-host'},{instanceFingerprint:'sha256:'+'0'.repeat(64)},{connectionEpoch:'9'},{purposes:['user-request']}]){const changed=structuredClone(child);Object.assign(changed.scope,patch);expect(()=>assertApprovedRenewal(f.parent,changed)).toThrow();}
  }finally{await f.close();clock.mockRestore();}
});

it.each(['succeeded','rejected']as const)('accounts an authenticated %s receipt before renewal, carries the original ledger forward and still queries the old operation after the new approval',async outcome=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const draft={operationId:randomUUID(),connectionId:f.parent.scope.connectionId,workspaceId:f.parent.selection.workspaceId,operation:'task.get' as const,objectId:'PUBLIC-task',expectedRevision:null,payload:{},deadline:f.now()+1500},submitted=await f.application.commands.submit(f.actor,draft),hostScope={...f.actor.scope,session:undefined,actor:f.refs.nodeId,device:null,service:true};
    const{session:_session,...serviceScope}=hostScope;void _session;
    const offer=(await f.application.integration.offer(serviceScope,f.refs.nodeId))[0]!;f.application.commands.finalOffer(offer,()=>{});const c=offer.command;
    const spent=outcome==='rejected'?0:1,receipt={...golden.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,deliveryState:outcome==='rejected'?'rejected':'accepted',executionState:outcome==='rejected'?null:'succeeded',receivedAt:f.now(),operationUsage:{costState:'observed',tokens:null,estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC isolated final receipt')}};
    await f.application.integration.receipt(serviceScope,f.refs.nodeId,submitted.effectId,receipt);await f.application.commands.reconcileReceipts(serviceScope,f.refs.nodeId);
    expect(f.dispatch.inspectBudget(f.parent.grantId!)).toMatchObject({callsReserved:0,callsSettled:spent});f.advance(2500);clock.mockImplementation(f.now);
    expect(await f.application.commands.operation(f.actor,draft.connectionId,draft.operationId)).toEqual(receipt);
    const child=await f.setups.renew(f.actor,f.parent.id,f.request());expect(child.input.maxCalls).toBe(f.input.maxCalls-spent);const file=f.signed(child);await f.completion().import(f.actor,child.id,file);await f.record(child);await f.completion().resume(f.actor,child.id);
    expect(await f.application.commands.operation(f.actor,draft.connectionId,draft.operationId)).toEqual(receipt);expect(f.dispatch.inspectBudget(f.parent.grantId!)).toMatchObject({callsReserved:0,callsSettled:spent});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    f.actor.scope.observedAt=f.now();await expect(f.application.commands.submit(f.actor,{...draft,operationId:randomUUID(),deadline:f.now()+1500})).resolves.toBeDefined();
  }finally{await f.close();clock.mockRestore();}
});
