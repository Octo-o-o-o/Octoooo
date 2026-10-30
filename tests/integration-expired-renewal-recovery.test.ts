import {randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationPairingDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import {approvedRenewalFixture} from './integration-connection-renewal-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

async function expiredRenewal(importFence=true){
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();
  try{
    f.advance(2500);clock.mockImplementation(f.now);
    const firstRequest=f.request(),first=await f.setups.renew(f.actor,f.parent.id,firstRequest),invite=f.signed(first).invite;
    f.advance(60001);const manifest=structuredClone(first.input.manifest);
    const proof={format:'anyvia.host.integration-pairing-disposition/1',invite,publicManifest:manifest,
      disposition:signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC-expired-renewal-fence',fenceRevision:'1',fencedAt:f.now(),reason:'invite_expired',nativeManifestDigest:integrationDigest(manifest)},f.nativeKeys.privateKey)};
    if(importFence)await f.setups.importDisposition(f.actor,first.id,proof);
    return{...f,first,firstRequest,proof,requestRecovery:()=>({...f.request(),dispositionDigest:integrationDigest(proof)}),cleanup:async()=>{await f.close();clock.mockRestore();}};
  }catch(error){await f.close();clock.mockRestore();throw error;}
}

// Original and Execution are real isolated fixture stores. All Host/Native
// signatures and Owner authentication below are synthetic, never live approval.
it('recovers an expired unapproved renewal through its exact signed fence while preserving the approved anchor',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();
  try{
    f.advance(2500);clock.mockImplementation(f.now);
    const firstRequest=f.request(),first=await f.setups.renew(f.actor,f.parent.id,firstRequest);
    const invite=f.signed(first).invite,originalDigest=integrationDigest(f.parent);
    const originalGrant=f.dispatch.inspectGrant(f.parent.grantId!),originalBudget=f.dispatch.inspectBudget(f.parent.grantId!);
    const expiredGrant=f.dispatch.inspectGrant(first.grantId!),expiredBudget=f.dispatch.inspectBudget(first.grantId!);
    f.advance(60001);
    const manifest=structuredClone(first.input.manifest);
    const proof={format:'anyvia.host.integration-pairing-disposition/1',invite,publicManifest:manifest,
      disposition:signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC-expired-unapproved-renewal',fenceRevision:'1',fencedAt:f.now(),reason:'invite_expired',nativeManifestDigest:integrationDigest(manifest)},f.nativeKeys.privateKey)};
    await f.setups.importDisposition(f.actor,first.id,proof);
    const request={...f.request(),dispositionDigest:integrationDigest(proof)};
    const before=f.grantCount().n,recovered=await f.setups.renew(f.actor,first.id,request);
    expect(recovered.renewalOf).toMatchObject({setupId:f.parent.id,grantId:f.parent.grantId});
    expect(recovered.recoveryOf).toEqual({setupId:first.id,dispositionDigest:integrationDigest(proof)});
    expect(recovered.scope.connectionId).toBe(f.parent.scope.connectionId);
    expect(recovered.scope.connectionEpoch).toBe(f.parent.scope.connectionEpoch);
    expect(recovered.scope.purposes).toEqual([]);
    expect(recovered.selection).toEqual(f.parent.selection);
    expect(recovered.profileId).toBe(f.parent.profileId);
    expect(f.grantCount().n).toBe(before+1);
    expect(await f.make().renew(f.actor,first.id,request)).toEqual(recovered);
    await expect(f.make().renew(f.actor,first.id,{...request,operationId:randomUUID()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(f.grantCount().n).toBe(before+1);
    expect((await f.setups.renewalStatus(f.actor,f.parent.id)).successorSetupId).toBe(recovered.id);
    expect(await f.setups.reconcileRenewalRequest(f.actor,f.parent.id,firstRequest)).toMatchObject({disposition:'existing',successorSetupId:first.id});
    expect(await f.setups.reconcileRenewalRequest(f.actor,first.id,request)).toMatchObject({disposition:'existing',successorSetupId:recovered.id});
    const file=f.signed(recovered);
    await f.completion().import(f.actor,recovered.id,file);await f.record(recovered);
    expect((await f.completion().resume(f.actor,recovered.id)).state).toBe('active');
    expect(f.application.intents.connectionMetadata(recovered.scope.connectionId).originalScopeRef).toBe(recovered.grantId);
    expect(integrationDigest(await f.setups.get(f.actor,f.parent.id))).toBe(originalDigest);
    expect(f.dispatch.inspectGrant(f.parent.grantId!)).toEqual(originalGrant);
    expect(f.dispatch.inspectBudget(f.parent.grantId!)).toEqual(originalBudget);
    expect(f.dispatch.inspectGrant(first.grantId!)).toEqual(expiredGrant);
    expect(f.dispatch.inspectBudget(first.grantId!)).toEqual(expiredBudget);
  }finally{await f.close();clock.mockRestore();}
});

it.each(['missing-fence','wrong-fence','wrong-parent','expired-context','changed-model','excess-deadline'] as const)('rejects unsafe expired renewal recovery %s before another grant is minted',async scenario=>{
  const f=await expiredRenewal(scenario!=='missing-fence');
  try{
    const request=f.requestRecovery(),before=f.grantCount().n;
    if(scenario==='wrong-fence')request.dispositionDigest='sha256:'+'0'.repeat(64);
    if(scenario==='wrong-parent')request.context.previousGrantRef=randomUUID();
    if(scenario==='expired-context')request.context.expiresAt=f.now();
    if(scenario==='changed-model'){const manifest=JSON.parse(request.context.publicManifest);manifest.workspaces[0].modelId='PUBLIC-other-model';request.context.publicManifest=JSON.stringify(manifest);}
    if(scenario==='excess-deadline')request.grantExpiresAt=f.now()+3600001;
    await expect(f.setups.renew(f.actor,f.first.id,request)).rejects.toThrow();
    expect(f.grantCount().n).toBe(before);expect(f.setups.recoveryStatus(f.actor,f.first)?.replacement??null).toBeNull();
  }finally{await f.cleanup();}
});

it('does not accept a signed denial for a different invite as the pending renewal disposition',async()=>{
  const f=await expiredRenewal(false);
  try{
    const invite=f.originalFile.invite,publicManifest=f.proof.publicManifest;
    const wrong={...f.proof,invite,disposition:signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC-wrong-original-invite',fenceRevision:'1',fencedAt:f.now(),reason:'invite_expired',nativeManifestDigest:integrationDigest(publicManifest)},f.nativeKeys.privateKey)};
    const before=f.grantCount().n;await expect(f.setups.importDisposition(f.actor,f.first.id,wrong)).rejects.toThrow('TARGET_CHANGED');
    expect(f.setups.recoveryStatus(f.actor,f.first)).toBeNull();expect(f.grantCount().n).toBe(before);
  }finally{await f.cleanup();}
});

it('requires fresh Owner authorization and prevents the ordinary first-pairing recovery route from dropping renewal provenance',async()=>{
  const f=await expiredRenewal();
  try{
    const before=f.grantCount().n;
    await expect(f.setups.reprepare(f.actor,f.first.id,{...f.first.input,operationId:randomUUID(),grantExpiresAt:f.now()+60000})).rejects.toThrow('AUTH_REVOKED');
    f.advance(300001);await expect(f.setups.renew(f.actor,f.first.id,f.requestRecovery())).rejects.toThrow('AUTH_REVOKED');
    expect(f.grantCount().n).toBe(before);
  }finally{await f.cleanup();}
});

it('retains the exact recovery intent across a lost Execution reservation ACK and issues one grant on original retry',async()=>{
  const f=await expiredRenewal();
  try{
    let lost=true;const request=f.requestRecovery(),before=f.grantCount().n;
    const port={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args:Parameters<typeof f.placement.reserve>)=>{await f.placement.reserve(...args);if(lost){lost=false;throw Error('PUBLIC recovery reservation ACK unknown');}}};
    await expect(f.make(port).renew(f.actor,f.first.id,request)).rejects.toThrow('PUBLIC recovery reservation ACK unknown');
    const link=f.setups.recoveryStatus(f.actor,f.first)!.replacement!;expect(link).not.toBeNull();expect(f.grantCount().n).toBe(before);
    expect(await f.setups.reconcileRenewalRequest(f.actor,f.first.id,request)).toMatchObject({disposition:'existing',successorSetupId:link.setupId});
    const recovered=await f.make().renew(f.actor,f.first.id,request);expect(recovered.id).toBe(link.setupId);expect(f.grantCount().n).toBe(before+1);
    expect(await f.make().renew(f.actor,f.first.id,request)).toEqual(recovered);expect(f.grantCount().n).toBe(before+1);
  }finally{await f.cleanup();}
});

it('blocks unknown reserved budget and carries forward spent control allowance instead of resetting it',async()=>{
  const f=await expiredRenewal();
  try{
    // Inject only the authoritative budget port in this isolated fixture;
    // this is guard coverage, never real budget or settlement evidence.
    const inspect=f.dispatch.inspectBudget.bind(f.dispatch),budget=inspect(f.first.grantId!),before=f.grantCount().n;
    const mock=vi.spyOn(f.dispatch,'inspectBudget').mockImplementation(id=>id===f.first.grantId?{...budget,callsReserved:1}:inspect(id));
    await expect(f.setups.renew(f.actor,f.first.id,f.requestRecovery())).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(f.grantCount().n).toBe(before);expect(f.setups.recoveryStatus(f.actor,f.first)!.replacement).toBeNull();
    mock.mockImplementation(id=>id===f.first.grantId?{...budget,callsSettled:1}:inspect(id));
    const recovered=await f.setups.renew(f.actor,f.first.id,f.requestRecovery());expect(recovered.input.maxCalls).toBe(f.first.input.maxCalls-1);
    mock.mockRestore();expect(inspect(f.first.grantId!)).toEqual(budget);
  }finally{await f.cleanup();}
});
